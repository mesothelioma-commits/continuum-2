// Looking after the server (P10.4-1, UX02-59): accounts, AI connections, spending limits, work and backups. For an
// administrator; the server asks again at every request, and one "no" takes the whole page away. It shows no story, no
// title and no key.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Routing, Resources, QueueStatus, Trial } from './RuntimeSettings.tsx';
import { Runtime, ModelConnection, privateOption, type AccountView, type AdminActivity, type ServerState } from '@cn2/contracts';
import { ApiError, addAccount, assignModels, changeAccount, modelSettings, pauseModels, readAccounts, readServer, removeConnection, saveConnection, setLimits, type Connection, type ModelSettings } from './protocol/api.ts';
import { Part, useAct } from './Account.tsx';
import { Backups } from './Home.tsx';

const TABS = [['accounts', 'Accounts'], ['ai', 'AI'], ['limits', 'Spending'], ['server', 'Server']] as const;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
type Act = ReturnType<typeof useAct>['act'];
type Ways = { act: Act; busy: boolean; failed: (e: unknown) => void };

export function Admin({ path, go, onEnded, onDenied }: { path: string; go: (path: string) => void; onEnded: () => void; onDenied: () => void }) {
    const tab = TABS.find(t => path === `/admin/${t[0]}`)?.[0] ?? 'accounts', top = useRef<HTMLHeadingElement>(null);
    const [denied, setDenied] = useState(false), [error, setError] = useState<string | null>(null), { busy, act, say } = useAct(onEnded);
    useLayoutEffect(() => top.current?.focus(), []);
    const failed = useCallback((e: unknown) => { if (e instanceof ApiError && e.status === 401) onEnded(); else if (e instanceof ApiError && e.status === 403) { setDenied(true); onDenied(); } else setError('It could not be loaded.'); }, [onEnded, onDenied]);
    // A right taken away while the page is open: whatever is asked next closes it.
    const ask: Act = async (what, done) => act(async () => { try { return await what(); } catch (e) { if (e instanceof ApiError && e.status === 403) failed(e); throw e; } }, done);
    if (denied) return <main className="page home"><h1 ref={top} tabIndex={-1}>Administration</h1><p>Only an administrator can open this page.</p></main>;
    const ways: Ways = { act: ask, busy, failed };
    return (
        <main className="page home library admin">
            <h1 ref={top} tabIndex={-1}>Administration</h1><p className="muted">For this server. What people play and write is not shown here.</p>
            <nav className="row" aria-label="Administration">{TABS.map(([id, name]) => <a key={id} className="copy" href={`/admin/${id}`} aria-current={tab === id ? 'page' : undefined} onClick={e => { e.preventDefault(); setError(null); go(`/admin/${id}`); }}>{name}</a>)}</nav>
            {error && <p className="alert" role="alert">{error}{tab !== 'server' && ' Reload to try again.'}</p>}{say}
            {error && tab === 'server' ? <button type="button" onClick={() => setError(null)}>Try again</button> : tab === 'accounts' ? <Accounts {...ways} /> : tab === 'server' ? <Server {...ways} /> : <Models key={tab} tab={tab} {...ways} />}
        </main>
    );
}

