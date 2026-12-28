// Who may be shown what (P07.2): a viewer's records, chosen before anything ranks, quotes or sends them. The story's own
// view (the narrator's, the owner's) holds every record; a character's holds only the facts they know, their own beliefs
// (a false belief stays theirs, and never reveals the truth), and the old versions of facts they knew. The story's own
// memories are never in a character's view. A record a viewer may see carries how that viewer came to know it.
import type { Channel, MemoryRecord, Receipt, RecordStore } from './records.ts';

export type Viewer = Readonly<{ kind: 'story' }> | Readonly<{ kind: 'actor'; id: string }>;
declare const VISIBLE: unique symbol;
/** A record chosen for a viewer. Retrieval, ranking and context take only these (P07.3). */
export type Visible = MemoryRecord & Readonly<{ [VISIBLE]: true; via: Receipt | null }>;

/** May this viewer be shown this record? */
export function mayShow(r: MemoryRecord, viewer: Viewer): boolean {
    if (viewer.kind === 'story') return true;
    if (r.audience === 'story') return false;
    if (r.kind === 'belief') return r.knower === viewer.id;
    return r.audience === 'all' || r.audience.includes(viewer.id);
}
const STATED: Receipt = { channel: 'stated' as Channel, from: null, at: null };
/** The records this viewer may be shown, in id order, each with how the viewer came to know it. */
export function visibleTo(store: RecordStore, viewer: Viewer): Visible[] {
    const out: Visible[] = [];
    for (const r of store.records.values()) {
        if (!mayShow(r, viewer)) continue;
        const via = viewer.kind === 'actor' ? r.receipts[viewer.id] ?? (r.audience === 'all' ? STATED : null) : null;
        out.push(Object.freeze({ ...r, via }) as Visible);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
}
