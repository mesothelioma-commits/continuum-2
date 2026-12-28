// Scoped memory records and their sources (P07.1, docs/MEMORY-ARCHITECTURE.md). A branch's memory records are a
// projection of its history as it stands: every fact, belief and memory the knowledge and memory modules hold, with the
// event that last set it (its sequence number and id), the story time it was learned, who knows it, who may be shown it,
// and how it was learned. Nothing here is stored as truth: the records are rebuilt from the history at any time, so an
// undone or corrected event leaves no record, and a fork sees only its own history. A derived thing (a summary, an
// index entry, a cache) keeps the fingerprints of the records it used; when one changes or goes, it is stale
// (`staleCitations`), and is not used again. Pure: no clock, storage or randomness.
import {
    canonical, effective, emptyState, replay, runtime,
    type Catalog, type EventBody, type HistoryEvent, type State,
} from '@cn2/core';

/** Which story and branch a record belongs to. A record is never read in another scope. */
export type Scope = Readonly<{ story: string; branch: string }>;
export type RecordKind = 'fact' | 'belief' | 'memory';
/** canonical: true in the story. believed / inferred: someone's belief, sure or suspected. outdated: true once, no longer. disputed: marked wrong. */
export type Status = 'canonical' | 'believed' | 'inferred' | 'disputed' | 'outdated';
export type Channel = 'stated' | 'told' | 'overheard' | 'saw' | 'felt' | 'read' | 'guessed' | 'believed' | 'remembered';
/** Who may be shown a record: everyone in the story, the story's own view only (the narrator), or the people listed. */
export type Audience = 'all' | 'story' | readonly string[];
/** How one person came to know a fact. */
export type Receipt = Readonly<{ channel: Channel; from: string | null; at: string | null }>;

export type MemoryRecord = Readonly<{
    /** Permanent: the same thing keeps its id through every rebuild. An outdated version adds @seq. */
    id: string;
    kind: RecordKind;
    scope: Scope;
    text: string;
    status: Status;
    /** Whom it is about (an actor id), if anyone. */
    subject: string | null;
    /** For a belief, the believer; for a fact or memory, null (the story's own record). */
    knower: string | null;
    audience: Audience;
    /** For a fact known to some, how each came to know it. */
    receipts: Readonly<Record<string, Receipt>>;
    /** The event that last set it, and the first that made it. */
    source: Readonly<{ event: string; seq: number }>;
    firstSeq: number;
    /** How many times it changed. */
    revision: number;
    /** Story time: when it became true or was learned, and when it stopped holding (null: still holds). */
    validFrom: string | null;
    validTo: string | null;
    /** 0–1: how far it can be relied on. */
    reliability: number;
    /** 1–5: how much it matters. */
    salience: number;
    /** Always given, whatever the ranking: a fact tagged core, a pinned memory. */
    mandatory: boolean;
    /** Kept and searchable but not given by default (an archived memory). */
    archived: boolean;
    /** Marked wrong (a belief known to be false), or not known. */
    wrong: boolean | null;
    /** The record this version replaced (an outdated version's id), if any. */
    supersedes: string | null;
    /** People the record names or concerns, besides its subject. */
    related: readonly string[];
    keys: readonly string[];
    tags: readonly string[];
    /** Changes whenever anything a reader could rely on changes. */
    fingerprint: string;
}>;

/** Something that went: taken out or corrected by hand, or ended. Its words are not kept. */
export type Revocation = Readonly<{ id: string; seq: number; why: 'forgotten' | 'corrected' | 'removed' }>;

export type RecordStore = Readonly<{
    scope: Scope;
    /** The history position the records stand at. */
    head: number;
    records: ReadonlyMap<string, MemoryRecord>;
    revoked: readonly Revocation[];
    /** Actor names, for finding people by name. */
    names: Readonly<Record<string, string>>;
    /** The story time at the head. */
    now: string | null;
}>;

