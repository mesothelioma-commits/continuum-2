import { Campaigns } from './Campaigns.tsx';
// The account's cards, personas and presets (P10.2-6, UX02-12, UX02-15). Saving writes a new version and keeps the old
// ones; no story changes by it. What is typed and not saved is kept on this device, for this account, like a turn is.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { SaveItem, type LibraryItem, type LibraryKind, type LibraryVersions, type PresetValues } from '@cn2/contracts';
import { ApiError, changeItem, deleteItem, libraryVersions, readLibrary, saveItem } from './protocol/api.ts';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const SILENT = 'The server did not answer. Try again: it is not done twice.';
const words = (e: unknown) => (e instanceof ApiError && e.body ? e.body.message : SILENT);
export const KIND: Record<LibraryKind, { one: string; many: string; what: string }> = {
    card: { one: 'card', many: 'Cards', what: 'People you wrote, to take into a story.' },
    persona: { one: 'persona', many: 'Personas', what: 'People you play. A new story can start with one.' },
    preset: { one: 'preset', many: 'Presets', what: 'How replies are written, for any story you choose it in.' },
};

type Form = Record<string, string>;
type Field = Readonly<{ key: string; label: string; help?: string; as: 'line' | 'text' | 'list' | 'age' | 'gender' | 'yes' | 'number'; max?: number; min?: number; rows?: number }>;
const TITLE: Field = { key: 'title', label: 'Called in your library', as: 'line', max: 120 }, NOTE: Field = { key: 'note', label: 'Your own note', help: 'It never goes into a story.', as: 'text', max: 4000, rows: 2 };
const PERSON: readonly Field[] = [
    { key: 'name', label: 'Name', as: 'line', max: 80 }, { key: 'age', label: 'Age', help: '18 or older. Empty says nothing.', as: 'age', min: 18, max: 120 },
    { key: 'gender', label: 'Gender', as: 'gender' }, { key: 'pronouns', label: 'Pronouns', as: 'line', max: 30 },
    { key: 'looks', label: 'Looks', as: 'text', max: 2000, rows: 3 }, { key: 'about', label: 'Who they are', as: 'text', max: 4000, rows: 5 },
];
const VOICE: readonly Field[] = [
    { key: 'manner', label: 'How they speak', as: 'text', max: 1000, rows: 2 }, { key: 'phrases', label: 'Things they say', help: 'One on each line, 10 at most, 80 letters each.', as: 'list' },
    { key: 'never', label: 'Things they never say', help: 'One on each line, 16 at most, 80 letters each.', as: 'list' }, { key: 'examples', label: 'Examples of how they talk', help: 'One on each line, 4 at most, 200 letters each.', as: 'list' },
    { key: 'traits', label: 'Character traits', as: 'text', max: 360, rows: 2 }, { key: 'values', label: 'What matters to them', as: 'text', max: 360, rows: 2 }, { key: 'belief', label: 'What they believe about themselves', as: 'text', max: 360, rows: 2 },
];
const PRESET: readonly Field[] = [
    { key: 'style', label: 'How it is told', help: 'In your own words. What is true in the story comes first.', as: 'text', max: 2000, rows: 5 },
    { key: 'from', label: 'A reply has at least this many words', as: 'number', min: 20, max: 5000 }, { key: 'to', label: 'And at most', as: 'number', min: 20, max: 5000 },
    { key: 'maxAdvanceMinutes', label: 'Minutes a reply may move time on by itself', as: 'number', min: 1, max: 525_600 },
    { key: 'track', label: 'Read each reply for what changed', as: 'yes' }, { key: 'review', label: 'Check each reply before it is saved', as: 'yes' },
    { key: 'edit', label: 'Smooth out repeated phrases', as: 'yes' }, { key: 'background', label: 'Work after a turn', as: 'yes' },
];
export const FIELDS: Record<LibraryKind, readonly Field[]> = { card: [TITLE, ...PERSON, ...VOICE, NOTE], persona: [TITLE, ...PERSON, NOTE], preset: [TITLE, ...PRESET, NOTE] };
const LISTS = new Set(VOICE.filter(f => f.as === 'list').map(f => f.key));

