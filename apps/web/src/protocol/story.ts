import { sentAt, correlate, rendered } from './turn-timing.ts';
// One story's live state for one account (ADR-0003, ADR-0005, ADR-0006). Loads the view, follows the story's numbered
// events from the last one applied (the browser's EventSource resends Last-Event-ID when it reconnects), and sends
// turns. What is typed is kept on this device by drafts.ts.
//
// A turn is written down before it is sent, exactly as it will be asked (command id, expected head, text), and the box
// is free for the next one at once. Until the server has said what became of it, no other turn goes out. Then it is
// either in the story, or its text comes back: into the box if that is empty, beside it if not. A lost answer is
// never taken for a refusal: the page asks about the command (ce9ebc9 audit A04).
//
// A client is one visit: after close() nothing it was waiting for changes anything, so an answer for one account or
// story cannot appear in another. The head is opaque (`s<seq>@<branch>`): the page compares it and sends it back (A01).
import { z } from 'zod';
import { LinesPage, MAX_LINES, StoryView, TurnReceipt, TurnStatus, type Message, type StoryRef, type WorldCommand } from '@cn2/contracts';
import { ApiError, call } from './api.ts';
import { draftStore, keyOf, type DraftStore, type Place, type SentRecord } from './drafts.ts';

export type World = StoryView['world'];
export type Scene = StoryView['scene'];
export type Modules = StoryView['modules'];
type WorldOp = WorldCommand extends infer W ? W extends unknown ? Omit<W, 'commandId' | 'expectedHead'> : never : never;

// The initial streamed pair has occurrence IDs only. Its first full read must still match that draft.
export const editBase = (m: Message) => (m.revisions ?? 1) === 1 ? m.id : m.revision;

type OutcomeLabel = 'saved' | 'returned' | 'partial' | 'kept' | 'withheld' | 'failed' | 'missing';
const receipt = (outcome: OutcomeLabel) => ({ outcome, at: new Date().toISOString() });

export type StoryState = {
    /** This visit only. Never retain provider text, identifiers or the words of a turn here. */
    receipt: ReturnType<typeof receipt> | null;
    tools: 'ready' | 'refreshing' | 'stale';
    status: 'loading' | 'live' | 'offline' | 'missing' | 'signed-out';
    story: StoryRef | null;
    /** The branch on the page; null until the story has been read. */
    branch: string | null;
    branchName: string | null;
    /** How many branches there are to go to, this one included. */
    branches: number;
    /** The newest thing done by hand, while nothing came after it. */
    undo: StoryView['undo'];
    head: string;
    world: World;
    /** Here and now as the player's character can tell; null when the story has not said who that is. */
    scene: Scene;
    /** Decisions waiting for the owner; null for anyone else. */
    reviews: number | null;
    diagnostics?: number | null;
    /** What a practice story's guide can tell from the story; null for any other story. */
    practice: StoryView['practice'];
    modules: Modules;
    /** The part of the story on the page, and how many lines there are before and after it. */
    messages: Message[];
    earlier: number;
    later: number;
    /** A source request belongs to one branch. Only its identifier is kept, never a second copy of the prose. */
    source: { id: string; status: 'looking' | 'found' | 'cached' | 'missing' | 'offline' | 'failed' | 'stale' } | null;
    /** Where to put the reader once, on resume or when following a source. */
    at: (Place & { find?: true }) | null;
    pending: { attemptId: string; playerText: string; text: string } | null;
    draft: string;
    /** False while this device could not keep what is typed: a reload would lose it. */
    kept: boolean;
    /** A turn on its way; `unsure` when its answer was lost and the page is finding out. */
    sent: { text: string; unsure: boolean } | null;
    /** What had been written when a turn was stopped. It is not in the story; it can be kept while nothing came after. */
    recovery: { commandId: string; status: 'checking' | 'failed' | 'unavailable' | 'keeping' } | null;
    stopped: { commandId: string; playerText: string; text: string } | null;
    /** Text that has no box: a turn that came back while something else was typed, or another branch's or tab's draft. */
    spare: { text: string; why: 'sent' | 'branch' } | null;
    /** The shared draft changed under this tab. Empty means cleared elsewhere. */
    competing: string | null;
    notice: string | null;
    /** The last turn sent from this page is in the story. */
    saved: boolean;
    /** What is being written on the character's phone, by whom it is for (only those opened on this visit). */
    texts: Readonly<Record<string, Outgoing>>;
};
/** Words for one contact. `sent`: a text on its way; `unsure` when its answer was lost, until it is asked again. */
export type Outgoing = Readonly<{ text: string; kept: boolean; sent: { text: string; unsure: boolean } | null; /** Why the last one did not go. */ said: string | null }>;
/** What became of a change: made, refused in words, or not known because every answer was lost. */
type Outcome = { made: string } | { refused: string; status: number } | 'lost' | 'busy' | 'over';

