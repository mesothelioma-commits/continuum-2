// The role graph (P08.2, P08.3): one turn, from the newest message to a draft with its evidence. The draft is written
// once from a prompt built for this scene, then read and checked at the same time; what the story contradicts is put
// right by small cited edits, and a changed text is read and checked again, twice at most. What is left goes to a
// person. A reply that broke off, was cut or was withheld is never read for changes. Nothing here writes to the story.
import type { Catalog, Operation } from '@cn2/core';
import { modelView, runtime } from '@cn2/core';
import type { Background, Director, Draft, Edit, Finding, Manifest, Proposal, Scene, Step, StopReason, Trace, Tracking } from '@cn2/application';
import { isComplete } from '@cn2/application';
import { buildRecords, type RecordStore } from '../memory/records.ts';
import { dueWork, runBackground } from './background.ts';
import { actorView, composeNarration } from './context.ts';
import { CHARACTER, EDIT, EXTRACT, INTENT, REVIEW, applyEdits, type CharacterNote, type Extracted, type Reviewed } from './core.ts';
import { evidenceOf, secretsTold } from './evidence.ts';
import { checkClock, reconcileRead } from './clock.ts';
import { placesOf } from './text.ts';
import { expandAct, trackerPacks } from './packs.ts';
import { operationGuide } from './guide.ts';
import { mustAsk, needsModel, readMessage, type Known } from './intent.ts';
import { ticsIn } from './prose.ts';
import { runRole, type DirectorDeps, type Meta, type Outcome } from './run.ts';

const SMALL = { contextTokens: 8000, maxOutput: 2000 };
const NARRATE_MS = 300_000;

export const storeOf = (cat: Catalog, scene: Scene): RecordStore => buildRecords(cat, { story: scene.storyId, branch: scene.branchId }, scene.events, scene.state);
/** Things within reach of the talk: here, or carried by someone here; everything else after them. */
export function thingsOf(scene: Scene): Known[] {
    const items = Object.values((scene.state.world['item'] as { items?: Record<string, { id: string; name: string; holder: { id: string } | null }> } | undefined)?.items ?? {});
    const near = new Set([...scene.frame.present, scene.frame.place ?? '']);
    const inReach = (i: (typeof items)[number], depth = 0): boolean => !!i.holder && depth < 5 && (near.has(i.holder.id) || items.some(x => x.id === i.holder!.id && inReach(x, depth + 1)));
    return items.filter(i => inReach(i)).map(i => ({ id: i.id, name: i.name }));
}
const allThings = (scene: Scene): Known[] => Object.values((scene.state.world['item'] as { items?: Record<string, { id: string; name: string }> } | undefined)?.items ?? {}).map(i => ({ id: i.id, name: i.name }));
const peopleOf = (scene: Scene): Known[] => Object.entries(scene.frame.names).map(([id, name]) => ({ id, name }));

/** Keep story-wide references for evidenced actions, but scope audience-bearing records on both input paths. */
export function stateText(cat: Catalog, scene: Scene): string {
    const here = new Set([...scene.frame.present, ...(scene.frame.player ? [scene.frame.player] : [])]);
    const known = (audience: unknown) => audience === 'all' || (Array.isArray(audience) && audience.some(id => here.has(id)));
    const lines = scene.sections.flatMap(s => s.lines.filter(l => l.for === 'narrator' || known(l.for)).map(l => l.text));
    const views = Object.entries(modelView(runtime(cat, scene.state.bundle), scene.state.world)).map(([m, v]) => {
        // Knowledge and business views duplicate records independently of the rendered sections.
        const scoped = Array.isArray(v) ? v.filter(row => !row || typeof row !== 'object' || !('knownBy' in row) || known(row.knownBy)) : v;
        return [m, JSON.stringify(scoped)] as const;
    }).filter(([, v]) => v !== '{}' && v !== 'null');
    const sub = scene.state.world['substance'] as { config?: { supply?: boolean }; defs?: Record<string, { stashes?: Record<string, { id: string; name: string }> }> } | undefined;
    const stashes = sub?.config?.supply ? Object.values(sub.defs ?? {}).flatMap(d => Object.values(d.stashes ?? {}).map(x => `${x.id} (${x.name})`)) : [];
    if (stashes.length) views.push(['kinds of stash', stashes.join('; ')]);
    // The lines stand last: a state too long for the room keeps its end.
    return `${views.map(([m, v]) => `${m}: ${v}`).join('\n')}\n${lines.map(l => `- ${l}`).join('\n')}`;
}
const extractInput = (d: DirectorDeps, scene: Scene, reply: string) => ({
    reply, now: scene.frame.now, player: scene.player, state: stateText(d.catalog, scene) + trackerPacks(scene), expandAct: (payload: Record<string,unknown>) => expandAct(scene,payload), guide: operationGuide(d.catalog, scene.state.bundle), names: peopleOf(scene).map(p => p.name).join('; '),
    things: allThings(scene), people: peopleOf(scene), playerName: scene.frame.player ? scene.frame.names[scene.frame.player] ?? null : null, settings: scene.settings,
    room: (d.models.room('extract') ?? SMALL).contextTokens, output: (d.models.room('extract') ?? SMALL).maxOutput,
});