function Accounts({ act, busy, failed }: Ways) {
    const [all, set] = useState<AccountView[] | null>(null), [sure, setSure] = useState<string | null>(null);
    const load = useCallback(() => readAccounts().then(r => set(r.accounts), failed), [failed]);
    useEffect(() => { void load(); }, [load]);
    if (!all) return <p role="status">Loading…</p>;
    const change = async (a: AccountView, x: Parameters<typeof changeAccount>[1], done: string) => { setSure(null); const ok = await act(() => changeAccount(a.id, x), done); void load(); return ok; };
    const add = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const form = e.currentTarget, f = new FormData(form), name = String(f.get('name')).trim(); if (await act(() => addAccount(name, String(f.get('password'))), `${name} can sign in now.`)) { form.reset(); void load(); } };
    return (
        <>
            <section aria-labelledby="accounts"><h2 id="accounts">Accounts</h2><ul className="stories">{all.map(a => (
                <li key={a.id} data-testid="account"><div className="story-line"><strong>{a.name}</strong><span className="muted small under">{[a.you && 'You', a.admin && 'Administrator', a.closed && 'Closed', a.stories === 1 ? '1 story' : `${a.stories} stories`, a.lastSignIn ? `Last signed in ${when(a.lastSignIn)}` : 'Not signed in anywhere'].filter(Boolean).join(' · ')}</span></div>
                    <details><summary aria-label={`More for ${a.name}`}>More</summary><div className="stack">
                        <button type="button" disabled={busy} onClick={() => void change(a, { admin: !a.admin }, a.admin ? `${a.name} is no administrator any more.` : `${a.name} is an administrator now.`)}>{a.admin ? 'Take administration away' : 'Make an administrator'}</button>
                        {!a.you && (a.closed ? <button type="button" disabled={busy} onClick={() => void change(a, { closed: false }, `${a.name} can sign in again.`)}>Open it again</button>
                            : sure === a.id ? <div className="row"><button type="button" className="danger" disabled={busy} onClick={() => void change(a, { closed: true }, `${a.name} is signed out and cannot sign in. Their stories are kept.`)}>Yes, close it</button><button type="button" onClick={() => setSure(null)}>Leave it open</button></div>
                                : <button type="button" onClick={() => setSure(a.id)}>Close the account</button>)}
                        {!a.you && <form className="stack" onSubmit={async e => { e.preventDefault(); const f = e.currentTarget; if (await change(a, { password: String(new FormData(f).get('password')) }, `${a.name} has a new password and has to sign in again.`)) f.reset(); }}>
                            <Part id={`pw-${a.id}`} label={`New password for ${a.name}`} help="At least 10 characters. Tell them yourself: it is not sent anywhere."><input id={`pw-${a.id}`} name="password" type="password" autoComplete="new-password" minLength={10} required aria-describedby={`pw-${a.id}-h`} /></Part><button type="submit" disabled={busy}>Set it</button></form>}
                    </div></details></li>))}</ul></section>
            <section aria-labelledby="add"><h2 id="add">Add an account</h2><p className="muted small">Nobody can make one by themselves.</p><form className="stack" onSubmit={e => void add(e)}>
                <Part id="a-name" label="Name"><input id="a-name" name="name" autoComplete="off" minLength={2} maxLength={40} required /></Part>
                <Part id="a-password" label="Password" help="At least 10 characters. They can change it under Your account."><input id="a-password" name="password" type="password" autoComplete="new-password" minLength={10} required aria-describedby="a-password-h" /></Part>
                <button type="submit" className="primary" disabled={busy}>Add it</button></form></section>
        </>
    );
}

const SORTS = [
    { id: 'openai', name: 'A service that speaks OpenAI’s protocol', adapter: 'openai', kind: 'api', url: 'https://', help: 'Most providers do. The address usually ends in /v1.' },
    { id: 'anthropic', name: 'Anthropic', adapter: 'anthropic', kind: 'api', url: 'https://api.anthropic.com', help: 'The address without /v1.' },
    { id: 'ollama', name: 'Ollama on a computer of yours', adapter: 'ollama', kind: 'local', url: 'http://127.0.0.1:11434', help: 'Use an inference host you trust.' },
    { id: 'local', name: 'Another program on a computer of yours', adapter: 'openai', kind: 'local', url: 'http://127.0.0.1:1234/v1', help: 'LM Studio, llama.cpp and the like speak OpenAI’s protocol.' },
] as const;
const sortOf = (c: Pick<Connection, 'adapter' | 'kind'>) => SORTS.find(s => s.adapter === c.adapter && s.kind === c.kind) ?? SORTS.find(s => s.adapter === c.adapter)!;
const DOES: Record<string, string> = {
    shadow:'Comparison tracker', 'create-campaign':'Creates campaign drafts', narrate: 'Writes the replies', intent: 'Understands a turn', extract: 'Reads what changed', review: 'Checks a reply', edit: 'Smooths repeated phrases', character: 'Speaks for a character', memory: 'Remembers', world: 'Moves the world on',
    npc: 'Decides for others', relate: 'Follows relationships', scene: 'Sets the scene', campaign: 'Follows the campaign', simulate: 'Works out time that is skipped', summary: 'Sums chapters up',
};
const dollars = (micros: number) => (micros / 1e6).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
/** Dollars as typed, in millionths; null when empty, NaN when it is no amount. */
const micros = (t: string) => { const x = t.trim().replace(',', '.'); return !x ? null : /^\d{1,6}(\.\d{1,6})?$/.test(x) ? Math.round(Number(x) * 1e6) : NaN; };