const EMPTY: StoryState = {
    receipt: null, tools: 'ready', status: 'loading', story: null, branch: null, branchName: null, branches: 1, undo: null, head: '', world: { minute: null, entities: [], places: [] }, scene: null, reviews: null, diagnostics: null, practice: null, modules: { installed: [], dormant: [], canRollBack: false },
    messages: [], source: null, earlier: 0, later: 0, at: null, pending: null, draft: '', kept: true, sent: null, stopped: null, recovery: null, spare: null, competing: null, notice: null, saved: false, texts: {},
};
/** Every change answers with where the story is now; another reply only says that it is being written. */
const Made = z.object({ head: z.string().optional() });
const RETRY_MS = 1000;
/** Lines asked for at a time, and the most kept on the page while someone pages through a long story. */
export const PAGE = 60, KEPT = 300;
const BACK = 'Your text is back in the box.', ASIDE = 'Its text is kept below.';

export function createStoryClient(storyId: string, accountId: string) {
    let state = EMPTY;
    let lastId = 0;
    let es: EventSource | null = null;
    let closed = false;
    let loads = 0, reads = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let box: DraftStore | null = null;
    /** Kept here as well as on the device, which may be full. */
    let sent: SentRecord | null = null, again: SentRecord | null = null;
    let typedHere = false;
    /** Another reply this page asked for, and words to put in the box of the branch this page is about to open. */
    let stopping: string | null = null, other: string | null = null, words: string | null = null;
    /** The reading place is kept for the story, whichever branch is current: branches share their lines. */
    const places = draftStore({ account: accountId, story: storyId, branch: '', surface: 'story' });
    let toPlace: StoryState['at'] = null, paging = false;
    /** The reader is at the end of the story, so the page keeps its end; else it keeps what is in front of them. */
    let atEnd = true;
    const subs = new Set<(s: StoryState) => void>();
    const set = (patch: Partial<StoryState>) => {
        if (closed) return;
        const next = { ...state, ...patch };
        if (next.branch !== state.branch || next.story?.role !== state.story?.role) next.source = null;
        else if (next.source && (next.head !== state.head || (next.source.status === 'found' && next.status === 'offline'))) {
            next.source = { id: next.source.id, status: next.head !== state.head ? 'stale' : 'cached' };
        }
        if (next.source && ['found', 'cached'].includes(next.source.status) && !next.messages.some(m => m.id === next.source?.id)) next.source = null;
        if (next.branch !== state.branch || next.story?.role !== state.story?.role) next.receipt = null;
        if (next.head !== state.head || next.branch !== state.branch || next.story?.role !== state.story?.role) {
            next.recovery = null;
            next.stopped = null;
        }
        state = next;
        for (const f of subs) f(state);
    };
    const add = (ms: Message[]) => [...state.messages.filter(m => !ms.some(x => x.id === m.id)), ...ms].sort((a, b) => a.seq - b.seq);
    const later = () => { clearTimeout(retry); if (!closed) retry = setTimeout(() => void load(), RETRY_MS); };
    const hangUp = () => { es?.close(); es = null; };
    const signedOut = () => { hangUp(); set({ status: 'signed-out' }); };

    // Only the story view can say that access to the whole story has ended.
    function deniedView(e: unknown) {
        if (!(e instanceof ApiError)) return false;
        if (e.status === 401) { signedOut(); return true; }
        if (e.status !== 403 && e.status !== 404) return false;
        loads++; reads++;
        clearTimeout(retry); hangUp(); box = null; sent = null;
        set({ ...EMPTY, status: 'missing' });
        return true;
    }

    const keepDraft = (text: string, start?: number, end?: number) =>
        box?.write('draft', text ? { text, ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) } : null) ?? false;
    const forget = () => { sent = null; box?.write('sent', null); set({ sent: null }); };
    /** The turn is in the story. */
    const settled = (commandId: string) => { if (sent?.commandId === commandId) { forget(); set({ receipt: receipt('saved'), saved: true, notice: null }); } };
    /** The turn is not in the story and will not be: its text is the player's again. */
    function giveBack(rec: SentRecord, notice: string, mayRepeat = false, reason?: string | null) {
        if (sent?.commandId !== rec.commandId) return;
        if (reason === 'failed' && notice === INTERRUPTED) notice = 'The reply failed. Nothing was saved.';
        if (reason === 'withheld') notice = 'The reply was withheld for privacy. Nothing was saved.';
        set({ receipt: receipt(mayRepeat ? 'missing' : reason === 'withheld' ? 'withheld' : reason === 'failed' ? 'failed' : 'returned') });
        again = mayRepeat ? rec : null;
        box?.write('again', again);
        const shared = box?.read('draft')?.text;
        if (!state.draft && shared) set({ draft: shared });
        if (!state.draft.trim()) {
            const kept = keepDraft(rec.text);
            forget(); set({ draft: rec.text, kept, notice: `${notice} ${BACK}` });
        } else {
            const both = state.spare?.why === 'sent' ? `${state.spare.text}\n\n${rec.text}` : rec.text;
            const kept = !!box?.write('spare', both) && state.kept;
            forget(); set({ spare: { text: both, why: 'sent' }, kept, notice: `${notice} ${ASIDE}` });
        }
    }
    const INTERRUPTED = 'The reply was interrupted and nothing was saved.';
    /** A stopped turn that had something written: offered to the player, who may keep it as it is. */
    function offer(commandId: string, st: TurnStatus) {
        if (st.status !== 'discarded' || !st.text?.trim() || !['interrupted', 'incomplete', 'failed', 'limit'].includes(st.reason ?? '') || state.story?.role === 'viewer') {
            box?.write('stopped', null);
            set({ stopped: null, recovery: null });
            return;
        }
        box?.write('stopped', { commandId, head: state.head });
        set({ receipt: receipt('partial'), recovery: null, stopped: { commandId, playerText: st.playerText, text: st.text } });
    }
    const dropStopped = () => { box?.write('stopped', null); set({ stopped: null, recovery: null }); };
    /** Offered again after a reload, for as long as the story has not gone on. */
    async function stoppedBefore() {
        if (state.recovery || state.story?.role === 'viewer') return;
        const rec = box?.read('stopped');
        if (!rec) { if (state.stopped) set({ stopped: null }); return; }
        if (rec.head !== state.head) return dropStopped();
        if (state.stopped?.commandId !== rec.commandId) await lookAt(rec.commandId);
    }
    async function lookAt(commandId: string) {
        const request = { commandId, status: 'checking' } as const;
        set({ recovery: request });
        try {
            const st = await call('GET', `/stories/${storyId}/turns/${commandId}`, TurnStatus);
            if (!closed && state.recovery === request) offer(commandId, st);
        } catch (e) {
            if (closed || state.recovery !== request) return;
            if (e instanceof ApiError && e.status === 401) return signedOut();
            const gone = e instanceof ApiError && [403, 404].includes(e.status);
            box?.write('stopped', gone ? null : { commandId, head: state.head });
            set({ stopped: null, recovery: { commandId, status: gone ? 'unavailable' : 'failed' } });
        }
    }

    /** The story is on this branch now: its own draft and turn come up, and what was being typed is offered. */
    function moveTo(branch: string) {
        const was = state.branch, text = state.draft;
        box = draftStore({ account: accountId, story: storyId, branch, surface: 'story' });
        sent = box.read('sent'); again = box.read('again'); typedHere = false;
        let mine = box.read('spare');
        // A turn taken back: its words go into this branch's box, or beside what is there.
        if (words !== null) {
            if (box.read('draft')?.text.trim()) { mine = mine ? `${mine}\n\n${words}` : words; box.write('spare', mine); } else keepDraft(words);
            words = null;
        }
        const shared = box.read('draft')?.text ?? '', local = box.displaced();
        typedHere = local !== null && local !== shared;
        if (!typedHere && local !== null) box.keepDisplaced(null);
        set({
            branch, texts: {}, draft: local ?? shared, competing: typedHere ? shared : null, kept: true, saved: false, stopped: null, sent: sent && { text: sent.text, unsure: true },
            spare: was && text.trim() ? { text, why: 'branch' } : mine ? { text: mine, why: 'sent' } : null,
        });
    }

    async function load() {
        if (closed) return;
        if (state.source?.status === 'looking') set({ source: { id: state.source.id, status: 'stale' } });
        const mine = ++loads, first = atEnd ? undefined : state.messages[0]?.id, n = state.messages.length;
        clearTimeout(retry);
        // Where they left off; or the end of the story; or the same part again, with what was added if it reached the end.
        const part = toPlace ? `lines=${PAGE}&around=${toPlace.id}` : first ? `lines=${state.later ? n : Math.min(MAX_LINES, n + PAGE)}&from=${first}` : `lines=${Math.max(PAGE, Math.min(n, KEPT))}`;
        let v: StoryView;
        try { v = await call('GET', `/stories/${storyId}/view?${part}`, StoryView, undefined, undefined, accountId); }
        catch (e) {
            if (closed || mine !== loads) return;
            if (deniedView(e)) return;
            set({ status: 'offline' });
            return later();
        }
        if (closed || mine !== loads) return; // a newer read is on its way
        if (!toPlace && first && (atEnd || state.messages[0]?.id !== first)) return load(); // the reader moved on meanwhile
        hangUp();
        lastId = v.lastEventId;
        if (v.branch.id !== state.branch) moveTo(v.branch.id);
        set({
            tools: 'ready', status: 'live', story: v.story, branchName: v.branch.name, branches: v.branches, undo: v.undo, head: v.head, world: v.world, scene: v.scene, reviews: v.reviews, diagnostics: v.diagnostics ?? null, practice: v.practice, modules: v.modules, messages: v.messages, earlier: v.earlier, later: v.later,
            ...(toPlace && v.messages.some(m => m.id === toPlace!.id) ? { at: toPlace } : {}),
            pending: v.attempt && { attemptId: v.attempt.attemptId, playerText: v.attempt.playerText, text: v.attempt.text },
        });
        if (toPlace && state.at === toPlace) atEnd = false;
        toPlace = null;
        if (v.attempt) {
            attempts.set(v.attempt.attemptId, v.attempt.commandId);
            correlate(v.attempt.commandId,v.attempt.attemptId);
        }
        connect();
        if (sent && sent.commandId !== v.attempt?.commandId) await ask(sent);
        else if (sent) set({ sent: { text: sent.text, unsure: false } });
        void stoppedBefore();
    }
    /** What surrounds the story (time, place, people, what waits), read again without touching its lines or its stream. */
    async function around() {
        const mine = ++reads, at = loads;
        set({ tools: 'refreshing' });
        try {
            const v = await call('GET', `/stories/${storyId}/view?lines=1`, StoryView);
            // An older answer, or a whole read since: that one is right.
            if (closed || mine !== reads || at !== loads) return;
            if (v.story.role !== state.story?.role) {
                // Close privileged tools immediately, even if the follow-up read never arrives.
                hangUp();
                set({ story: v.story, tools: 'stale', status: 'loading', pending: null, texts: {},
                    messages: [], world: EMPTY.world, modules: EMPTY.modules, scene: null, reviews: null, diagnostics: null, undo: null });
                return load();
            }
            if (v.branch.id !== state.branch || v.head !== state.head) {
                set({ tools: 'stale' });
                return load();
            }
            const newest = v.messages.at(-1);
            set({
                tools: 'ready', world: v.world, scene: v.scene, reviews: v.reviews, diagnostics: v.diagnostics ?? null, practice: v.practice, modules: v.modules, branchName: v.branch.name, branches: v.branches, ...(v.head === state.head ? { undo: v.undo } : {}),
                // A reply just saved may be one of several.
                ...(newest?.alternates ? { messages: state.messages.map(m => (m.id === newest.id ? newest : m)) } : {}),
            });
        } catch (e) {
            if (!closed && mine === reads && at === loads && !deniedView(e)) set({ tools: 'stale' });
        }
    }
    /** What became of a turn whose end this page did not see? */
    async function ask(rec: SentRecord) {
        try {
            const st = await call('GET', `/stories/${storyId}/turns/${rec.commandId}`, TurnStatus);
            if (closed || sent?.commandId !== rec.commandId) return;
            if (st.status === 'committed') {
                correlate(rec.commandId,st.attemptId);
                settled(rec.commandId);
                rendered(st.attemptId,true,false);
                void load();
            }
            else if (st.status === 'discarded') { giveBack(rec, st.message ?? INTERRUPTED, false, st.reason); offer(rec.commandId, st); }
            else set({ sent: { text: rec.text, unsure: false } });
        } catch (e) {
            if (closed || sent?.commandId !== rec.commandId) return;
            if (e instanceof ApiError && e.status === 401) return signedOut();
            // Never received. The same words to the same story go out as the same request.
            if (e instanceof ApiError && e.status === 404) return giveBack(rec, 'Your last turn did not reach the story.', true);
            set({ status: 'offline', sent: { text: rec.text, unsure: true } });
            later();
        }
    }
    function connect() {
        const mine = es = new EventSource(`/api/v2/stories/${storyId}/events?after=${lastId}&account=${encodeURIComponent(accountId)}`);
        const current = () => !closed && es === mine;
        mine.onopen = () => { if (current()) set({ status: 'live' }); };
        mine.onerror = () => {
            if (!current() || mine.readyState === EventSource.OPEN) return;
            set({ status: 'offline' });
            if (mine.readyState === EventSource.CLOSED) later(); // the browser will not try again by itself
        };
        const on = (type: string, f: (d: any) => void) => mine.addEventListener(type, (e: MessageEvent) => {
            if (!current()) return;
            const id = Number(e.lastEventId);
            if (id && id <= lastId) return; // never apply an event twice
            // Pruned token ranges or an invalid cursor require a fresh authorized view.
            if (!Number.isSafeInteger(id) || id < 0 || (id > lastId + 1 && type === 'token')) { wake(); return; }
            if (id) lastId = id;
            f(JSON.parse(e.data));
        });
        on('started', d => {
            if (sent?.commandId === d.commandId) set({ sent: { text: sent!.text, unsure: false }, notice: null }); // taken, even if its answer was lost
            set({ pending: { attemptId: d.attemptId, playerText: d.playerText, text: '' }, saved: false });
            attempts.set(d.attemptId, d.commandId);
            correlate(d.commandId,d.attemptId);
        });
        on('token', d => {
            const p = state.pending;
            if (p && p.attemptId === d.attemptId) {
                set({ pending: { ...p, text: p.text + d.text } });
                if(!p.text && d.text) rendered(d.attemptId,false,atEnd);
            }
        });
        on('committed', d => {
            // Someone further back in a long story does not have its end on the page: it is only counted.
            const all = state.later ? state.messages : add(d.messages), over = atEnd ? Math.max(0, all.length - KEPT) : 0;
            set({ messages: over ? all.slice(over) : all, earlier: state.earlier + over, later: state.later && state.later + d.messages.length, head: d.head, undo: null, pending: state.pending?.attemptId === d.attemptId ? null : state.pending });
            if (box?.read('stopped')) dropStopped();
            const commandId = attempts.get(d.attemptId);
            rendered(d.attemptId,true,atEnd);
            if (commandId) settled(commandId); else if (sent) void ask(sent);
            void around(); // the reply may have moved time, people and things
        });
        on('discarded', d => {
            const what: string | undefined = stopping === d.attemptId ? 'Stopped. Nothing was saved.' : d.message;
            if (state.pending?.attemptId === d.attemptId) set({ pending: null });
            if (sent?.commandId === d.commandId) { giveBack(sent!, what ?? INTERRUPTED, false, d.reason); if (d.reason !== 'withheld') void lookAt(d.commandId); }
            if (!d.playerText && !d.head) { set({ notice: what ?? 'The original reply is unchanged.' }); return; }
            if (!d.head) return;
            // Another reply that did not come: the story is back on the branch it was asked from.
            const mine = other === d.commandId;
            other = null;
            void load().then(() => { if (mine) set({ notice: `${what ?? 'No other reply was saved.'} The story is as it was.` }); });
        });
        // Someone changed the branch (a world command, an edit, an undo, a fork): read the view again.
        on('changed', d => { if (d.head !== state.head) void load(); else if (d.refresh) void around(); });
    }
    /** Which command each reply answers, from its started event. */
    const attempts = new Map<string, string>();

    // A restored tab may still think its old socket is live. Reconcile from the
    // authoritative snapshot before replaying anything. Never resend on wake.
    const wake = () => {
        if (closed || state.status === 'missing' || state.status === 'signed-out') return;
        hangUp();
        void load();
    };
    const visible = () => { if (document.visibilityState === 'visible') wake(); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) wake(); };
    globalThis.addEventListener?.('online', wake);
    globalThis.addEventListener?.('pageshow', restored);
    globalThis.document?.addEventListener('visibilitychange', visible);

    // Do not overwrite a newer draft, even if the browser has not delivered its storage event yet.
    function displaced(text: string) {
        if (!box) return false;
        const shared = box.read('draft')?.text ?? '';
        if (state.competing === null && (shared === state.draft || !state.kept && !shared)) return false;
        if (shared === text) {
            box.keepDisplaced(null);
            set({ competing: null, draft: text });
        } else {
            const kept = box.keepDisplaced(text);
            set({ competing: shared, draft: text, kept: kept && state.kept });
        }
        return true;
    }
    const elsewhere = (e: StorageEvent) => {
        if (closed || !box || e.key !== keyOf(box.scope, 'draft')) return;
        const shared = box.read('draft')?.text ?? '';
        if (!typedHere || !state.draft && state.competing === null) set({ draft: shared });
        else displaced(state.draft);
    };
    globalThis.addEventListener?.('storage', elsewhere as EventListener);

    /** A change nobody asked for by name (a thread was opened): what they do ask for waits for it, so that it is not refused for having been overtaken. */
    let quiet: Promise<unknown> | null = null;
    /** Post one change with a fresh command id and the head this page shows; a lost answer is retried with the same id. */
    async function attempt(path: string, body: Record<string, unknown>, at: { head?: string; commandId?: string } = {}): Promise<Outcome> {
        if (state.status !== 'live' || state.pending || sent) return 'busy';
        const request = { ...body, commandId: at.commandId ?? crypto.randomUUID(), expectedHead: at.head ?? state.head };
        for (let i = 0; i < 3; i++) {
            try {
                const r = await call('POST', `/stories/${storyId}${path}`, Made, request);
                if (closed) return 'over';
                if (r.head !== state.head) await load();
                return { made: r.head ?? state.head };
            } catch (e) {
                if (closed) return 'over';
                if (e instanceof ApiError) {
                    if (e.status === 401) { signedOut(); return 'over'; }
                    if (e.status === 412) await load();
                    return { status: e.status, refused: e.status === 412 ? 'The story changed since this page was drawn. Look again, then retry.' : e.body?.message ?? 'That change was not made.' };
                }
            }
        }
        return 'lost';
    }
    /** The same, said beside the box. Answers with where the story is once it was made, and null when it was not. */
    async function change(path: string, body: Record<string, unknown>, at: { head?: string; commandId?: string } = {}): Promise<string | null> {
        if (quiet) await quiet;
        const r = await attempt(path, body, at);
        if (closed || r === 'busy' || r === 'over') return null;
        set({ notice: r === 'lost' ? 'No answer from the server. Reload to see whether the change was made.' : 'refused' in r ? r.refused : null });
        return r !== 'lost' && 'made' in r ? r.made : null;
    }

    /** Texts on their way, for when this device could not keep them. */
    const tries = new Map<string, SentRecord>();
    const NOTHING: Outgoing = { text: '', kept: true, sent: null, said: null };
    const toBox = (to: string) => draftStore({ account: accountId, story: storyId, branch: state.branch ?? '', surface: `to ${to}` });
    const outgoing = (to: string, patch: Partial<Outgoing>) => set({ texts: { ...state.texts, [to]: { ...(state.texts[to] ?? NOTHING), ...patch } } });
    /**
     * Send the words written for one contact, or ask again about the ones whose answer was lost: that is the same
     * request, so it is made once. Written down before it goes, like a turn; the story's own draft has no part in it.
     */
    async function post(to: string, rec: SentRecord) {
        const at = toBox(to), here = state.branch;
        const mine = () => !closed && state.branch === here;
        const r = await attempt('/world', { op: 'text', to, text: rec.text }, { commandId: rec.commandId, head: rec.expectedHead });
        if (r === 'over') return;
        if (r === 'lost' || r === 'busy') { if (mine()) outgoing(to, { sent: { text: rec.text, unsure: true } }); return; }
        at.write('sent', null);
        if ('made' in r) { if (mine()) outgoing(to, { sent: null, said: null }); return; }
        // Not sent, and it will not be: the words are the player's again, before whatever they wrote since.
        const since = (mine() ? state.texts[to]?.text : at.read('draft')?.text) ?? '', text = since.trim() ? `${rec.text}\n${since}` : rec.text, kept = at.write('draft', { text });
        if (mine()) outgoing(to, { sent: null, text, kept, said: `Not sent. ${r.refused}` });
    }
    const lineBox = (id: string) => draftStore({ account: accountId, story: storyId, branch: state.branch ?? '', surface: `line ${id}` });

    return {
        subscribe(f: (s: StoryState) => void) { subs.add(f); f(state); return () => { subs.delete(f); }; },
        get: () => state,
        /** `resume`: open where this account was reading on its last visit. */
        start(resume = false) { toPlace = resume ? places.read('place') : null; void load(); },
        /** Where the reader is, for their next visit; null at the end of the story. */
        keepPlace(p: Place | null) { if (closed) return; atEnd = !p; places.write('place', p); },
        /** The lines before or after the ones on the page. Far more than fit are let go at the other end. */
        async page(way: 'before' | 'after') {
            const edge = way === 'before' ? state.messages[0] : state.messages.at(-1);
            if (paging || !edge || !(way === 'before' ? state.earlier : state.later)) return;
            paging = true;
            try {
                const got = await call('GET', `/stories/${storyId}/lines?lines=${PAGE}&${way}=${edge.id}`, LinesPage);
                // The page moved on (read again, or taken to the end) while this was on its way.
                if (closed || got.head !== state.head || (way === 'before' ? state.messages[0] : state.messages.at(-1))?.id !== edge.id) return;
                const have = new Set(state.messages.map(m => m.id)), more = got.messages.filter(m => !have.has(m.id));
                const all = way === 'before' ? [...more, ...state.messages] : [...state.messages, ...more], over = Math.max(0, all.length - KEPT);
                if (way === 'before') set({ messages: over ? all.slice(0, -over) : all, earlier: got.earlier, later: state.later + over });
                else set({ messages: all.slice(over), later: got.later, earlier: state.earlier + over });
            } catch (e) { if (!closed && e instanceof ApiError && e.status === 401) signedOut(); /* else: asked again at the next scroll */ }
            finally { paging = false; }
        },
        /** To the newest lines. */
        async latest() {
            set({ source: null }); atEnd = true; places.write('place', null);
            if (state.later) await load();
        },
        /** Verify the source on this branch. A missing anchor returns the newest page, which must not replace ours. */
        async goTo(id: string) {
            if (closed || !state.branch || !state.story || (state.status !== 'live' && state.status !== 'offline')) return;
            const here = () => state.messages.some(m => m.id === id);
            const at = { id, part: 0, find: true } as const;
            if (state.status !== 'live') {
                if (!here()) return set({ source: { id, status: 'offline' } });
                atEnd = false; return set({ at, source: { id, status: 'cached' } });
            }
            const request = { id, status: 'looking' } as const;
            set({ source: request });
            const generation = loads;
            try {
                const v = await call('GET', `/stories/${storyId}/view?lines=${PAGE}&around=${encodeURIComponent(id)}`, StoryView);
                if (closed || state.source !== request) return;
                if (generation !== loads || v.branch.id !== state.branch || v.head !== state.head || v.story.role !== state.story?.role) {
                    set({ source: { id, status: 'stale' } });
                    if (generation === loads) await load();
                    return;
                }
                if (!v.messages.some(m => m.id === id)) return set({ source: { id, status: 'missing' } });
                atEnd = false;
                set({ at, source: { id, status: state.status === 'live' ? 'found' : 'cached' },
                    ...(here() ? {} : { messages: v.messages, earlier: v.earlier, later: v.later }) });
            } catch (e) {
                if (closed || generation !== loads || state.source !== request || deniedView(e)) return;
                set({ source: { id, status: 'failed' } });
            }
        },
        dismissSource() { set({ source: null }); },
        reload() { void load(); },
        close() {
            globalThis.removeEventListener?.('online', wake);
            globalThis.removeEventListener?.('pageshow', restored);
            globalThis.document?.removeEventListener('visibilitychange', visible);
            closed = true; clearTimeout(retry); hangUp(); subs.clear(); globalThis.removeEventListener?.('storage', elsewhere as EventListener); },
        /** The text in the box, with where the caret is. */
        setDraft(text: string, start?: number, end?: number) {
            if (!box || state.story?.role === 'viewer') return;
            typedHere = true;
            if (displaced(text)) return;
            const wrote = keepDraft(text, start, end);
            // A successful keystroke must not hide a failed write of the other draft.
            const spare = state.spare;
            const kept = wrote && (spare?.why !== 'sent' || state.kept || box.write('spare', spare.text));
            set({ draft: text, kept, ...(text ? { saved: false } : {}) });
        },
        /** The caret moved: kept with the draft, for when it comes back. */
        setCaret(start: number, end: number) { if (state.draft && typedHere && state.competing === null && box?.read('draft')?.text === state.draft) keepDraft(state.draft, start, end); },
        /** Where the caret was when this branch's draft was last kept. */
        caret(): { start: number; end: number } | null { const d = box?.read('draft'); return d?.start === undefined ? null : { start: d.start, end: d.end ?? d.start }; },
        resolveDraft(choice: 'mine' | 'shared' | 'both') {
            if (!box || state.competing === null || state.story?.role === 'viewer') return;
            const shared = box.read('draft')?.text ?? '';
            if (shared !== state.competing) { displaced(state.draft); return; }
            const text = choice === 'mine' ? state.draft : choice === 'shared' ? shared : [shared, state.draft].filter(Boolean).join('\n\n');
            if (choice !== 'shared' && !keepDraft(text)) { set({ kept: false }); return; }
            box.keepDisplaced(null);
            typedHere = choice !== 'shared';
            set({ competing: null, draft: text, kept: state.spare?.why !== 'sent' || state.kept || box.write('spare', state.spare.text) });
        },
        /** Put the text that has no box in front of what is typed; nothing is thrown away. */
        takeSpare() {
            const s = state.spare;
            if (!s || !box || state.story?.role === 'viewer' || displaced(state.draft)) return;
            const text = state.draft.trim() ? `${s.text}\n\n${state.draft}` : s.text, kept = keepDraft(text);
            typedHere = true;
            if (!kept) {
                set({ notice: 'There is no room to combine these drafts. Copy both before leaving.' });
                return;
            }
            if (s.why === 'sent') box.write('spare', null);
            set({ draft: text, kept, spare: null, notice: null });
        },
        dropSpare() { if (state.spare?.why === 'sent') box?.write('spare', null); set({ spare: null }); },
        /** A change to the world. One command id per change: a retry after a lost answer is applied once. */
        world(op: WorldOp) { return change('/world', op); },
        /** Parts of a card or persona from the owner's library, as one change. */
        cast(x: { card: string; version: number; who: string | null; parts: string[]; here: boolean }) { return change('/cast', x); },
        /** Install, update, disable or roll back modules (owners only); the whole new set is checked by the server. */
        packs(packs: NonNullable<Modules['packs']>, lore?:Modules['lore']) { return change('/packs', {packs,lore}); },
        campaignMove(mode:'choice'|'action',index:number,head=state.head) {return change('/campaign-move',{mode,index},{head});},
        packAction(action:string) { return change('/pack-action', {action}); },
        packDraft(text:string) { this.setDraft([state.draft,text].filter(Boolean).join(' ')); },
        modules(action: 'install' | 'update' | 'disable' | 'rollback', modules: Array<{ id: string; version?: string }> = []) { return change('/modules', { action, modules }); },
        /** Another reply to the turn this reply answers, on a branch of its own. The first one keeps all that followed it. */
        async rewrite(reply:string) { await change('/lines/'+reply+'/rewrite',{}); },
        async again(reply: string) { const id = crypto.randomUUID(); other = id; if (await change(`/lines/${reply}/again`, {}, { commandId: id }) === null && other === id) other = null; },
        /** Stop the reply being written. What there is of it is then offered. */
        async stop() {
            if (!state.pending) return;
            stopping = state.pending.attemptId;
            try { await call('POST', `/stories/${storyId}/stop`, null, {}); }
            catch (e) { if (!closed) { if (e instanceof ApiError && e.status === 401) signedOut(); else set({ notice: 'The server did not answer, so the reply may still be coming.' }); } }
        },
        /** Repeat only the read. A new turn requires Send. */
        retryRecovery() {
            if (state.recovery?.status === 'failed' && state.status === 'live') return lookAt(state.recovery.commandId);
        },
        async keep() {
            const s = state.stopped, original = box;
            if (!s || state.recovery || state.story?.role === 'viewer' || state.status !== 'live') return;
            const request = { commandId: s.commandId, status: 'keeping' } as const;
            set({ recovery: request });
            const result = await change(`/turns/${s.commandId}/keep`, {}, { head: state.head });
            if (closed || original !== box) return;
            if (state.recovery === request) set({ recovery: null });
            // The receipt can arrive before the stream refresh updates the head.
            if (result === null || state.stopped && state.stopped.commandId !== s.commandId) return;
            set({ receipt: receipt('kept') });
            // Its words are in the story now: they need not wait in the box as well.
            if (state.draft === s.playerText && !displaced(state.draft)) { keepDraft(''); set({ draft: '' }); }
            if (state.spare?.why === 'sent' && state.spare.text === s.playerText) { box?.write('spare', null); set({ spare: null }); }
            if (!state.recovery) dropStopped();
        },
        dropStopped,
        /** Go on with another branch. */
        goToBranch(id: string) { return change(`/branches/${id}/current`, {}); },
        /** A new branch that begins after this line. */
        fork(m: Message) { return change('/forks', { atSeq: m.seq }); },
        /** The story goes on from this point of its history, on a new branch. */
        before(seq: number) { return change('/forks', { atSeq: seq }); },
        /** The story goes on from before this turn, on a new branch, with the turn's words back in the box. */
        async takeBack(m: Message) {
            const said = state.messages.find(x => x.seq === m.seq && x.role === 'player');
            words = said?.text ?? '';
            const made = await change('/forks', { atSeq: m.seq - 1 });
            if (made === null) words = null;
            return made;
        },
        /** New words for a line: here, where what follows stays, or on a new branch that ends with it. */
        async edit(m: Message, text: string, fresh = false) {
            const current = state.messages.find(x => x.id === m.id);
            if (state.story?.role === 'viewer' || !current || editBase(current) !== editBase(m) || current.text !== m.text) return null;
            const head = fresh ? await change('/forks', { atSeq: m.seq }, { head: state.head }) : state.head;
            return head && change(`/lines/${m.id}/revisions`, { text }, { head });
        },
        restore(line: string, revision: string) { return change(`/lines/${line}/restore`, { revision }); },
        /** What this device has kept for one contact on this branch. */
        openThread(to: string) {
            if (!state.branch || state.texts[to]) return;
            const at = toBox(to), rec = at.read('sent');
            outgoing(to, { text: at.read('draft')?.text ?? '', sent: rec && { text: rec.text, unsure: true } });
        },
        writeText(to: string, text: string) { if (state.branch) outgoing(to, { text, kept: toBox(to).write('draft', text ? { text } : null) }); },
        async sendText(to: string) {
            if (quiet) await quiet;
            const now = state.texts[to], text = now?.text.trim();
            if (!text || now!.sent || state.status !== 'live' || state.pending || sent) return;
            const rec: SentRecord = { commandId: crypto.randomUUID(), expectedHead: state.head, text }, at = toBox(to), kept = at.write('sent', rec);
            at.write('draft', null); tries.set(rec.text + to, rec);
            outgoing(to, { text: '', kept, sent: { text, unsure: false }, said: null });
            await post(to, rec);
        },
        /** Ask again about a text whose answer was lost. */
        async askText(to: string) {
            const now = state.texts[to]?.sent;
            if (!now?.unsure || state.status !== 'live' || state.pending || sent) return;
            const rec = toBox(to).read('sent') ?? tries.get(now.text + to);
            if (!rec) return;
            outgoing(to, { sent: { text: rec.text, unsure: false } });
            await post(to, rec);
        },
        /** They have opened a thread. Nothing is said when it does not work: it stays unread. */
        async seen(to: string) {
            if (quiet || state.status !== 'live' || state.pending || sent) return;
            quiet = attempt('/world', { op: 'seen', to });
            try { await quiet; } finally { quiet = null; }
        },
        takeOut(line: string) { return change(`/lines/${line}/delete`, {}); },
        /** Carry out a preview: once, and only on the story it was shown for. */
        /** The preview owns its receipt. A missing answer cannot establish that nothing changed. */
        async approve(head: string, action: { token: string } | { review: string }) {
            if (quiet) await quiet;
            if (closed || state.story?.role !== 'owner') return 'denied';
            if (state.head !== head) return 'stale';
            const r = 'token' in action
                ? await attempt('/commands/apply', { token: action.token }, { head })
                : await attempt(`/reviews/${action.review}/apply`, {}, { head });
            if (r === 'busy') return 'busy';
            if (r === 'lost' || r === 'over') return 'unknown';
            if ('made' in r) return 'saved';
            if (r.status === 403 || r.status === 404) return 'denied';
            if (r.status === 412) return 'stale';
            return r.status >= 500 ? 'unknown' : { failed: r.refused };
        },
        /** Decide on something that waits. What is applied is what was shown, so `head` is the story it was shown for. */
        dismissReview(id: string, head: string) { return change(`/reviews/${id}/dismiss`, {}, { head }); },
        /** Undo the last thing done by hand, or do it again. */
        async undo() { if (state.undo) await change('/undo', { seq: state.undo.seq }); },
        /** New words for a line that are not saved yet, kept on this device like the box is. */
        lineBox,
        async send() {
            if (quiet) await quiet;
            const text = state.draft;
            if (!text.trim() || !box || state.story?.role === 'viewer' || state.status !== 'live' || state.pending || sent || state.recovery?.status === 'keeping') return;
            if (displaced(text)) return;
            const rec: SentRecord = again && again.text === text && again.expectedHead === state.head ? again : { commandId: crypto.randomUUID(), expectedHead: state.head, text };
            // Written down before the box is cleared, so there is always one copy on the device.
            sentAt(rec.commandId);
            sent = rec; again = null; typedHere = false;
            const kept = box.write('sent', rec);
            box.write('again', null); keepDraft('');
            set({ draft: '', kept, sent: { text, unsure: false }, receipt: null, notice: null, saved: false });
            try {
                const r = await call('POST', `/stories/${storyId}/turns`, TurnReceipt, rec);
                correlate(rec.commandId,r.attemptId);
                if (closed) return;
                if (r.status === 'committed' && sent?.commandId === rec.commandId) { settled(rec.commandId); await load(); }
                if (r.status === 'discarded' && sent?.commandId === rec.commandId) { giveBack(rec, INTERRUPTED, false, r.reason); if (r.reason !== 'withheld') void lookAt(rec.commandId); } // asked again after it had been interrupted: nothing runs
            } catch (e) {
                if (closed) return;
                if (e instanceof ApiError && e.status === 401) return signedOut();
                if (!(e instanceof ApiError) || !e.body || e.body.code === 'internal') {
                    if (sent?.commandId === rec.commandId) { set({ sent: { text, unsure: true } }); await ask(rec); }
                    return;
                }
                if (e.status === 412) { giveBack(rec, 'The story changed since this page was drawn. Read the latest, then send it again.'); await load(); }
                else giveBack(rec, e.status === 403 ? 'This account cannot send this turn.' : e.body.message);
            }
        },
    };
}
export type StoryClient = ReturnType<typeof createStoryClient>;
