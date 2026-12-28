// Autopilot settings and queue (Continuum Next 0.99.160 src/state/autopilot.js, autopilot.set): the fan page runs
// itself as the story clock moves, part by part (auto, ask or off), with a queue of items waiting their turn, a log
// and a daily tally. Only the settings and records live here; the plan that fills the queue and the writer that runs
// it after each reply are model-call and app work (follow-ups). A queue item's ops are kept as given, to be run as
// operations when the item goes through.
import { type Work, fail } from './core.ts';
import { addMinutes } from '../when.ts';

export const AUTOPILOT_PARTS: Record<string, { modes: string[]; def: string }> = {
    replies: { modes: ['auto', 'off'], def: 'auto' }, requests: { modes: ['auto', 'ask', 'off'], def: 'auto' }, bigRequests: { modes: ['ask', 'off'], def: 'ask' },
    calls: { modes: ['auto', 'ask', 'off'], def: 'ask' }, meetups: { modes: ['ask', 'off'], def: 'off' }, promos: { modes: ['auto', 'ask', 'off'], def: 'auto' },
    ads: { modes: ['auto', 'ask', 'off'], def: 'ask' }, deals: { modes: ['auto', 'ask', 'off'], def: 'ask' }, bills: { modes: ['auto', 'off'], def: 'auto' },
};
export const GRACE = 120;
const TALLY = ['accepted', 'sent', 'earned', 'comments', 'messages', 'promos', 'ads', 'adCents', 'calls', 'meetups', 'deals', 'bills', 'billCents'];
const modeOf = (v: unknown, d: { modes: string[]; def: string }) => (v === true ? (d.modes.includes('auto') ? 'auto' : d.modes[0]!) : v === false ? 'off' : d.modes.includes(String(v)) ? String(v) : d.def);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const AUTOPILOT = {
    'autopilot.set': (w: Work, op: In) => {
        if (w.model) fail('The autopilot is set on the phone');
        const a: In = (w.s.autopilot ??= {});
        if (op.on !== undefined) { if (op.on && !a.on) a.since = w.now; a.on = !!op.on; }
        if (op.paused !== undefined) a.paused = !!op.paused;
        if (op.parts !== undefined) {
            if (!op.parts || typeof op.parts !== 'object') fail('parts must be an object, e.g. {"calls": "ask"}');
            for (const [k, v] of Object.entries(op.parts)) {
                const d = AUTOPILOT_PARTS[k];
                if (!d) fail(`No autopilot part "${k}": ${Object.keys(AUTOPILOT_PARTS).join(', ')}`);
                const m = v === true || v === false ? modeOf(v, d!) : v;
                if (!d!.modes.includes(m as string)) fail(`${k} can be ${d!.modes.join(', ')}`);
                (a.parts ??= {})[k] = m;
            }
        }
        if (op.maxCents !== undefined) { const c = Math.round(Number(op.maxCents)); if (!(c >= 0)) fail('maxCents must be 0 or more'); a.maxCents = c; }
        if (op.adId !== undefined) a.adId = op.adId ? String(op.adId) : null;
        if (op.voice !== undefined) a.voice = op.voice ? w.charId(op.voice, 'payload.voice') : null;
        if (op.queue !== undefined) for (const it of ([] as In[]).concat(op.queue)) {
            if (!it?.key || !Array.isArray(it.ops) || !AUTOPILOT_PARTS[it.part]) fail('A queue item needs key, part and ops');
            if (it.choices != null && (!Array.isArray(it.choices) || it.choices.some((c: In) => !c?.label || !Array.isArray(c.ops)))) fail('choices: [{ label, ops, did? }]');
            const q: In[] = (a.queue ??= []);
            if (q.some(x => x.id === String(it.key))) continue;
            q.push({ id: String(it.key), part: it.part, text: String(it.text ?? '').slice(0, 300), ...(it.did ? { did: String(it.did).slice(0, 300) } : {}), ops: it.ops, ask: !!it.ask,
                ...(it.choices ? { choices: it.choices.slice(0, 4).map((c: In) => ({ label: String(c.label).slice(0, 60), did: String(c.did ?? c.label).slice(0, 300), ops: c.ops, ...(c.tally ? { tally: c.tally } : {}) })) } : {}),
                at: it.ask ? null : addMinutes(w.now, GRACE), added: w.now, ...(it.tally ? { tally: it.tally } : {}) });
            if (q.length > 60) q.splice(0, q.length - 60);
        }
        if (op.drop !== undefined) for (const id of ([] as unknown[]).concat(op.drop).map(String)) {
            a.queue = (a.queue ?? []).filter((x: In) => x.id !== id);
            (a.done ??= []).push(id);
            if (a.done.length > 300) a.done.splice(0, a.done.length - 300);
        }
        if (op.promoted) (a.done ??= []).push(`promo:${op.promoted}`);
        if (op.replied) a.repliedAt = w.now;
        if (op.mentioned) a.mentioned = w.now.slice(0, 10);
        if (op.tally) {
            const day = w.now.slice(0, 10), t = ((a.days ??= {})[day] ??= {});
            for (const [k, v] of Object.entries(op.tally)) if (TALLY.includes(k) && Number.isFinite(Number(v))) t[k] = (t[k] ?? 0) + Number(v);
            for (const d of Object.keys(a.days).sort().slice(0, -8)) delete a.days[d];
        }
        if (op.log) { (a.log ??= []).push({ at: w.now, text: String(op.log).slice(0, 400) }); if (a.log.length > 40) a.log.splice(0, a.log.length - 40); }
    },
};