function Models({ tab, act, busy, failed }: Ways & { tab: 'ai' | 'limits' }) {
    const [m, set] = useState<ModelSettings | null>(null), [edit, setEdit] = useState<string | null>(null);
    const load = useCallback(() => modelSettings().then(set, failed), [failed]);
    useEffect(() => { void load(); }, [load]);
    if (!m) return <p role="status">Loading…</p>;
    const does = async (what: () => Promise<unknown>, done: string) => { const ok = await act(what, done); void load(); return ok; };
    if (tab === 'limits') return <Limits m={m} busy={busy} does={does} />;
    const of = (purpose: string) => m.assignments.find(a => a.purpose === purpose)?.connectionId ?? '';
    const assign = (purpose: string, id: string) => does(() => assignModels([...m.assignments.filter(a => a.purpose !== purpose), ...(id ? [{ purpose, connectionId: id, model: null }] : [])],undefined,m.routingRevision), 'Saved. It holds from the next call on.');
    const choice = (purpose: string, name: string, none: string) => <label key={purpose} className="field">{name}<select value={of(purpose)} disabled={busy} onChange={e => void assign(purpose, e.target.value)}><option value="">{none}</option>{m.connections.map(c => <option key={c.id} value={c.id}>{c.name}{c.enabled ? '' : ' (off)'}</option>)}</select></label>;
    const done = async (what: () => Promise<unknown>, text: string) => { if (await does(what, text)) setEdit(null); };
    return (
        <>
            <section aria-labelledby="connections"><h2 id="connections">AI connections</h2>{!m.connections.length && <p>There is none yet, so no story can be written by an AI.</p>}
                <ul className="stories">{m.connections.map(c => <li key={c.id} data-testid="connection"><div className="story-line"><strong>{c.name}</strong><span className="muted small under">{[c.model, sortOf(c).name, c.kind === 'api' && (c.hasKey ? 'A key is kept' : 'No key'), !c.enabled && 'Off', !m.assignments.some(a => a.connectionId === c.id) && 'Nothing uses it yet'].filter(Boolean).join(' · ')}</span></div>
                    {edit === c.id ? null : <button type="button" onClick={() => setEdit(c.id)} aria-label={`Change ${c.name}`}>Change</button>}{edit === c.id && <Edit c={c} taken={[]} busy={busy} save={done} close={() => setEdit(null)} remove={() => done(() => removeConnection(c.id), `${c.name} and its key are removed.`)} />}</li>)}</ul>
                {edit === '' ? <Edit c={null} taken={m.connections.map(c => c.id)} busy={busy} save={done} close={() => setEdit(null)} /> : <button type="button" onClick={() => setEdit('')}>Add a connection</button>}</section>
            <Routing key={m.routingRevision} settings={m} roles={DOES} busy={busy}
                save={(policy,routes)=>void does(()=>assignModels(routes,policy,m.routingRevision),'Routing saved.')} />
            {m.assignments.some(a=>a.purpose==='shadow') && <Trial key={'trial-'+m.routingRevision} settings={m} />}
            <QueueStatus settings={m} refresh={()=>void load()} />
            {m.connections.length > 0 && m.routing.mode==='legacy' && <section aria-labelledby="uses" className="stack"><h2 id="uses">Which does the work</h2>{choice('*', 'Everything', 'Nothing: no AI')}
                <details><summary>Something else for part of it</summary><div className="stack">{Object.entries(DOES).map(([k, name]) => choice(k, name, k==='shadow'?'Unassigned':'As everything'))}</div></details></section>}
            <section aria-labelledby="pause" className="stack"><h2 id="pause">Pause</h2><label className="field">AI calls<select value={m.paused} disabled={busy} onChange={e => void does(() => pauseModels(e.target.value as ModelSettings['paused']), 'Saved.')}><option value="off">Go on</option><option value="background">Only for turns; other work waits</option><option value="all">None at all</option></select></label></section>
        </>
    );
}