function toForm(kind: LibraryKind, body: LibraryItem['body'] | null): Form {
    const b = (body ?? {}) as Record<string, unknown>, v = (b['values'] ?? {}) as PresetValues, say = (x: unknown) => (x === null || x === undefined ? '' : Array.isArray(x) ? x.join('\n') : String(x));
    const flat: Record<string, unknown> = kind === 'preset' ? { ...b, ...v, from: v.words?.[0], to: v.words?.[1] } : b;
    return Object.fromEntries(FIELDS[kind].map(f => [f.key, say(flat[f.key])]));
}
/** What is sent, or what is wrong with it and where. */
function toItem(kind: LibraryKind, base: number, f: Form): { item: SaveItem } | { wrong: string; field: string } {
    const num = (k: string) => (f[k]!.trim() ? Number(f[k]) : null), own = { title: f['title']!, note: f['note']! };
    let body: Record<string, unknown>;
    if (kind === 'preset') {
        const [from, to] = [num('from'), num('to')];
        if ((from === null) !== (to === null)) return { wrong: 'Give both lengths, or neither.', field: from === null ? 'from' : 'to' };
        if (from !== null && from > to!) return { wrong: 'The least is more than the most.', field: 'from' };
        body = { ...own, values: { ...(f['style']!.trim() ? { style: f['style'] } : {}), ...(from === null ? {} : { words: [from, to] }), ...(num('maxAdvanceMinutes') === null ? {} : { maxAdvanceMinutes: num('maxAdvanceMinutes') }), ...Object.fromEntries(['track', 'review', 'edit', 'background'].filter(k => f[k]).map(k => [k, f[k] === 'true'])) } };
    } else body = { ...Object.fromEntries(FIELDS[kind].map(x => [x.key, LISTS.has(x.key) ? f[x.key]!.split('\n').map(l => l.trim()).filter(Boolean) : f[x.key]])), age: num('age'), gender: f['gender'] || null };
    const r = SaveItem.safeParse({ kind, base, body });
    if (r.success) return { item: r.data };
    const path = r.error.issues[0]!.path.slice(1).map(String), key = path[0] === 'values' ? (path[1] === 'words' ? 'from' : path[1]) : path[0], field = FIELDS[kind].find(x => x.key === key) ?? TITLE;
    return { wrong: `Look at “${field.label}”. ${field.help ?? (field.min ? `It can be from ${field.min} to ${field.max!.toLocaleString('en-US')}.` : `It can hold ${field.max?.toLocaleString('en-US')} letters and cannot be only spaces.`)}`, field: field.key };
}

type Kept = Readonly<{ kind: LibraryKind; base: number; form: Form }>;
const keyOf = (account: string, id: string) => `cn2.10:library:${JSON.stringify([account, id])}`;
const unsaved = (account: string, id: string): Kept | null => { try { const k = JSON.parse(localStorage.getItem(keyOf(account, id)) ?? 'null') as Kept | null; return k && KIND[k.kind] && typeof k.form === 'object' ? { ...k, form: { ...toForm(k.kind, null), ...k.form } } : null; } catch { return null; } };
const keep = (account: string, id: string, k: Kept | null): boolean => { try { if (k) localStorage.setItem(keyOf(account, id), JSON.stringify(k)); else localStorage.removeItem(keyOf(account, id)); return true; } catch { return !k; } };

