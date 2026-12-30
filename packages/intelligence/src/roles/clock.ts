import { canonical } from '@cn2/core';
import { stage, type Candidate, type Finding, type Scene } from '@cn2/application';
import type { Extracted } from './core.ts';
import { displayOnly, heldFinding, timeEdits } from './evidence.ts';
import { placesOf } from './text.ts';

const movesTime = (c: Candidate) => c.op.kind === 'clock.advance' || c.op.kind === 'clock.set';
const minute = (world: Scene['state']['world']) => (world['clock'] as { minute: number }).minute;

/** Preview with the actual module, including pause, absolute targets and model limits.
 * Never commit the preview. Both the worker and the synchronous path use the result. */
export function checkClock(scene: Scene, reply: string, read: Extracted) {
    const moves = read.candidates.filter(movesTime), beats: Candidate[] = [];
    let world = scene.state.world;
    let reason = '';
    const spans: { start: number; end: number }[] = [];
    for (const c of moves) {
        const [span] = placesOf(scene.player + '\n' + reply, c.quote);
        if (span) {
            if (spans.some(s => s.start < span.end && span.start < s.end)) {
                reason = 'Overlapping evidence gives conflicting times. Check the elapsed time.';
                break;
            }
            spans.push(span);
        }
        const preview = stage({ bundle: scene.state.bundle, world }, [c], () => { throw new Error('A clock preview cannot allocate IDs'); });
        if (preview.refused.length) { reason = preview.refused[0]!.why; break; }
        const minutes = minute(preview.world) - minute(world);
        world = preview.world;
        if (minute(world) - minute(scene.state.world) > scene.settings.maxAdvanceMinutes) {
            reason = 'The combined elapsed time exceeds the limit for one reply.';
            break;
        }
        beats.push({ ...c, op: { kind: 'clock.advance', schema: 1, payload: { minutes } } });
    }
    if (reason) return {
        value: { ...read, candidates: read.candidates.filter(c => !movesTime(c)), nothing: false,
            findings: [...read.findings, ...moves.map(c => heldFinding(c, reason))] },
        edits: [],
    };
    const uncertain = read.findings.some(f => !displayOnly(f.quote) && f.ops.some(o => o.kind.startsWith('clock.')));
    return { value: read, edits: uncertain ? [] : timeEdits(reply, scene.frame.now, beats) };
}

/** A time-only substitution is not evidence that an unchanged action disappeared. */
export function reconcileRead(previous: Extracted, next: Extracted, reply: string): Extracted {
    const candidates = [...next.candidates], findings: Finding[] = [...next.findings];
    for (const old of previous.candidates) {
        if (!placesOf(reply, old.quote).length || candidates.some(c => canonical(c.op) === canonical(old.op) && c.quote === old.quote)) continue;
        if (movesTime(old) && !next.candidates.some(movesTime) && !next.findings.some(f => f.ops.some(o => o.kind.startsWith('clock.')))) {
            candidates.push(old);
        } else if (!candidates.some(c => canonical(c.op) === canonical(old.op))) {
            findings.push(heldFinding(old, 'The unchanged action was read differently after correction. Check it before applying.'));
        }
    }
    return { ...next, candidates: candidates.sort((a,b) => a.beat - b.beat), findings, nothing: next.nothing && !candidates.length && !findings.length };
}
