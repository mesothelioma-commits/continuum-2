// Proposals become changes here and nowhere else (P08.3). Each one read from a reply is planned in order on a copy of
// the state, with a model's permissions; one the story refuses is held for a person with the story's own reason, and
// whatever depended on it is refused in its turn. Then the engine's own passes run, as after every turn. The copy is
// thrown away: only the events go into the commit, with the text they came from.
import { explicitRemoval, installedReference, measuredInterval, wardrobeGap } from './continuity.ts';
import { effective, plan, runtime, type ModuleEvent, type Operation, type Role, type State, type World } from '@cn2/core';
import { CATALOG, autopilotPlan, autopilotScene, billsDue, crewNote, leastPlan, sceneFrame } from '@cn2/modules';
import type { Candidate, Finding, Scene } from './director.ts';

export type Staged = Readonly<{ ops: Operation[]; events: ModuleEvent[]; world: World }>;
type NewId = () => string;

/** Operations on a copy, all or none: what they change, or why not. */
export function tryOps(bundle: State['bundle'], world: World, ops: readonly Operation[], role: Role, newId: NewId): Staged | { why: string; code: string } {
    const r = plan(CATALOG, bundle, world, { ops: [...ops], role, actorId: null, newId });
    return r.ok ? { ops: [...r.ops], events: [...r.events], world: r.world } : { code: r.errors[0]?.code ?? 'invalid', why: r.errors.map(e => e.message).join('; ') };
}

export function stage(state: Pick<State, 'bundle' | 'world'>, candidates: readonly Candidate[], newId: NewId, pair?: ReturnType<typeof jointMove>): Staged & { refused: Finding[] } {
    const ops: Operation[] = [], events: ModuleEvent[] = [], refused: Finding[] = [];
    let world = state.world;
    for (const c of candidates) {
        const batch = pair?.move === c ? pair.ops : [installedReference(world,c.op)];
        const r = tryOps(state.bundle, world, batch, 'model', newId);
        if ('why' in r) {
            // An unknown seat need not invalidate a separately stated pose. Revalidate every
            // other field, including the actor, and clear any previous seat. Never bypass capacity.
            if (c.op.kind === 'posture.set' && r.code === 'not_found') {
                const p = c.op.payload as Record<string, unknown>;
                if (p['seat'] && p['pose']) {
                    const pose = tryOps(state.bundle, world, [{ ...c.op, payload: { ...p, seat: '' } }], 'model', newId);
                    if (!('why' in pose)) {
                        ops.push(...pose.ops); events.push(...pose.events); world = pose.world;
                        refused.push({ kind: 'held', validationCode: r.code, why: `The pose is recorded. Check the seat. ${r.why}`,
                            quote: c.quote, ops: [{ ...c.op, payload: { who: p['who'], seat: p['seat'] } }], cites: [] });
                        continue;
                    }
                }
            }
            refused.push({ kind: 'held', validationCode: r.code, why: `The story refused this: ${r.why}`, quote: c.quote, ops: batch, cites: [] });
            continue;
        }
        ops.push(...r.ops); events.push(...r.events); world = r.world;
    }
    return { ops, events, world, refused };
}

/** What a page cannot do without while time is skipped (`leastPlan`), each by itself, so one that is refused stops no other. */
export function keepPages(bundle: State['bundle'], from: World, newId: NewId): Staged {
    const ops: Operation[] = [], events: ModuleEvent[] = [];
    let world = from;
    if (!runtime(CATALOG, bundle).active.has('media')) return { ops, events, world };
    // Twice: what was accepted long enough ago is sent in the same step.
    for (let pass = 0; pass < 2; pass++) for (const x of leastPlan(autopilotScene(world, sceneFrame(CATALOG, bundle, world)))) {
        const r = tryOps(bundle, world, x.ops, 'system', newId);
        if (!('why' in r)) { ops.push(...r.ops); events.push(...r.events); world = r.world; }
    }
    return { ops, events, world };
}

/**
 * What the engine does after every turn: the campaign's rules, what is now seen and known, cameras, chance meetings,
 * and the fan page's autopilot. `before`: the state the reply was written from, for what the reply was told.
 */
