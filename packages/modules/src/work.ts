// Work 1.0.0 (P06.3, legacy job.add, job.set, job.take, job.leave, job.shift): jobs going in the world, who works
// where, and shifts worked. A shift pays into the worker's account at once, or on the weekly payday (Friday 5 PM) for
// weekly jobs; pay with nowhere to go is kept and paid once the worker has an account. Payday is a hook on the clock's
// event, so it is recorded once, each line dated when it was paid. Money moves through the money module
// (money.post); work never writes an account itself. Follows Continuum Next 0.99.160 (src/state/economy.js), except
// that the engine gives the ids and a name two jobs share is refused with both instead of guessed.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, Text, findOne, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes, fromMs, toMs } from './when.ts';

const Time = z.string().regex(STAMP);
const Job = z.strictObject({
    id: z.string(), name: z.string().min(1).max(100), place: z.string().nullable(), payCents: z.number().int().min(0).max(1e9), shiftHours: z.number().nullable(),
    schedule: z.string(), about: z.string(), payday: z.enum(['shift', 'weekly']), open: z.boolean(), at: Time,
});
type Job = z.infer<typeof Job>;
const Post = z.strictObject({ job: z.string(), since: Time, account: z.string().nullable(), owed: z.number().int(), shifts: z.number().int(), last: Time.optional() });
type Post = z.infer<typeof Post>;
const Wage = z.strictObject({ who: z.string(), job: z.string(), title: z.string(), cents: z.number().int(), since: Time });
type Wage = z.infer<typeof Wage>;
const State = z.strictObject({ jobs: z.record(z.string(), Job), employment: z.record(z.string(), z.array(Post)), wagesOwed: z.array(Wage) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const Patch = z.strictObject({ jobs: z.record(z.string(), Job).optional(), employment: z.record(z.string(), z.array(Post)).optional(), wagesOwed: z.array(Wage).optional() });
type Patch = z.infer<typeof Patch>;
const apply = (s: State, p: Patch): State => ({
    jobs: p.jobs ? { ...s.jobs, ...p.jobs } : s.jobs, employment: p.employment ? { ...s.employment, ...p.employment } : s.employment, wagesOwed: p.wagesOwed ?? s.wagesOwed,
});

const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const clampHours = (v: number | undefined, lo: number, def: number) => Math.max(lo, Math.min(24, v || def));
type Account = { id: string; name: string; owner: string | null };
/** Where a worker's pay goes: the named account, else their checking, else any account of theirs (v1's payAccount). */
function payAccount(read: Reader, who: string): string | null {
    const own = read.select<Account[]>('money', 'accounts').filter(a => a.owner === who);
    return (own.find(a => /checking/i.test(a.name)) ?? own[0])?.id ?? null;
}
const post = (account: string, cents: number, memo: string, at?: string): Operation => op('money.post', { account, cents, memo, ...(at ? { at } : {}) });
function findJob(s: State, ref: string): { id: string } | { refuse: Refusal } { return findOne(s.jobs, ref, 'job', 'payload.job'); }
function findPlace(c: Ctx, ref: string, field: string): { id: string } | { refuse: Refusal } { return c.read.select('place', 'find', ref, field); }
const ANY = ['owner', 'player', 'system', 'model'] as const;

export const work: ModuleDef<State> = {
    id: 'work', version: '1.0.0', engine: '^1.0.0',
    summary: 'Jobs going in the world, who works where, and shifts worked; pay into the worker\'s account at once or on Friday\'s payday.',
    requires: { clock: '^2.0.0', actor: '^1.0.0', money: '^1.0.0' }, optional: { place: '^1.2.0' },
    state: State, initial: { jobs: {}, employment: {}, wagesOwed: [] },
    commands: {
        'work.add': {
            summary: 'A job going in the world (a posting, an offer, an agency\'s standing work): pay per hour in cents, usual shift hours, when, where, paid each shift or weekly.',
            schema: 1,
            payload: z.strictObject({ title: Text(100).min(1), place: Ref.optional(), payCents: z.number().min(0).max(1e9).optional(), shiftHours: z.number().optional(), schedule: Text(120).optional(), about: Text(300).optional(), payday: z.enum(['shift', 'weekly']).optional(), open: z.boolean().optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { title: string; place?: string; payCents?: number; shiftHours?: number; schedule?: string; about?: string; payday?: 'shift' | 'weekly'; open?: boolean }) => {
                let place: string | null = null;
                if (p.place) { const f = findPlace(c, p.place, 'payload.place'); if ('refuse' in f) return f; place = f.id; }
                if (Object.values(c.state.jobs).some(j => j.name.toLowerCase() === p.title.toLowerCase() && j.place === place)) return no('payload.title', 'that job already exists');
                const id = c.newId();
                const job: Job = {
                    id, name: p.title, place, payCents: Math.round(p.payCents ?? 0), shiftHours: p.shiftHours !== undefined ? clampHours(p.shiftHours, 0.5, 8) : null,
                    schedule: p.schedule ?? '', about: p.about ?? '', payday: p.payday ?? 'shift', open: p.open !== false, at: nowOf(c.read),
                };
                return { events: [{ type: 'work.added', data: { jobs: { [id]: job } } }] };
            },
        },
        'work.update': {
            summary: 'Change a job: title, pay, shift hours, when, about, payday, or whether it is still open.',
            schema: 1,
            payload: z.strictObject({ job: Ref, title: Text(100).min(1).optional(), payCents: z.number().min(0).max(1e9).optional(), shiftHours: z.number().optional(), schedule: Text(120).optional(), about: Text(300).optional(), payday: z.enum(['shift', 'weekly']).optional(), open: z.boolean().optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { job: string; title?: string; payCents?: number; shiftHours?: number; schedule?: string; about?: string; payday?: 'shift' | 'weekly'; open?: boolean }) => {
                const f = findJob(c.state, p.job);
                if ('refuse' in f) return f;
                const j: Job = { ...c.state.jobs[f.id]! };
                if (p.title !== undefined) j.name = p.title;
                if (p.payCents !== undefined) j.payCents = Math.round(p.payCents);
                if (p.shiftHours !== undefined) j.shiftHours = clampHours(p.shiftHours, 0.5, 8);
                if (p.schedule !== undefined) j.schedule = p.schedule;
                if (p.about !== undefined) j.about = p.about;
                if (p.payday !== undefined) j.payday = p.payday;
                if (p.open !== undefined) j.open = p.open;
                return { events: [{ type: 'work.changed', data: { jobs: { [j.id]: j } } }] };
            },
        },
        'work.take': {
            summary: 'Someone is hired for a job, paid into an account (else their checking, else any account of theirs).',
            schema: 1, payload: z.strictObject({ job: Ref, who: Ref, account: Ref.optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { job: string; who: string; account?: string }) => {
                const f = findJob(c.state, p.job);
                if ('refuse' in f) return f;
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const list = c.state.employment[w.id] ?? [];
                const j = c.state.jobs[f.id]!;
                if (list.some(e => e.job === j.id)) return no('payload.job', `${c.read.select<{ name: string }>('actor', 'get', w.id).name} already works as ${j.name}`);
                let account: string | null = null;
                if (p.account) { const a = c.read.select<{ id: string } | { refuse: Refusal }>('money', 'find', p.account, 'payload.account'); if ('refuse' in a) return a; account = a.id; }
                return { events: [{ type: 'work.hired', data: { employment: { [w.id]: [...list, { job: j.id, since: nowOf(c.read), account, owed: 0, shifts: 0 }] } } }] };
            },
        },
        'work.leave': {
            summary: 'Someone leaves a job; what they are owed is paid now, or kept until they have an account.',
            schema: 1, payload: z.strictObject({ job: Ref, who: Ref }), permissions: [...ANY],
            plan: (c: Ctx, p: { job: string; who: string }) => {
                const f = findJob(c.state, p.job);
                if ('refuse' in f) return f;
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const j = c.state.jobs[f.id]!;
                const list = c.state.employment[w.id] ?? [];
                const e = list.find(x => x.job === j.id);
                if (!e) return no('payload.job', `${c.read.select<{ name: string }>('actor', 'get', w.id).name} does not work as ${j.name}`);
                const proposals: Operation[] = [];
                const patch: Patch = { employment: { [w.id]: list.filter(x => x !== e) } };
                if (e.owed) {
                    const to = e.account ?? payAccount(c.read, w.id);
                    if (to) proposals.push(post(to, e.owed, `Final pay: ${j.name}`));
                    else patch.wagesOwed = [...c.state.wagesOwed, { who: w.id, job: j.id, title: j.name, cents: e.owed, since: nowOf(c.read) }];
                }
                return { events: [{ type: 'work.left', data: patch }], proposals };
            },
        },
        'work.shift': {
            summary: 'A shift actually worked (hours: the job\'s shift hours, else 8). Pay goes in now, or on Friday\'s payday for weekly jobs.',
            schema: 1, payload: z.strictObject({ job: Ref, who: Ref, hours: z.number().optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { job: string; who: string; hours?: number }) => {
                const f = findJob(c.state, p.job);
                if ('refuse' in f) return f;
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const j = c.state.jobs[f.id]!;
                const list = c.state.employment[w.id] ?? [];
                const i = list.findIndex(x => x.job === j.id);
                if (i < 0) return no('payload.job', `${c.read.select<{ name: string }>('actor', 'get', w.id).name} does not work as ${j.name}; take the job first`);
                const hours = p.hours !== undefined ? clampHours(p.hours, 0.25, 0) : (j.shiftHours ?? 8);
                const cents = Math.round(hours * j.payCents);
                const e: Post = { ...list[i]!, shifts: list[i]!.shifts + 1, last: nowOf(c.read) };
                const proposals: Operation[] = [];
                if (cents) {
                    const to = j.payday === 'weekly' ? null : e.account ?? payAccount(c.read, w.id);
                    if (to) proposals.push(post(to, cents, `${j.name}: ${hours} h`));
                    else e.owed += cents;
                }
                const next = [...list]; next[i] = e;
                return { events: [{ type: 'work.worked', data: { employment: { [w.id]: next } } }], proposals };
            },
        },
        'work.pass': {
            summary: 'Pay kept for someone with no account is paid once they have one; Friday 5 PM pays what weekly jobs owe (the engine, when the clock moves).',
            schema: 1, payload: z.strictObject({ from: Time, to: Time }), permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string }) => {
                const proposals: Operation[] = [];
                const patch: Patch = {};
                if (c.state.wagesOwed.length) {
                    const left = c.state.wagesOwed.filter(w => {
                        const to = c.read.select<unknown>('actor', 'get', w.who) ? payAccount(c.read, w.who) : null;
                        if (to) proposals.push(post(to, w.cents, `Final pay: ${w.title}`));
                        return !to;
                    });
                    if (left.length !== c.state.wagesOwed.length) patch.wagesOwed = left;
                }
                const owing = Object.entries(c.state.employment).flatMap(([who, list]) => list.map((e, i) => [who, i, e] as const).filter(([, , e]) => e.owed > 0 && c.state.jobs[e.job]?.payday === 'weekly'));
                if (owing.length) {
                    const a = toMs(p.from), b = toMs(p.to);
                    const d = new Date(a);
                    const fri = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7), 17);
                    const employment: Record<string, Post[]> = {};
                    const paid = new Set<string>();
                    for (let t = fri <= a ? fri + 7 * 864e5 : fri; t <= b; t += 7 * 864e5) {
                        for (const [who, i, e] of owing) {
                            const key = `${who}|${i}`;
                            if (paid.has(key)) continue;
                            const to = e.account ?? payAccount(c.read, who);
                            if (!to) continue;
                            proposals.push(post(to, e.owed, `Payday: ${c.state.jobs[e.job]!.name}`, fromMs(t)));
                            paid.add(key);
                            (employment[who] ??= c.state.employment[who]!.map(x => ({ ...x })))[i]!.owed = 0;
                        }
                    }
                    if (Object.keys(employment).length) patch.employment = employment;
                }
                return Object.keys(patch).length || proposals.length ? { events: Object.keys(patch).length ? [{ type: 'work.paid', data: patch }] : [], proposals } : {};
            },
        },
    },
    events: Object.fromEntries(([
        ['work.added', 'A job is going.'], ['work.changed', 'A job changed.'], ['work.hired', 'Someone was hired.'], ['work.left', 'Someone left a job.'],
        ['work.worked', 'A shift was worked.'], ['work.paid', 'Pay that was kept or owed was paid.'],
    ] as const).map(([type, summary]) => [type, { summary, data: Patch, reduce: (s: State, d: Patch) => apply(s, d) }])),
    selectors: {
        jobs: s => Object.values(s.jobs),
        job: (s, id: string) => s.jobs[id] ?? null,
        employment: s => s.employment,
        wagesOwed: s => s.wagesOwed,
        /** Whether time passing can pay anyone (weekly pay owed, or pay kept for someone with no account). */
        busy: s => s.wagesOwed.length > 0 || Object.values(s.employment).some(l => l.some(e => e.owed > 0)),
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Payday and kept pay as time passes.', react: (c, d: { minutes: number }) => { if (!c.read.select<boolean>('work', 'busy')) return []; const to = nowOf(c.read); return [op('work.pass', { from: addMinutes(to, -d.minutes), to })]; } },
        { on: 'clock.set', summary: 'Payday and kept pay as time passes.', react: (c, d: { minute: number; from: number }) => (d.minute > d.from && c.read.select<boolean>('work', 'busy') ? [op('work.pass', { from: addMinutes(c.read.select<string>('clock', 'start'), d.from), to: nowOf(c.read) })] : []) },
    ],
    invariants: s => [
        ...Object.entries(s.jobs).filter(([k, x]) => k !== x.id).map(([k]) => `job ${k} is filed under the wrong id`),
        ...Object.entries(s.employment).flatMap(([who, l]) => l.filter(e => !s.jobs[e.job]).map(e => `${who} works a missing job ${e.job}`)),
        ...Object.entries(s.employment).filter(([, l]) => new Set(l.map(e => e.job)).size !== l.length).map(([who]) => `${who} holds one job twice`),
    ],
    modelView: s => ({
        jobs: Object.values(s.jobs).filter(j => j.open).map(j => ({ id: j.id, title: j.name, payCents: j.payCents })),
        work: Object.entries(s.employment).flatMap(([who, l]) => l.map(e => ({ who, job: e.job, shifts: e.shifts }))),
    }),
    modelFields: ['jobs', 'work'],
    examples: [
        { name: 'a barista job', ops: [op('work.add', { title: 'Barista', payCents: 1600, shiftHours: 6 })], expect: 'ok' },
        { name: 'one posting each', setup: [op('work.add', { title: 'Barista' })], ops: [op('work.add', { title: 'barista' })], expect: 'refused' },
        { name: 'the pay goes up', setup: [op('work.add', { title: 'Barista', payCents: 1600 })], ops: [op('work.update', { job: 'Barista', payCents: 1800 })], expect: 'ok' },
        { name: 'hired', setup: [op('actor.create', { name: 'Sam' }), op('work.add', { title: 'Barista' })], ops: [op('work.take', { job: 'Barista', who: 'Sam' })], expect: 'ok' },
        { name: 'a shift paid at once', setup: [op('actor.create', { name: 'Sam' }), op('money.account', { name: 'Checking', owner: 'Sam' }), op('work.add', { title: 'Barista', payCents: 1600 }), op('work.take', { job: 'Barista', who: 'Sam' })], ops: [op('work.shift', { job: 'Barista', who: 'Sam', hours: 6 })], expect: 'ok' },
        { name: 'no shifts without the job', setup: [op('actor.create', { name: 'Sam' }), op('work.add', { title: 'Barista' })], ops: [op('work.shift', { job: 'Barista', who: 'Sam' })], expect: 'refused' },
        { name: 'quitting', setup: [op('actor.create', { name: 'Sam' }), op('work.add', { title: 'Barista' }), op('work.take', { job: 'Barista', who: 'Sam' })], ops: [op('work.leave', { job: 'Barista', who: 'Sam' })], expect: 'ok' },
        { name: 'only the engine runs payday', ops: [op('work.pass', { from: '2026-01-01T09:00:00', to: '2026-01-09T09:00:00' })], expect: 'forbidden' },
    ],
};

// Edition-pinned recruitment delay. A listing or an offer is not a paid shift.
// Already recorded work and outstanding wages use the original payday rules.
export const work110: ModuleDef<State> = {
    ...work, version:'1.1.0',
    settings:{schema:z.strictObject({firstShift:Time.optional()}),defaults:{}},
    commands:{...work.commands,'work.shift':{
        ...work.commands['work.shift']!,
        summary:work.commands['work.shift']!.summary+' Respect the first available shift in this edition.',
        plan:(c,p)=>{
            const start=c.settings.firstShift;
            if(start && nowOf(c.read)<start)return no('payload.job','Paid shifts start '+start+'.');
            return work.commands['work.shift']!.plan(c,p);
        },
    }},
    migration:{summary:'Same postings, employment and accrued pay. The optional first shift only governs new work.',up:(s:unknown)=>structuredClone(s),down:(s:unknown)=>structuredClone(s)},
};
