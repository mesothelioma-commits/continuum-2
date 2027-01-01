// Background work after a turn (P08.4, docs/STATE-MANAGEMENT.md "Background result"). Each piece names the reply, and
// the exact revisions, it follows from. It is given the story as it stands when it runs, and its proposals are planned
// again on the story as it stands when it is done: a result that no longer fits is dropped, one whose reply was undone,
// edited or taken out expires, and none is written while a reply is being written. What it may do by itself is fixed
// here per kind of work; anything else goes to a person.
import {repeatedMemory} from './continuity.ts';
import { heldElsewhere } from './world-log.ts';
import { canonical, effective, plan, type ModuleEvent, type Operation, type Role } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import type { Publish } from './change.ts';
import type { Background, Director, Finding } from './director.ts';
import type { Derivation } from './ports.ts';
import { sceneAt, type NoteBody } from './scene.ts';
import { skipHandler } from './skip.ts';
import { stateAt } from './state.ts';
import { commitWork, firstUnread, later, readTurns, refresh, trackHandler, whenIdle } from './tracking.ts';
import { reviewsOf, type WorkPayload } from './turns.ts';
import type { Handler } from './worker.ts';

function proposalKey(o: Operation): string {
    if (o.kind === 'money.pay') {
        const p = o.payload as { account?: unknown; cents?: unknown } | null;
        return canonical([o.kind, p?.account, p?.cents]);
    }
    return canonical(o);
}

// Balances, timestamps and memo wording can differ when replaying a payment.
// Compare its actual account movements within this reply only.
function effectKey(ev: ModuleEvent): string {
    if (ev.type === 'money.paid') {
        const { ledger } = ev.data as { ledger?: { account: string; cents: number }[] };
        if (ledger?.length) return canonical([ev.type, ledger.map(row => [row.account, row.cents])]);
    }
    return canonical(ev);
}

/** What each kind of work may change by itself, and as whom it is planned. */
export const MAY: Readonly<Record<Background, Readonly<{ as: Role; kinds: readonly string[] }>>> = {
    memory: { as: 'model', kinds: ['memory.add'] },
    relate: { as: 'model', kinds: ['relation.add', 'trait.evidence'] },
    world: { as: 'model', kinds: ['city.event', 'city.news'] },
    npc: { as: 'system', kinds: ['goal.offscreen', 'goal.ask'] },
    people: { as: 'system', kinds: ['profile.npc', 'profile.npcTried'] },
    persona: { as: 'system', kinds: ['profile.persona', 'profile.personaTried'] },
    autopilot: { as: 'system', kinds: ['media.commentUpdate', 'media.reply', 'media.autopilot'] },
    scene: { as: 'model', kinds: [] }, campaign: { as: 'model', kinds: [] }, simulate: { as: 'model', kinds: [] },
    summary: { as: 'model', kinds: [] }, fans: { as: 'model', kinds: [] }, posts: { as: 'model', kinds: [] },
};
/** Tries when trying again is safe, and how long work waits when the owner's limit or pause holds it. */
const WORK_TRIES = 3, HELD_SECONDS = 900;