export function afterTurn(bundle: State['bundle'], from: World, newId: NewId, before: World = from): Staged {
    const ops: Operation[] = [], events: ModuleEvent[] = [], active = runtime(CATALOG, bundle).active;
    let world = from;
    const run = (kind: string, payload: unknown) => runAll([{ kind, schema: 1, payload }]);
    const runAll = (list: readonly Operation[]): ModuleEvent[] | string => {
        const r = tryOps(bundle, world, list, 'system', newId);
        if ('why' in r) return r.why;
        // A pass that found nothing to do is not worth a line in the history.
        if (r.events.length) { ops.push(...r.ops); events.push(...r.events); world = r.world; }
        return r.events;
    };
    if (active.has('rules')) {
        const rules = () => (world['rules'] as { rules: Array<{ id: string; enabled?: boolean }> }).rules.filter(r => r.enabled !== false);
        const failed = new Set<string>();
        for (let pass = 0, fired = true; fired && pass < 4; pass++) {
            fired = false;
            for (const r of rules()) {
                if (failed.has(r.id)) continue;
                const out = run('rules.run', { rule: r.id });
                if (typeof out === 'string') { failed.add(r.id); run('rules.failed', { rule: r.id, errors: [out.slice(0, 300)] }); }
                else if (out.some(e => e.type === 'rules.checked' && (e.data as { fired: unknown[] }).fired.length)) fired = true;
            }
        }
    }
    for (const [module, kind] of [['senses', 'senses.look'], ['media', 'media.cameras'], ['encounter', 'encounter.pass']] as const) if (active.has(module)) run(kind, {});
    if (active.has('media')) {
        const at = (w: World) => autopilotScene(w, sceneFrame(CATALOG, bundle, w)), then = sceneFrame(CATALOG, bundle, before), set = (payload: object) => run('media.autopilot', payload);
        // The reply was told today's news of the page: once a day.
        if (crewNote(before['media'], then.now, then.names, then.present)) set({ mentioned: true });
        const { go, add, drop } = autopilotPlan(at(world));
        if (drop.length) set({ drop });
        // Each item by itself, so one that no longer fits does not stop the rest; it is off the list either way.
        for (const x of go) { const ok = typeof runAll(x.ops) !== 'string'; set({ drop: x.id, ...(ok ? { log: x.did ?? x.text, ...(x.tally ? { tally: x.tally } : {}) } : {}) }); }
        if (add.length) set({ queue: add });
        for (const b of billsDue(at(world))) if (typeof runAll(b.ops) !== 'string') set({ log: b.did, tally: b.tally });
    }
    return { ops, events, world };
}

