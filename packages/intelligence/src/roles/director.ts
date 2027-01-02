// The role graph (P08.2, P08.3): one turn, from the newest message to a draft with its evidence. The draft is written
// once from a prompt built for this scene, then read and checked at the same time; what the story contradicts is put
// right by small cited edits, and a changed text is read and checked again, twice at most. What is left goes to a
// person. A reply that broke off, was cut or was withheld is never read for changes. Nothing here writes to the story.
import type { Catalog, Operation } from '@cn2/core';
import { modelView, runtime } from '@cn2/core';
import type { Candidate, Background, Director, Draft, Edit, Finding, Manifest, Proposal, Scene, Step, StopReason, Trace, Tracking } from '@cn2/application';
import { trackerBudget, dialoguePlan, isComplete, stage } from '@cn2/application';
import { buildRecords, type RecordStore } from '../memory/records.ts';
import { dueWork, runBackground } from './background.ts';
import { actorView, composeNarration } from './context.ts';
import { addressEdits, beyondStep, enRoute } from './boundaries.ts';
import { CHOICE, CHARACTER, EDIT, EXTRACT, EXTRACT_CAP, INTENT, REVIEW, applyEdits, type CharacterNote, type Extracted, type Reviewed } from './core.ts';
import { copyWarnings, echoes, periodMismatch } from './prose.ts';
import { identity, notShown, heldFinding, evidenceOf, secretsTold, timeEdits } from './evidence.ts';
import { expandAct, trackerPacks } from './packs.ts';
import { operationGuide } from './guide.ts';
import { mustAsk, needsModel, readMessage, type Known } from './intent.ts';
import { activityTime } from './activities.ts';
import { countdowns, elapsedAction, timeClaim } from './timing.ts';
import { compareIntervals } from './intervals.ts';
import { estimateTokens } from '../gateway/signals.ts';
import { placesOf } from './text.ts';
import { isolatedWord, ticsIn } from './prose.ts';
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

/** Keep every identity and field. Share repeated holder references and column names in large inventories. */
export function inventoryText(view: unknown): string {
    const original = JSON.stringify(view);
    if (!Array.isArray(view) || view.length < 16) return original;
    const groups = new Map<string,unknown[][]>();
    for (const row of view) {
        if (!row || typeof row !== 'object' || !('holder' in row) || typeof row.id !== 'string' || typeof row.name !== 'string') return original;
        const {holder,id,name,qty,...extra} = row;
        const key = JSON.stringify(holder);
        if (key === undefined || typeof qty !== 'number') return original;
        const group = groups.get(key) ?? [];
        group.push(Object.keys(extra).length ? [id,name,qty,extra] : [id,name,qty]);
        groups.set(key,group);
    }
    // Each group is self-describing even when a small context keeps only the tail.
    const compact = [...groups].map(([holder,rows]) => JSON.stringify({holder:JSON.parse(holder), 'items [id,name,qty,attributes?]':rows})).join('\n');
    return compact.length < original.length ? compact : original;
}

// Keep every field. Nearby holdings and objects named in the exchange go last
// so the tracker's tail budget favours accessible items on smaller models.
export function catalogue(view: unknown, scene: Scene, reply:string): string {
    if (!Array.isArray(view) || view.length<48) return inventoryText(view);
    const nearby = new Set([...scene.frame.present,scene.frame.player,scene.frame.place]);
    const talk = reply ? (scene.player+'\n'+reply).toLowerCase() : '';
    const wanted = new Set<string>();
    for(const row of view) {
        if (!row || typeof row.name!=='string' || typeof row.id!=='string') return inventoryText(view);
        if (row.name && talk.includes(row.name.toLowerCase())) wanted.add(row.id);
    }
    for(let i=0;i<6;i++) {
        const n=wanted.size;
        for(const row of view) if(row.holder?.id && (nearby.has(row.holder.id)||wanted.has(row.holder.id))) wanted.add(row.id);
        if(wanted.size===n) break;
    }
    const distant=view.filter(row=>!wanted.has(row.id)), close=view.filter(row=>wanted.has(row.id));
    if (!distant.length || !close.length) return inventoryText(view);
    return inventoryText([...distant,...close]);
}

export function locationIndex(view: unknown) {
    const raw=JSON.stringify(view);
    const v=view as {places?:unknown[]}|null;
    if(!Array.isArray(v?.places)||v.places.length<16) return raw;
    const rows=[];
    for(const p of v.places) {
        if(!p || typeof p!=='object' || !('name' in p) || !('id' in p) || Object.keys(p).some(k=>!['name','id','kind'].includes(k))) return raw;
        rows.push('kind' in p ? [p.id,p.name,p.kind] : [p.id,p.name]);
    }
    const {places,...rest}=v;
    const packed=JSON.stringify({'places [id,name,kind?]':rows,...rest});
    return packed.length<raw.length ? packed : raw;
}

