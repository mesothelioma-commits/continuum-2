// Retrieval (P07.3, docs/MEMORY-ARCHITECTURE.md "Retrieve"): find the records that answer a question, for one viewer.
// Privacy comes first: the viewer's records are chosen (view.ts visibleTo) before anything is counted, compared,
// embedded or ranked, so nothing private to someone else can reach a ranker, an embedding provider or a statistic.
// Then: words (each query word's weight by how rare it is among the viewer's records; a misspelt word matches a close
// one), people by identity (a full name picks one person; a first name two people share picks both, never merging
// them), optional similarity of meaning (an Embedder: the local one here, or a provider's), recency, importance, the
// people in the scene, and open promises. Records that must always be given (a core fact, a pinned memory) bypass the
// threshold. Duplicates collapse only when the words and the person are the same. Every hit says why it was chosen;
// "no-match" is an answer. Pure: no clock, storage or randomness (the caller gives the time).
import type { MemoryRecord, RecordStore } from './records.ts';
import { visibleTo, type Viewer, type Visible } from './view.ts';

/** Turns texts into vectors. A provider's embedder is optional; it is only ever given texts the viewer may see. */
export type Embedder = Readonly<{ id: string; dim: number; embed: (texts: readonly string[]) => number[][] }>;
export type Query = Readonly<{
    text: string;
    viewer: Viewer;
    /** Story time now (recency); the store's head time if not given. */
    now?: string | null;
    /** People in the scene now (actor ids). */
    present?: readonly string[];
    /** At most this many hits (mandatory ones count). */
    limit?: number;
    /** At most this many characters of record text in all. */
    budget?: number;
    /** Archived memories too (kept and searchable, not given by default). */
    archived?: boolean;
    /** Outdated versions too (what was so once). */
    history?: boolean;
}>;
export type Hit = Readonly<{ record: Visible; score: number; mandatory: boolean; why: readonly string[] }>;
export type Retrieval = Readonly<{
    outcome: 'found' | 'no-match';
    hits: readonly Hit[];
    /** Records the viewer may see, and how many were left out before ranking because they may not. */
    considered: number;
    withheld: number;
    /** Hits left out by the limit or the budget. */
    cut: number;
}>;
export type Options = Readonly<{
    embedder?: Embedder;
    /** Vectors kept between queries, by record fingerprint (so a changed record is embedded again). */
    cache?: Map<string, number[]>;
    /** Scores at or above this answer the question (0–1). */
    threshold?: number;
    /** Called with exactly what is ranked: for tests and traces. */
    onRank?: (candidates: readonly Visible[]) => void;
}>;

const STOP = new Set(('a an the and or but of to in on at for from by with about into onto over under is are was were be been being am do does did has have had ' +
    'i me my mine we us our you your he him his she her it its they them their this that these those there here what which who whom whose when where why how ' +
    'not no yes so than then just also very can could would should will shall may might must any some all each every again know knows knew remember tell told ' +
    'said say says does anything something thing things up doing done happen happened happening lately recently news going been ' +
    'anyone someone everyone nobody').split(/\s+/));
/** Irregular forms read as their plain verb, so "sold" answers "sell". */
const IRREGULAR: Record<string, string> = Object.fromEntries(('sold:sell told:tell said:say went:go gone:go bought:buy left:leave made:make took:take taken:take gave:give given:give ' +
    'kept:keep found:find lost:lose paid:pay met:meet broke:break broken:break wrote:write written:write ran:run came:come saw:see seen:see knew:know known:know ' +
    'hid:hide hidden:hide stole:steal stolen:steal sent:send spent:spend built:build caught:catch thought:think brought:bring fell:fall fallen:fall drove:drive ' +
    'driven:drive ate:eat eaten:eat swam:swim sang:sing sung:sing won:win felt:feel heard:hear held:hold slept:sleep').split(' ').map(x => x.split(':') as [string, string]));
const fold = (w: string) => IRREGULAR[w] ?? (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
export const words = (text: string): string[] => (text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s\b/g, '').match(/[a-z0-9]+/g) ?? []).map(fold);
const content = (text: string) => words(text).filter(w => !STOP.has(w));

/** Edit distance, stopping past `max`. */
function within(a: string, b: string, max: number): boolean {
    if (Math.abs(a.length - b.length) > max) return false;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? 0 : 1)));
            cur.push(v);
            if (v < best) best = v;
        }
        if (best > max) return false;
        prev = cur;
    }
    return prev[b.length]! <= max;
}
const slack = (w: string) => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0);