function Edit({ c, taken, busy, save, close, remove }: { c: Connection | null; taken: readonly string[]; busy: boolean; save: (what: () => Promise<unknown>, done: string) => Promise<void>; close: () => void; remove?: () => Promise<void> }) {
    const [runtime,setRuntime]=useState(c?.runtime);
    const price = (x: number | undefined) => (x === undefined ? '' : String(x / 1e6));
    const [f, set] = useState(() => ({ sort: c ? sortOf(c).id as string : 'openai', name: c?.name ?? '', url: c?.baseUrl ?? 'https://', model: c?.model ?? '', key: '', drop: false, holds: String(c?.contextTokens ?? 128000), writes: String(c?.maxOutput ?? 8000), tracker: String(c?.trackerOutput ?? ''), retry: String(c?.trackerRetryOutput ?? ''), input: price(c?.prices?.input), output: price(c?.prices?.output), options: c && Object.keys(c.extra).length ? JSON.stringify(c.extra, null, 2) : '', on: c?.enabled ?? true }));
    const [wrong, setWrong] = useState<string | null>(null), [sure, setSure] = useState(false), top = useRef<HTMLHeadingElement>(null), id = c?.id ?? 'new', sort = SORTS.find(s => s.id === f.sort)!;
    useLayoutEffect(() => top.current?.focus(), []);
    const put = (x: Partial<typeof f>) => { set({ ...f, ...x }); setWrong(null); };
    const submit = (e: FormEvent) => {
        e.preventDefault();
        const [input, output] = [micros(f.input), micros(f.output)], [holds, writes] = [Number(f.holds), Number(f.writes)];
        if (Number.isNaN(input) || Number.isNaN(output) || (input === null) !== (output === null)) return setWrong('Give both prices in dollars, like 0.25, or neither.');
        if (!(Number.isInteger(holds) && holds >= 1000 && holds <= 10_000_000 && Number.isInteger(writes) && writes >= 100 && writes <= 1_000_000)) return setWrong('The model holds at least 1,000 tokens and writes at least 100.');
        const normal = f.tracker.trim() ? Number(f.tracker) : Math.min(writes,6000);
        const retry = f.retry.trim() ? Number(f.retry) : Math.max(normal,Math.min(writes,10000));
        if (![normal,retry].every(n=>Number.isInteger(n) && n>=100 && n<holds && n<=1_000_000) || normal>writes || retry<normal)
            return setWrong('Use whole tracker limits of at least 100 below the context size. The first must fit the usual output limit. The retry must be at least the first.');
        let slug = f.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') || 'connection'; for (let n = 2, base = slug; taken.includes(slug); n++) slug = `${base}-${n}`;
        let extra: Connection['extra'];
        try {
            const value: unknown = JSON.parse(f.options.trim() || '{}');
            if (privateOption(value)) return setWrong('Use the separate key field for credentials.');
            extra = ModelConnection.shape.extra.parse(value);
        } catch { return setWrong('Provider options need a JSON object. Check the names, quotes and values.'); }
        const capacity=Runtime.safeParse(runtime);
        if(sort.kind==='local' && runtime && !capacity.success) return setWrong(capacity.error.issues[0]?.message??'Check resource budgets.');
        const connection: Connection = { ...(runtime && sort.kind==='local'?{runtime}:{}), id: c?.id ?? slug, name: f.name.trim(), adapter: sort.adapter, kind: sort.kind, baseUrl: f.url.trim(), model: f.model.trim(), contextTokens: holds, maxOutput: writes,
            ...(f.tracker.trim() ? {trackerOutput:normal} : {}), ...(f.retry.trim() ? {trackerRetryOutput:retry} : {}), prices: input === null || output === null ? null : { input, output }, extra, enabled: f.on };
        void save(() => saveConnection(connection, f.drop ? '' : f.key.trim() || undefined), `${connection.name} is saved.`);
    };
    const text = (k: 'name' | 'url' | 'model' | 'holds' | 'writes' | 'tracker' | 'retry' | 'input' | 'output', label: string, help?: string, more: object = {}) => <Part id={`${id}-${k}`} label={label} {...(help ? { help } : {})}><input id={`${id}-${k}`} value={f[k]} onChange={e => put({ [k]: e.target.value })} autoComplete="off" spellCheck={false} {...(help ? { 'aria-describedby': `${id}-${k}-h` } : {})} {...more} /></Part>;
    return (
        <form className="stack notice" onSubmit={submit} aria-labelledby={`${id}-top`}>
            <h3 id={`${id}-top`} ref={top} tabIndex={-1}>{c ? `Change ${c.name}` : 'A new connection'}</h3>
            <Part id={`${id}-sort`} label="What it is" help={sort.help}><select id={`${id}-sort`} value={f.sort} aria-describedby={`${id}-sort-h`} onChange={e => { const s = SORTS.find(x => x.id === e.target.value)!; put({ sort: s.id, ...(f.url === sort.url || !f.url ? { url: s.url } : {}) }); }}>{SORTS.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Part>
            {text('name', 'Called', undefined, { required: true, maxLength: 80 })}{text('url', 'Address', undefined, { required: true, inputMode: 'url' })}{text('model', 'Model', 'As the service writes it.', { required: true, maxLength: 200 })}
            <Part id={`${id}-key`} label="Key" help={c?.hasKey ? 'One is kept and never shown. Empty leaves it as it is.' : 'Kept on the server in its own file, never shown again. A program of your own often needs none.'}><input id={`${id}-key`} type="password" value={f.key} autoComplete="off" disabled={f.drop} aria-describedby={`${id}-key-h`} onChange={e => put({ key: e.target.value })} /></Part>
            {c?.hasKey && <label className="check"><input type="checkbox" checked={f.drop} onChange={e => put({ drop: e.target.checked })} /> Forget the key that is kept</label>}
            <details><summary>What it holds and costs</summary><div className="stack">{text('holds', 'Tokens it can hold', undefined, { inputMode: 'numeric' })}{text('writes', 'Tokens it may write in one answer', undefined, { inputMode: 'numeric' })}
                {text('tracker', 'Tracker output tokens', 'Leave blank for 6,000 or the usual output limit, whichever is lower.', {inputMode:'numeric'})}
                {text('retry', 'Tracker retry tokens', 'One retry after a cutoff. Blank uses up to 10,000 within the usual limit. Set a higher value to override that limit for this retry only. Match the first limit to disable the retry.', {inputMode:'numeric'})}
                {text('input', 'Dollars for a million tokens read', 'Empty: not known. Then its cost is not counted, and a limit in dollars stops it.', { inputMode: 'decimal' })}{text('output', 'Dollars for a million tokens written', undefined, { inputMode: 'decimal' })}</div></details>
            {sort.kind==='local' && <Resources value={runtime} onChange={setRuntime} />}
            <details><summary>Provider options</summary>
                <p className="muted small" id={id + '-options-help'}>Optional JSON object sent to this model service. Leave blank for defaults. For per-role reasoning, use cn2Roles with keys such as extract, review, simulate or simulate-retry. Each accepts provider-supported reasoning_effort, reasoning, thinking or enable_thinking settings. Other administrators can read these options. Keep credentials in the key field.</p>
                <label className="field">Request options<textarea rows={5} spellCheck={false} autoComplete="off" aria-describedby={id + '-options-help'} value={f.options} onChange={e => put({ options: e.target.value })} /></label>
            </details>
            <label className="check"><input type="checkbox" checked={f.on} onChange={e => put({ on: e.target.checked })} /> It may be used</label>
            {wrong && <p className="alert" role="alert">{wrong}</p>}
            <div className="row"><button type="submit" className="primary" disabled={busy}>Save</button><button type="button" onClick={close}>Cancel</button>{remove && !sure && <button type="button" onClick={() => setSure(true)}>Remove it</button>}</div>
            {remove && sure && <div className="row"><button type="button" className="danger" disabled={busy} onClick={() => void remove()}>Yes, remove it and its key</button><button type="button" onClick={() => setSure(false)}>Keep it</button></div>}
        </form>
    );
}

function Limits({ m, busy, does }: { m: ModelSettings; busy: boolean; does: (what: () => Promise<unknown>, done: string) => Promise<boolean> }) {
    const lanes = ['all', 'background'] as const, at = (lane: string) => m.limits.find(l => l.scope === 'all' && l.lane === lane), single = m.limits.filter(l => l.scope !== 'all');
    const [f, set] = useState(() => Object.fromEntries(lanes.map(l => [l, { calls: at(l)?.calls?.toString() ?? '', cost: at(l)?.costMicros === undefined || at(l)?.costMicros === null ? '' : String(at(l)!.costMicros! / 1e6) }])) as Record<(typeof lanes)[number], { calls: string; cost: string }>), [wrong, setWrong] = useState<string | null>(null);
    const save = (e: FormEvent) => {
        e.preventDefault(); const next = lanes.map(lane => ({ id: at(lane)?.id ?? (lane === 'all' ? 'day' : 'day-background'), scope: 'all', lane, calls: f[lane].calls.trim() ? Number(f[lane].calls) : null, costMicros: micros(f[lane].cost) }));
        if (next.some(l => (l.calls !== null && !(Number.isInteger(l.calls) && l.calls >= 0 && l.calls <= 1_000_000)) || Number.isNaN(l.costMicros))) return setWrong('Calls are a whole number, and dollars look like 2.50.');
        // Any further limit on everything that was set another way stays, and so do those of single stories.
        const mine = new Set(next.map(l => l.id)); setWrong(null); void does(() => setLimits([...m.limits.filter(l => !mine.has(l.id)), ...next.filter(l => l.calls !== null || l.costMicros !== null)]), 'Saved. It holds from the next call on.');
    };
    const spent = (x: ModelSettings['today']['all']) => [`${x.calls} ${x.calls === 1 ? 'call' : 'calls'}`, dollars(x.costMicros), x.unknownCost > 0 && `${x.unknownCost} with an unknown cost`].filter(Boolean).join(', ');
    return (
        <>
            <section aria-labelledby="today"><h2 id="today">Real money today</h2><dl><div><dt>Everything</dt><dd data-testid="today">{spent(m.today.all)}</dd></div><div><dt>Of that, work after a turn</dt><dd>{spent(m.today.background)}</dd></div></dl><p className="muted small">A day is counted in UTC. Money in a story is not in this.</p></section>
            <section aria-labelledby="limits"><h2 id="limits">Limits for a day</h2><p className="muted small">{m.limits.length ? '' : 'None is set. '}What is left empty has no limit. A limit stops calls; it never swaps in a cheaper model.</p>
                <form className="stack" onSubmit={save}>{lanes.map(l => <fieldset key={l}><legend>{l === 'all' ? 'Everything' : 'Work after a turn'}</legend>
                    <Part id={`${l}-calls`} label="Calls"><input id={`${l}-calls`} inputMode="numeric" autoComplete="off" value={f[l].calls} onChange={e => set({ ...f, [l]: { ...f[l], calls: e.target.value } })} /></Part>
                    <Part id={`${l}-cost`} label="Dollars"><input id={`${l}-cost`} inputMode="decimal" autoComplete="off" value={f[l].cost} onChange={e => set({ ...f, [l]: { ...f[l], cost: e.target.value } })} /></Part></fieldset>)}
                    {wrong && <p className="alert" role="alert">{wrong}</p>}<button type="submit" className="primary" disabled={busy}>Save the limits</button></form>
                {single.length > 0 && <p className="muted small">{single.length === 1 ? 'One more limit is' : `${single.length} more limits are`} set for single stories and stay as they are.</p>}</section>
        </>
    );
}

const size = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : b < 1e9 ? `${(b / 1e6).toFixed(1)} MB` : `${(b / 1e9).toFixed(1)} GB`);
const WORK: Record<string, string> = { track: 'Reading replies for what changed', work: 'Work after a turn', skip: 'Skipping ahead' }, STATE: Record<string, string> = { queued: 'waiting', running: 'being done', failed: 'failed', unknown: 'stopped midway, nobody knows whether it was done' };
const ACTION: Record<AdminActivity['action'], string> = {
    create: 'Created an account', account: 'Changed an account', connection: 'Saved a connection',
    remove: 'Removed a connection', assign: 'Changed model assignments', limits: 'Changed spending limits',
    pause: 'Changed the pause setting', backup: 'Created a backup',
};
function Server({ failed }: Ways) {
    const [snapshot, set] = useState<{ data: ServerState; at: string } | null>(null);
    const [again, refresh] = useState(0), [checking, checkingNow] = useState(true);
    const [stale, markStale] = useState(false), [offline, disconnected] = useState(!navigator.onLine);
    const [selected, select] = useState('');
    useEffect(() => {
        const lost = () => { disconnected(true); markStale(true); };
        const back = () => disconnected(false);
        window.addEventListener('offline', lost); window.addEventListener('online', back);
        return () => { window.removeEventListener('offline', lost); window.removeEventListener('online', back); };
    }, []);
    useEffect(() => {
        let active = true;
        checkingNow(true);
        readServer().then(data => {
            if (!active) return;
            set({ data, at: new Date().toLocaleString() });
            markStale(false); checkingNow(false);
            select(old => data.work.some(w => `${w.kind} ${w.state}` === old) ? old : '');
        }, e => {
            if (!active) return;
            checkingNow(false);
            if (e instanceof ApiError || !again) failed(e);
            else markStale(true);
        });
        return () => { active = false; };
    }, [failed, again]);
    if (!snapshot) return <p role="status">Loading…</p>;
    const x = snapshot.data;
    const low = x.free !== null && x.free < Math.max(1e9, 3 * (x.bytes ?? 0)), fact = (k: string, v: ReactNode) => <div><dt>{k}</dt><dd>{v}</dd></div>;
    return (
        <>
            <section aria-labelledby="state"><h2 id="state">How it stands</h2>
                <p role="status">{offline ? 'Offline. Showing the last check.' : checking ? 'Checking again. Previous results are shown.' : stale ? 'These results may be out of date. Check again.' : 'Check complete.'} Last checked at {snapshot.at}.</p>
                <button type="button" disabled={checking || offline} onClick={() => refresh(n => n + 1)}>Check again</button>
                <dl>{fact('Storage', x.storage.ok ? 'Works' : `Not in order: ${x.storage.detail}`)}{fact('Stories and accounts take', x.bytes === null ? 'Not known' : size(x.bytes))}{fact('Room left on the disk', x.free === null ? 'Not known' : size(x.free))}{fact('Version', x.build)}</dl>
                {low && <p className="alert" role="alert">There is little room left. A backup needs as much again as the stories take.</p>}</section>
            <section aria-labelledby="work"><h2 id="work">Work in the background</h2>{x.work.length ? <ul>{x.work.map(w => {
                    const key = `${w.kind} ${w.state}`;
                    return <li key={key}>
                        <button type="button" aria-expanded={selected === key} onClick={() => select(selected === key ? '' : key)}>{WORK[w.kind] ?? 'Housekeeping'}: {w.count} {STATE[w.state] ?? 'unknown'}</button>
                        {selected === key && <p>Last update {when(w.at)}. {w.state === 'failed' ? 'Check the affected story under To review.' : 'This summary is read only.'}</p>}
                    </li>;
                })}</ul> : <p>Nothing waits, and nothing has failed.</p>}<p className="muted small">A reply that could not be read for changes can be read again in its story, under To review.</p></section>
            {x.activity && <section aria-labelledby="activity"><h2 id="activity">Recent administrator actions</h2>
                <p className="muted small">The last 30 successful changes through this app since this server started.</p>
                {x.activity.length ? <ol>{x.activity.map((a, i) => <li key={i}>{ACTION[a.action]} · {a.you ? 'You' : 'Another administrator'} · {when(a.at)}</li>)}</ol> : <p>No changes yet.</p>}
            </section>}
            <Backups />
        </>
    );
}