export function requiresClockRead(text:string) {
    // Casual idioms alone cannot give the clock checker a reading or deadline.
    return /:\d\d|minutes?\b/i.test(text.replace(/(?:^|["\u201c])(?:hang on|hold on|just) a minute[!?](?=$|["\u201d])/gim,''));
}
/** Stable module catalogues precede changing scene lines. */
export function stateText(cat: Catalog, scene: Scene, reply = ""): string {
    const here = new Set([...scene.frame.present, scene.frame.player]);
    const lines = scene.sections.filter(s => s.id !== 'slips').flatMap(s => s.lines.filter(l => l.for === 'all' || (Array.isArray(l.for) && l.for.some(id => here.has(id)))).map(l => l.text));
    const visibleDeals=new Set(scene.sections.find(s=>s.id==='deals')?.lines.filter(l=>
        l.for==='all'||Array.isArray(l.for)&&l.for.some(id=>here.has(id))).map(l=>l.id));
    const views = Object.entries(modelView(runtime(cat, scene.state.bundle), scene.state.world)).filter(([m]) => !['knowledge', 'memory'].includes(m)).map(([m, v]) => {
        if(m==='consent' && v && typeof v==='object' && 'deals' in v && Array.isArray(v.deals))
            return [m,JSON.stringify({...v,deals:v.deals.filter(d=>visibleDeals.has('deal:'+d.id))})] as const;
        const scoped = m==='scene' && scene.supersededScene ? {...(v as object),summary:''} : Array.isArray(v) ? v.filter(row => !row || typeof row !== 'object' || !('knownBy' in row) ||
            row.knownBy === 'all' || (Array.isArray(row.knownBy) && row.knownBy.some((id: string) => here.has(id)))) : v;
        return [m, m === 'item' ? catalogue(scoped,scene,reply) : m === 'place' ? locationIndex(scoped) : JSON.stringify(scoped)] as const;
    }).filter(([, v]) => v !== '{}' && v !== 'null');
    // Keep stable catalogue data ahead of the changing scene for provider prefix caches.
    views.sort(([a],[b]) => Number(b === 'item') - Number(a === 'item'));
    const sub = scene.state.world['substance'] as { config?: { supply?: boolean }; defs?: Record<string, { stashes?: Record<string, { id: string; name: string }> }> } | undefined;
    const stashes = sub?.config?.supply ? Object.values(sub.defs ?? {}).flatMap(d => Object.values(d.stashes ?? {}).map(x => `${x.id} (${x.name})`)) : [];
    if (stashes.length) views.push(['kinds of stash', stashes.join('; ')]);
    // The lines stand last: a state too long for the room keeps its end.
    return `${views.map(([m, v]) => `${m}: ${v}`).join('\n')}\n${lines.map(l => `- ${l}`).join('\n')}`;
}
// Scope reuse to this exact attempt and its authorized immutable frame. Small
// contexts use reply-dependent item priority, so always rebuild their catalogue.
export function trackerContext(cat:Catalog,scene:Scene) {
    let stable:string|undefined, packs:string|undefined;
    return (reply:string,room:number)=>{
        const state=room<96000 ? stateText(cat,scene,reply) : (stable??=stateText(cat,scene));
        return state+(packs??=trackerPacks(scene));
    };
}
const extractInput = (d: DirectorDeps, scene: Scene, reply: string, context=trackerContext(d.catalog,scene)) => {
    const room=d.models.room('extract')??SMALL;
    const people=peopleOf(scene);
    return {
    accountOwner: (account: unknown) => {
        const money = scene.state.world['money'] as {accounts?: Record<string,{id:string;name:string;owner:string|null}>} | undefined;
        return Object.values(money?.accounts ?? {}).find(a => [a.id,a.name].some(k => k.toLowerCase() === String(account).trim().toLowerCase()))?.owner ?? null;
    },
    reply, now: scene.frame.now, player: scene.player, state: context(reply,room.contextTokens), expandAct: (payload: Record<string,unknown>) => expandAct(scene,payload), guide: operationGuide(d.catalog, scene.state.bundle), names: people.map(p => p.name).join('; '),
    things: allThings(scene), people, playerName: scene.frame.player ? scene.frame.names[scene.frame.player] ?? null : null, settings: scene.settings, room: room.contextTokens, output: trackerBudget(room,scene.trackerRetry),
    };
};

function clockStep(read:Outcome<Extracted>, beats:readonly Candidate[] | null): Step {
    const held = read.value.findings.flatMap(f=>f.ops).filter(o=>o.kind.startsWith('clock.'));
    const minutes = (op:Operation) => {
        const n = (op.payload as {minutes?:number})?.minutes;
        return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 527040 ? n : 0;
    };
    return { ...read.step, ...(read.value.invalidTiming?{stage:'invalid_timing' as const}:
        read.value.inconclusive?{stage:'inconclusive' as const}:read.value.findings.length?{stage:'evidence' as const}:{}),
        previewAvailable:beats!==null, clock: {
        planned: (beats ?? []).reduce((n,b)=>n+minutes(b.op),0),
        held: held.length, heldMinutes: held.reduce((n,o)=>n+minutes(o),0),
    }};
}

// A disputed display cannot set the clock. It also cannot invalidate a later,
// independently stated duration. Keep the display under review without using
// its uncertain time to rewrite either the reading or a countdown.
function independentDuration(reply: string, moves: readonly Candidate[], held: readonly Finding[]): boolean {
    const move = moves[0];
    if (moves.length !== 1 || !move || move.op.kind !== 'clock.advance' || !held.length) return false;
    const explicit = elapsedAction(reply);
    if (!explicit || (explicit.op.payload as { minutes:number }).minutes !== (move.op.payload as { minutes:number }).minutes) return false;
    const action = placesOf(reply,explicit.quote), cited = placesOf(reply,move.quote);
    if (action.length !== 1 || cited.length !== 1 || cited[0]!.start < action[0]!.start || cited[0]!.end > action[0]!.end) return false;
    return held.every(f => {
        if (f.kind !== 'held' || f.ops.length !== 1 || f.ops[0]!.kind !== 'clock.advance' ||
            !/\b\d{1,2}:\d\d\b/.test(f.quote) || /\b(?:later|wait\w*|pass\w*|elaps\w*|spent|took|lasted|after|for)\b/i.test(f.quote)) return false;
        const spans = placesOf(reply,f.quote);
        return spans.length === 1 && spans[0]!.end <= action[0]!.start;
    });
}

