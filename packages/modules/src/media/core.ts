// The media module's working parts: a draft of the module's state that a command changes as v1 changed its state,
// the patch it becomes (one event), refusals thrown as in v1 and turned into the engine's, and what the module asks
// of other modules (proposals). Nothing here reads another module's state except through the Reader.
import type { Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { findPerson, no, op } from '../shared.ts';
import type { State } from './state.ts';

/** A refusal, thrown where v1 called fail(). */
export class Refused extends Error {
    readonly field: string;
    readonly code: Refusal['code'];
    constructor(message: string, field = 'payload', code: Refusal['code'] = 'refused') { super(message); this.field = field; this.code = code; }
}
export const fail = (message: string, field?: string, code?: Refusal['code']): never => { throw new Refused(message, field, code); };

const norm = (s: unknown) => String(s ?? '').normalize('NFKC').replace(/[\u2018\u2019\u201B\u2032`´]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
/** A record by id, "Name [id]", or its name or title (as v1's lookup); null when none; refused when several. */
export function lookup<T extends { id: string; name?: string; title?: string }>(table: Readonly<Record<string, T>>, ref: unknown): string | null {
    if (ref == null || ref === '') return null;
    if (typeof ref !== 'string') return fail(`Expected a name or id, got ${typeof ref}`);
    if (Object.hasOwn(table, ref)) return ref;
    const tagged = ref.match(/\[([^\]]+)\]\s*$/);
    if (tagged && Object.hasOwn(table, tagged[1]!)) return tagged[1]!;
    const key = norm(ref);
    const hits = Object.values(table).filter(r => norm(r.name ?? r.title) === key);
    if (hits.length > 1) return fail(`"${ref}" is ambiguous (${hits.map(h => h.id).join(', ')})`, 'payload', 'ambiguous');
    return hits[0]?.id ?? null;
}
/** A short id from words, unique in a table (v1's newId), for ids inside one record. */
export function localId(table: Readonly<Record<string, unknown>>, words: string): string {
    const base = String(words || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
    let id = base;
    for (let n = 2; Object.hasOwn(table, id); n++) id = `${base}-${n}`;
    return id;
}

/** What a media command works with: the draft state, the time, and the rest of the world through the Reader. */
export class Work {
    s: State;
    readonly now: string;
    readonly proposals: Operation[] = [];
    readonly c: PlanCtx<State>;
    constructor(c: PlanCtx<State>) { this.c = c; this.s = structuredClone(c.state) as State; this.now = c.read.select<string>('clock', 'at'); }
    get read(): Reader { return this.c.read; }
    get model() { return this.c.role === 'model'; }
    newId() { return this.c.newId(); }
    propose(kind: string, payload: unknown, schema = 1) { this.proposals.push(op(kind, payload, schema)); }
    /** Forget what a trial run proposed (a platform definition is checked by making it once on a copy). */
    dropProposals(from = 0) { this.proposals.length = from; }
    /** A person in the story by id, name or first name; refused when unknown. */
    charId(ref: unknown, field = 'payload'): string {
        const f = findPerson(this.read, String(ref ?? ''), field);
        if ('refuse' in f) throw new Refused(f.refuse.code === 'ambiguous' ? f.refuse.message : `Unknown character "${ref}"`, field, f.refuse.code);
        return f.id;
    }
    charOr(ref: unknown): string | null { try { return this.charId(ref); } catch (e) { if (e instanceof Refused && e.code !== 'ambiguous') return null; throw e; } }
    name(id: string | null | undefined): string { return id ? this.read.select<{ name: string } | null>('actor', 'get', id)?.name ?? id : ''; }
    isChar(id: string | null | undefined) { return !!id && this.read.select<boolean>('actor', 'exists', id); }
    player(): string | null { return this.read.has('scene') ? this.read.select<string | null>('scene', 'player') : null; }
    /** An account by id or name (money's); null when none. */
    account(ref: unknown): string | null {
        if (!this.read.has('money') || ref == null || ref === '') return null;
        const f = this.read.select<{ id: string } | { refuse: Refusal }>('money', 'find', String(ref), 'payload');
        if ('id' in f) return f.id;
        if (f.refuse.code === 'ambiguous') throw new Refused(f.refuse.message, 'payload', 'ambiguous');
        return null;
    }
    accountExists(id: string | null | undefined) { return !!id && this.read.has('money') && this.read.select<Array<{ id: string }>>('money', 'accounts').some(a => a.id === id); }
    /** Money that lands in an account at a moment, shared out by its income split (v1's credit). */
    private spent: Record<string, number> = {};
    /** Take money from an account (an ad): the reason it cannot, or null once the debit is proposed. */
    debit(ref: unknown, cents: number, memo: string): string | null {
        const id = this.account(ref);
        if (!id) return 'no account';
        const a = this.read.select<{ name: string; cents: number } | null>('money', 'account', id)!;
        const left = a.cents - (this.spent[id] ?? 0);
        if (left < cents) return `not enough in ${a.name} (${`${left < 0 ? '-' : ''}$${(Math.abs(left) / 100).toFixed(Math.abs(left) % 100 ? 2 : 0)}`})`;
        this.spent[id] = (this.spent[id] ?? 0) + cents;
        this.propose('money.post', { account: id, cents: -Math.round(cents), memo: memo.slice(0, 200), at: this.now });
        return null;
    }
    credit(account: string | null | undefined, cents: number, memo: string, at = this.now): boolean {
        if (!this.accountExists(account)) return false;
        if (cents > 0) this.propose('money.credit', { account, cents: Math.round(cents), memo: memo.slice(0, 200), at });
        return true;
    }
}

/** Run a command's v1-style body on a draft; its changes become one patch event, a refusal the engine's. */
export function run<T>(c: PlanCtx<State>, body: (w: Work) => T) {
    const w = new Work(c);
    try { body(w); } catch (e) { if (e instanceof Refused) return no(e.field, e.message, e.code); throw e; }
    const data = patchOf(c.state, w.s);
    return { events: data ? [{ type: 'media.changed', data }] : [], proposals: w.proposals };
}
const TABLES = ['outlets', 'projects', 'media'] as const;
/** What changed, by record in the tables and whole for the rest. */
export function patchOf(before: State, after: State): Record<string, unknown> | null {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(after) as Array<keyof State>) {
        if ((TABLES as readonly string[]).includes(k)) {
            const a = before[k] as Record<string, unknown>, b = after[k] as Record<string, unknown>;
            const ch: Record<string, unknown> = {};
            for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[id]) !== JSON.stringify(b[id])) ch[id] = b[id] ?? null;
            if (Object.keys(ch).length) out[k] = ch;
        } else if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out[k] = after[k];
    }
    return Object.keys(out).length ? out : null;
}
export function applyPatch(s: State, p: Record<string, unknown>): State {
    const n = { ...s } as Record<string, unknown>;
    for (const [k, v] of Object.entries(p)) {
        if ((TABLES as readonly string[]).includes(k)) {
            const t = { ...(s[k as keyof State] as Record<string, unknown>) };
            for (const [id, r] of Object.entries(v as Record<string, unknown>)) { if (r === null) delete t[id]; else t[id] = r; }
            n[k] = t;
        } else n[k] = v;
    }
    return n as State;
}

// ---------- text and numbers as v1 read them ----------
export const str = (v: unknown, name: string, max = 200, optional = true): string | undefined => {
    if (v == null || v === '') { if (optional) return undefined; return fail(`Missing ${name}`); }
    if (typeof v !== 'string' && typeof v !== 'number') return fail(`${name} must be text`);
    return String(v).trim().slice(0, max);
};
export const num = (v: unknown, name: string, lo: number, hi: number): number => {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) return fail(`${name} must be a number from ${lo} to ${hi}`);
    return n;
};