/** 64-bit FNV-1a of a string, as 16 hex digits. */
export function hash64(text: string): string {
    let h = 0xcbf29ce484222325n;
    for (let i = 0; i < text.length; i++) h = BigInt.asUintN(64, (h ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n);
    return h.toString(16).padStart(16, '0');
}

type Fact = { id: string; name: string; knownBy: 'all' | string[]; at: string; tags: string[]; keys: string[]; about?: string; until?: string; learned?: Record<string, { from?: string; how?: string; at: string }> };
type Belief = { id: string; who: string; name: string; certainty: 'suspects' | 'believes' | 'sure'; source: string; wrong: boolean | null; truth: string; fact: string | null; at: string; from?: string; outdated?: true };
type Memory = { id: string; at: string; name: string; weight: number; about?: string[]; pinned?: true; archived?: true };
type Slices = { facts: Record<string, Fact>; beliefs: Record<string, Belief>; memories: readonly Memory[] };

const NOOP: EventBody = { type: 'lines.imported', lines: [] };
/** The history as it stands: undone events and undo or correction markers become nothing, corrected events their replacement. */
export function asItStands(events: readonly HistoryEvent[]): HistoryEvent[] {
    const { undone, corrected } = effective(events);
    return events.map(e => {
        if (undone.has(e.seq) || e.body.type === 'event.undone' || e.body.type === 'event.corrected') return { ...e, body: NOOP };
        const fix = corrected.get(e.seq);
        if (!fix) return e;
        return { ...e, body: fix.events ? { type: 'module', ops: [...(fix.operations ?? [])], events: [...fix.events] } : { type: 'world', ops: [...(fix.ops ?? [])] } };
    });
}

function select<T>(cat: Catalog, s: State, module: string, selector: string, ...args: unknown[]): T | null {
    const m = runtime(cat, s.bundle).active.get(module);
    const f = m?.def.selectors[selector];
    return f ? (f(s.world[module], ...args) as T) : null;
}
function slices(s: State): Slices {
    const k = s.world['knowledge'] as { facts?: Record<string, Fact>; beliefs?: Record<string, Belief> } | undefined;
    const m = s.world['memory'] as { memories?: Memory[] } | undefined;
    return { facts: k?.facts ?? {}, beliefs: k?.beliefs ?? {}, memories: m?.memories ?? [] };
}
const CHANNEL: Record<string, Channel> = { told: 'told', overheard: 'overheard', saw: 'saw', felt: 'felt', read: 'read', guessed: 'guessed' };
const corrections = (body: EventBody, prefix: string) =>
    body.type === 'module' ? body.events.filter(e => e.type === `${prefix}.gone` && (e.data as { why?: string }).why === 'corrected').length : 0;

function fingerprintOf(r: Omit<MemoryRecord, 'fingerprint'>): string {
    const { source: _s, scope: _c, revision: _r, ...meaning } = r;
    return hash64(canonical(meaning));
}
const finish = (r: Omit<MemoryRecord, 'fingerprint'>): MemoryRecord => Object.freeze({ ...r, fingerprint: fingerprintOf(r) });

function factRecord(scope: Scope, f: Fact, src: { event: string; seq: number }, first: number, revision: number, validTo: string | null, supersedes: string | null): MemoryRecord {
    const receipts: Record<string, Receipt> = {};
    if (f.knownBy !== 'all') for (const who of f.knownBy) {
        const l = f.learned?.[who];
        receipts[who] = { channel: l?.how ? CHANNEL[l.how] ?? 'told' : 'stated', from: l?.from ?? null, at: l?.at ?? f.at };
    }
    const until = f.until && f.until !== 'scene' ? f.until : null;
    return finish({
        id: `fact:${f.id}`, kind: 'fact', scope, text: f.name, status: 'canonical', subject: f.about ?? null, knower: null,
        audience: f.knownBy === 'all' ? 'all' : [...f.knownBy].sort(), receipts, source: src, firstSeq: first, revision, validFrom: f.at,
        validTo: validTo ?? until, reliability: 1, salience: f.tags.includes('core') ? 5 : 3, mandatory: f.tags.includes('core'), archived: false,
        wrong: null, supersedes, related: [], keys: [...f.keys], tags: [...f.tags],
    });
}
function beliefRecord(scope: Scope, b: Belief, src: { event: string; seq: number }, first: number, revision: number): MemoryRecord {
    const status: Status = b.outdated ? 'outdated' : b.wrong ? 'disputed' : b.certainty === 'suspects' ? 'inferred' : 'believed';
    return finish({
        id: `belief:${b.id}`, kind: 'belief', scope, text: b.name, status, subject: null, knower: b.who, audience: [b.who],
        receipts: { [b.who]: { channel: b.source === 'saw' ? 'saw' : b.source === 'told' ? 'told' : b.source === 'heard' ? 'overheard' : b.source === 'guess' ? 'guessed' : b.outdated ? 'remembered' : 'believed', from: b.from ?? null, at: b.at } },
        source: src, firstSeq: first, revision, validFrom: b.at, validTo: null,
        reliability: b.wrong ? 0 : b.certainty === 'sure' ? 0.9 : b.certainty === 'believes' ? 0.7 : 0.4,
        salience: b.certainty === 'sure' ? 4 : b.certainty === 'believes' ? 3 : 2, mandatory: false, archived: false, wrong: b.wrong,
        supersedes: b.fact ? `fact:${b.fact}` : null, related: b.from ? [b.from] : [], keys: [], tags: [],
    });
}
function memoryRecord(scope: Scope, m: Memory, src: { event: string; seq: number }, first: number, revision: number): MemoryRecord {
    return finish({
        id: `memory:${m.id}`, kind: 'memory', scope, text: m.name, status: 'canonical', subject: m.about?.[0] ?? null, knower: null, audience: 'story',
        receipts: {}, source: src, firstSeq: first, revision, validFrom: m.at, validTo: null, reliability: 1, salience: m.weight,
        mandatory: !!m.pinned, archived: !!m.archived, wrong: null, supersedes: null, related: [...(m.about ?? []).slice(1)], keys: [], tags: [],
    });
}

/**
 * Build a branch's memory records from its whole history (in order). The same history always gives the same records,
 * ids and fingerprints.
 */
export function buildRecords(cat: Catalog, scope: Scope, events: readonly HistoryEvent[]): RecordStore {
    const clean = asItStands(events);
    const records = new Map<string, MemoryRecord>();
    const revoked: Revocation[] = [];
    const first = new Map<string, number>();
    let s = emptyState(cat);
    for (const e of clean) {
        const before = s;
        s = replay(cat, [e], before);
        if (s.world['knowledge'] === before.world['knowledge'] && s.world['memory'] === before.world['memory']) continue;
        const a = slices(before), b = slices(s);
        const src = { event: e.id, seq: e.seq };
        const now = select<string>(cat, s, 'clock', 'at');
        const firstOf = (id: string) => { if (!first.has(id)) first.set(id, e.seq); return first.get(id)!; };
        const rev = (id: string) => (records.get(id)?.revision ?? -1) + 1;
        const corrected = corrections(e.body, 'knowledge') > 0;
        // Facts: new, changed (in the story: the old version stays, outdated; corrected by hand: it goes), taken out.
        for (const [id, f] of Object.entries(b.facts)) {
            if (a.facts[id] === f) continue;
            const key = `fact:${id}`, was = records.get(key);
            let supersedes: string | null = was?.supersedes ?? null;
            if (was && was.text !== f.name) {
                if (corrected) revoked.push({ id: key, seq: e.seq, why: 'corrected' });
                else { const old = finish({ ...was, id: `${key}@${e.seq}`, status: 'outdated', validTo: now }); records.set(old.id, old); supersedes = old.id; }
            }
            records.set(key, factRecord(scope, f, src, firstOf(key), rev(key), null, supersedes));
        }
        for (const id of Object.keys(a.facts)) if (!(id in b.facts)) { records.delete(`fact:${id}`); revoked.push({ id: `fact:${id}`, seq: e.seq, why: 'forgotten' }); }
        for (const [id, x] of Object.entries(b.beliefs)) {
            if (a.beliefs[id] === x) continue;
            const key = `belief:${id}`;
            records.set(key, beliefRecord(scope, x, src, firstOf(key), rev(key)));
        }
        for (const id of Object.keys(a.beliefs)) if (!(id in b.beliefs)) { records.delete(`belief:${id}`); revoked.push({ id: `belief:${id}`, seq: e.seq, why: 'removed' }); }
        if (a.memories !== b.memories) {
            const old = new Map(a.memories.map(m => [m.id, m]));
            for (const m of b.memories) {
                const o = old.get(m.id);
                if (o === m) continue;
                const key = `memory:${m.id}`;
                if (o && o.name !== m.name) revoked.push({ id: key, seq: e.seq, why: 'corrected' });
                records.set(key, memoryRecord(scope, m, src, firstOf(key), rev(key)));
            }
            const kept = new Set(b.memories.map(m => m.id));
            // Taken out by hand is forgotten; let go because too many are kept is only removed.
            const byHand = new Set(e.body.type === 'module' ? e.body.events.filter(x => x.type === 'memory.removed').map(x => (x.data as { id: string }).id) : []);
            for (const m of a.memories) if (!kept.has(m.id)) { records.delete(`memory:${m.id}`); revoked.push({ id: `memory:${m.id}`, seq: e.seq, why: byHand.has(m.id) ? 'forgotten' : 'removed' }); }
        }
    }
    const names: Record<string, string> = {};
    for (const a of select<Array<{ id: string; name: string }>>(cat, s, 'actor', 'all') ?? []) names[a.id] = a.name;
    return Object.freeze({ scope, head: s.seq, records, revoked, names, now: select<string>(cat, s, 'clock', 'at') });
}

/** A record as a derived thing cites it: which, and in which version. */
export type Citation = Readonly<{ id: string; fingerprint: string }>;
export const cite = (r: MemoryRecord): Citation => ({ id: r.id, fingerprint: r.fingerprint });

/**
 * Which citations no longer hold in this store: the record is gone (taken out, corrected, undone, or not in this
 * branch) or has changed. A derived thing with any is stale and must not be used.
 */
export function staleCitations(store: RecordStore, cited: readonly Citation[]): Citation[] {
    return cited.filter(c => store.records.get(c.id)?.fingerprint !== c.fingerprint);
}
