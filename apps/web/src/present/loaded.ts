// What a page asks the server for, asked again whenever the story moves. An answer for something else is never shown.
import { useEffect, useState } from 'react';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { ApiError } from '../protocol/api.ts';

export type Loaded<T> = T | 'gone' | 'failed' | null;
/** What was last read on this visit, so that Back finds the page as it was left while it is read again. */
const visits = new WeakMap<StoryClient, Map<string, unknown>>();
export function useLoaded<T extends { head: string }>(s: StoryState, client: StoryClient, key: string, read: () => Promise<T>, /** Read again when this changes. */ again = 0, { pause = false, current = false } = {}): Loaded<T> {
    const kept = visits.get(client) ?? new Map<string, unknown>();
    visits.set(client, kept);
    const whole = `${s.branch} ${s.story?.role} ${current ? s.head : ''} ${key}`, before = kept.get(whole) as T | undefined;
    const [got, set] = useState<{ key: string; now: Loaded<T> }>({ key: whole, now: before && before.head === s.head ? before : null });
    useEffect(() => {
        if (pause) return;
        let on = true;
        read().then(x => { if (!on) return; if (kept.size > 40) kept.clear(); kept.set(whole, x); set({ key: whole, now: x }); }, (e: unknown) => { if (on) {
            kept.delete(whole);
            set({ key: whole, now: e instanceof ApiError && (e.status === 404 || e.status === 403) ? 'gone' : 'failed' });
        } });
        return () => { on = false; };
    }, [whole, s.head, s.world, again, pause]);
    return got.key === whole ? got.now : null;
}
