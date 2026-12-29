// What waits for the owner. For reading only: deciding needs a preview in words, which comes with the review screen (P10.3).
import { useEffect, useState } from 'react';
import type { ReviewItem } from '@cn2/contracts';
import { reviewsOf } from '../protocol/api.ts';

const KIND: Record<ReviewItem['kind'], string> = { held: 'A change was held back', conflict: 'Something does not fit', untracked: 'A reply was not read for changes', suggestion: 'A suggestion' };

export function Waiting({ story, count, head }: { story: string; count: number | null; head: string }) {
    const [items, set] = useState<ReviewItem[] | 'failed' | null>(null);
    useEffect(() => { let on = true; reviewsOf(story).then(x => { if (on) set(x); }, () => { if (on) set('failed'); }); return () => { on = false; }; }, [story, count, head]);
    if (items === null) return <p className="muted">Loading…</p>;
    if (items === 'failed') return <p className="muted">These could not be loaded.</p>;
    if (!items.length) return <p className="muted">Nothing waits for you.</p>;
    return (
        <div className="here">
            <p className="muted small">None of this has changed the story. Deciding on it from here is still being built.</p>
            <ul>{items.map(x => <li key={x.id} data-testid="waiting"><strong>{KIND[x.kind]}</strong><span>{x.why}</span>{x.quote && <q className="muted">{x.quote}</q>}</li>)}</ul>
        </div>
    );
}
