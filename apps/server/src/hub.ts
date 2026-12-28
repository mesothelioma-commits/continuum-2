// Who is listening to which story (P03.4, P08.4). The HTTP app adds each open event stream; the app and the worker
// both deliver through it, so a page sees background work as it is written.
import type { Publish, StoredEvent } from '@cn2/application';

type Listener = (e: StoredEvent) => void;
export type Hub = Readonly<{ publish: Publish; listen: (storyId: string, f: Listener) => () => void }>;

export function createHub(): Hub {
    const stories = new Map<string, Set<Listener>>();
    return {
        publish: storyId => e => { for (const f of stories.get(storyId) ?? []) f(e); },
        listen(storyId, f) {
            const set = stories.get(storyId) ?? new Set<Listener>();
            stories.set(storyId, set.add(f));
            return () => { set.delete(f); if (!set.size && stories.get(storyId) === set) stories.delete(storyId); };
        },
    };
}
