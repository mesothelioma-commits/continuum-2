import { useEffect, useRef, useState } from 'react';
import { Album, Purpose, type AssetPage, type Picture } from '@cn2/contracts';
import { ApiError, call, listStories, studio, exportPath } from './protocol/api.ts';
import { SAFE, within } from './shell/safe.ts';

async function encoded(file: Blob, max = 4194304) {
    if (file.size > max) throw new Error('The file is too large.');
    const reader = new FileReader();
    return new Promise<string>((resolve,reject) => {
        reader.onload = () => resolve(String(reader.result).split(',')[1]!);
        reader.onerror = () => reject(new Error('Cannot read file.'));
        reader.readAsDataURL(file);
    });
}
const fileAt = async (url: string, account: string) => {
    const result = await fetch('/api/v2' + url, { headers: { 'x-cn2-account': account, 'x-cn2-protocol': '2.1' }, cache: 'no-store' });
    if (!result.ok || result.headers.get('content-type') !== 'image/png') throw new Error('Picture unavailable.');
    return result.blob();
};
function Thumbnail({ path, account, row, dim }: { path: string; account: string; row: Picture; dim: number }) {
    const [url,set] = useState<string>();
    useEffect(() => {
        let open = true, object = '';
        void fileAt(path,account).then(file => { if (open) { object = URL.createObjectURL(file); set(object); } }, () => { if (open) set(''); });
        return () => { open = false; if (object) URL.revokeObjectURL(object); };
    },[path,account]);
    if (!url) return <p>{url === '' ? 'Picture unavailable. Description below.' : 'Opening picture...'}</p>;
    return <div style={{ position:'relative' }}>
        <img alt={row.caption} src={url} style={{ display:'block', width:'100%', filter:'brightness(' + (100-dim) + '%)' }} />
        {row.labels?.map((l,i) => <button key={i} aria-label={i+1 + '. ' + l.name} style={{ position:'absolute', left:'calc(' + l.x + '% - ' + l.x*0.44 + 'px)', top:'calc(' + l.y + '% - ' + l.y*0.44 + 'px)', padding:0, width:44, height:44, borderRadius:'50%' }}
            onClick={() => document.getElementById('spot-' + row.id + '-' + i)?.focus()}>{i+1}</button>)}
    </div>;
}

function Labels({ row, save }: { row: Picture; save: (labels: NonNullable<Picture['labels']>) => void }) {
    const [name,type] = useState(''), [x,left] = useState(50), [y,top] = useState(50);
    const labels = row.labels ?? [];
    return <>
        {!!labels.length && <ol>{labels.map((l,i) => <li key={i} id={'spot-' + row.id + '-' + i} tabIndex={-1}>
            {l.name} ({l.x}%, {l.y}%) <button aria-label={'Remove label ' + l.name} onClick={() => save(labels.filter((_,j) => i !== j))}>Remove label</button>
        </li>)}</ol>}
        <details><summary>Label a spot</summary>
            <label className="part">Spot name<input maxLength={100} value={name} onChange={e => type(e.target.value)} /></label>
            <label className="part">Across (%)<input type="number" min="0" max="100" value={x} onChange={e => left(Number(e.target.value))} /></label>
            <label className="part">Down (%)<input type="number" min="0" max="100" value={y} onChange={e => top(Number(e.target.value))} /></label>
            <button disabled={labels.length >= 40 || !name.trim() || Math.min(x,y)<0 || Math.max(x,y)>100} onClick={() => save([...labels,{ name,x,y }])}>Add label</button>
        </details>
    </>;
}

