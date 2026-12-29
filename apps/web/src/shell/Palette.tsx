// Find or do (UX02-60): one box for where to go, what to do, and the people, things and places the player's character
// knows of, each under its own heading. The lists are the ones their own pages show, so nothing turns up here that is
// not there. A browser's own dialog keeps the focus inside and gives it back.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';

export type Entry = Readonly<{ id: string; group: string; name: string; hint?: string; /** Further words it is found by. */ also?: string; /** Listed only once something is typed. */ quiet?: boolean; run: () => void }>;
const plain = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), MOST = 8;

export function Palette({ entries, more, close }: { entries: readonly Entry[]; /** What takes a moment to read; asked for once. */ more: () => Promise<readonly Entry[]>; close: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null), list = useId(), [q, setQ] = useState(''), [at, setAt] = useState(0), [read, setRead] = useState<readonly Entry[] | 'failed' | null>(null);
    // Opened before anything in it has the focus, and closed while it is still on the page: so the browser gives the focus back.
    useLayoutEffect(() => { const d = dialog.current!; d.showModal(); return () => d.close(); }, []);
    const ask = useRef(more);
    useEffect(() => { let on = true; ask.current().then(x => { if (on) setRead(x); }, () => { if (on) setRead('failed'); }); return () => { on = false; }; }, []);
    const words = plain(q).split(/\s+/).filter(Boolean);
    const groups = useMemo(() => {
        const out = new Map<string, Entry[]>();
        for (const e of [...entries, ...(Array.isArray(read) ? read as readonly Entry[] : [])]) {
            const text = plain(`${e.name} ${e.also ?? ''}`);
            if (words.length ? words.every(w => text.includes(w)) : !e.quiet) out.set(e.group, [...out.get(e.group) ?? [], e]);
        }
        const first = words[0] ?? '';
        return [...out].map(([name, all]) => ({ name, all: first ? [...all].sort((a, b) => Number(plain(b.name).startsWith(first)) - Number(plain(a.name).startsWith(first))) : all }));
    }, [entries, read, words.join(' ')]);
    const shown = groups.map(g => ({ ...g, some: words.length ? g.all.slice(0, MOST) : g.all })), flat = shown.flatMap(g => g.some), now = Math.min(at, flat.length - 1);
    const act = (e: Entry | undefined) => { if (!e) return; dialog.current!.close(); close(); e.run(); };
    const keys = (e: KeyboardEvent) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') { e.preventDefault(); close(); return; }
        const to = e.key === 'ArrowDown' ? now + 1 : e.key === 'ArrowUp' ? now - 1 : null;
        if (to !== null && flat.length) { e.preventDefault(); setAt((to + flat.length) % flat.length); }
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); if (!e.repeat) act(flat[now]); }
    };
    useEffect(() => { if (now >= 0) document.getElementById(`${list}-${now}`)?.scrollIntoView({ block: 'nearest' }); }, [now, list, q]);
    let n = -1;
    return (
        <dialog ref={dialog} className="palette" aria-label="Find or do" onKeyDown={keys} onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
            <div className="palette-in">
                <div className="row"><input role="combobox" aria-expanded="true" aria-controls={list} aria-autocomplete="list" aria-activedescendant={now >= 0 ? `${list}-${now}` : undefined} aria-label="Find or do" placeholder="A page, a person, a thing, something to do" autoComplete="off" value={q} onChange={e => { setQ(e.target.value); setAt(0); }} /><button type="button" onClick={close}>Close</button></div>
                <p role="status" className={flat.length && read !== 'failed' ? 'sr-only' : 'muted small'}>{read === 'failed' ? 'What your character knows could not be loaded.' : flat.length ? (words.length ? `${flat.length} found` : '') : read === null ? 'Looking…' : 'Nothing by that name.'}</p>
                <div id={list} role="listbox" aria-label="Found">
                    {shown.map((g, i) => <div key={g.name} role="group" aria-labelledby={`${list}-g${i}`}>
                        <div id={`${list}-g${i}`} className="group" role="presentation">{g.name}</div>
                        {g.some.map(e => { const k = ++n; return <div key={e.id} id={`${list}-${k}`} role="option" aria-selected={k === now} className="option" onPointerMove={() => { if (k !== now) setAt(k); }} onClick={() => act(e)}><span>{e.name}</span>{e.hint && <span className="muted small">{e.hint}</span>}</div>; })}
                        {g.all.length > g.some.length && <div className="muted small group" role="presentation">And {g.all.length - g.some.length} more. Type more of the name.</div>}
                    </div>)}
                </div>
            </div>
        </dialog>
    );
}