export function Library({ account, item, go, onEnded }: { account: string; /** The one that is open. */ item: string | null; go: (path: string) => void; onEnded: () => void }) {
    const [all, set] = useState<LibraryItem[] | null>(null), [error, setError] = useState<string | null>(null), [said, setSaid] = useState('');
    const failed = useCallback((e: unknown) => (e instanceof ApiError && e.status === 401 ? onEnded() : setError(words(e))), [onEnded]);
    const load = useCallback(() => readLibrary().then(l => { set(l.items); setError(null); }, failed), [failed]);
    useEffect(() => { void load(); }, [load]);
    const last = useRef<string | null>(null), top = useRef<HTMLHeadingElement>(null);
    // Back from one: to its name in the list, or the top of the page.
    useLayoutEffect(() => { if (item) last.current = item; else if (last.current && all) { (document.querySelector<HTMLElement>(`[data-item="${CSS.escape(last.current)}"]`) ?? top.current)?.focus(); last.current = null; } }, [item, all]);
    if (item) {
        const it = all?.find(x => x.id === item) ?? null, asked = new URLSearchParams(location.search).get('new'), kind = it?.kind ?? unsaved(account, item)?.kind ?? (asked && Object.hasOwn(KIND, asked) ? asked as LibraryKind : null);
        return (
            <main className="page home library">
                <p><a className="copy" href="/library" onClick={e => { e.preventDefault(); go('/library'); }}>Back to your library</a></p>
                {error && <p className="alert" role="alert">{error} <button type="button" onClick={() => void load()}>Load again</button></p>}
                {all === null ? !error && <p role="status">Loading…</p> : kind ? <Edit key={item} account={account} id={item} kind={kind} it={it} put={x => set(l => [x, ...(l ?? []).filter(y => y.id !== x.id)])} gone={title => { set(l => (l ?? []).filter(y => y.id !== item)); setSaid(`${title} was deleted.`); go('/library'); }} onEnded={onEnded} /> : <><h1>Not in your library</h1><p>It was deleted, or it belongs to someone else.</p></>}
            </main>
        );
    }
    const change = async (x: LibraryItem, c: { archived?: boolean; standard?: boolean }, done: string) => { setSaid(''); try { const now = await changeItem(x.id, c); set(l => (l ?? []).map(y => (y.id === x.id ? now : c.standard ? { ...y, standard: false } : y))); setError(null); setSaid(done); } catch (e) { failed(e); } };
    const row = (x: LibraryItem) => (
        <li key={x.id} data-testid="item">
            <div className="story-line"><a href={`/library/${x.id}`} data-item={x.id} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(`/library/${x.id}`); }}>{x.body.title}</a>
                <span className="muted small under">{['name' in x.body && x.body.name !== x.body.title && x.body.name, `Version ${x.version}`, when(x.updatedAt), x.standard && 'New stories start with it', unsaved(account, x.id) && 'Changes not saved yet'].filter(Boolean).join(' · ')}</span></div>
            <details><summary aria-label={`More for ${x.body.title}`}>More</summary><div className="row">
                {x.kind === 'preset' && !x.archived && <button type="button" aria-pressed={x.standard} onClick={() => void change(x, { standard: !x.standard }, x.standard ? 'New stories start with the standard settings.' : `New stories start with ${x.body.title}.`)}>New stories start with it</button>}
                <button type="button" onClick={() => void change(x, { archived: !x.archived, ...(x.standard && !x.archived ? { standard: false } : {}) }, x.archived ? `${x.body.title} is back in the list.` : `${x.body.title} is under Put away.`)}>{x.archived ? 'Take out again' : 'Put away'}</button>
            </div></details>
        </li>
    );
    return (
        <main className="page home library">
            <h1 ref={top} tabIndex={-1}>Library</h1>
            <p><a className="copy" href="/library/assets" onClick={e => { e.preventDefault(); go('/library/assets'); }}>Assets</a> · Pictures, request history and local voice tools.</p>
            <p><a className="copy" href="/library/campaigns" onClick={e => { e.preventDefault(); go('/library/campaigns'); }}>Campaign Studio</a> · Write, playtest and share a branching scenario.</p>
            <p><a className="copy" href="/library/worlds" onClick={e => { e.preventDefault(); go('/library/worlds'); }}>World Studio</a> · Design a setting before you start a campaign.</p>
            <p className="muted">Yours alone. A story takes a copy of what you choose from here; changing it here later changes no story.</p>
            {error && <p className="alert" role="alert">{error} <button type="button" onClick={() => void load()}>Load again</button></p>}
            <p role="status" className={said ? '' : 'sr-only'}>{all === null && !error ? 'Loading…' : said}</p>
            <Campaigns/>
            {all && (Object.keys(KIND) as LibraryKind[]).map(k => {
                const mine = all.filter(x => x.kind === k), here = mine.filter(x => !x.archived), away = mine.filter(x => x.archived);
                return (
                    <section key={k} aria-labelledby={`of-${k}`}>
                        <h2 id={`of-${k}`}>{KIND[k].many}</h2><p className="muted small">{KIND[k].what}</p>
                        {here.length > 0 && <ul className="stories" aria-labelledby={`of-${k}`}>{here.map(row)}</ul>}
                        {away.length > 0 && <details><summary>Put away ({away.length})</summary><ul className="stories" aria-label={`${KIND[k].many}, put away`}>{away.map(row)}</ul></details>}
                        <button type="button" onClick={() => go(`/library/${crypto.randomUUID()}?new=${k}`)}>New {KIND[k].one}</button>
                    </section>
                );
            })}
        </main>
    );
}