export function director(d: DirectorDeps): Director {
    const cycles = d.correctionCycles ?? 2;

    async function turn(scene: Scene, signal: AbortSignal, onText: (piece: string) => void): Promise<Draft> {
        const meta: Meta = { storyId: scene.storyId, attemptId: scene.attemptId }, steps: Step[] = [], notes: string[] = [], made: Edit[] = [];
        let manifest: Manifest | null = null;
        const trace = (): Trace => ({ manifest, steps, edits: made, notes });
        const stop = (reason: StopReason, message: string, text = '', finish: Extract<Draft, { kind: 'stopped' }>['finish'] = null): Draft => ({ kind: 'stopped', reason, text, message, finish, trace: trace() });
        const did = <O>(o: Outcome<O>): O => { steps.push(o.step); return o.value; };

        // 1. The newest message, read by rules; by a model where they leave something open.
        const things = thingsOf(scene), people = peopleOf(scene);
        let reading = readMessage(scene.player, things, people);
        if (needsModel(reading) && d.models.ready('intent')) reading = did(await runRole(d.models, INTENT, { message: scene.player, rules: reading, things, people, before: scene.lines.at(-1)?.text ?? '' }, meta, signal));
        const ask = mustAsk(reading);
        if (ask) return stop('clarify', ask);
        if (signal.aborted) return stop('interrupted', 'Stopped before anything was written.');

        // 2. Whoever is asked something thinks for themselves, from what they alone know.
        const store = storeOf(d.catalog, scene);
        const others = scene.frame.present.filter(id => id !== scene.frame.player);
        const asked = reading.parts.some(p => p.mode === 'asks'), characters: CharacterNote[] = [];
        if (asked && others.length && others.length <= 4 && d.models.ready('character')) {
            const talk = scene.lines.slice(-4).map(l => l.text).join('\n\n');
            for (const o of await Promise.all(others.map(who => runRole(d.models, CHARACTER, { who, name: scene.frame.names[who] ?? who, view: actorView(scene, store, who), talk, message: scene.player }, meta, signal)))) { const n = did(o); if (n) characters.push(n); }
        }

        // 3. The draft. A secret told in the narration is written once more without it.
        if (!d.models.ready('narrate')) return stop('failed', 'No model is set up to write the story. The owner adds one under AI connections.');
        const room = d.models.room('narrate') ?? SMALL;
        let packAvoid:string[] = [];
        let text = '', without = new Set<string>();
        for (let pass = 0; ; pass++) {
            const c = composeNarration(scene, store, reading, room, { characters: pass ? [] : characters, without, notes: pass ? ['Do not tell what only one person knows, nor hint that there is something untold.'] : [] });
            manifest = c.manifest;
            if (!c.ok) return stop('too-long', `This scene needs about ${c.need} tokens and the model holds ${c.have}. Nothing was left out and nothing was sent: use a model that holds more, or shorten the message or the story's standing rules.`);
            packAvoid = c.avoid;
            // A token is persisted and delivered immediately. A later rewrite cannot retract it.
            const protectedDraft = c.secrets.length > 0 || pass > 0;
            const a = await d.models.ask({ purpose: 'narrate', lane: 'core', messages: c.messages, maxOutput: c.maxOutput, storyId: scene.storyId, attemptId: scene.attemptId }, AbortSignal.any([signal, AbortSignal.timeout(NARRATE_MS)]), protectedDraft ? undefined : onText);
            const r = a.receipt;
            steps.push({ role: 'narrate', ok: isComplete(a), why: isComplete(a) ? null : r.error?.message ?? r.finish, dropped: [], receipt: { id: r.id, model: r.model, finish: r.finish, totalMs: r.totalMs, usage: r.usage, costMicros: r.costMicros } });
            if (protectedDraft && (signal.aborted || !isComplete(a)) && secretsTold(a.text, c.secrets, scene.frame).length)
                return stop('withheld', 'The unfinished draft contained private information and was withheld.', '', r.finish);
            if (signal.aborted) return stop('interrupted', 'Stopped. What was written so far is kept as a draft.', a.text, r.finish);
            if (r.error?.kind === 'limit' || r.error?.kind === 'paused') return stop('limit', r.error.message, a.text, r.finish);
            if (!isComplete(a)) return stop(a.text.trim() ? 'incomplete' : 'failed', a.text.trim() ? 'The reply broke off. It is kept as a draft: keep it as it is, or send the message again.' : r.error?.message ?? 'The model gave no reply.', a.text, r.finish);
            if (!a.text.trim()) return stop('failed', 'The model gave an empty reply.', '', r.finish);
            text = a.text.trim();
            const told = secretsTold(text, c.secrets, scene.frame);
            if (!told.length) break;
            if (pass) return stop('withheld', 'The reply told something the player\'s character does not know, twice. It is held back: send the message again.', '', r.finish);
            without = new Set(told.map(t => t.id));
            notes.push('written again: the first draft told something private');
        }

        const written = text;

        // 4. Read, check and edit the same text at once; a changed text is read and checked again.
        const evidence = evidenceOf(scene.sections, store, scene.frame.player, scene.frame.present);
        const reviewRoom = (d.models.room('review') ?? SMALL).contextTokens;
        const review = (reply: string) => (scene.settings.review && d.models.ready('review') ? runRole(d.models, REVIEW, { reply, player: scene.player, evidence, frame: scene.frame, room: reviewRoom }, meta, signal) : null);
        const extract = (reply: string) => (scene.settings.track && !scene.deferTracking && d.models.ready('extract') ? runRole(d.models, EXTRACT, extractInput(d, scene, reply), meta, signal) : null);
        const voice = (scene.state.world['voice'] as { narration?: { avoid?: string[] } | null; voices?: Record<string, { bits?: string[]; phrases?: string[]; ticsOk?: string[] }> } | undefined);
        const tics = scene.settings.edit ? ticsIn(text, scene.lines.filter(l => l.role === 'reply').map(l => l.text), { avoid: [...voice?.narration?.avoid ?? [], ...packAvoid], allowed: Object.values(voice?.voices ?? {}).flatMap(v => [...(v.bits ?? []), ...(v.phrases ?? []), ...(v.ticsOk ?? [])]) }) : [];
        let read: Outcome<Extracted> | null = null, seen: Outcome<Reviewed> | null = null;
        let priorClockEdit: Extracted | undefined;
        for (let cycle = 0; ; cycle++) {
            const [x, v, e] = await Promise.all([extract(text), review(text), cycle === 0 && tics.length && d.models.ready('edit') ? runRole(d.models, EDIT, { reply: text, tics }, meta, signal) : null]);
            const checked: ReturnType<typeof checkClock> | null = x?.ok
                ? checkClock(scene, text, priorClockEdit ? reconcileRead(priorClockEdit, x.value, text) : x.value) : null;
            read = checked && x ? { ...x, value: checked.value } : x;
            seen = v;
            if (x) steps.push(x.step);
            if (v) steps.push(v.step);
            if (e) steps.push(e.step);
            if (signal.aborted) return stop('interrupted', 'Stopped before the reply was saved. It is kept as a draft.', text);
            const protectedSpans = (v?.value.protectedQuotes ?? []).flatMap(q => placesOf(text, q));
            const permitted = (edit: Edit) => !protectedSpans.some(s => s.start < edit.end && edit.start < s.end);
            const times = scene.settings.review && checked ? checked.edits.filter(permitted) : [];
            const facts = [...times, ...(v?.value.edits ?? []).filter(f => permitted(f) && f.cite !== 'now/time' && !times.some(t => t.start < f.end && f.start < t.end))]
                .map(f => ({ ...f, verdict: 'contradicted' as const, at: f.at ?? scene.frame.now,
                    audience: evidence.find(item => item.id === f.cite)?.for ?? 'all', sourceRevision: scene.branchId + '@' + scene.head }));
            const style = (e?.value ?? []).filter(s => !facts.some(f => s.start < f.end && f.start < s.end) && !(v?.value.findings ?? []).some(f => s.before.includes(f.quote)));
            if (!facts.length && !style.length) break;
            if (cycle >= cycles) { notes.push(`${facts.length} contradiction${facts.length === 1 ? '' : 's'} left after ${cycles} corrections`); break; }
            const done = applyEdits(text, [...facts, ...style.filter(permitted)]);
            priorClockEdit = done.applied.length && done.applied.every(edit => edit.cite === 'now/time') ? checked?.value : undefined;
            text = done.text;
            made.push(...done.applied);
        }
        const findings: Finding[] = [...(seen?.value.findings ?? []), ...(seen?.value.edits ?? []).map((e): Finding => ({ kind: 'conflict', why: `The story says otherwise, and two corrections did not settle it. Suggested: "${e.after}"`, quote: e.before, ops: [], cites: [e.cite] })), ...(read?.value.findings ?? [])];
        // What rests on words in dispute waits with them.
        const disputed = findings.filter(f => f.kind === 'conflict').map(f => f.quote);
        const candidates = (read?.value.candidates ?? []).filter(c => {
            const q = disputed.find(x => x.includes(c.quote) || c.quote.includes(x));
            if (q) findings.push({ kind: 'held', why: 'The words this rests on contradict the story. Decide that first.', quote: c.quote, ops: [c.op], cites: [] });
            return !q;
        });
        const tracked = !scene.settings.track || !!read?.ok;
        if (seen && !seen.ok) notes.push(`not checked: ${seen.step.why}`);
        if (!tracked && !scene.deferTracking) findings.push({ kind: 'untracked', why: read ? `The reply was saved, but reading it for changes failed: ${read.step.why}.` : 'No model is set up to read replies for changes.', quote: '', ops: [], cites: [] });
        return { kind: 'reply', text, draft: written, candidates, tracked, retry: !!read && read.retry && !read.ambiguous, findings, trace: trace() };
    }

    async function track(scene: Scene, reply: string, signal: AbortSignal): Promise<Tracking> {
        const o = await runRole(d.models, EXTRACT, extractInput(d, scene, reply), { storyId: scene.storyId, attemptId: scene.attemptId }, signal);
        const trace: Trace = { manifest: null, steps: [o.step], edits: [], notes: [] };
        if (!o.ok) return { kind: 'unread', why: o.step.why ?? 'it failed', retry: o.retry && !o.ambiguous, trace };
        const { value, edits } = checkClock(scene, reply, o.value);
        const findings = [...value.findings];
        if (scene.settings.review) for (const edit of edits) findings.push({ kind: 'conflict', quote: edit.before,
            why: 'The recovered story clock indicates ' + edit.after + '. Check this saved reading.', ops: [], cites: [edit.cite] });
        return { kind: 'read', partial: !!value.partial, candidates: value.candidates, findings, nothing: value.nothing, trace };
    }

    return {
        turn, track,
        due: (scene: Scene, reply: string, ops: readonly Operation[]): Background[] => dueWork(scene, reply, ops).filter(b => d.models.ready(ROLE_OF[b])),
        background: (role: Background, scene: Scene, signal: AbortSignal): Promise<Proposal> => runBackground(d, role, scene, storeOf(d.catalog, scene), signal),
    };
}
/** Which of the fourteen roles does each piece of background work. */
export const ROLE_OF: Readonly<Record<Background, string>> = {
    memory: 'memory', world: 'world', npc: 'npc', relate: 'relate', scene: 'scene', campaign: 'campaign', simulate: 'simulate', summary: 'summary', people: 'npc', persona: 'npc', fans: 'world', posts: 'campaign', autopilot: 'npc',
};