// Count only closed quotations. Apostrophes and hyphens within a word do not split it.
function spoken(text: string): number {
    let count = 0;
    for (const m of text.replace(/[\u201c\u201d\u00ab\u00bb]/g,'"').matchAll(/"([^"\n]+)"/g))
        count += m[1]!.match(/[\p{L}\p{N}]+(?:['\u2019-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
    return count;
}

export function priorSpeech(scene: Scene): number {
    const { undone, corrected } = effective(scene.events);
    for (let i = scene.events.length - 1; i >= 0; i--) {
        const { seq, body } = scene.events[i]!;
        if (undone.has(seq) || (body.type !== 'turn.committed' && body.type !== 'module')) continue;
        const fix = corrected.get(seq);
        if ((fix?.events ?? body.events)?.some(e => e.type === 'clock.set' || e.type === 'clock.began')) return 0;
        const carry = fix?.speechCarry ?? (body.type === 'turn.committed' ? body.speechCarry : undefined);
        if (carry !== undefined && Number.isInteger(carry) && carry >= 0 && carry < 150) return carry;
    }
    return 0;
}

/** A separate "minutes later" transition starts after the preceding dialogue.
 * A timed activity may already include the conversation, so never add both there. */
export function dialoguePlan(scene: Scene, reply: string, candidates: readonly Candidate[]) {
    const clock = scene.state.world['clock'] as {paused?:boolean} | undefined;
    if (!scene.settings.track || !clock || clock.paused || !scene.state.bundle.some(m => m.id === 'clock' && m.version === '2.0.0')) return;
    const moves = candidates.filter(c => c.op.kind.startsWith('clock.'));
    let explicit = 0;
    const activity = moves.length === 1 ? moves[0]!.activity : undefined;
    if (activity?.length) {
        // The exchange shares elapsed time with the activity. Only speech beyond
        // that interval adds time. Keep any unused fraction from earlier turns.
        const prior = priorSpeech(scene), player = spoken(scene.player);
        const duration = activity[activity.length-1]!.minutes;
        const extra = prior + Math.max(0,player + spoken(reply) - duration*150);
        const minutes = Math.floor(extra/150);
        if (duration+minutes > scene.settings.maxAdvanceMinutes) return;
        return {minutes,carry:extra%150,before:(at:number)=>{
            const elapsed=activity.filter(step=>step.end<=at).at(-1)?.minutes ?? 0;
            return Math.max(elapsed,Math.floor((prior+player+spoken(reply.slice(0,at)))/150));
        }};
    }
    const prior = priorSpeech(scene), player = spoken(scene.player), base = prior + player;
    if (moves.length) {
        // Standalone transitions are sequential. Dialogue continues on the other side
        // of the transition. Waiting while speaking may overlap, so leave other
        // durations to the explicit action unless speech alone exceeds the interval.
        let sequential = true;
        for (const move of moves) {
            if (move.op.kind !== 'clock.advance') return;
            const amount = Number((move.op.payload as {minutes?:number} | null)?.minutes);
            if (!Number.isSafeInteger(amount) || amount<1) return;
            explicit += amount;
            const at = reply.indexOf(move.quote);
            if (at<0 || reply.lastIndexOf(move.quote)!==at ||
                !/^[*_\s]*(?:\d+|[a-z-]+(?: [a-z]+)?) minutes? later\b/i.test(move.quote)) sequential=false;
        }
        if (!sequential) {
            const extra = prior+Math.max(0,player+spoken(reply)-150*explicit);
            if (extra===prior) return;
            const minutes = Math.floor(extra/150);
            if (minutes+explicit>scene.settings.maxAdvanceMinutes) return;
            return {minutes,carry:extra%150,before:(at:number)=>Math.floor((prior+
                Math.max(0,player+spoken(reply.slice(0,at))-150*explicit))/150)};
        }
    }
    const dialogue = spoken(reply);
    if (!player && !dialogue) return;
    const total = base + dialogue, minutes = Math.floor(total / 150);
    if (minutes + explicit > scene.settings.maxAdvanceMinutes) return;
    return { minutes, carry:total % 150, before:(at:number) => Math.floor((base + spoken(reply.slice(0,at))) / 150) };
}

// A tracker can return just one half of an explicit two-person move. Resolve the
// destination from the player's complete action, never from a pronoun in generated text.
function jointMove(scene: Scene, candidates: readonly Candidate[], findings: readonly Finding[]) {
    const { player, present, names, place } = scene.frame;
    if (!player || !place || present.length !== 2 || !present.includes(player)) return;
    const other = present.find(id => id !== player)!;
    const moves = candidates.filter(c => c.op.kind.startsWith('place.') || c.op.kind === 'scene.set');
    if (moves.length !== 1 || moves[0]!.op.kind !== 'place.move' ||
        findings.some(f => f.ops.some(o => /^(place|scene)\./.test(o.kind)))) return;
    const move = moves[0]!, action = scene.player.trim().replace(/^\*+|[.*!]+$/g, '').trim();
    if (!scene.player.includes(move.quote) || !move.quote.trim()) return;
    const p = move.op.payload as {actor?:string; to?:string} | null;
    const places = (scene.state.world['place'] as {places:Record<string,{id:string;name:string}>}).places;
    const targets = Object.values(places).filter(x => x.id === p?.to || x.name === p?.to);
    const dest = targets[0];
    if (!dest || targets.length !== 1 || ![player,other].some(id => id === p?.actor || names[id] === p?.actor)) return;
    const pair = /^(?:(we(?: both)?|.+? and i|i and .+?) (?:walk|go|move|step|head)(?: together)?|i carry (.+?)) (?:into|to) (?:the )?(.+?)(?: together)?$/i.exec(action);
    if (!pair || pair[3]!.toLowerCase() !== dest.name.toLowerCase()) return;
    const name = names[other]?.toLowerCase();
    if (!name || (pair[2] ? pair[2].toLowerCase() !== name :
        !['we','we both',name+' and i','i and '+name].includes(pair[1]!.toLowerCase()))) return;
    const actor = p?.actor === player || p?.actor === names[player] ? other : player;
    return { move, ops: [move.op, {...move.op,payload:{actor,to:dest.id}}] };
}

/** Apply dialogue once, before due work. */
export function stageTurn(scene: Scene, reply: string, candidates: readonly Candidate[], findings: readonly Finding[], newId: NewId): Staged & { refused: Finding[]; speechCarry?: number } {
    candidates=[...candidates,...explicitRemoval(scene,reply,candidates,findings)];
    const measured=measuredInterval(scene,reply,candidates,findings);
    if(measured)candidates=[...candidates,measured];
    const pair = jointMove(scene,candidates,findings);
    const staged = stage(scene.state, candidates, newId, pair);
    if(!scene.deferTracking)staged.refused.push(...wardrobeGap(scene,staged.world));
    if ([...findings,...staged.refused].some(f => f.ops.some(o => o.kind.startsWith('clock.'))) ||
        (staged.events.some(e => e.type.startsWith('clock.')) && !candidates.some(c => c.op.kind === 'clock.advance'))) return staged;
    const pace = dialoguePlan(scene,reply,candidates);
    if (!pace) return staged;
    const {minutes,carry} = pace;
    if (!minutes) return { ...staged, speechCarry:carry };
    const tick = tryOps(scene.state.bundle, staged.world, [{ kind:'clock.advance', schema:1, payload:{ minutes } }], 'model', newId);
    if ('why' in tick) return staged;
    return { ops:[...staged.ops,...tick.ops], events:[...staged.events,...tick.events], world:tick.world, refused:staged.refused, speechCarry:carry };
}
