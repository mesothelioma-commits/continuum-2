// Posting schedule (Continuum Next 0.99.160 src/state/postplan.js): how many videos a week go up on a channel, on
// which days, by what time and with whom; and finished videos banked for it, which go up by themselves at each
// posting time still to do. Set by hand only. Filming for the schedule (Skip ahead, one background model call for the
// ideas) belongs to the app and the model calls.
import { type Work, fail, lookup } from './core.ts';
import { PRODUCTION } from './production.ts';
import { addMinutes, diffMinutes, toMs } from '../when.ts';

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const DEFAULT_DAYS: Record<number, string[]> = {
    1: ['wed'], 2: ['tue', 'fri'], 3: ['mon', 'wed', 'fri'], 4: ['mon', 'tue', 'thu', 'sat'],
    5: ['mon', 'tue', 'wed', 'thu', 'fri'], 6: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], 7: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
};
const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const dayOf = (t: string) => WEEKDAYS[new Date(toMs(String(t).slice(0, 10) + 'T00:00:00')).getUTCDay()]!;
const dateOf = (t: string) => String(t).slice(0, 10);
type Plan = Work['s']['postPlans'][string];

/** Monday 00:00 of the week t is in. */
export function weekStart(t: string) {
    const back = (ORDER.indexOf(dayOf(t)) + 7) % 7;
    return addMinutes(dateOf(t) + 'T00:00:00', -back * 24 * 60);
}
/** Posting times of a plan in (from, to]. */
export function slots(plan: Plan, from: string, to: string) {
    const out: string[] = [];
    for (let d = dateOf(from) + 'T00:00:00'; diffMinutes(d, to) >= 0; d = addMinutes(d, 24 * 60)) {
        if (!plan.days.includes(dayOf(d))) continue;
        const t = `${dateOf(d)}T${plan.time}:00`;
        if (diffMinutes(from, t) > 0 && diffMinutes(t, to) >= 0) out.push(t);
    }
    return out;
}
function postedBy(w: Work, plan: Plan, t: string) {
    const from = weekStart(t);
    return Object.values(w.s.projects).filter(p => p.release?.outlet === plan.outlet && diffMinutes(from, p.release.at) >= 0 && diffMinutes(p.release.at, t) >= 0).length;
}
/** Is the posting at slot still to do? The k-th of its week is covered once k videos are up that week. */
export function uncovered(w: Work, plan: Plan, slot: string) {
    const k = slots(plan, addMinutes(weekStart(slot), -1), slot).length;
    return postedBy(w, plan, addMinutes(dateOf(slot) + 'T00:00:00', 24 * 60 - 1)) < k;
}
/** Banked videos still waiting on a channel (dropping any posted or gone since). */
export function bankOf(w: Work, outlet: string) {
    return (w.s.postBanks[outlet] ?? []).filter(id => w.s.projects[id] && !w.s.projects[id].release);
}
/** As time passes: at each posting time in (from, to] still to do, the first banked video goes up, dated then. */
export function runBank(w: Work, from: string, to: string) {
    for (const p of Object.values(w.s.postPlans)) {
        if (!w.s.outlets[p.outlet] || !w.s.postBanks[p.outlet]?.length) continue;
        const bank = (w.s.postBanks[p.outlet] = bankOf(w, p.outlet));
        for (const t of slots(p, from, to)) {
            const id = bank[0];
            if (!id) break;
            if (!uncovered(w, p, t)) continue;
            const keep = w.now, before = w.proposals.length;
            w.now = t;
            // A banked video that cannot go up is dropped from the queue, not retried forever.
            try { PRODUCTION['project.release'](w, { project: id, outlet: p.outlet, ...(p.access ? { access: p.access } : {}) }); } catch { w.dropProposals(before); }
            finally { bank.shift(); w.now = keep; }
        }
    }
}
export const postBusy = (s: Work['s']) => Object.values(s.postPlans).some(p => (s.postBanks[p.outlet] ?? []).length > 0);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
const channel = (w: Work, ref: unknown) => lookup(w.s.outlets, ref) ?? Object.values(w.s.outlets).find(o => o.seed === String(ref ?? '').trim())?.id ?? fail(`Unknown channel "${ref}"`, 'payload.outlet', 'not_found');
export const POSTPLAN = {
    'post.plan': (w: Work, op: In) => {
        if (w.model) fail('A posting schedule is set by hand');
        const id = channel(w, op.outlet);
        const n = Math.round(Number(op.perWeek));
        if (!(n >= 0 && n <= 7)) fail('perWeek must be 0–7');
        if (n === 0) { delete w.s.postPlans[id]; return; }
        const days = op.days?.length ? [...new Set(([] as unknown[]).concat(op.days).map(d => String(d).toLowerCase().slice(0, 3)))] : DEFAULT_DAYS[n]!;
        if (days.some(d => !WEEKDAYS.includes(d))) fail(`days must be from: ${WEEKDAYS.join(', ')}`);
        if (days.length !== n) fail(`Pick ${n} day${n === 1 ? '' : 's'} (got ${days.length})`);
        const time = String(op.time ?? '19:00').trim();
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('time must be HH:MM');
        const cast = ([] as unknown[]).concat(op.cast ?? []).map(c => w.charId(c, 'payload.cast'));
        if (!cast.length) fail('Who is in them (cast)?');
        w.s.postPlans[id] = { outlet: id, perWeek: n, days: ORDER.filter(d => days.includes(d)), time, cast, access: op.access ?? null, at: w.now };
    },
    'post.bank': (w: Work, op: In) => {
        if (w.model) fail('Banked videos are set by hand or Skip ahead');
        const id = channel(w, op.outlet);
        const ref = String(op.project ?? '');
        const p = w.s.projects[ref] ?? Object.values(w.s.projects).find(x => x.seed === ref) ?? Object.values(w.s.projects).find(x => x.title === ref) ?? fail(`Unknown video "${op.project}"`, 'payload.project', 'not_found');
        const bank = (w.s.postBanks[id] ??= []);
        if (op.remove) { const i = bank.indexOf(p.id); if (i < 0) fail(`"${p.title}" is not banked`); bank.splice(i, 1); return; }
        if (p.release) fail(`"${p.title}" is already posted`);
        if (bank.includes(p.id)) fail(`"${p.title}" is already banked`);
        bank.push(p.id);
    },
};
