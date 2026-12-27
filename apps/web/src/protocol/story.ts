// One story's live state (ADR-0003, ADR-0005). Loads the view, follows the story's numbered events from the last
// one applied (the browser's EventSource resends Last-Event-ID when it reconnects), keeps the draft on this device,
// and sends a turn with a command id and the head it expects. The same command id is kept until the server has
// answered or the turn shows up in the stream, so a resend can never become a second turn.
import { StoryView, TurnReceipt, type Message, type StorySummary } from '@cn2/contracts';
import { ApiError, call } from './api.ts';

export type StoryState = {
    status: 'loading' | 'live' | 'offline' | 'missing';
    story: StorySummary | null;
    head: string;
    messages: Message[];
    pending: { attemptId: string; playerText: string; text: string } | null;
    draft: string;
    notice: string | null;
    sending: boolean;
};

export function createStoryClient(storyId: string) {
    const draftKey = `cn2:draft:${storyId}`, cmdKey = `cn2:command:${storyId}`;
    let state: StoryState = { status: 'loading', story: null, head: '', messages: [], pending: null, draft: localStorage.getItem(draftKey) ?? '', notice: null, sending: false };
    let lastId = 0;
    let es: EventSource | null = null;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const subs = new Set<(s: StoryState) => void>();
    const set = (patch: Partial<StoryState>) => { state = { ...state, ...patch }; for (const f of subs) f(state); };
    const add = (ms: Message[]) => [...state.messages, ...ms.filter(m => !state.messages.some(x => x.id === m.id))].sort((a, b) => a.seq - b.seq);
    const myCommand = (commandId: string) => commandId === localStorage.getItem(cmdKey);
    const settleCommand = () => { localStorage.removeItem(cmdKey); localStorage.removeItem(draftKey); };

    async function load() {
        if (closed) return;
        try {
            const v = await call('GET', `/stories/${storyId}/view`, StoryView);
            lastId = v.lastEventId;
            if (v.attempt && myCommand(v.attempt.commandId)) { settleCommand(); set({ draft: '' }); }
            set({ status: 'live', story: v.story, head: v.head, messages: v.messages, pending: v.attempt && { attemptId: v.attempt.attemptId, playerText: v.attempt.playerText, text: v.attempt.text } });
            connect();
        } catch (e) {
            if (e instanceof ApiError && (e.status === 404 || e.status === 401)) return set({ status: 'missing' });
            set({ status: 'offline' });
            retry = setTimeout(load, 1000);
        }
    }
    function connect() {
        es?.close();
        es = new EventSource(`/api/v2/stories/${storyId}/events?after=${lastId}`);
        es.onopen = () => set({ status: 'live' });
        es.onerror = () => { if (es?.readyState !== EventSource.OPEN) set({ status: 'offline' }); };
        const on = (type: string, f: (d: any) => void) => es!.addEventListener(type, (e: MessageEvent) => {
            const id = Number(e.lastEventId);
            if (id && id <= lastId) return; // never apply an event twice
            if (id) lastId = id;
            f(JSON.parse(e.data));
        });
        on('started', d => {
            if (myCommand(d.commandId)) { settleCommand(); set({ draft: '', sending: false, notice: null }); } // our turn, even if its answer was lost
            set({ pending: { attemptId: d.attemptId, playerText: d.playerText, text: '' } });
        });
        on('token', d => { const p = state.pending; if (p && p.attemptId === d.attemptId) set({ pending: { ...p, text: p.text + d.text } }); });
        on('committed', d => set({ messages: add(d.messages), head: d.head, pending: state.pending?.attemptId === d.attemptId ? null : state.pending }));
        on('discarded', d => {
            if (state.pending?.attemptId !== d.attemptId) return;
            const restore = !state.draft.trim();
            if (restore) localStorage.setItem(draftKey, d.playerText);
            set({ pending: null, draft: restore ? d.playerText : state.draft, notice: 'The reply was interrupted and nothing was saved. Your text is back in the box.' });
        });
        on('reset', () => { es?.close(); void load(); });
    }

    return {
        subscribe(f: (s: StoryState) => void) { subs.add(f); f(state); return () => { subs.delete(f); }; },
        get: () => state,
        start() { void load(); },
        close() { closed = true; clearTimeout(retry); es?.close(); subs.clear(); },
        setDraft(text: string) { localStorage.setItem(draftKey, text); set({ draft: text }); },
        async send() {
            const text = state.draft.trim();
            if (!text || state.status !== 'live' || state.pending || state.sending) return;
            const commandId = localStorage.getItem(cmdKey) ?? crypto.randomUUID();
            localStorage.setItem(cmdKey, commandId);
            set({ sending: true, notice: null });
            try {
                await call('POST', `/stories/${storyId}/turns`, TurnReceipt, { commandId, expectedHead: state.head, text });
                settleCommand();
                set({ draft: '', sending: false });
            } catch (e) {
                if (!(e instanceof ApiError)) { set({ sending: false, notice: 'No answer from the server. If the turn arrived it will appear here; otherwise press Send again: it is sent once either way.' }); return; }
                localStorage.removeItem(cmdKey);
                if (e.status === 412) set({ head: String(e.body?.['head'] ?? state.head), sending: false, notice: 'The story changed since this page was drawn. Your text is kept: read the latest turn, then send it again.' });
                else set({ sending: false, notice: e.body?.message ?? 'The turn was not sent.' });
            }
        },
    };
}
export type StoryClient = ReturnType<typeof createStoryClient>;