export function workHandler(director: Director, publish: Publish): Handler {
    return async (p, job, _beat, signal) => {
        const x = job.payload as WorkPayload, branchId = job.branchId ?? '', storyId = p.history.branch(branchId)?.storyId;
        if (!storyId) return { reason: 'no branch' };
        const look = () => { const events = p.history.events(branchId), state = stateAt(p, branchId), turns = readTurns(events, state); return { events, state, turns, turn: turns.find(t => t.body.attemptId === x.attemptId && t.now === x.revision) }; };
        const at = look(), source = at.turn;
        if (!source) return { reason: 'expired: its reply was undone, changed or taken out' };
        const first = firstUnread(p, storyId, branchId, at.turns, source.seq);
        if (first) return { defer: { until: later(p, 10), reason: `waits for the turn at ${first.seq} to be read` } };
        const whole = sceneAt(p, { storyId, branchId, seq: at.state.seq, player: p.history.revision(source.player)?.text ?? '', attemptId: x.attemptId });
        if (!whole.settings.background) return { reason: 'expired: background work is turned off' };
        // The story as it is now, and the talk up to the reply this follows.
        const disputed = () => p.direction.reviews(storyId,'open').filter(r=>r.branchId===branchId &&
            r.occurrence===source.body.reply.occurrence && r.revision===x.revision && r.finding.kind!=='suggestion')
            .map(r=>r.finding.quote);
        const disputedEvidence=x.work==='memory' ? disputed() : [];
        const out = await director.background(x.work, { ...whole, disputedEvidence, retryFormat: job.attempts > 1, backgroundAttempt:job.attempts, lines: whole.lines.filter(l => l.seq <= source.seq) }, signal);
        signal.throwIfAborted();
        const now = p.clock.now().toISOString(), notes = [...out.trace.notes], account = () => ({ key: job.workKey, storyId, createdAt: now, trace: { ...out.trace, notes, decision:{branch:branchId,occurrence:source.body.reply.occurrence,revision:x.revision,mode:"background" as const,result:"background" as const,parent:source.body.attemptId} } });
        if (job.attempts>1) {
            const previous=p.direction.trace(storyId,job.workKey);
            if(previous?.trace.steps.some(s=>s.receipt?.attempts)) p.direction.record([],{...previous,key:job.workKey+'/attempt/'+(job.attempts-1)});
        }
        if (out.kind === 'nothing') {
            p.direction.record([], account());
            if (out.waits) return { defer: { until: later(p, HELD_SECONDS), reason: out.why } };
            if (out.retry && !out.ambiguous && job.attempts < WORK_TRIES) return { defer: { until: later(p, 30 * job.attempts), reason: out.why, counts: true } };
            return out.retry || out.ambiguous ? { failed: out.why } : { reason: out.why };
        }

        await whenIdle(p, storyId, signal);
        const then = look(), turn = then.turn;
        if (!turn) { p.direction.record([], account()); return { reason: 'expired: its reply was undone, changed or taken out while it ran' }; }
        if(x.work==='memory' && JSON.stringify(disputedEvidence)!==JSON.stringify(disputed())){
            p.direction.record([],account());
            return {defer:{until:later(p,10),reason:'source findings changed during memory extraction'}};
        }
        const may = MAY[x.work], ops: Operation[] = [], events: ModuleEvent[] = [];
        let findings: Finding[] = [...out.review];
        let world = then.state.world;
        for (const o of out.ops) {
            if (!may.kinds.includes(o.kind)) { findings.push({ kind: 'held', why: 'Background work may not do this by itself.', quote: '', ops: [o], cites: [] }); continue; }
            if(repeatedMemory(world,o)){notes.push('Existing memory retained.');continue;}
            const r = plan(CATALOG, then.state.bundle, world, { ops: [o], role: may.as, actorId: null, newId: () => p.ids.next() });
            if (!r.ok) { notes.push(`dropped ${o.kind}: ${r.errors.map(e => e.message).join('; ')}`); continue; }
            ops.push(...r.ops); events.push(...r.events); world = r.world;
        }
        // A simulation suggestion is a missing effect of this reply, never a second
        // extraction pass with owner privileges. Check after the last await.
        if (x.work === 'simulate' && findings.length) {
            const history = then.events, { corrected, undone } = effective(history);
            const seen = new Set<string>(), effects = new Set<string>();
            let timed = false;
            for (const e of history) {
                if (e.seq < turn.seq || undone.has(e.seq) || (e.body.type !== 'turn.committed' && e.body.type !== 'module')) continue;
                for (const o of corrected.get(e.seq)?.operations ?? e.body.ops ?? []) seen.add(proposalKey(o));
                for (const ev of corrected.get(e.seq)?.events ?? e.body.events ?? []) {
                    effects.add(effectKey(ev));
                    if (ev.type === 'clock.advanced' || ev.type === 'clock.set') timed = true;
                }
            }
            for (const r of p.direction.reviews(storyId, null)) {
                if (r.branchId === branchId && r.occurrence === turn.body.reply.occurrence && r.revision === x.revision)
                    for (const o of r.finding.ops) seen.add(proposalKey(o));
            }
            const drop = (reason: string) => { notes.push('dropped simulation suggestion: ' + reason); return false; };
            findings = findings.filter(f => {
                if (f.kind !== 'suggestion') return true;
                if (then.turns.at(-1) !== turn) return drop('later reply');
                const o = f.ops[0];
                if (!o || f.ops.length !== 1) return drop('expected one operation');
                const key = proposalKey(o);
                if (seen.has(key) || (o.kind === 'clock.advance' && timed)) return drop('already accounted for');
                const r = plan(CATALOG, then.state.bundle, world, { ops: [o], role: 'model', actorId: null, newId: () => p.ids.next() });
                if (!r.ok) return drop('invalid operation or reference');
                if (heldElsewhere(p, branchId, r.events)) return drop('unavailable shared resource');
                if (!r.events.length || Object.keys(r.world).every(k => r.world[k] === world[k] || canonical(r.world[k]) === canonical(world[k])))
                    return drop('no state change');
                if (r.events.every(ev => effects.has(effectKey(ev)))) return drop('duplicate effect');
                seen.add(key);
                for (const ev of r.events) effects.add(effectKey(ev));
                if (o.kind === 'clock.advance') timed = true;
                return true;
            });
        }
        const reviews = reviewsOf(p, { storyId, branchId, occurrence: turn.body.reply.occurrence, revision: x.revision, source: x.work, traceKey: job.workKey }, findings, now);
        let derivation: Derivation | undefined;
        if (out.note) {
            const { from, upTo, ...n } = out.note, ofSeq = upTo ?? turn.seq;
            const covers = upTo === undefined ? [turn.reply] : then.state.lines.filter(l => l.seq > (from ?? 0) && l.seq <= upTo).map(l => l.revision);
            // A line edited while its chapter was summed up: the summary is of words no longer there.
            const read = new Set(whole.lines.map(l => l.revision));
            if (covers.every(r => read.has(r))) derivation = { workKey: job.workKey, kind: n.kind, branchId, ofSeq, text: JSON.stringify({ text: n.text, for: n.for, covers } satisfies NoteBody), sourceRevision: turn.reply };
            else notes.push('dropped the note: a line it stands for was changed while it was written');
        }
        if (ops.length) { if (!commitWork(p, publish, storyId, branchId, job, { type: 'module', ops, events, work: x.work }, { reviews, trace: account() })) return { failed: 'the story changed as it was written' }; }
        else { p.direction.record(reviews, account()); if (reviews.length) refresh(p, publish, storyId, branchId); }
        return { ...(derivation ? { derivation } : {}), ...(ops.length || reviews.length || derivation ? {} : { reason: 'nothing of it fits the story now' }) };
    };
}

/** The worker's handlers for a server with a Director. */
export const directorHandlers = (director: Director, publish: Publish): Record<string, Handler> => ({ track: trackHandler(director, publish), work: workHandler(director, publish), skip: skipHandler(publish) });
