// Money 1.0.0 (P06.3, legacy account.add, account.set, money.tx, debt.set, debt.remove, money.split, account.grow,
// bill.set): accounts with balances in cents and a ledger of what moved; debts with a balance, a due time and a minimum
// payment; recurring bills that come in on their day (paid automatically from an account, or added to a debt); income
// splits that share out what lands in an account beyond the coming bills; savings that earn interest and investments
// that move with a simulated market on the 1st of each month. What time brings (bills, interest, market moves) is a
// hook on the clock's event, so it is recorded once, in the same batch as the clock change, each line dated when it
// happened. Follows Continuum Next 0.99.160 (src/state/ops.js money, life.js bills, split.js, growth.js), except that
// the engine gives the ids and a name that fits two records is refused with both instead of guessed.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, Text, findOne, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes, fromMs, hash, stamp, toMs } from './when.ts';

const LEDGER_MAX = 300;
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const Cents = z.number().int().min(-1e11).max(1e11);
const Time = z.string().regex(STAMP);

const Savings = z.strictObject({ kind: z.literal('savings'), apy: z.number(), since: Time, earned: z.number().int(), last: z.strictObject({ month: z.string(), pct: z.number(), cents: z.number().int() }).optional() });
const Invest = z.strictObject({ kind: z.literal('invest'), mean: z.number(), vol: z.number(), since: Time, earned: z.number().int(), last: z.strictObject({ month: z.string(), pct: z.number(), cents: z.number().int() }).optional() });
const Growth = z.discriminatedUnion('kind', [Savings, Invest]);
type Growth = z.infer<typeof Growth>;
/** key: what the market draws are keyed on, made once from the account's first name as v1 made its ids (so both engines draw alike). */
const Account = z.strictObject({ id: z.string(), name: z.string().min(1).max(80), owner: z.string().nullable(), cents: Cents, key: z.string(), growth: Growth.optional() });
type Account = z.infer<typeof Account>;
const Debt = z.strictObject({ id: z.string(), name: z.string().min(1).max(80), owner: z.string().nullable(), cents: Cents, due: Time.nullable(), min: z.number().int().nullable().optional() });
type Debt = z.infer<typeof Debt>;
const Bill = z.strictObject({
    id: z.string(), name: z.string().min(1), cents: z.number().int().positive(), every: z.enum(['month', 'week']), day: z.number().int(), hour: z.number().optional(),
    account: z.string().nullable().optional(), autopay: z.boolean().optional(), debt: z.string().nullable().optional(), graceDays: z.number().optional(), noticeDays: z.number().optional(),
    min: z.boolean().optional(), owner: z.string().nullable().optional(), next: Time.nullable(), last: Time.optional(),
});
type Bill = z.infer<typeof Bill>;
const Split = z.strictObject({
    account: z.string(), shares: z.array(z.strictObject({ to: z.string(), pct: z.number() })).min(1), reserveDays: z.number().int().min(0).max(90), kept: z.number().int(), at: Time,
    last: z.strictObject({ at: Time, extra: z.number().int(), reserve: z.number().int(), moved: z.array(z.strictObject({ to: z.string(), cents: z.number().int() })) }).optional(),
});
type Split = z.infer<typeof Split>;
const Entry = z.strictObject({ at: Time, account: z.string(), cents: z.number().int(), memo: z.string() });
type Entry = z.infer<typeof Entry>;
const State = z.strictObject({ accounts: z.record(z.string(), Account), debts: z.record(z.string(), Debt), bills: z.record(z.string(), Bill), splits: z.record(z.string(), Split), ledger: z.array(Entry).max(LEDGER_MAX) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

/** What an event changes: records set (or removed, with null) and ledger lines added. */
const Patch = z.strictObject({
    accounts: z.record(z.string(), Account.nullable()).optional(), debts: z.record(z.string(), Debt.nullable()).optional(),
    bills: z.record(z.string(), Bill.nullable()).optional(), splits: z.record(z.string(), Split.nullable()).optional(), ledger: z.array(Entry).optional(),
});
type Patch = z.infer<typeof Patch>;
function merge<T>(table: Record<string, T>, change?: Record<string, T | null>): Record<string, T> {
    if (!change) return table;
    const out = { ...table };
    for (const [k, v] of Object.entries(change)) { if (v === null) delete out[k]; else out[k] = v; }
    return out;
}
const apply = (s: State, p: Patch): State => ({
    accounts: merge(s.accounts, p.accounts), debts: merge(s.debts, p.debts), bills: merge(s.bills, p.bills), splits: merge(s.splits, p.splits),
    ledger: p.ledger?.length ? [...s.ledger, ...p.ledger].slice(-LEDGER_MAX) : s.ledger,
});

/** A working copy of the books for one plan: records are copied before they change; patch() says what changed. */
class Book {
    readonly accounts: Record<string, Account>; readonly debts: Record<string, Debt>; readonly bills: Record<string, Bill>; readonly splits: Record<string, Split>;
    readonly lines: Entry[] = [];
    private touched = { accounts: new Set<string>(), debts: new Set<string>(), bills: new Set<string>(), splits: new Set<string>() };
    private removed = { debts: new Set<string>(), bills: new Set<string>(), splits: new Set<string>() };
    readonly now: string;
    constructor(s: State, now: string) {
        this.now = now;
        this.accounts = { ...s.accounts }; this.debts = { ...s.debts }; this.bills = { ...s.bills }; this.splits = { ...s.splits };
    }
    account(id: string): Account { if (!this.touched.accounts.has(id)) { this.accounts[id] = structuredClone(this.accounts[id]!); this.touched.accounts.add(id); } return this.accounts[id]!; }
    debt(id: string): Debt { if (!this.touched.debts.has(id)) { this.debts[id] = structuredClone(this.debts[id]!); this.touched.debts.add(id); } return this.debts[id]!; }
    bill(id: string): Bill { if (!this.touched.bills.has(id)) { this.bills[id] = structuredClone(this.bills[id]!); this.touched.bills.add(id); } return this.bills[id]!; }
    split(id: string): Split { if (!this.touched.splits.has(id)) { this.splits[id] = structuredClone(this.splits[id]!); this.touched.splits.add(id); } return this.splits[id]!; }
    put<K extends 'accounts' | 'debts' | 'bills' | 'splits'>(table: K, rec: State[K][string], id: string) {
        (this[table] as Record<string, unknown>)[id] = rec; this.touched[table].add(id);
        if (table !== 'accounts') this.removed[table as 'debts'].delete(id);
    }
    drop(table: 'debts' | 'bills' | 'splits', id: string) { delete this[table][id]; this.touched[table].delete(id); this.removed[table].add(id); }
    /** Money into (or out of) an account, with its ledger line. */
    move(id: string, cents: number, memo: string, at = this.now) { this.account(id).cents += cents; this.lines.push({ at, account: id, cents, memo }); }
    patch(): Patch {
        const pick = <T>(t: 'accounts' | 'debts' | 'bills' | 'splits', table: Record<string, T>) => {
            const out: Record<string, T | null> = Object.fromEntries([...this.touched[t]].map(id => [id, table[id]!]));
            if (t !== 'accounts') for (const id of this.removed[t as 'debts']) out[id] = null;
            return Object.keys(out).length ? { [t]: out } : {};
        };
        return { ...pick('accounts', this.accounts), ...pick('debts', this.debts), ...pick('bills', this.bills), ...pick('splits', this.splits), ...(this.lines.length ? { ledger: this.lines } : {}) };
    }
}

const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const findAccount = (s: { accounts: Record<string, Account> }, ref: string, field: string) => findOne(s.accounts, ref, 'account', field);
function owner(c: Ctx, ref: string | undefined, field: string): { id: string | null } | { refuse: Refusal } {
    if (!ref) return { id: null };
    return findPerson(c.read, ref, field);
}
/** v1's slug and newId: the key an account's market draws are made from. */
function keyFor(name: string, taken: ReadonlySet<string>): string {
    const base = name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
    if (!taken.has(base)) return base;
    for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

// ---- bills ----
/** The first time a bill is due strictly after `after`. */
export function nextDue(b: { every: 'month' | 'week'; day: number; hour?: number | undefined }, after: string): string | null {
    const d = new Date(toMs(after));
    const hour = b.hour ?? 9;
    if (b.every === 'week') {
        let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour);
        t += ((b.day - d.getUTCDay() + 7) % 7) * 86400000;
        if (t <= toMs(after)) t += 7 * 86400000;
        return fromMs(t);
    }
    for (let k = 0; k < 3; k++) {
        const y = d.getUTCFullYear(), mo = d.getUTCMonth() + k;
        const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
        const t = Date.UTC(y, mo, Math.min(b.day, last), hour);
        if (t > toMs(after)) return fromMs(t);
    }
    return null;
}
const owed = (d: Debt) => ((d.min ?? 0) > 0 ? Math.min(d.min!, d.cents) : d.cents);
/** What the bills coming up need: bills already arrived and unpaid, plus each bill due within `days`. */
function billReserve(b: Book, days: number): number {
    const until = addMinutes(b.now, days * 24 * 60);
    let sum = 0;
    for (const d of Object.values(b.debts)) if (d.due && owed(d) > 0) sum += owed(d);
    for (const x of Object.values(b.bills)) if (x.next && diffMinutes(x.next, until) >= 0 && x.cents > 0) sum += x.cents;
    return sum;
}
/** Share out what an account holds beyond the coming bills and its own kept share (v1's runSplit). */
function runSplit(b: Book, id: string) {
    if (!b.splits[id] || !b.accounts[id]) return;
    const sp = b.split(id);
    const a = b.accounts[id]!;
    const reserve = billReserve(b, sp.reserveDays);
    sp.kept = Math.max(0, Math.min(sp.kept, a.cents - reserve));
    const extra = a.cents - reserve - sp.kept;
    if (extra < 100) return;
    const moved: Array<{ to: string; cents: number }> = [];
    for (const x of sp.shares) {
        if (!b.accounts[x.to]) continue;
        const c = Math.floor((extra * x.pct) / 100);
        if (c <= 0) continue;
        b.move(id, -c, `Split: ${x.pct}% to ${b.accounts[x.to]!.name}`);
        b.move(x.to, c, `Split: ${x.pct}% from ${a.name}`);
        moved.push({ to: x.to, cents: c });
    }
    sp.kept += extra - moved.reduce((t, m) => t + m.cents, 0);
    sp.last = { at: b.now, extra, reserve, moved };
}

function runBills(b: Book, from: string, to: string, newId: () => string) {
    for (const id of Object.keys(b.bills)) {
        let guard = 0;
        while (b.bills[id]!.next && diffMinutes(addMinutes(b.bills[id]!.next!, -(b.bills[id]!.noticeDays ?? 0) * 1440), to) >= 0 && guard++ < 5000) {
            const x = b.bill(id);
            const due = x.next!;
            if (x.autopay && x.account && b.accounts[x.account]) {
                const came = addMinutes(due, -(x.noticeDays ?? 0) * 1440);
                b.move(x.account, -x.cents, `${x.name} (automatic payment)`, diffMinutes(came, from) > 0 ? from : came);
            } else {
                const named = Object.values(b.debts).filter(d => d.name.trim().toLowerCase() === x.name.trim().toLowerCase());
                const did = x.debt && b.debts[x.debt] ? x.debt : named.length === 1 ? named[0]!.id : null;
                if (did) {
                    const d = b.debt(did);
                    if (x.min) d.min = Math.min(d.cents, (d.min ?? 0) + x.cents);
                    else d.cents += x.cents;
                    const fresh = x.min ? d.min === Math.min(d.cents, x.cents) : d.cents === x.cents;
                    if (!d.due || diffMinutes(d.due, due) < 0 || fresh) d.due = addMinutes(due, (x.graceDays ?? 0) * 1440);
                } else {
                    const nid = newId();
                    b.put('debts', { id: nid, name: x.name, owner: x.owner ?? null, cents: x.cents, due: addMinutes(due, (x.graceDays ?? 0) * 1440) }, nid);
                    x.debt = nid;
                }
            }
            x.last = due;
            x.next = nextDue(x, due);
        }
    }
}

// ---- growth ----
function monthStarts(from: string, to: string): string[] {
    const out: string[] = [];
    let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
    for (let n = 0; n < 240; n++) {
        m += 1; if (m > 12) { m = 1; y += 1; }
        const at = `${y}-${String(m).padStart(2, '0')}-01T00:00:00`;
        if (diffMinutes(at, to) < 0) break;
        if (diffMinutes(from, at) > 0) out.push(at);
    }
    return out;
}
/** A normal draw from two hashes (Box-Muller), the same for this account and month on every replay. */
function draw(key: string): number {
    const u = (k: string) => ((parseInt(hash(key + k).slice(-8), 36) % 1000000) + 0.5) / 1000000;
    return Math.sqrt(-2 * Math.log(u('|a'))) * Math.cos(2 * Math.PI * u('|b'));
}
/** This month's move for an investment, as a fraction (0.012 = +1.2%). */
export function marketMove(key: string, month: string, g: { mean: number; vol: number }): number {
    const r = g.mean / 100 / 12 + (g.vol / 100 / Math.sqrt(12)) * draw(`${key}|${month}`);
    return Math.max(-0.25, Math.min(0.25, r));
}
function runGrowth(b: Book, from: string, to: string) {
    const grow = Object.values(b.accounts).filter(a => a.growth).map(a => a.id);
    if (!grow.length) return;
    for (const at of monthStarts(from, to)) {
        const month = at.slice(0, 7);
        for (const id of grow) {
            const a0 = b.accounts[id]!;
            if (diffMinutes(a0.growth!.since, at) <= 0 || a0.cents <= 0) continue;
            const a = b.account(id), g = a.growth!;
            const rate = g.kind === 'savings' ? g.apy / 100 / 12 : marketMove(a.key, month, g);
            const cents = Math.round(a.cents * rate);
            g.last = { month, pct: Math.round(rate * 10000) / 100, cents };
            if (!cents) continue;
            g.earned += cents;
            b.move(id, cents, g.kind === 'savings' ? 'Interest' : `Market ${cents > 0 ? 'gain' : 'loss'} (${rate > 0 ? '+' : ''}${(rate * 100).toFixed(1)}%)`, at);
        }
    }
}

const pct = (v: number | undefined, def: number, lo: number, hi: number, name: string): number | { refuse: Refusal } => {
    const n = v ?? def;
    return Number.isFinite(n) && n >= lo && n <= hi ? n : no(`payload.${name}`, `${name} must be ${lo}–${hi}`, 'invalid');
};
const NOT_MODEL = ['owner', 'player', 'system'] as const;
const ANY = ['owner', 'player', 'system', 'model'] as const;
const emit = (type: string, b: Book) => ({ events: [{ type, data: b.patch() }] });

export const money: ModuleDef<State> = {
    id: 'money', version: '1.0.0', engine: '^1.0.0',
    summary: 'Accounts and what moves through them; debts, recurring bills, income splits, savings and investments. Bills and interest come as the clock passes their time, once.',
    requires: { clock: '^2.0.0' }, optional: { actor: '^1.0.0' },
    state: State, initial: { accounts: {}, debts: {}, bills: {}, splits: {}, ledger: [] },
    commands: {
        'money.account': {
            summary: 'Open an account (checking, savings, a card\'s balance), with an owner and a balance in cents. By hand or by the campaign.',
            schema: 1, payload: z.strictObject({ name: Text(80).min(1), owner: Ref.optional(), cents: z.number().min(-1e11).max(1e11).optional() }),
            permissions: [...NOT_MODEL],
            plan: (c: Ctx, p: { name: string; owner?: string; cents?: number }) => {
                const o = owner(c, p.owner, 'payload.owner');
                if ('refuse' in o) return o;
                const b = new Book(c.state, nowOf(c.read)), id = c.newId();
                b.put('accounts', { id, name: p.name, owner: o.id, cents: Math.round(p.cents ?? 0), key: keyFor(p.name, new Set(Object.values(c.state.accounts).map(a => a.key))) }, id);
                return emit('money.opened', b);
            },
        },
        'money.update': {
            summary: 'Rename an account, set its balance or its owner ("": nobody). By hand or by the campaign; no ledger line.',
            schema: 1, payload: z.strictObject({ account: Ref, name: Text(80).min(1).optional(), cents: z.number().min(-1e11).max(1e11).optional(), owner: Text(120).optional() }),
            permissions: [...NOT_MODEL],
            plan: (c: Ctx, p: { account: string; name?: string; cents?: number; owner?: string }) => {
                const f = findAccount(c.state, p.account, 'payload.account');
                if ('refuse' in f) return f;
                const b = new Book(c.state, nowOf(c.read)), a = b.account(f.id);
                if (p.name !== undefined) a.name = p.name;
                if (p.cents !== undefined) a.cents = Math.round(p.cents);
                if (p.owner !== undefined) { const o = owner(c, p.owner, 'payload.owner'); if ('refuse' in o) return o; a.owner = o.id; }
                return emit('money.updated', b);
            },
        },
        'money.pay': {
            summary: 'Money in (positive cents) or out (negative) of an account, with a memo for the ledger. Money put into an account that splits its income is that account\'s own, unless it is income (income: true).',
            schema: 1, payload: z.strictObject({ account: Ref, cents: z.number().min(-1e11).max(1e11), memo: Text(200).optional(), income: z.boolean().optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { account: string; cents: number; memo?: string; income?: boolean }) => {
                const f = findAccount(c.state, p.account, 'payload.account');
                if ('refuse' in f) return f;
                const amount = Math.round(p.cents);
                if (amount === 0) return no('payload.cents', 'the amount is zero', 'invalid');
                const b = new Book(c.state, nowOf(c.read));
                b.move(f.id, amount, p.memo ?? '');
                if (amount > 0 && !p.income && c.state.splits[f.id]) b.split(f.id).kept += amount;
                return emit('money.paid', b);
            },
        },
        'money.post': {
            summary: 'A line another part of the story posts (pay, a final paycheck): money into or out of an account at a time (now if not given), with no income-split bookkeeping. Rules and the engine only.',
            schema: 1, payload: z.strictObject({ account: Ref, cents: z.number().int().min(-1e11).max(1e11), memo: Text(200), at: Time.optional() }),
            permissions: ['system'],
            plan: (c: Ctx, p: { account: string; cents: number; memo: string; at?: string }) => {
                const f = findAccount(c.state, p.account, 'payload.account');
                if ('refuse' in f) return f;
                if (p.cents === 0) return no('payload.cents', 'the amount is zero', 'invalid');
                const b = new Book(c.state, nowOf(c.read));
                b.move(f.id, p.cents, p.memo, p.at ?? b.now);
                return emit('money.posted', b);
            },
        },
        'money.debt': {
            summary: 'Set a debt (made if new): its balance, a minimum payment due (0: none; paying down the balance pays it first), when it is due ("": not due), whose it is ("": nobody).',
            schema: 1,
            payload: z.strictObject({ debt: Text(80).min(1), cents: z.number().min(-1e11).max(1e11).optional(), min: z.number().min(-1e11).max(1e11).optional(), due: Text(40).optional(), owner: Text(120).optional(), name: Text(80).min(1).optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { debt: string; cents?: number; min?: number; due?: string; owner?: string; name?: string }) => {
                const b = new Book(c.state, nowOf(c.read));
                const f = findOne(c.state.debts, p.debt, 'debt', 'payload.debt');
                let id: string;
                if ('id' in f) id = f.id;
                else if (f.refuse.code === 'ambiguous') return f;
                else { id = c.newId(); b.put('debts', { id, name: p.debt, owner: null, cents: 0, due: null }, id); }
                const d = b.debt(id);
                const before = d.cents;
                if (p.cents !== undefined) d.cents = Math.round(p.cents);
                if (p.min !== undefined) d.min = p.min ? Math.round(p.min) : null;
                else if ((d.min ?? 0) > 0 && d.cents < before) {
                    d.min = Math.max(0, d.min! - (before - d.cents));
                    if (!d.min) d.due = null;
                }
                if (p.due !== undefined) {
                    if (p.due) { const t = stamp(p.due); if (!t) return no('payload.due', 'due must be a time like 2026-10-05T09:15', 'invalid'); d.due = t; } else d.due = null;
                }
                if (p.owner !== undefined) { const o = owner(c, p.owner, 'payload.owner'); if ('refuse' in o) return o; d.owner = o.id; }
                if (p.name !== undefined) d.name = p.name;
                return emit('money.debtSet', b);
            },
        },
        'money.removeDebt': {
            summary: 'Forget a debt. By hand or by the campaign.',
            schema: 1, payload: z.strictObject({ debt: Ref }), permissions: [...NOT_MODEL],
            plan: (c: Ctx, p: { debt: string }) => {
                const f = findOne(c.state.debts, p.debt, 'debt', 'payload.debt');
                if ('refuse' in f) return f;
                const b = new Book(c.state, nowOf(c.read));
                b.drop('debts', f.id);
                return emit('money.debtRemoved', b);
            },
        },
        'money.split': {
            summary: 'Share out money that lands in an account: first the bills due within reserveDays (31) are kept back, then each share goes to its account; the rest stays. off: stop. By hand only.',
            schema: 1,
            payload: z.strictObject({ account: Ref, shares: z.array(z.strictObject({ to: Ref, pct: z.number() })).max(20).optional(), reserveDays: z.number().optional(), off: z.boolean().optional() }),
            permissions: ['owner', 'player'],
            plan: (c: Ctx, p: { account: string; shares?: Array<{ to: string; pct: number }>; reserveDays?: number; off?: boolean }) => {
                const f = findAccount(c.state, p.account, 'payload.account');
                if ('refuse' in f) return f;
                const b = new Book(c.state, nowOf(c.read));
                if (p.off) { if (c.state.splits[f.id]) b.drop('splits', f.id); return emit('money.splitSet', b); }
                const shares: Array<{ to: string; pct: number }> = [];
                for (const x of p.shares ?? []) {
                    const t = findAccount(c.state, x.to, 'payload.shares');
                    if ('refuse' in t) return t;
                    if (t.id === f.id) return no('payload.shares', 'a share cannot go back into the same account');
                    if (!(x.pct > 0 && x.pct <= 100)) return no('payload.shares', 'pct must be 1–100', 'invalid');
                    shares.push({ to: t.id, pct: x.pct });
                }
                if (!shares.length) return no('payload.shares', 'give at least one share', 'invalid');
                if (new Set(shares.map(x => x.to)).size !== shares.length) return no('payload.shares', 'each account once', 'invalid');
                if (shares.reduce((a, x) => a + x.pct, 0) > 100) return no('payload.shares', 'the shares add up to more than 100%', 'invalid');
                const days = p.reserveDays === undefined ? 31 : Math.round(p.reserveDays);
                if (!(days >= 0 && days <= 90)) return no('payload.reserveDays', 'reserveDays must be 0–90', 'invalid');
                b.put('splits', { account: f.id, shares, reserveDays: days, kept: c.state.splits[f.id]?.kept ?? 0, at: b.now }, f.id);
                runSplit(b, f.id);
                return emit('money.splitSet', b);
            },
        },
        'money.grow': {
            summary: 'Make an account grow: savings earn interest (apy, % a year, 4); investments move with a simulated market (mean 7.5 and vol 15, % a year), the same on every replay; on the 1st of each month. off: stop. By hand only.',
            schema: 1,
            payload: z.strictObject({ account: Ref, kind: z.enum(['savings', 'invest', 'off']), apy: z.number().optional(), mean: z.number().optional(), vol: z.number().optional() }),
            permissions: ['owner', 'player'],
            plan: (c: Ctx, p: { account: string; kind: 'savings' | 'invest' | 'off'; apy?: number; mean?: number; vol?: number }) => {
                const f = findAccount(c.state, p.account, 'payload.account');
                if ('refuse' in f) return f;
                const b = new Book(c.state, nowOf(c.read)), a = b.account(f.id);
                if (p.kind === 'off') { delete a.growth; return emit('money.growthSet', b); }
                const earned = a.growth?.earned ?? 0;
                if (p.kind === 'savings') {
                    const apy = pct(p.apy, 4, 0, 20, 'apy');
                    if (typeof apy !== 'number') return apy;
                    a.growth = { kind: 'savings', apy, since: b.now, earned };
                } else {
                    const mean = pct(p.mean, 7.5, -20, 30, 'mean');
                    if (typeof mean !== 'number') return mean;
                    const vol = pct(p.vol, 15, 0, 60, 'vol');
                    if (typeof vol !== 'number') return vol;
                    a.growth = { kind: 'invest', mean, vol, since: b.now, earned };
                }
                return emit('money.growthSet', b);
            },
        },
        'money.bill': {
            summary: 'Set a recurring bill (made if new): cents, every month (day 1–31) or week (day: a weekday), hour (9), paid automatically from an account (autopay) or added to a debt ("": none), graceDays to pay, noticeDays before it is due that it comes in, min: it adds a minimum payment to its debt. remove: forget it. By hand or by the campaign.',
            schema: 1,
            payload: z.strictObject({
                bill: Ref.optional(), name: Text(80).optional(), remove: z.boolean().optional(), cents: z.number().optional(), every: z.enum(['month', 'week']).optional(),
                day: z.union([z.number(), z.string().trim().min(1).max(20)]).optional(), hour: z.number().optional(), account: Text(120).optional(), autopay: z.boolean().optional(),
                debt: Text(120).optional(), graceDays: z.number().optional(), noticeDays: z.number().optional(), min: z.boolean().optional(), owner: Text(120).optional(), next: z.string().trim().max(40).optional(),
            }),
            permissions: [...NOT_MODEL],
            plan: (c: Ctx, p: { bill?: string; name?: string; remove?: boolean; cents?: number; every?: 'month' | 'week'; day?: number | string; hour?: number; account?: string; autopay?: boolean; debt?: string; graceDays?: number; noticeDays?: number; min?: boolean; owner?: string; next?: string }) => {
                const name = (p.name ?? '').trim();
                const ref = p.bill ?? name;
                const f = ref ? findOne(c.state.bills, ref, 'bill', p.bill ? 'payload.bill' : 'payload.name') : null;
                if (f && 'refuse' in f && f.refuse.code === 'ambiguous') return f;
                const b = new Book(c.state, nowOf(c.read));
                const found = f && 'id' in f ? f.id : null;
                if (!found && !name) return no('payload.name', 'missing name', 'invalid');
                const id = found ?? c.newId();
                // A draft: saved only if it ends up whole.
                const x: Partial<Bill> & { id: string; name: string } = found ? structuredClone(c.state.bills[found]!) : { id, name, next: null };
                if (p.remove) { if (found) b.drop('bills', id); return emit('money.billSet', b); }
                if (name) x.name = name;
                if (p.cents !== undefined) { x.cents = Math.round(p.cents); if (!(x.cents > 0)) return no('payload.cents', 'cents must be positive', 'invalid'); }
                x.every = p.every ?? x.every ?? 'month';
                if (p.day !== undefined) {
                    const d = x.every === 'week' ? WEEKDAYS.indexOf(String(p.day).slice(0, 3).toLowerCase()) : Number(p.day);
                    if (x.every === 'week' ? d < 0 : !(Number.isInteger(d) && d >= 1 && d <= 31)) return no('payload.day', x.every === 'week' ? 'day must be a weekday name' : 'day must be 1–31', 'invalid');
                    x.day = d;
                }
                if (x.day == null) return no('payload.day', 'missing day', 'invalid');
                if (p.hour !== undefined) x.hour = Math.max(0, Math.min(23, p.hour || 0));
                if (p.account !== undefined) {
                    if (p.account) { const a = findAccount(c.state, p.account, 'payload.account'); if ('refuse' in a) return a; x.account = a.id; } else x.account = null;
                }
                if (p.autopay !== undefined) x.autopay = p.autopay;
                if (p.debt !== undefined) {
                    if (p.debt) { const d = findOne(c.state.debts, p.debt, 'debt', 'payload.debt'); if ('refuse' in d) return d; x.debt = d.id; } else x.debt = null;
                }
                if (p.graceDays !== undefined) x.graceDays = Math.max(0, p.graceDays || 0);
                if (p.noticeDays !== undefined) x.noticeDays = Math.max(0, Math.min(28, p.noticeDays || 0));
                if (p.min !== undefined) x.min = p.min;
                if (x.min && !x.debt) return no('payload.min', 'a minimum-payment bill needs its debt', 'invalid');
                if (p.owner !== undefined) { const o = owner(c, p.owner, 'payload.owner'); if ('refuse' in o) return o; x.owner = o.id; }
                if (!x.cents) return no('payload.cents', 'missing cents', 'invalid');
                if (p.next !== undefined) { const t = stamp(p.next); if (!t) return no('payload.next', 'next must be a time like 2026-10-05T09:15', 'invalid'); x.next = t; }
                else x.next = nextDue(x as Bill, addMinutes(b.now, -1));
                b.put('bills', x as Bill, id);
                return emit('money.billSet', b);
            },
        },
        'money.pass': {
            summary: 'Bills that have come in and interest or market moves of each month that began, from one time to another (the engine, when the clock moves).',
            schema: 1, payload: z.strictObject({ from: Time, to: Time }), permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string }) => {
                const b = new Book(c.state, nowOf(c.read));
                runBills(b, p.from, p.to, c.newId);
                runGrowth(b, p.from, p.to);
                const patch = b.patch();
                return Object.keys(patch).length ? { events: [{ type: 'money.passed', data: patch }] } : {};
            },
        },
    },
    events: Object.fromEntries(([
        ['money.opened', 'An account was opened.'], ['money.updated', 'An account was changed by hand.'], ['money.paid', 'Money went in or out of an account.'], ['money.posted', 'Another part of the story posted money to an account.'],
        ['money.debtSet', 'A debt was set.'], ['money.debtRemoved', 'A debt was forgotten.'], ['money.splitSet', 'An income split was set, and shared out what was there.'],
        ['money.growthSet', 'How an account grows was set.'], ['money.billSet', 'A recurring bill was set.'], ['money.passed', 'Time passed: bills came in, interest was paid, markets moved.'],
    ] as const).map(([type, summary]) => [type, { summary, data: Patch, reduce: (s: State, d: Patch) => apply(s, d) }])),
    selectors: {
        state: s => s,
        accounts: s => Object.values(s.accounts),
        account: (s, id: string) => s.accounts[id] ?? null,
        ledger: s => s.ledger,
        debts: s => Object.values(s.debts),
        bills: s => Object.values(s.bills),
        splits: s => Object.values(s.splits),
        /** An account by id or name, for other modules: { id } or a refusal. */
        find: (s, ref: string, field: string) => findAccount(s, ref, field),
        /** Whether time passing can change anything here (bills to come in, accounts that grow). */
        busy: s => Object.values(s.bills).some(b => b.next) || Object.values(s.accounts).some(a => a.growth),
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Bills come in, interest is paid and markets move as time passes.', react: (c, d: { minutes: number }) => { if (!c.read.select<boolean>('money', 'busy')) return []; const to = nowOf(c.read); return [op('money.pass', { from: addMinutes(to, -d.minutes), to })]; } },
        { on: 'clock.set', summary: 'Bills come in, interest is paid and markets move as time passes.', react: (c, d: { minute: number; from: number }) => (d.minute > d.from && c.read.select<boolean>('money', 'busy') ? [op('money.pass', { from: addMinutes(c.read.select<string>('clock', 'start'), d.from), to: nowOf(c.read) })] : []) },
    ],
    invariants: s => [
        ...Object.entries(s.accounts).filter(([k, x]) => k !== x.id).map(([k]) => `account ${k} is filed under the wrong id`),
        ...Object.entries(s.debts).filter(([k, x]) => k !== x.id).map(([k]) => `debt ${k} is filed under the wrong id`),
        ...Object.entries(s.bills).filter(([k, x]) => k !== x.id).map(([k]) => `bill ${k} is filed under the wrong id`),
        ...Object.entries(s.splits).filter(([k, x]) => k !== x.account || !s.accounts[k]).map(([k]) => `the split of ${k} is not on its account`),
        ...Object.values(s.bills).filter(b => b.account && !s.accounts[b.account]).map(b => `bill ${b.id} pays from a missing account`),
        ...s.ledger.filter(e => !s.accounts[e.account]).map(e => `a ledger line names a missing account ${e.account}`),
    ],
    modelView: s => ({
        accounts: Object.values(s.accounts).map(a => ({ id: a.id, name: a.name, owner: a.owner, cents: a.cents })),
        debts: Object.values(s.debts).map(d => ({ id: d.id, name: d.name, cents: d.cents, due: d.due })),
    }),
    modelFields: ['accounts', 'debts'],
    examples: [
        { name: 'a checking account', ops: [op('money.account', { name: 'Checking', cents: 125000 })], expect: 'ok' },
        { name: 'the story cannot open accounts', role: 'model', ops: [op('money.account', { name: 'Offshore' })], expect: 'forbidden' },
        { name: 'paying for coffee', setup: [op('money.account', { name: 'Checking', cents: 2000 })], ops: [op('money.pay', { account: 'Checking', cents: -450, memo: 'coffee' })], role: 'model', expect: 'ok' },
        { name: 'nothing moved', setup: [op('money.account', { name: 'Checking' })], ops: [op('money.pay', { account: 'Checking', cents: 0 })], expect: 'invalid' },
        { name: 'no such account', ops: [op('money.pay', { account: 'Savings', cents: 100 })], expect: 'not_found' },
        { name: 'a credit card', ops: [op('money.debt', { debt: 'Visa', cents: 84000, min: 3500, due: '2026-01-20T09:00' })], expect: 'ok' },
        { name: 'rent on the 1st, paid automatically', setup: [op('money.account', { name: 'Checking', cents: 300000 })], ops: [op('money.bill', { name: 'Rent', cents: 145000, day: 1, account: 'Checking', autopay: true })], expect: 'ok' },
        { name: 'a bill needs its day', ops: [op('money.bill', { name: 'Gym', cents: 4000 })], expect: 'invalid' },
        { name: 'savings earn on the 1st', setup: [op('money.account', { name: 'Savings', cents: 1000000 }), op('money.grow', { account: 'Savings', kind: 'savings', apy: 4.5 })], ops: [op('clock.advance', { minutes: 44640 })], expect: 'ok' },
        { name: 'half of what comes in to savings', setup: [op('money.account', { name: 'Channel', cents: 0 }), op('money.account', { name: 'Savings' })], ops: [op('money.split', { account: 'Channel', shares: [{ to: 'Savings', pct: 50 }] })], expect: 'ok' },
        { name: 'a split never comes back', setup: [op('money.account', { name: 'Channel' })], ops: [op('money.split', { account: 'Channel', shares: [{ to: 'Channel', pct: 50 }] })], expect: 'refused' },
        { name: 'a balance set by hand', setup: [op('money.account', { name: 'Checking' })], ops: [op('money.update', { account: 'Checking', cents: 50000 })], expect: 'ok' },
        { name: 'a debt paid off and forgotten', setup: [op('money.debt', { debt: 'Loan from Jo', cents: 2000 })], ops: [op('money.removeDebt', { debt: 'Loan from Jo' })], expect: 'ok' },
        { name: 'an investment account', setup: [op('money.account', { name: 'Brokerage', cents: 500000 })], ops: [op('money.grow', { account: 'Brokerage', kind: 'invest' })], expect: 'ok' },
        { name: 'interest has its limits', setup: [op('money.account', { name: 'Savings' })], ops: [op('money.grow', { account: 'Savings', kind: 'savings', apy: 40 })], expect: 'invalid' },
        { name: 'only rules post lines', setup: [op('money.account', { name: 'Checking' })], ops: [op('money.post', { account: 'Checking', cents: 9600, memo: 'Barista: 6 h' })], expect: 'forbidden' },
        { name: 'only the engine runs time', ops: [op('money.pass', { from: '2026-01-01T09:00:00', to: '2026-02-01T09:00:00' })], expect: 'forbidden' },
    ],
};

/** 1.1.0: money a business or a platform pays in, at the moment it lands, shared out at once by an income split. */
export const money110: ModuleDef<State> = {
    ...money, version: '1.1.0',
    commands: {
        ...money.commands,
        'money.credit': {
            summary: 'Money that lands in an account at a moment (now if not given), such as a platform\'s payout, shared out at once by the account\'s income split (the engine and other modules).',
            schema: 1, payload: z.strictObject({ account: z.string().min(1), cents: z.number().int().min(1).max(1e11), memo: Text(200), at: Time.optional() }), permissions: ['system'],
            plan: (c: Ctx, p: { account: string; cents: number; memo: string; at?: string }) => {
                if (!c.state.accounts[p.account]) return no('payload.account', `Unknown account "${p.account}"`, 'not_found');
                const b = new Book(c.state, p.at ?? nowOf(c.read));
                b.move(p.account, p.cents, p.memo);
                runSplit(b, p.account);
                return emit('money.paid', b);
            },
        },
    },
    examples: [...money.examples, { name: 'only the engine credits', ops: [op('money.credit', { account: 'x1', cents: 100, memo: 'x' })], expect: 'forbidden' }],
    migration: { summary: 'Up from 1.0.0: the same accounts; money.credit is new. Down: the same.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) },
};
