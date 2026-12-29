// "Where did this come from?" (U06): the line a fact came with, or that it was set by hand or came with time.
import type { StoryClient, StoryState } from '../protocol/story.ts';
import type { Change, Source } from '@cn2/contracts';
import type { z } from 'zod';
import { dateShort, timeOf } from '../story/when.ts';

export const whenOf = (at: string) => `${dateShort(at)}, ${timeOf(at)}`;
export function From({ source, show }: { source: Source | null; show: (line: string) => void }) {
    if (!source) return <p className="muted small">The story does not say where this came from.</p>;
    const at = source.at ? ` (${whenOf(source.at)})` : '';
    if (source.time) return <p className="muted small">It came with the passing of time{at}.</p>;
    if (!source.story) return <p className="muted small">It was set by hand, not by a line of the story{at}.</p>;
    if (!source.line) return <p className="muted small">The line it came with has been taken out{at}.</p>;
    return <><p className="muted small">It came with a reply{at}.</p><button type="button" className="quiet" onClick={() => show(source.line!)}>Show it in the story</button></>;
}
export function Trail({ changes, show }: { changes: ReadonlyArray<z.infer<typeof Change>>; show: (line: string) => void }) {
    return <ol className="trail">{changes.map((c, i) => <li key={i}><span>{c.text}</span>{c.at && <span className="muted small">{whenOf(c.at)}</span>}{c.source.story && !c.source.time && !c.source.line && <span className="muted small">Source line unavailable.</span>}{c.source.line && <button type="button" className="quiet" aria-label={`Show it in the story: ${c.text}`} onClick={() => show(c.source.line!)}>Show it in the story</button>}</li>)}</ol>;
}

const feedback = {
    looking: 'Finding the source…',
    found: 'Source · Current words.',
    cached: 'Saved copy · The source may have changed.',
    missing: 'This line is unavailable on this branch.',
    offline: 'This line is outside the saved pages. Reconnect to find it.',
    failed: 'The source could not be loaded.',
    stale: 'The story changed. Check the source again.',
};
export function SourceStatus({ s, client, options }: { s: StoryState; client: StoryClient; options: (line: string) => void }) {
    if (!s.source) return null;
    const { id, status } = s.source;
    const selected = status === 'found' || status === 'cached';
    const revised = selected && (s.messages.find(m => m.id === id)?.revisions ?? 1) > 1;
    return <section className="row source-status small" aria-label="Source">
        <span role={selected || status === 'looking' ? 'status' : 'alert'}>{feedback[status]}{revised && ' This line was edited.'}</span>
        {revised && <button type="button" disabled={s.status !== 'live'} onClick={() => { client.dismissSource(); options(id); }}>Compare versions</button>}
        {!selected && status !== 'looking' && <button type="button" disabled={s.status !== 'live'} onClick={() => void client.goTo(id)}>Check again</button>}
        <button type="button" className="quiet" onClick={client.dismissSource}>{status === 'looking' ? 'Cancel' : 'Dismiss'}</button>
    </section>;
}