function Edit({ account, id, kind, it, put, gone, onEnded }: { account: string; id: string; kind: LibraryKind; it: LibraryItem | null; put: (x: LibraryItem) => void; gone: (title: string) => void; onEnded: () => void }) {
    const [start] = useState(() => unsaved(account, id)), [form, setForm] = useState<Form>(() => start?.form ?? toForm(kind, it?.body ?? null)), [base, setBase] = useState(start?.base ?? it?.version ?? 0);
    const [kept, setKept] = useState(true), [busy, setBusy] = useState(false), [wrong, setWrong] = useState<{ wrong: string; field?: string } | null>(null), [said, setSaid] = useState(''), [sure, setSure] = useState(false), [seen, setSeen] = useState(0), top = useRef<HTMLHeadingElement>(null);
    useLayoutEffect(() => top.current?.focus(), []);
    const was = toForm(kind, it?.body ?? null), dirty = FIELDS[kind].some(f => form[f.key] !== was[f.key]), other = it !== null && it.version !== base && dirty;
    const type = (f: Form) => { setForm(f); setSaid(''); setWrong(null); setKept(keep(account, id, FIELDS[kind].some(x => f[x.key] !== was[x.key]) ? { kind, base, form: f } : null)); };
    const take = (x: LibraryItem) => { keep(account, id, null); setForm(toForm(kind, x.body)); setBase(x.version); setWrong(null); };
    const save = async (e: FormEvent) => {
        e.preventDefault();
        const over = it?.version ?? 0, x = toItem(kind, over, form);
        if ('wrong' in x) { setWrong(x); document.getElementById(`f-${x.field}`)?.focus(); return; }
        setBusy(true); setSaid('');
        try { const now = await saveItem(id, x.item); put(now); take(now); setSaid(`Saved as version ${now.version}.`); setSeen(n => n + 1); if (location.search) history.replaceState(null, '', location.pathname); }
        catch (err) {
            if (err instanceof ApiError && err.status === 401) return onEnded();
            const item = err instanceof ApiError && err.status === 409 ? err.body?.['item'] as LibraryItem | undefined : undefined;
            if (item) put(item); else setWrong({ wrong: words(err) });
        } finally { setBusy(false); }
    };
    const del = async () => { try { await deleteItem(id); } catch (e) { if (!(e instanceof ApiError && e.status === 404)) { if (e instanceof ApiError && e.status === 401) return onEnded(); return setWrong({ wrong: words(e) }); } } keep(account, id, null); gone(it!.body.title); };
    const field = (f: Field) => {
        const at = { id: `f-${f.key}`, value: form[f.key]!, 'aria-invalid': wrong?.field === f.key || undefined, 'aria-describedby': f.help ? `h-${f.key}` : undefined, onChange: (e: { target: { value: string } }) => type({ ...form, [f.key]: e.target.value }) };
        return (
            <div key={f.key} className="part"><label htmlFor={at.id}>{f.label}</label>
                {f.as === 'line' ? <input {...at} maxLength={f.max} required={f.key === 'title' || f.key === 'name'} autoComplete="off" />
                    : f.as === 'age' || f.as === 'number' ? <input {...at} type="number" inputMode="numeric" min={f.min} max={f.max} step={1} />
                    : f.as === 'gender' ? <select {...at}><option value="">Not said</option><option value="woman">Woman</option><option value="man">Man</option><option value="nonbinary">Nonbinary</option></select>
                    : f.as === 'yes' ? <select {...at}><option value="">Not said here</option><option value="true">Yes</option><option value="false">No</option></select>
                    : <textarea {...at} rows={f.rows ?? 3} maxLength={f.max} />}
                {f.help && <p id={`h-${f.key}`} className="muted small">{f.help}</p>}</div>
        );
    };
    return (
        <>
            <h1 ref={top} tabIndex={-1}>{it ? it.body.title : `New ${KIND[kind].one}`}</h1>
            {it && <p className="muted small">Version {it.version}, saved {when(it.updatedAt)}{it.archived ? '. Put away' : ''}</p>}
            {kind === 'preset' && <p className="muted">What you leave empty stays as it is without the preset.</p>}
            {start && dirty && !said && <p className="small" data-testid="kept-form">Your changes that were not saved are still here.</p>}
            {!kept && <p className="alert" role="alert">This device has no room to keep your changes. They are safe only while this page is open.</p>}
            <form className="stack" noValidate onSubmit={e => void save(e)}>
                {FIELDS[kind].map(field)}
                {other && <div className="notice stack" role="alert"><p>It was changed somewhere else since you began: that is version {it.version}. Your words are still in the form.</p><button type="button" onClick={() => take(it)}>Take version {it.version} instead</button></div>}
                {wrong && <p className="alert" role="alert">{wrong.wrong}</p>}
                <div className="row"><button type="submit" className="primary" disabled={busy || !dirty}>{other ? `Save mine as version ${it.version + 1}` : 'Save'}</button>{dirty && it && !other && <button type="button" onClick={() => take(it)}>Leave it as it was</button>}</div>
                <p role="status" className={said ? '' : 'sr-only'}>{said}</p>
            </form>
            {it && <Versions key={seen} it={it} use={b => type(toForm(kind, b))} />}
            {it && <section aria-labelledby="delete" className="stack"><h2 id="delete">Delete it</h2>
                <p className="muted small">With all its versions. Stories that took something from it keep what they took.</p>
                {sure ? <div className="row"><button type="button" className="danger" onClick={() => void del()}>Yes, delete it</button><button type="button" onClick={() => setSure(false)}>Keep it</button></div> : <button type="button" onClick={() => setSure(true)}>Delete {it.body.title}</button>}</section>}
        </>
    );
}

