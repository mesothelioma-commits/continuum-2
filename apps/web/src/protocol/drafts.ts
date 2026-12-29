// What is typed and not yet in the story, kept on this device (ADR-0006 point 4). Each record belongs to one account,
// story, branch and place it is typed in, so nothing turns up for someone else or on another branch. Records from
// before P10 (cn2:draft:<story> and the like) do not say whose they are: they are never read, and left where they are.
export type Scope = Readonly<{ account: string; story: string; branch: string; surface: string }>;
/** A turn on its way: exactly what was asked, so that asking again is the same request. */
export type SentRecord = Readonly<{ commandId: string; expectedHead: string; text: string }>;
export type DraftRecord = Readonly<{ text: string; revision?: string; start?: number; end?: number }>;
/** Where someone was reading: a line, and how far into it the top of the page was; or `gap`, the pixels above it when the page began between two lines. */
export type Place = Readonly<{ id: string; part: number; gap?: number }>;
/** A turn that was stopped with something written, and where the story was: while it is still there, that can be kept. */
export type StoppedRecord = Readonly<{ commandId: string; head: string }>;
type Kinds = { place: Place; draft: DraftRecord; sent: SentRecord; again: SentRecord; spare: string; stopped: StoppedRecord };

export const keyOf = (s: Scope, kind: keyof Kinds) => `cn2.10:${kind}:${JSON.stringify([s.account, s.story, s.branch, s.surface])}`;

export function draftStore(scope: Scope) {
    return {
        scope,
        // Only a displaced composer needs a second copy. Keep it through reload in this tab.
        displaced(): string | null {
            try { return sessionStorage.getItem(keyOf(scope, 'draft')); } catch { return null; }
        },
        keepDisplaced(text: string | null) {
            try {
                const key = keyOf(scope, 'draft');
                if (text === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, text);
                return true;
            } catch { return false; }
        },
        read<K extends keyof Kinds>(kind: K): Kinds[K] | null {
            try { return JSON.parse(localStorage.getItem(keyOf(scope, kind)) ?? 'null') as Kinds[K] | null; } catch { return null; }
        },
        /** False when this device did not keep it (full, or storage is switched off). */
        write<K extends keyof Kinds>(kind: K, value: Kinds[K] | null): boolean {
            try {
                if (value === null) localStorage.removeItem(keyOf(scope, kind)); else localStorage.setItem(keyOf(scope, kind), JSON.stringify(value));
                return true;
            } catch { return value === null; }
        },
    };
}
export type DraftStore = ReturnType<typeof draftStore>;
