// What the talk brings to mind (P08.2). Retrieval (retrieve.ts) answers a question, so most of a question's words must
// match; a message in a story is not a question. Here each record a viewer may see is weighed by the rarer words it
// shares with the last lines, then by importance and age, so a prompt with room carries what matters and a prompt
// without it carries what is being talked about. Privacy first, as in retrieval: only the viewer's records are read.
import { memoryContext } from './context.ts';
import type { RecordStore } from './records.ts';
import { words } from './retrieve.ts';
import { visibleTo, type Viewer, type Visible } from './view.ts';

export type Recalled = Readonly<{ record: Visible; near: boolean; why: string }>;
const COMMON = new Set('the and for with from that this they them their then than there here what when where who how about into onto over have has had was were been are is will would could should can not you your his her him she its our out one all any some just very ask say tell know go get come look like want think make take'.split(' ').flatMap(w => words(w)));

/** The viewer's records for this talk, what it brings to mind first. `near` marks those; the rest only fill spare room. */
export function recall(store: RecordStore, viewer: Viewer, talk: string, opts: { now: string | null; present?: readonly string[] }): Recalled[] {
    const pool = visibleTo(store, viewer).filter(r => !r.archived && r.status !== 'outdated');
    if (!pool.length) return [];
    const names = new Set(Object.values(store.names).flatMap(n => words(n)));
    const said = new Set(words(talk).filter(w => w.length > 2 && !COMMON.has(w) && !names.has(w)));
    const answers = new Set(memoryContext(store, { text: talk, viewer, now: opts.now, present: opts.present ?? [], limit: 12 }).lines.flatMap(l => l.cites.map(c => c.id)));
    const docs = pool.map(r => new Set(words(`${r.text} ${r.keys.join(' ')}`)));
    const df = new Map<string, number>();
    for (const d of docs) for (const w of d) df.set(w, (df.get(w) ?? 0) + 1);
    const rare = Math.max(3, pool.length * 0.1);
    const scored = pool.map((record, i) => {
        const hit = [...said].filter(w => docs[i]!.has(w)), weight = hit.reduce((n, w) => n + Math.log(1 + pool.length / df.get(w)!), 0);
        const near = answers.has(record.id) || record.mandatory || hit.length >= 2 || hit.some(w => df.get(w)! <= rare);
        const days = opts.now && record.validFrom ? Math.max(0, Date.parse(`${opts.now}Z`) - Date.parse(`${record.validFrom}Z`)) / 86_400_000 : 365;
        const worth = weight + record.salience / 5 + 0.5 ** (days / 30) / 2 + (record.subject && opts.present?.includes(record.subject) ? 0.3 : 0);
        const why = record.mandatory ? (record.kind === 'memory' ? 'pinned' : 'a core fact') : hit.length ? `words: ${hit.join(', ')}` : near ? 'it answers the message' : 'room to spare';
        return { record, near, why, worth };
    });
    scored.sort((a, b) => Number(b.record.mandatory) - Number(a.record.mandatory) || Number(b.near) - Number(a.near) || b.worth - a.worth || a.record.id.localeCompare(b.record.id));
    return scored.map(({ record, near, why }) => ({ record, near, why }));
}