// Preview only clock commands against an immutable world. No scheduling, receipts or allocated IDs.
function clockRead(scene: Scene, read: Outcome<Extracted>, reply: string) {
    if (read.ok && !read.value.partial && read.value.candidates.length<EXTRACT_CAP &&
        !read.value.candidates.some(c=>/^(clock|schedule)\./.test(c.op.kind))) {
        const activity=activityTime(scene,reply,read.value.activities,read.value.elapsed);
        const held=read.value.findings.filter(f=>f.ops.some(o=>o.kind.startsWith('clock.')));
        const f=held[0], op=f?.ops[0];
        // An extractor sometimes puts an estimate in clock.advance instead of activities.
        // Accept only an independently supported completed task with the exact same duration.
        const confirms=activity && held.length===1 && f?.kind==='held' && !f.validationCode &&
            f.ops.length===1 && op?.kind==='clock.advance' &&
            (op.payload as {minutes?:number} | null)?.minutes===(activity.op.payload as {minutes:number}).minutes &&
            (activity.reading ? placesOf(activity.reading,f.quote).length===1 && /\d+:\d\d/.test(f.quote)
                : activity.activity?.length===1 && placesOf(f.quote,activity.quote).length===1 &&
                    placesOf(scene.player+'\n'+reply,f.quote).length===1 && !/\d+:\d\d|\b(minutes?|hours?|seconds?)\b/i.test(f.quote));
        if (activity && (!held.length || confirms)) read={...read,value:{...read.value,nothing:false,
            findings:read.value.findings.filter(x=>x!==f),candidates:[...read.value.candidates,activity]}};
    }
    if (read.ok && !read.value.candidates.length && !read.value.findings.length &&
        (read.value.elapsed || read.value.activities?.length)) {
        read={...read,value:{...read.value,inconclusive:true,partial:true}};
    }
    const { candidates } = read.value;
    let { findings } = read.value;
    const moves = candidates.filter(c => c.op.kind.startsWith('clock.'));
    const pace = dialoguePlan(scene,reply,candidates);
    // A reading can confirm an independently earned minute, never supply one.
    const held = findings.filter(f => f.ops.some(op => op.kind.startsWith('clock.')));
    if (pace?.minutes && held.length === 1 && (!moves.length || independentDuration(reply,moves,held))) {
        const f = held[0]!, op = f.ops[0], spans = placesOf(reply,f.quote);
        const display = /\b(\d{1,2}):(\d\d)(?!:|\d)\s*([ap]\.?m\.?)?/i.exec(f.quote);
        if (f.kind === 'held' && f.ops.length === 1 && op?.kind === 'clock.advance' && display && spans.length === 1 &&
            /\b(clock|phone|watch|display|screen|time)\b/i.test(f.quote) && !/\b(minutes?|hours?|later|wait\w*|pass\w*|after|before|ago|until)\b/i.test(f.quote) &&
            f.quote.match(/\d+:\d+/g)?.length === 1) {
            const elapsed = pace.before(spans[0]!.start);
            const now = new Date(Date.parse(scene.frame.now.slice(0,16)+'Z') + elapsed*60000);
            const h = now.getUTCHours();
            const hour = display[3] ? (h%12 || 12) === Number(display[1]) && /^p/i.test(display[3]) === (h>=12) : h === Number(display[1]);
            if (elapsed && hour && now.getUTCMinutes() === Number(display[2]) && (op.payload as {minutes?:number} | null)?.minutes === elapsed) {
                findings = findings.filter(x => x !== f);
                read = {...read,value:{...read.value,findings}};
            }
        }
    }
    const beats: Candidate[] = [];
    let world = scene.state.world, total = 0;
    const minute = () => (world['clock'] as { minute?: number } | undefined)?.minute;
    const heldClock = findings.filter(f => f.ops.some(op => op.kind.startsWith('clock.')));
    const independent = independentDuration(reply, moves, heldClock);
    let uncertain = heldClock.length > 0 && !independent;
    for (const c of moves) {
        const before = minute();
        const preview = stage({ bundle: scene.state.bundle, world }, [c], () => 'clock-preview');
        if (preview.refused.length) { uncertain = true; continue; }
        world = preview.world;
        const after = minute();
        if (before === undefined || after === undefined) { uncertain = true; continue; }
        const minutes = after - before;
        if (minutes < 0) uncertain = true;
        total += minutes;
        beats.push({ ...c, op: { kind: 'clock.advance', schema: 1, payload: { minutes } } });
    }
    const limit = scene.settings.maxAdvanceMinutes;
    if (total > limit || (uncertain && moves.length)) {
        const why = total > limit ? 'This reply advances ' + total + ' minutes, more than the limit of ' + limit + '.' : 'The clock changes could not be confirmed together. Check their order and duration.';
        const held = total > limit ? candidates : moves;
        const value = { ...read.value, candidates: candidates.filter(c => !held.includes(c)), findings: [...findings, ...held.map(c => heldFinding(c, why))] };
        return { read: { ...read, value }, beats: null };
    }
    return { read, beats: uncertain ? null : beats, independent, speech:uncertain ? undefined : pace?.before };
}