type Props = { account: string; onEnded: () => void };
export function Assets({ account,onEnded }: Props) {
    const [stories,set] = useState<{ id: string; title: string }[]>(), [story,choose] = useState(''), [error,fail] = useState(false);
    useEffect(() => {
        void listStories().then(x => set(x.stories.filter(y => y.role === 'owner')), e => {
            if (e instanceof ApiError && e.status === 401) onEnded(); else fail(true);
        });
    },[onEnded]);
    return <main className="page home library stack" style={{ overflowWrap: 'anywhere' }}>
        <a href={within('/library')} className="copy">Back to Library</a><h1>Assets</h1>
        <p>Private pictures and local voice tools for a story you own. Switching branches changes the collection.</p>
        {error && <p role="alert">Could not load your stories. <button onClick={() => location.reload()}>Try again</button></p>}
        {stories && (!stories.length ? <p>Start a story to add pictures.</p> :
            <label className="part">Story<select value={story} onChange={e => choose(e.target.value)}>
                <option value="">Choose a story</option>{stories.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select></label>)}
        {story && <Collection key={story} story={story} account={account} onEnded={onEnded} />}
    </main>;
}

function Collection({ story,account,onEnded }: Props & { story: string }) {
    const [purpose,assign] = useState<NonNullable<Picture['purpose']>>('reference'), [filter,narrow] = useState(''), [variant,link] = useState('');
    const [compact,fold] = useState(false), [dim,shade] = useState(0), [archived,showArchive] = useState(false);
    const [campaigns,showCampaigns] = useState<Array<{ id:string; version:number; title:string }>>([]);
    const base = '/stories/' + story + '/assets';
    const [page,set] = useState<AssetPage>(), [error,fail] = useState(''), [busy,wait] = useState(false);
    const [caption,describe] = useState(''), [file,pick] = useState<File>(), [consent,allow] = useState(false);
    const [draft,type] = useState(''), [audio,play] = useState(''), [wav,clip] = useState<File>(), [voice,permit] = useState(false);
    const ctl = useRef<AbortController | null>(null), upload = useRef<HTMLInputElement>(null), seq = useRef(0);
    const key = useRef(crypto.randomUUID()), currentBranch = useRef('');
    const request = <T,>(suffix: string, body?: object, signal?: AbortSignal) => call<T>(body ? 'POST' : 'GET', base + suffix,null,body,undefined,account,signal);
    const problem = (e: unknown) => {
        if (e instanceof ApiError && e.status === 401) return onEnded();
        if (e instanceof ApiError && [403,404].includes(e.status)) { set(undefined); play(''); type(''); }
        fail(e instanceof ApiError ? e.message : 'Interrupted or invalid file. Refresh before requesting new work.');
    };
    const refresh = async () => {
        const n = ++seq.current;
        try {
            const view = await request<AssetPage>('');
            if (n === seq.current) {
                if (currentBranch.current && currentBranch.current !== view.branch) {
                    ctl.current?.abort(); play(''); type(''); clip(undefined); describe(''); pick(undefined); link('');
                    key.current = crypto.randomUUID();
                    if (upload.current) upload.current.value = '';
                }
                currentBranch.current = view.branch;
                set(view); allow(false); permit(false);
            }
        } catch (e) { if (n === seq.current) problem(e); }
    };
    useEffect(() => {
        const wake = () => { if (document.visibilityState === 'visible') void refresh(); };
        void studio().then(x => showCampaigns(x.items),() => {});
        void refresh(); window.addEventListener('online',wake); document.addEventListener('visibilitychange',wake);
        return () => { seq.current++; ctl.current?.abort(); window.removeEventListener('online',wake); document.removeEventListener('visibilitychange',wake); };
    },[]);
    const run = async (fn: () => Promise<void>) => {
        wait(true); fail('');
        try { await fn(); } catch (e) { problem(e); } finally { wait(false); }
    };
    const update = (row: Picture, action: string, repair?: File) => void run(async () => {
        await request('/' + row.id, { action, ...(repair ? { png: await encoded(repair) } : {}) });
        await refresh();
    });
    const revise = (row: Picture, action: string, labels?: Picture['labels']) => void run(async () => {
        await request('/' + row.id,{ action, revision:row.revision, labels }); await refresh();
    });
    const save = () => void run(async () => {
        if (!page || !consent) return;
        await request<Picture>('', { id: key.current, caption, purpose, ...(variant ? { variant } : {}), head: page.head, consent, ...(file ? { png: await encoded(file) } : {}) });
        key.current = crypto.randomUUID(); describe(''); link(''); pick(undefined); allow(false);
        if (upload.current) upload.current.value = '';
        await refresh();
    });
    const take = (row: Picture, withData: boolean) => void run(async () => {
        const png = withData ? await encoded(await fileAt(base + '/' + row.id,account)) : undefined;
        const album = { format: 'cn2-pictures-1', pictures: [{ id: crypto.randomUUID(), caption: row.caption, purpose:row.purpose, labels:row.labels, hash: row.hash, png }] };
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(album)],{ type: 'application/json' }));
        link.download = 'picture.json'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href),3000);
    });
    const speak = (listen: boolean) => void run(async () => {
        const a = ctl.current = new AbortController();
        permit(false);
        const r = await request<{ text?: string; wav?: string }>('/voice/local',listen
            ? { kind: 'listen', consent: true, wav: await encoded(wav!,3100000) } : { kind: 'read', consent: true, text: draft },a.signal);
        if (!a.signal.aborted) {
            if (r.text) type(old => old ? old + '\n' + r.text : r.text!);
            if (r.wav) play('data:audio/wav;base64,' + r.wav);
        }
    });
    return <>
        <div className="row"><button disabled={busy} onClick={() => { fail(''); void refresh(); }}>Refresh assets</button>
            <a className="copy" href={within('/stories/' + story)}>Open story</a></div>
        {error && <p role="alert">{error}</p>}
        {page && <>
            <fieldset className="stack" disabled={busy}><legend>Add a picture</legend>
                <label className="part">Purpose<select value={purpose} onChange={e => { assign(Purpose.parse(e.target.value)); key.current = crypto.randomUUID(); allow(false); }}>
                    {Purpose.options.map(x => <option key={x}>{x}</option>)}
                </select></label>
                <label className="part">Version of<select value={variant} onChange={e => { link(e.target.value); key.current = crypto.randomUUID(); allow(false); }}>
                    <option value="">New picture</option>{page.pictures.filter(x => x.hash).map(x => <option key={x.id} value={x.id}>{x.caption} v{x.version}</option>)}
                </select></label>
                <label className="part">Picture description<textarea value={caption} maxLength={600} onChange={e => { describe(e.target.value); allow(false); key.current = crypto.randomUUID(); }} /></label>
                <label className="part">PNG file (RGB or RGBA, up to 4 MiB)<input ref={upload} type="file" accept="image/png" onChange={e => { pick(e.target.files?.[0]); allow(false); key.current = crypto.randomUUID(); }} /></label>
                {!page.image && <p>Image generation is off. You can still add a picture from this device.</p>}
                {!file && page.image && <p>{page.image} will receive your description and this scene only. {page.scene || 'No scene details.'} A request may cost money.</p>}
                <label hidden={!file && !page.image}><input type="checkbox" disabled={!file && !page.image} checked={consent} onChange={e => allow(e.target.checked)} /> {file ? 'I can use and store this picture.' : 'I agree to send the displayed information for this request.'}</label>
                <button disabled={!consent || !caption.trim() || (!file && !page.image)} onClick={save}>{file ? 'Keep picture' : 'Request image'}</button>
            </fieldset>
            <h2>Pictures and jobs</h2>
            <p role="status">{busy ? 'Working...' : page.pictures.length ? page.pictures.length + ' records' : 'No pictures yet.'}</p>
            <label className="part">Show pictures<select value={filter} onChange={e => narrow(e.target.value)}><option value="">All purposes</option>
                {Purpose.options.map(x => <option key={x}>{x}</option>)}</select></label>
            <div className="row">
                <button aria-pressed={compact} onClick={() => fold(!compact)}>Text only</button>
                <button aria-pressed={archived} onClick={() => showArchive(!archived)}>Include archived</button>
            </div>
            {!compact && !SAFE && <label className="part">Dim pictures<input type="range" min="0" max="80" value={dim} onChange={e => shade(Number(e.target.value))} /></label>}
            {page.pictures.filter(x => (!filter || x.purpose === filter) && (archived || !x.archived)).map(r => <article className="stack" key={r.id}>
                {r.status === 'ready' && !SAFE && !compact && <Thumbnail path={base + '/' + r.id} account={account} row={r} dim={dim} />}
                <h3>{r.caption}</h3><p>{r.source} &middot; {r.status} &middot; {new Date(r.at).toLocaleString()}</p>
                <p>{r.purpose} &middot; version {r.version} {r.selected && '(current)'} {r.archived && '(archived)'}</p>
                {r.hash && <>
                    <Labels row={r} save={labels => revise(r,'label',labels)} />
                    <button disabled={busy} onClick={() => revise(r,r.archived ? 'restore' : 'archive')}>{r.archived ? 'Restore from archive' : 'Archive picture'}</button>
                    {r.status === 'ready' && !r.selected && <button disabled={busy} onClick={() => revise(r,'choose')}>Use this version</button>}
                    {page.pictures.some(x => x.id !== r.id && x.hash === r.hash) && <p>This file is also used by another record.</p>}
                </>}
                <p>{r.note}</p>
                <details><summary>Picture record</summary><p>Request {r.id}</p><p>Revision {r.head}</p>
                    {r.hash && <p>SHA-256 {r.hash}</p>}{r.seed !== undefined && <p>Seed {r.seed}</p>}</details>
                {r.status === 'ready' && <button disabled={busy} onClick={() => { if (confirm('Remove the picture bytes from this reference and keep the description?')) update(r,'unlink'); }}>Unlink picture</button>}
                {r.status === 'missing' && <label className="part">Relink matching PNG<input type="file" disabled={busy} accept="image/png" onChange={e => { const f = e.target.files?.[0]; if (f) update(r,'repair',f); e.target.value = ''; }} /></label>}
                {r.status === 'unknown' && <button disabled={busy || !page.image} onClick={() => update(r,'check')}>Check existing job</button>}
                {['unknown','running'].includes(r.status) && <button disabled={busy} onClick={() => update(r,'cancel')}>Cancel job</button>}
                {r.hash && <details><summary>Save a private copy</summary><p>Check rights and privacy before sharing. The file includes the description and labels.</p>
                    {r.status === 'ready' && <button onClick={() => take(r,true)}>Save with picture</button>}
                    <button onClick={() => take(r,false)}>Save reference only</button></details>}
            </article>)}
            <label className="part">Restore picture file<input type="file" disabled={busy} accept=".json" onChange={e => {
                const f = e.target.files?.[0]; e.target.value = '';
                if (f && confirm('Restore these private pictures to this branch?')) void run(async () => {
                    if (f.size>24000000) throw new Error();
                    await request('/album/restore',Album.parse(JSON.parse(await f.text()))); await refresh();
                });
            }} /></label>
            <details><summary>Story file and campaign package</summary>
                <p>A private copy includes every branch and its pictures. A references-only copy needs the original PNGs to restore them.</p>
                <p><a className="copy" download href={exportPath(story)}>Save complete story file</a></p>
                <p><a className="copy" download href={exportPath(story) + '?pictures=references'}>Save with picture references only</a></p>
                {page.campaign ? <p>Pinned campaign: {page.campaign}</p> : <>
                    <p>Optionally include one public campaign edition in future copies. This permanent link cannot change play.</p>
                    {campaigns.map(x => <button key={x.id} disabled={busy} onClick={() => {
                        if (confirm('Permanently pin ' + x.title + ' version ' + x.version + ' to this story?')) void run(async () => {
                            await call('POST','/stories/' + story + '/package',null,{ id:x.id,version:x.version },undefined,account);
                            await refresh();
                        });
                    }}>Pin {x.title} v{x.version}</button>)}
                </>}
            </details>
            <h2>Local voice</h2>
            {!page.voice ? <p>Local voice is off. Type and read in the story as usual.</p> : <>
                <label className="part">Voice draft<textarea disabled={busy} value={draft} maxLength={4000} onChange={e => { type(e.target.value); permit(false); }} /></label>
                <label className="part">Recording (mono 16-bit PCM WAV)<input type="file" accept=".wav" disabled={busy} onChange={e => { clip(e.target.files?.[0]); permit(false); }} /></label>
                <label><input type="checkbox" checked={voice} onChange={e => permit(e.target.checked)} /> Send the selected audio or draft to local voice once. Nothing is added to a story.</label>
                <button disabled={busy || !voice || !wav} onClick={() => speak(true)}>Transcribe to draft</button>
                <button disabled={busy || !voice || !draft.trim()} onClick={() => speak(false)}>Read draft aloud</button>
                {busy && <button onClick={() => ctl.current?.abort()}>Stop voice</button>}
                {audio && <audio style={{ maxWidth: '100%' }} controls src={audio} />}
            </>}
        </>}
    </>;
}