function Versions({ it, use }: { it: LibraryItem; use: (b: LibraryItem['body']) => void }) {
    const [all, set] = useState<LibraryVersions['versions'] | 'failed' | null>(null), now = toForm(it.kind, it.body);
    const open = () => { if (!Array.isArray(all)) libraryVersions(it.id).then(v => set(v.versions), () => set('failed')); };
    if (it.version < 2) return null;
    return (
        <details onToggle={e => { if (e.currentTarget.open) open(); }}><summary>Earlier versions ({it.version - 1})</summary>
            {all === null ? <p className="muted">Loading…</p> : all === 'failed' ? <p className="muted">They could not be loaded.</p> : <ul className="stories">{[...all].filter(v => v.version !== it.version).sort((a, b) => b.version - a.version).map(v => {
                const then = toForm(it.kind, v.body), other = FIELDS[it.kind].filter(f => then[f.key] !== now[f.key]);
                return <li key={v.version} data-testid="version"><strong>Version {v.version}</strong> <span className="muted small">{when(v.createdAt)}</span>
                    <dl>{other.map(f => <div key={f.key}><dt>{f.label}</dt><dd>{then[f.key] || <span className="muted">Nothing</span>}</dd></div>)}</dl>{!other.length && <p className="muted small">The same as now.</p>}
                    {other.length > 0 && <button type="button" aria-label={`Put version ${v.version} in the form`} onClick={() => use(v.body)}>Put it in the form</button>}</li>;
            })}</ul>}
        </details>
    );
}
