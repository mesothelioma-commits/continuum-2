// P02.2 spike: the story panel's protocol client, shared by the React and Svelte panels (in v2 this logic lives
// outside the view framework either way). ADR-0003: load the snapshot, follow the numbered event stream from its
// last event (the browser's EventSource resends Last-Event-ID on reconnect), keep the draft on the device, send a
// turn with a command id and the expected head, keep the same command id until the server has acknowledged it.

export type Msg = { id: string; role: 'narrator' | 'player' | 'reply'; text: string };
export type State = {
    status: 'loading' | 'live' | 'offline';
    head: string;
    messages: Msg[];
    pending: { attemptId: string; text: string } | null;
    draft: string;
    error: string | null;
    sending: boolean;
};

export function createStory(storyId = 's1') {
    const api = `/api/v2/stories/${storyId}`;
    const draftKey = `cn2-draft:${storyId}`, cmdKey = `cn2-command:${storyId}`;
    let state: State = { status: 'loading', head: '', messages: [], pending: null, draft: localStorage.getItem(draftKey) ?? '', error: null, sending: false };
    let lastId = 0;
    let es: EventSource | null = null;
    const subs = new Set<(s: State) => void>();
    const set = (patch: Partial<State>) => { state = { ...state, ...patch }; for (const f of subs) f(state); };
    const add = (m: Msg) => (state.messages.some(x => x.id === m.id) ? state.messages : [...state.messages, m]);

    async function load() {
        try {
            const v = await (await fetch(`${api}/view`)).json();
            lastId = v.lastEventId;
            set({ head: v.head, messages: v.messages, pending: v.attempt, status: 'live' });
            connect();
        } catch { set({ status: 'offline' }); setTimeout(load, 500); }
    }
    function connect() {
        es?.close();
        es = new EventSource(`${api}/events?after=${lastId}`);
        es.onopen = () => set({ status: 'live' });
        es.onerror = () => { if (es?.readyState !== EventSource.OPEN) set({ status: 'offline' }); };
        const on = (type: string, f: (d: any) => void) => es!.addEventListener(type, (e: MessageEvent) => {
            const id = Number(e.lastEventId);
            if (id && id <= lastId) return; // never apply an event twice
            if (id) lastId = id;
            f(JSON.parse(e.data));
        });
        on('started', d => {
            // The stream is also a receipt: a turn whose answer was lost is recognized by its command id.
            if (d.commandId && d.commandId === localStorage.getItem(cmdKey)) { localStorage.removeItem(cmdKey); localStorage.removeItem(draftKey); set({ draft: '', error: null, sending: false }); }
            set({ messages: add(d.player), pending: { attemptId: d.attemptId, text: '' } });
        });
        on('token', d => { if (state.pending?.attemptId === d.attemptId) set({ pending: { ...state.pending, text: state.pending.text + d.text } }); });
        on('committed', d => set({ messages: add(d.message), head: d.head, pending: state.pending?.attemptId === d.attemptId ? null : state.pending }));
        on('reset', () => { es?.close(); load(); }); // missed more than the server keeps: start again from the snapshot
    }

    return {
        subscribe(f: (s: State) => void) { subs.add(f); f(state); return () => { subs.delete(f); }; },
        get: () => state,
        start: load,
        setDraft(text: string) { localStorage.setItem(draftKey, text); set({ draft: text }); },
        dismissError() { set({ error: null }); },
        async send() {
            const text = state.draft.trim();
            if (!text || state.status !== 'live' || state.pending || state.sending) return;
            const commandId = localStorage.getItem(cmdKey) ?? crypto.randomUUID();
            localStorage.setItem(cmdKey, commandId); // a resend after a lost answer reuses it, so the server sees one command
            set({ sending: true, error: null });
            try {
                const r = await fetch(`${api}/turns`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ commandId, expectedHead: state.head, text }) });
                const b = await r.json();
                if (r.status === 202) { localStorage.removeItem(cmdKey); localStorage.removeItem(draftKey); set({ draft: '', sending: false }); return; }
                localStorage.removeItem(cmdKey);
                if (r.status === 412) set({ head: b.head, sending: false, error: 'The story changed since this page was drawn. Your draft is kept: read the latest turn, then send it again.' });
                else set({ sending: false, error: b.message ?? 'The turn was not sent.' });
            } catch { if (localStorage.getItem(cmdKey)) set({ sending: false, error: 'No answer from the server. If the turn arrived it will appear here; otherwise press Send again: it is sent once either way.' }); }
        },
    };
}
export type Story = ReturnType<typeof createStory>;
export const who = (m: Msg) => ({ narrator: 'Narrator', player: 'You', reply: 'Robin' })[m.role];