export function director(d: DirectorDeps): Director {
    const cycles = d.correctionCycles ?? 2;
    // The durable track job owns recovery. This bounded, single-use handoff
    // avoids paying twice for a read already in progress when the reply saves.
    type Flight = { story: string; branch: string; head: number; player: string; reply: string;
        result: Promise<Outcome<Extracted>>; expiry: ReturnType<typeof setTimeout> };
    const flights = new Map<string,Flight>();
    async function finishRead(scene: Scene, reply: string, result: Promise<Outcome<Extracted>>, notes: string[]) {
        const key = scene.attemptId;
        if (!key || flights.size >= 64 || flights.has(key)) return result;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const grace = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 250); });
        const inline = await Promise.race([result,grace]).finally(() => clearTimeout(timer));
        if (inline || flights.size >= 64 || flights.has(key)) return result;
        const expiry = setTimeout(() => flights.delete(key), 300_000);
        expiry.unref();
        flights.set(key,{ story:scene.storyId, branch:scene.branchId, head:scene.head, player:scene.player, reply, result, expiry });
        notes.push('Tracking continued after review. The saved reply has a queued read.');
        return null;
    }


    async function turn(scene: Scene, signal: AbortSignal, onText: (piece: string) => void): Promise<Draft> {
        const pinned = d.models.pin?.();
        if (!pinned) return write(d,scene,signal,onText);
        // Switching models during an attempt must not send an existing prompt to a new destination.
        if (pinned.strict) {
            const required = ['narrate', ...(scene.settings.track ? ['extract'] : []), ...(scene.settings.review ? ['review'] : [])];
            const missing = required.filter(purpose => !pinned.ready(purpose));
            if (missing.length) return { kind:'stopped', reason:'failed', text:'', finish:null,
                message:'AI routing is missing a permitted connection for ' + missing.join(', ') + '. Check AI connections before retrying.',
                trace:{ manifest:null, steps:[], edits:[], notes:[] } };
        }
        const draft = await write({...d,models:pinned},scene,signal,onText);
        if (!pinned.current()) return { kind:'stopped', reason:'failed', text:'', finish:null, trace:draft.trace,
            message:'AI routing changed while writing. No reply was saved. Check AI connections before retrying.' };
        return draft;
    }
    async function write(d: DirectorDeps, scene: Scene, signal: AbortSignal, onText: (piece: string) => void): Promise<Draft> {
        const meta: Meta = { storyId: scene.storyId, attemptId: scene.attemptId }, steps: Step[] = [], notes: string[] = [], made: Edit[] = [];
        let manifest: Manifest | null = null;
        const trace = (): Trace => ({ manifest, steps, edits: made, notes });
        const stop = (reason: StopReason, message: string, text = '', finish: Extract<Draft, { kind: 'stopped' }>['finish'] = null): Draft => ({ kind: 'stopped', reason, text, message, finish, trace: trace() });
        const did = <O>(o: Outcome<O>): O => { steps.push(o.step); return o.value; };

        if(scene.supersededScene)notes.push('Earlier scene summary withheld after a later change.');
        if(scene.deferTracking)notes.push('Earlier tracking pending. Recent positions may change.');
        // 1. The newest message, read by rules; by a model where they leave something open.
        const things = thingsOf(scene), people = peopleOf(scene);
        let reading = readMessage(scene.player, things, people);
        if (!scene.resolvedCampaign && needsModel(reading) && d.models.ready('intent')) reading = did(await runRole(d.models, INTENT, { message: scene.player, rules: reading, things, people, before: scene.lines.at(-1)?.text ?? '' }, meta, signal));
        const ask = scene.resolvedCampaign ? null : mustAsk(reading);
        if (ask) return stop('clarify', ask);
        if (signal.aborted) return stop('interrupted', 'Stopped before anything was written.');

        // 2. Whoever is asked something thinks for themselves, from what they alone know.
        const memoryStart=performance.now();
        const store = storeOf(d.catalog, scene);
        scene.measure?.('memory',performance.now()-memoryStart);
        const others = scene.frame.present.filter(id => id !== scene.frame.player);
        const asked = reading.parts.some(p => p.mode === 'asks'), characters: CharacterNote[] = [];
        if (asked && others.length && others.length <= 4 && d.models.ready('character')) {
            const talk = scene.lines.slice(-4).map(l => l.text).join('\n\n');
            for (const o of await Promise.all(others.map(who => runRole(d.models, CHARACTER, { who, name: scene.frame.names[who] ?? who, view: actorView(scene, store, who), talk, message: scene.player }, meta, signal)))) { const n = did(o); if (n) characters.push(n); }
        }

        // 3. Privacy and language share one regeneration. Only the selected draft proceeds to tracking.
        if (!d.models.ready('narrate')) return stop('failed', 'No model is set up to write the story. The owner adds one under AI connections.');
        const room = d.models.room('narrate') ?? SMALL;
        let packAvoid:string[] = [];
        let text = '', without = new Set<string>();
        let original: { text: string; manifest: Manifest } | undefined;
        let hold = false;
        const preview = (piece: string) => {
            // Once a possible switch begins, wait for the final reply instead of streaming two drafts.
            if (scene.settings.review && /\p{Script=Latin}/u.test(scene.player) && /(?=\p{L})\P{Script=Latin}/u.test(piece)) hold = true;
            if (!hold) onText(piece);
        };
        let boundary:string|undefined;
        for (let pass = 0; ; pass++) {
            const instructions = pass ? [boundary ?? (original
                ? 'Write the reply afresh in the surrounding language. Use the Latin alphabet throughout ordinary dialogue and narration. Avoid accidental foreign words and mixed alphabets. Preserve intentional names and quotations.'
                : 'Do not tell what only one person knows, nor hint that there is something untold.')] : [];
            const composeStart=performance.now();
            const c = composeNarration(scene, store, reading, room, { characters: without.size ? [] : characters, without, notes: instructions });
            const askStart=performance.now();
            scene.measure?.('context',askStart-composeStart);
            if (!c.ok && original) { notes.push('Language retry did not fit. Kept the first reply for review.'); break; }
            manifest = c.manifest;
            if (!c.ok) return stop('too-long', `This scene needs about ${c.need} tokens and the model holds ${c.have}. Nothing was left out and nothing was sent: use a model that holds more, or shorten the message or the story's standing rules.`);
            packAvoid = c.avoid;
            const a = await d.models.ask({ purpose: 'narrate', lane: 'core', messages: c.messages, maxOutput: c.maxOutput, ...meta, singleAttempt: !!pass }, AbortSignal.any([signal, AbortSignal.timeout(NARRATE_MS)]), pass || c.secrets.length || characters.length || scene.campaignGuidance || scene.rewriteText ? undefined : preview);
            scene.measure?.('narration',performance.now()-askStart);
            const r = a.receipt;
            const size=(system:boolean)=>c.messages.reduce((n,m)=>n+(!system||m.role==='system'?estimateTokens(m.content)+4:0),0);
            steps.push({ answerPresent:!!a.text,request:{messages:c.messages.length,before:size(false),final:size(false),system:size(true),output:c.maxOutput,attempt:'ordinary'},role: 'narrate', ok: isComplete(a), why: isComplete(a) ? null : r.error?.message ?? r.finish, dropped: [], receipt: { id: r.id, model: r.model, finish: r.finish, totalMs: r.totalMs,
            ...(r.queueMs===undefined?{}:{queueMs:r.queueMs}), attempts: r.attempts, firstTextMs: r.firstTextMs,
            ...(r.error ? { failure: r.error.kind, uncertain: r.error.ambiguous } : {}), ...(r.inputEstimate!==undefined ? {inputEstimate:r.inputEstimate} : {}), ...(r.outputLimit!==undefined ? {outputLimit:r.outputLimit} : {}), usage: r.usage, costMicros: r.costMicros } });
            if (original) {
                if (signal.aborted) return stop('interrupted', 'Stopped during language review.', original.text, r.finish);
                if (r.error?.kind === 'limit' || r.error?.kind === 'paused') return stop('limit', r.error.message, original.text, r.finish);
                if (!isComplete(a) || !a.text.trim() || secretsTold(a.text,c.secrets,scene.frame).length || isolatedWord(a.text, scene)) {
                    manifest = original.manifest;
                    notes.push('Language retry did not produce a usable replacement. Kept the first reply for review.');
                    break;
                }
            }
            if ((signal.aborted || !isComplete(a)) && (pass || secretsTold(a.text,c.secrets,scene.frame).length))
                return stop('withheld', 'The interrupted draft contained private information. Send the message again.', '', r.finish);
            if (signal.aborted) return stop('interrupted', 'Stopped. What was written so far is kept as a draft.', a.text, r.finish);
            if (r.error?.kind === 'limit' || r.error?.kind === 'paused') return stop('limit', r.error.message, a.text, r.finish);
            if (!isComplete(a)) {
                if (!a.text.trim()) return stop('failed', r.error?.message ?? 'The model gave no reply.', a.text, r.finish);
                const why = r.finish === 'length' ? 'The model reached its token limit.' : 'The reply broke off.';
                return stop('incomplete', `${why} The partial reply is kept as a draft. Keep it or send your message again.`, a.text, r.finish);
            }
            if (!a.text.trim()) return stop('failed', 'The model gave an empty reply.', '', r.finish);
            text = a.text.trim();
            const told = secretsTold(text, c.secrets, scene.frame);
            if (!told.length) {
                boundary=beyondStep(scene,text);
                if(boundary){
                    if(pass)return stop('failed',boundary+' No campaign changes were saved.',text,r.finish);
                    notes.push('Regenerating once to respect the confirmed campaign endpoint.');
                    continue;
                }
                if (pass || !scene.settings.review || !isolatedWord(text, scene)) break;
                original = { text, manifest: c.manifest };
                notes.push('Regenerating once for a possible language switch.');
                continue;
            }
            if (pass) return stop('withheld', 'The reply told something the player\'s character does not know, twice. It is held back: send the message again.', '', r.finish);
            without = new Set(told.map(t => t.id));
            notes.push('written again: the first draft told something private');
        }

        const written = text, checkStart=performance.now();

        // 4. Read, check and edit the same text at once; a changed text is read and checked again.
        const evidence = evidenceOf(scene.sections, store, scene.frame.player, scene.frame.present)
            .filter(e=>scene.piercingSight?.get(e.id)!==null);
        const reviewRoom = (d.models.room('review') ?? SMALL).contextTokens;
        const review = (reply: string) => (scene.settings.review && d.models.ready('review') ? runRole(d.models, REVIEW, { reply, player: scene.player, evidence, frame: scene.frame, room: reviewRoom, projected:!!scene.campaignStart }, meta, signal) : null);
        const context=trackerContext(d.catalog,scene);
        const extract = (reply: string) => (scene.settings.track && !scene.deferTracking && d.models.ready('extract') ? runRole(d.models, EXTRACT, extractInput(d, scene, reply, context), meta, signal) : null);
        const voice = (scene.state.world['voice'] as { narration?: { avoid?: string[] } | null; voices?: Record<string, { bits?: string[]; phrases?: string[]; ticsOk?: string[] }> } | undefined);
        const tics = scene.settings.edit ? ticsIn(text, scene.lines.filter(l => l.role === 'reply').map(l => l.text), { avoid: [...voice?.narration?.avoid ?? [], ...packAvoid], allowed: Object.values(voice?.voices ?? {}).flatMap(v => [...(v.bits ?? []), ...(v.phrases ?? []), ...(v.ticsOk ?? [])]) }) : [];
        let read: Outcome<Extracted> | null = null, seen: Outcome<Reviewed> | null = null;
        let priorText=text,changes:Edit[]=[];
        const divergence: Finding[] = [];
        const wording = (v:Outcome<Reviewed>|null, styleEdits:readonly Edit[], times:Edit[]) => {
            if(scene.settings.review) times=[...times,...addressEdits(scene,text)];
            const facts = [...times, ...(v?.value.edits ?? []).filter(f => !timeClaim(f.before) && !timeClaim(f.after) && !times.some(t => t.start < f.end && f.start < t.end))];
            const style = styleEdits.filter(s => !facts.some(f => s.start < f.end && f.start < s.end) && !(v?.value.findings ?? []).some(f => s.before.includes(f.quote)));
            return [...facts,...style].filter(e => e.before !== e.after &&
                !v?.value.protectedSpans?.some(s => s.start < e.end && e.start < s.end));
        };
        // On the first pass only, the original extraction cannot veto a wording edit.
        // If no clock or countdown can be repaired, start the required second read
        // as soon as review and style settle. Consume both reads in draft order.
        const recheck = (reply:string) => Promise.all([extract(reply),review(reply)]).then(
            pair => ({pair}), (error:unknown) => ({error}));
        let pending: ReturnType<typeof recheck> | undefined;
        let trackingPending = false;
        for (let cycle = 0; ; cycle++) {
            let x: Outcome<Extracted> | null, v: Outcome<Reviewed> | null, styleEdits: readonly Edit[] = [];
            let editStep: Step | undefined;
            if (pending) {
                const checked = await pending;
                pending = undefined;
                if ('error' in checked) throw checked.error;
                [x,v] = checked.pair;
            } else {
                const first = extract(text);
                const checked = Promise.all([review(text), cycle === 0 && tics.length && d.models.ready('edit') ? runRole(d.models, EDIT, { reply: text, tics }, meta, signal) : null]).then(([reviewed,edited]) => {
                    if (first && cycle === 0 && cycles > 0 && !signal.aborted && !requiresClockRead(text)) {
                        const edits = wording(reviewed, edited?.value ?? [], []);
                        if (edits.length) pending = recheck(applyEdits(text, edits).text);
                    }
                    return {reviewed,edited};
                });
                // Never hand off a draft needing repair or a read that can
                // affect a displayed clock, countdown or correction comparison.
                const fast = first && scene.allowTrackingHandoff && cycle === 0 && !requiresClockRead(text);
                const joined = fast ? checked.then(({reviewed,edited}) => {
                    if (signal.aborted || pending || wording(reviewed,edited?.value ?? [],[]).length) return first;
                    return finishRead(scene,text,first,notes);
                }) : first;
                // Observe both promises immediately even if extraction throws before review.
                if (fast) void first.catch(() => {});
                const [result,{reviewed,edited}] = await Promise.all([joined,checked]);
                trackingPending = !!first && result === null;
                x = result;
                v = reviewed;
                styleEdits = edited?.value ?? [];
                editStep = edited?.step;
            }
            let preview = x?.ok ? clockRead(scene,x,text) : null;
            const previous: Outcome<Extracted> | null = read;
            read = preview?.read ?? x; seen = v;
            if (x) {
                steps.push(preview ? clockStep(preview.read,preview.beats) : x.step);
                notes.push('Tracking pass ' + (cycle + 1) + ': ' + x.value.candidates.map(c => c.op.kind + '@' + c.beat).join(', ') + ' (' + x.value.findings.length + ' findings)');
            }
            if (v) steps.push(v.step);
            if (editStep) steps.push(editStep);
            if (signal.aborted) return stop('interrupted', 'Stopped before the reply was saved. It is kept as a draft.', text);
            if (previous?.ok && read?.ok) {
                if(read.value.reconstructed && !previous.value.reconstructed && previous.value.candidates.some(c=>c.op.kind==='clock.advance'))
                    divergence.push({kind:'suggestion',why:'The tracker omitted the duration after a wording correction. The completed action was checked independently.',quote:elapsedAction(text)?.quote??'',ops:[],cites:['now/time']});
                const assessment=compareIntervals(priorText,text,changes,previous.value.candidates,read.value.candidates);
                const index=steps.findLastIndex(s=>s.role==='extract');
                if(index>=0) steps[index]={...steps[index]!,comparison:assessment.change};
                let equivalent=assessment.equivalent;
                const recovered=assessment.recover;
                if(recovered){
                    const both=scene.player+'\n'+text;
                    if(read.value.invalidTiming || read.value.partial || read.value.findings.length ||
                        read.value.candidates.length || placesOf(both,recovered.quote).length!==1 ||
                        notShown(recovered.op,recovered.quote,both,things,people,scene.player,null)) equivalent=undefined;
                    else {
                        preview=clockRead(scene,{...read,value:{...read.value,nothing:false,candidates:[recovered]}},text);
                        read=preview.read;
                    }
                }
                if(assessment.uncertain?.length){
                    const why='The corrected wording does not establish a unique elapsed interval.';
                    const remaining=read.value.candidates.filter(c=>!assessment.uncertain!.includes(c));
                    const existing=previous.value.candidates.filter(c=>c.op.kind.startsWith('clock.')&&placesOf(text,c.quote).length);
                    if(!existing.length) divergence.push(...assessment.uncertain.map(c=>heldFinding(c,why)));
                    read={...read,value:{...read.value,candidates:remaining,nothing:false}};
                    preview=null;
                }
                // A corrected countdown may remove a bad proposal on the next read.
                // Keep its review evidence if the cited action itself is unchanged.
                for (const f of previous.value.findings) {
                    if (f.kind !== 'held' || !f.ops.some(o=>o.kind.startsWith('clock.')) || !placesOf(text,f.quote).length) continue;
                    if (!read.value.findings.some(g=>g.quote===f.quote && g.ops.some(o=>o.kind.startsWith('clock.'))) &&
                        !read.value.candidates.some(c=>c.op.kind.startsWith('clock.')) && !divergence.includes(f)) divergence.push(f);
                }
                const after = new Set(read.value.candidates.map(identity));
                // A narrower citation of the same unique action is not a second action.
                // Keep the final extraction and all its evidence and planner checks.
                const before = previous.value.candidates, now = read.value.candidates;
                const agreed = (c: typeof before[number]) => {
                    if (c.op.kind !== 'posture.set' && c.op.kind !== 'item.move') return false;
                    const same = (d: typeof c) => d.op.kind === c.op.kind;
                    const matches = now.filter(same), next = matches[0];
                    return before.filter(same).length === 1 && matches.length === 1 && !!next &&
                        identity({...c,quote:''}) === identity({...next,quote:''}) &&
                        (next.quote.includes(c.quote) || c.quote.includes(next.quote)) &&
                        [text,scene.player].some(s => placesOf(s,c.quote).length === 1 && placesOf(s,next.quote).length === 1);
                };
                const missing = previous.value.candidates.filter(c => c!==equivalent && !after.has(identity(c)) && !agreed(c) && (placesOf(text,c.quote).length || placesOf(scene.player,c.quote).length));
                if (missing.length) {
                    const why = 'Tracking changed after a wording correction despite unchanged evidence. Check the original proposal.';
                    notes.push(why);
                    divergence.push(...missing.map(c => heldFinding(c,why)));
                    const changed = new Set(missing.map(c => c.op.kind.split('.')[0]));
                    read = { ...read, value: { ...read.value, candidates: read.value.candidates.filter(c => !changed.has(c.op.kind.split('.')[0])), nothing: false } };
                    break;
                }
            }
            const disputedTime = v?.value.findings.some(f => f.kind === 'conflict' && preview?.beats?.some(b => b.quote.includes(f.quote) || f.quote.includes(b.quote)));
            const source = { revision: scene.branchId + '/' + scene.head, audience: scene.frame.player ?? 'story' };
            const times: Edit[] = [];
            if (scene.settings.review && preview && !preview.independent && !disputedTime) {
                if (preview.beats) times.push(...timeEdits(text,scene.frame.now,preview.beats.filter(b=>!b.activity),source,preview.speech));
                // A refused advance contributes zero. A reschedule cannot use the old deadline.
                if (!preview.read.value.candidates.some(c=>c.op.kind.startsWith('schedule.')))
                    times.push(...countdowns(scene,text,preview.beats?.filter(b=>!b.activity) ?? [],preview.speech));
            }
            const edits = wording(v, styleEdits, times);
            if (!edits.length) break;
            if (cycle >= cycles) { notes.push(`${edits.length} contradiction${edits.length === 1 ? '' : 's'} left after ${cycles} corrections`); break; }
            const done = applyEdits(text, edits);
            priorText=text;changes=done.applied;
            text = done.text;
            made.push(...done.applied);
        }
        const findings: Finding[] = [...divergence, ...(seen?.value.findings ?? []), ...(seen?.value.edits ?? []).map((e): Finding => ({ kind: 'conflict', why: `The story says otherwise, and two corrections did not settle it. Suggested: "${e.after}"`, quote: e.before, ops: [], cites: [e.cite] })), ...(read?.value.findings ?? [])];
        if(scene.campaignStart && (beyondStep(scene,text) || (enRoute(scene) && findings.some(f=>f.kind==='conflict' && f.cites.includes('now/way')))))
            return stop('failed','The reply went beyond the confirmed campaign step. No campaign changes were saved.',text);
        // Check speech and narration together. Never rewrite a suspected language switch.
        const stray = scene.settings.review && isolatedWord(text, scene);
        if (stray) findings.push({ kind: 'suggestion', quote: stray, why: 'Possible language switch. Check whether this word belongs in the surrounding sentence.', ops: [], cites: [] });
        if(scene.settings.review){
            const protectedText=[scene.player, ...Object.values(scene.frame.names),
                ...Object.values(voice?.voices??{}).flatMap(v=>[...v.phrases??[],...v.ticsOk??[]])];
            const local=(quote:string,why:string):Finding=>({kind:'suggestion',quote,why,ops:[],cites:[]});
            const checks=[
                ...echoes(text).map(q=>local(q,'Possible accidental repetition or broken compound.')),
                ...(seen?.value.wording??[]),
                ...copyWarnings(text).map(q=>local(q,'Possible spacing or agreement error.')),
            ];
            let count=0;
            for(const f of checks){
                if(!text.includes(f.quote)||protectedText.some(t=>t.includes(f.quote)))continue;
                if(findings.some(x=>x.quote && (x.quote.includes(f.quote)||f.quote.includes(x.quote))))continue;
                findings.push(f);
                if(++count===3)break;
            }
        }
        const period = scene.settings.review && !scene.deferTracking && !read?.value.candidates.some(c=>c.op.kind.startsWith('clock.')) && periodMismatch(text,scene.frame.now);
        if (period) findings.push({kind:'suggestion',quote:period,why:'Time of day may conflict with the current clock.',ops:[],cites:[]});
        // What rests on words in dispute waits with them.
        const disputed = findings.filter(f => f.kind === 'conflict').map(f => f.quote);
        const candidates = (read?.value.candidates ?? []).filter(c => {
            const q = disputed.find(x => x.includes(c.quote) || c.quote.includes(x));
            if (q) findings.push({ kind: 'held', why: 'The words this rests on contradict the story. Decide that first.', quote: c.quote, ops: [c.op], cites: [] });
            return !q;
        });
        scene.measure?.('checks',performance.now()-checkStart);
        const tracked = !scene.settings.track || (!!read?.ok && !read.value.inconclusive && !read.value.invalidTiming);
        if(read?.ok && !tracked) read={...read,step:{...read.step,why:'No conclusive changes or valid no-change declaration. Check the saved reply.'}};
        if (seen && !seen.ok) notes.push(`not checked: ${seen.step.why}`);
        if (!tracked && !scene.deferTracking && !trackingPending) findings.push({ kind: 'untracked', why: read ? `The reply was saved, but reading it for changes failed: ${read.step.why}.` : 'No model is set up to read replies for changes.', quote: '', ops: [], cites: [] });
        // The final prose survives a missing extraction. Never reuse a failed model's proposals.
        const skip = !tracked && scene.state.bundle.some(m => m.id === 'clock' && m.version === '2.0.0') ? elapsedAction(text) : null;
        const both = scene.player + '\n' + text;
        const estimate = !tracked && !skip && !disputed.length && !findings.some(f=>f.ops.some(o=>o.kind.startsWith('clock.'))) ? activityTime(scene,text) : undefined;
        const independentTime = skip && (skip.op.payload as {minutes:number}).minutes <= scene.settings.maxAdvanceMinutes &&
            placesOf(both,skip.quote).length === 1 && !notShown(skip.op,skip.quote,both,things,people,scene.player,null) &&
            !disputed.some(q => skip.quote.includes(q) || q.includes(skip.quote)) &&
            !findings.some(f => f.ops.some(o => o.kind.startsWith('clock.'))) ? skip : estimate;
        return { kind: 'reply', text, draft: written, candidates, ...(independentTime ? { independentTime } : {}), tracked, ...(trackingPending ? {trackingPending:true} : {}), retry: !!read && read.retry && !read.ambiguous, findings, trace: trace() };
    }

    async function track(scene: Scene, reply: string, signal: AbortSignal): Promise<Tracking> {
        const key = scene.attemptId;
        const flight = key && scene.requireTrackingHandoff ? flights.get(key) : undefined;
        const reuse = flight && flight.story === scene.storyId && flight.branch === scene.branchId &&
            flight.head === scene.head && flight.player === scene.player && flight.reply === reply;
        if (key && flight) { clearTimeout(flight.expiry); flights.delete(key); }
        if (scene.requireTrackingHandoff && !reuse) {
            const why = 'The original tracker request is no longer available. Check the reply before requesting another read.';
            return { kind:'unread', why, retry:false, trace:{ manifest:null, steps:[], edits:[], notes:[why] } };
        }
        const result = reuse ? await flight.result : await runRole(d.models.pin?.() ?? d.models, EXTRACT, extractInput(d, scene, reply), { storyId: scene.storyId, attemptId: scene.attemptId, retryFormat: !!scene.retryFormat, trackerRetry: !!scene.trackerRetry }, signal);
        const {read:o, beats, independent, speech} = clockRead(scene,result,reply);
        const trace: Trace = { manifest: null, steps: [o.ok ? clockStep(o,beats) : o.step], edits: [], notes: reuse ? ['Used the original in-flight tracker request.'] : [] };
        if (!o.ok) return { kind: 'unread', why: o.step.why ?? 'it failed', retry: o.retry && !o.ambiguous, trace };
        if(o.value.inconclusive || o.value.invalidTiming) return {kind:'unread',why:'The answer did not establish what changed. Check the saved reply.',retry:false,trace};
        const stale: Finding[] = (beats && !independent ? timeEdits(reply,scene.frame.now,beats.filter(b=>!b.activity),undefined,speech) : []).map(e => ({
            kind: 'conflict', quote: e.before, why: 'After delayed tracking, the clock at this point reads ' + e.after + '. Check the original reply.', ops: [], cites: [e.cite],
        }));
        if (!independent && !o.value.candidates.some(c=>c.op.kind.startsWith('schedule.')))
            for (const e of countdowns(scene,reply,beats?.filter(b=>!b.activity) ?? [],speech)) stale.push({kind:'conflict',quote:e.before,why:'The schedule now gives ' + e.after + ' at this point. Check the original countdown.',ops:[],cites:[e.cite,'now/time']});
        return { kind: 'read', partial: !!o.value.partial, candidates: o.value.candidates, findings: [...o.value.findings,...stale], nothing: o.value.nothing && !stale.length, trace };
    }

    return {
        async campaignIntent(scene,labels,signal) {
            const models = d.models.pin?.() ?? d.models;
            if (!models.ready('intent')) return null;
            const {player,present,names,now}=scene.frame;
            const visible=scene.sections.filter(s=>['now','due','schedule','deals','objects'].includes(s.id))
                .flatMap(s=>s.lines.filter(l=>l.for==='all'||(player && Array.isArray(l.for) && l.for.includes(player))).map(l=>l.text));
            const carried=scene.sections.find(s=>s.id==='present')?.lines.find(l=>l.id==='present:'+player && l.for==='all')?.text;
            const continuity=scene.state.world['continuity'] as {plans?:readonly {who:string;title:string;at:string;review:boolean}[]} | undefined;
            const plans=continuity?.plans?.filter(x=>x.who===player).map(({title,at,review})=>({title,at,review}));
            const context={now,people:present.map(id=>names[id]),visible,carried,plans,
                recent:scene.lines.slice(-8).map(l=>({role:l.role,text:l.text.slice(-1200)}))};
            const input={message:scene.player,labels,context};
            const meta={storyId:scene.storyId,attemptId:scene.attemptId};
            let result=await runRole(models,CHOICE,input,meta,signal);
            // Retry only a completed, unusable response, never uncertain transport or a valid no-match.
            if(!result.ok && result.retry && !result.ambiguous && !result.waits && !signal.aborted &&
                result.step.receipt?.finish==='stop') {
                const retry={...CHOICE,prompt:()=>CHOICE.prompt(input).map(m=>m.role==='system' ?
                    {...m,content:m.content+'\nPrevious format unusable. Return one object with action, quote, certainty, mode and more. Copy the quote from the current message exactly. If there is no matching action use null and certainty none.'}:m)};
                result=await runRole(models,retry,input,meta,signal);
            }
            if (result.waits) return 'limit';
            return result.ok ? result.value : 'clarify';
        },
        turn, track,
        due: (scene: Scene, reply: string, ops: readonly Operation[]): Background[] => dueWork(scene, reply, ops).filter(b => d.models.ready(ROLE_OF[b])),
        background: (role: Background, scene: Scene, signal: AbortSignal): Promise<Proposal> => runBackground({...d,models:d.models.pin?.() ?? d.models}, role, scene, storeOf(d.catalog, scene), signal),
    };
}
/** Which of the fourteen roles does each piece of background work. */
export const ROLE_OF: Readonly<Record<Background, string>> = {
    memory: 'memory', world: 'world', npc: 'npc', relate: 'relate', scene: 'scene', campaign: 'campaign', simulate: 'simulate', summary: 'summary', people: 'npc', persona: 'npc', fans: 'world', posts: 'campaign', autopilot: 'npc',
};