/** The local embedder: hashed character trigrams of the words, 256 dimensions, unit length. Offline and deterministic. */
export const localEmbedder: Embedder = {
    id: 'local-trigram-256', dim: 256,
    embed: texts => texts.map(t => {
        const v = new Array<number>(256).fill(0);
        for (const w of content(t)) {
            const g = `#${w}#`;
            for (let i = 0; i + 3 <= g.length; i++) {
                let h = 2166136261;
                for (const ch of g.slice(i, i + 3)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
                v[h % 256]! += 1;
            }
        }
        const n = Math.hypot(...v) || 1;
        return v.map(x => x / n);
    }),
};
const cosine = (a: readonly number[], b: readonly number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0);

type Person = { id: string; full: string[]; first: string };
function peopleIn(store: RecordStore, q: string[]): { ids: Set<string>; nameWords: Set<string>; why: string[] } {
    const people: Person[] = Object.entries(store.names).map(([id, name]) => ({ id, full: words(name), first: words(name)[0] ?? '' }));
    const ids = new Set<string>(), nameWords = new Set<string>(), why: string[] = [];
    const joined = ` ${q.join(' ')} `;
    // A full name picks one person; then a first name alone is not read again for someone else.
    const fullHits = people.filter(p => p.full.length > 1 && joined.includes(` ${p.full.join(' ')} `));
    for (const p of fullHits) { ids.add(p.id); p.full.forEach(w => nameWords.add(w)); why.push(`${p.full.join(' ')} by name`); }
    for (const p of people) {
        if (ids.has(p.id) || !p.first || nameWords.has(p.first) || !q.includes(p.first)) continue;
        if (fullHits.some(f => f.first === p.first)) continue;
        ids.add(p.id);
        why.push(people.filter(x => x.first === p.first).length > 1 ? `"${p.first}" could be ${p.full.join(' ')}` : `${p.full.join(' ')} by name`);
    }
    for (const p of people) if (ids.has(p.id)) nameWords.add(p.first);
    return { ids, nameWords, why };
}
const DAY = 1440;
const minutes = (a: string, b: string) => (Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 60000;

/** Find what answers `q.text` for `q.viewer`. */
export function retrieve(store: RecordStore, q: Query, opts: Options = {}): Retrieval {
    // 1. The viewer's records, before anything else looks at them.
    const all = store.records.size;
    let pool = visibleTo(store, q.viewer);
    const withheld = all - pool.length;
    pool = pool.filter(r => (q.archived || !r.archived) && (q.history || r.status !== 'outdated'));
    opts.onRank?.(pool);
    const now = q.now ?? store.now;
    const qw = content(q.text);
    const who = peopleIn(store, words(q.text));
    const topic = qw.filter(w => !who.nameWords.has(w));
    // 2. Word weights from the viewer's records only.
    const docs = pool.map(r => new Set(content(`${r.text} ${r.keys.join(' ')}`)));
    const vocab = new Set(docs.flatMap(d => [...d]));
    const df = (w: string) => docs.reduce((n, d) => n + (d.has(w) ? 1 : 0), 0);
    const idf = (w: string) => Math.log(1 + (pool.length + 1) / (df(w) + 0.5));
    const near = new Map<string, string[]>();
    for (const w of qw) near.set(w, vocab.has(w) ? [w] : [...vocab].filter(v => slack(w) > 0 && v[0] === w[0] && within(w, v, slack(w))));
    const qWeight = qw.reduce((s, w) => s + idf(w), 0) || 1;
    // 3. Meaning, if asked for: only the viewer's records are embedded.
    let sem: number[] | null = null;
    if (opts.embedder && qw.length) {
        const e = opts.embedder, cache = opts.cache ?? new Map<string, number[]>();
        const missing = pool.filter(r => !cache.has(`${e.id}:${r.fingerprint}`));
        const vecs = missing.length ? e.embed(missing.map(r => r.text)) : [];
        missing.forEach((r, i) => cache.set(`${e.id}:${r.fingerprint}`, vecs[i]!));
        const qv = e.embed([q.text])[0]!;
        sem = pool.map(r => Math.max(0, cosine(qv, cache.get(`${e.id}:${r.fingerprint}`)!)));
    }
    const threshold = opts.threshold ?? 0.3;
    const scored: Hit[] = [];
    for (const [i, r] of pool.entries()) {
        const why: string[] = [];
        let lex = 0;
        const matched: string[] = [];
        for (const w of qw) {
            const n = near.get(w)!;
            if (n.includes(w) && docs[i]!.has(w)) { lex += idf(w); matched.push(w); }
            else { const f = n.find(v => docs[i]!.has(v)); if (f) { lex += 0.7 * idf(w); matched.push(`${w}≈${f}`); } }
        }
        const lexical = lex / qWeight;
        if (matched.length) why.push(`words: ${matched.join(', ')}`);
        const meaning = sem ? sem[i]! : 0;
        if (meaning >= 0.35) why.push(`similar meaning (${meaning.toFixed(2)})`);
        const about = [...who.ids].filter(id => r.subject === id || r.related.includes(id) || r.knower === id || words(r.text).includes(words(store.names[id] ?? '')[0] ?? '\u0000'));
        if (about.length) why.push(...who.why.filter(w => about.some(id => w.includes(words(store.names[id] ?? '').join(' ')))));
        // Topic words beyond the names decide; a question only about people takes what concerns them.
        const topicMatched = topic.filter(w => near.get(w)!.some(v => docs[i]!.has(v))).length;
        const topicHit = topic.length ? topicMatched > 0 : about.length > 0;
        // Meaning re-orders what the words found; alone it answers only when it is strong.
        const relevance = Math.min(1, lexical + (sem ? 0.25 * meaning : 0));
        const byMeaning = sem !== null && meaning >= 0.6;
        const age = now && r.validFrom ? Math.max(0, minutes(r.validFrom, now)) / DAY : null;
        const recency = age === null ? 0 : Math.pow(0.5, age / 30);
        const scene = q.present?.some(p => r.subject === p || r.related.includes(p)) ? 1 : 0;
        const promise = r.tags.includes('promise') ? 1 : 0;
        const score = Number((0.62 * relevance + 0.18 * (about.length ? 1 : 0) + 0.08 * ((r.salience - 1) / 4) + 0.04 * recency + 0.04 * scene + 0.04 * promise - (r.status === 'outdated' ? 0.1 : 0)).toFixed(4));
        // Of two or more topic words, most must match (two of two or three, three of four or five): one shared word is not an answer.
        const most = topic.length < 2 || topicMatched >= Math.ceil(topic.length * 0.6);
        const answers = ((topicHit && most && (lexical >= 0.25 || (!topic.length && about.length > 0))) || byMeaning) && score >= threshold;
        if (r.mandatory) why.push(r.kind === 'memory' ? 'pinned' : 'a core fact');
        if (!answers && !r.mandatory) continue;
        if (r.via && r.via.channel !== 'stated') why.push(`learned: ${r.via.channel}${r.via.from ? ` (from ${store.names[r.via.from] ?? r.via.from})` : ''}${r.via.at ? ` at ${r.via.at}` : ''}`);
        if (age !== null && age >= 30) why.push(`${Math.round(age / 30)} month${Math.round(age / 30) === 1 ? '' : 's'} ago`);
        if (r.status !== 'canonical') why.push(r.status === 'outdated' ? `no longer so (until ${r.validTo})` : r.wrong ? 'a belief, marked wrong' : `a belief (${r.status})`);
        scored.push({ record: r, score, mandatory: r.mandatory && !answers, why });
    }
    // 4. One of each: the same words about the same person are one hit; two people with the same name stay two.
    scored.sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id));
    const seen = new Set<string>(), unique: Hit[] = [];
    for (const h of scored) {
        const key = `${content(h.record.text).join(' ')}|${h.record.subject ?? ''}|${h.record.knower ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(h);
    }
    // 5. Mandatory first, then by score, within the limit and the budget.
    const ordered = [...unique.filter(h => h.mandatory), ...unique.filter(h => !h.mandatory)];
    const limit = q.limit ?? 8, budget = q.budget ?? 4000;
    const hits: Hit[] = [];
    let used = 0;
    for (const h of ordered) {
        if (hits.length >= limit || (used + h.record.text.length > budget && !h.mandatory)) continue;
        hits.push(h);
        used += h.record.text.length;
    }
    const found = hits.some(h => !h.mandatory);
    return { outcome: found ? 'found' : 'no-match', hits, considered: pool.length, withheld, cut: ordered.length - hits.length };
}
export type { MemoryRecord };
