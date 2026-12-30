import { Campaigns } from './Campaigns.tsx';
import { useEffect, useState } from 'react';
import { Package, Scenario, lintScenario, rehearse, type Mark, type Scene, type StudioIndex, type StudioRequest, type StudioResult, type WorldEdition, type WorldIndex } from '@cn2/contracts';
import { ApiError, edition, publicPackage, stage, studio, template, templates } from './protocol/api.ts';

const uid = () => crypto.randomUUID();
type Plan = Extract<StudioResult, { kind: 'preview' }>;
type Draft = { id: string; base: number; world: WorldEdition; s: Scenario };
const makeScene = (title: string, objective: string, ending: string): Scene => ({ id: uid(), title, objective, ending, choices: [] });
function initial(world: WorldEdition, modules: Scenario['modules']): Draft {
    const a = makeScene('Arrival', 'Choose a lead', ''), b = makeScene('Return', 'Bring it back', 'The delivery arrives.'), c = makeScene('Detour', 'Look for help', 'A new lead opens.');
    a.choices = [b,c].map((x,i) => ({ label: i ? 'Ask for help' : 'Follow the trail', target: x.id, consequence: i ? 'A witness comes forward.' : 'The trail leads home.', completesSide: false, recoverVehicle: false }));
    return { id: uid(), base: 0, world, s: { title: '', rights: '', start: world.body.places.find(p => !p.hidden)?.id ?? '', day: 1, vehicle: '', side: '', secret: '', cast: [], scenes: [a,b,c], marks: [], modules } };
}

function Branches({ s, change }: { s: Scenario; change: (p: Partial<Scenario>) => void }) {
    return <section className="stack"><h2>2. Objectives and outcomes</h2>
        <p>The first scene opens the campaign. Give each scene choices or an ending. Start with the example or replace it.</p>
        {s.scenes.map((x,i) => {
            const update = (patch: Partial<Scene>) => change({ scenes: s.scenes.map(y => y === x ? { ...x, ...patch } : y) });
            return <fieldset key={x.id} className="stack"><legend>Scene {i+1}</legend>
                <label className="part">Scene title<input value={x.title} onChange={e => update({ title: e.target.value })} /></label>
                <label className="part">Objective<input value={x.objective} onChange={e => update({ objective: e.target.value })} /></label>
                {!x.choices.length && <label className="part">Ending<textarea value={x.ending} onChange={e => update({ ending: e.target.value })} /></label>}
                {x.choices.map((c,j) => {
                    const set = (patch: Partial<typeof c>) => update({ choices: x.choices.map(y => y === c ? { ...c, ...patch } : y) });
                    return <fieldset key={j} className="stack"><legend>Choice {j+1}</legend>
                        <label className="part">Action<input value={c.label} onChange={e => set({ label: e.target.value })} /></label>
                        <label className="part">Leads to<select value={s.scenes.some(t => t.id === c.target) ? c.target : ''} onChange={e => set({ target: e.target.value })}>
                            <option value="">Select scene</option>{s.scenes.map((t,k) => t !== x && <option key={t.id} value={t.id}>{k+1}. {t.title}</option>)}
                        </select></label>
                        <label className="part">Consequence<input value={c.consequence} onChange={e => set({ consequence: e.target.value })} /></label>
                        <label><input type="checkbox" checked={c.recoverVehicle} onChange={e => set({ recoverVehicle: e.target.checked })} /> Return vehicle</label>
                        <label><input type="checkbox" checked={c.completesSide} onChange={e => set({ completesSide: e.target.checked })} /> Complete side objective</label>
                        <button onClick={() => update({ choices: x.choices.filter(y => y !== c) })}>Remove choice</button>
                    </fieldset>;
                })}
                <button onClick={() => update({ choices: [...x.choices, { label: '', consequence: '', target: '', completesSide: false, recoverVehicle: false }], ending: '' })}>Add choice</button>
                {i > 0 && <button onClick={() => change({ scenes: s.scenes.filter(y => y !== x) })}>Remove scene</button>}
            </fieldset>;
        })}
        <button onClick={() => change({ scenes: [...s.scenes, makeScene('New scene','','')] })}>Add scene</button>
        <h3>Paths</h3>
        {s.scenes.map(x => <div key={x.id}><strong>{x.title}</strong>
            {x.choices.map((c,i) => <div className="row" key={i}>{c.label} &rarr; {s.scenes.find(t => t.id === c.target)?.title ?? 'Choose a scene'}</div>)}
            {x.ending && <p>{x.ending}</p>}</div>)}
    </section>;
}

function Room({ marks, set }: { marks: Mark[]; set: (marks: Mark[]) => void }) {
    return <details><summary>Room and nested objects ({marks.length})</summary>
        <p>Place a marker with numbers from 0 to 100. Its label and description appear in the playtest. Choose a room object as a parent to open a second view.</p>
        {marks.map((m,i) => {
            const update = (p: Partial<Mark>) => set(marks.map(y => y === m ? { ...m, ...p } : y));
            return <fieldset key={m.id} id={'marker-' + m.id} className="stack"><legend>Marker {i+1}</legend>
                <label className="part">Marker name<input id={'name-' + m.id} value={m.label} onChange={e => update({ label: e.target.value })} /></label>
                <label className="part">Inside<select value={m.parent ?? ''} onChange={e => update({ parent: e.target.value || null })}>
                    <option value="">Room</option>{marks.map(x => !x.parent && x !== m && <option key={x.id} value={x.id}>{x.label}</option>)}
                </select></label>
                {(['x','y'] as const).map(k => <label className="part" key={k}>{k === 'x' ? 'Horizontal' : 'Vertical'}<input type="number" min="0" max="100" value={Number.isFinite(m[k]) ? m[k] : ''} onChange={e => update({ [k]: e.target.valueAsNumber })} /></label>)}
                <label className="part">Shape<select value={m.shape} onChange={e => update({ shape: e.target.value as Mark['shape'] })}><option value="circle">Circle</option><option value="square">Square</option></select></label>
                <label className="part">Description<input value={m.detail} onChange={e => update({ detail: e.target.value })} /></label>
                <button onClick={() => set(marks.filter(x => x !== m).map(x => x.parent === m.id ? { ...x, parent: null } : x))}>Remove marker</button>
            </fieldset>;
        })}
        <button onClick={() => set([...marks, { id: uid(), label: '', parent: null, shape: 'circle', x: 50, y: 50, detail: '' }])}>Add marker</button>
    </details>;
}

function Sandbox({ s }: { s: Scenario }) {
    const [path, play] = useState<number[]>([]), [parent, enter] = useState<string | null>(null), [detail, describe] = useState('');
    const { current, effects, recovered, side } = rehearse(s,path), marks = s.marks.filter(x => x.parent === parent);
    const inspect = (x: Mark) => { describe(x.detail); if (s.marks.some(m => m.parent === x.id)) enter(x.id); };
    return <section className="stack"><h2>Playtest</h2>
        <p>Temporary play only. Your stories stay untouched.</p>
        <h3>{current.title}</h3><p>{current.objective}</p>
        {effects.map((x,i) => <p key={i}>{x}</p>)}
        {s.vehicle && <p>{s.vehicle} &middot; {recovered ? 'returned' : 'missing'}</p>}
        {s.side && <p>{s.side} &middot; {side ? 'complete' : 'optional'}</p>}
        {current.choices.map((c,i) => <button key={i} onClick={() => play([...path,i])}>{c.label}</button>)}
        {current.ending && <strong>{current.ending}</strong>}
        {!!marks.length && <>
            <div style={{ position: 'relative', height: 280, border: '1px solid currentColor' }}>
                {marks.map((m,i) => <button key={m.id} aria-label={(i+1) + '. Inspect ' + m.label} style={{ position: 'absolute', left: 'calc(' + m.x + '% - ' + m.x*0.44 + 'px)', top: 'calc(' + m.y + '% - ' + m.y*0.44 + 'px)', width: 44, height: 44, padding: 0, borderRadius: m.shape === 'circle' ? '50%' : 0 }} onClick={() => inspect(m)}>{i+1}</button>)}
            </div>
            {marks.map((m,i) => <button key={m.id} onClick={() => inspect(m)}>{i+1}. {m.label}</button>)}
            <p role="status">{detail}</p>
            {parent && <button onClick={() => { enter(null); describe(''); }}>Back to room</button>}
        </>}
        <button onClick={() => { play([]); enter(null); describe(''); }}>Restart playtest</button>
    </section>;
}

export function CampaignStudio({ account, onEnded }: { account: string; onEnded: () => void }) {
    const [savedCampaign,installed]=useState('');
    const key = 'cn2.campaign.' + account;
    const [data, index] = useState<StudioIndex>(), [worlds, library] = useState<WorldIndex>([]), [busy, wait] = useState(true);
    const [draft, set] = useState<Draft | null>(() => {
        try { return JSON.parse(sessionStorage.getItem(key) ?? 'null') as Draft | null; } catch { return null; }
    });
    const [dirty, mark] = useState(!!draft), [errors, fail] = useState<string[]>([]), [message, say] = useState('');
    const [plan, show] = useState<{ input: StudioRequest; view: Plan }>(), [file, review] = useState<Package>(), [target, replace] = useState('');
    const [protectedDraft, kept] = useState(true);
    const run = async (fn: () => Promise<void>) => {
        wait(true); fail([]); say('');
        try { await fn(); } catch (e) {
            if (e instanceof ApiError && e.status === 401) onEnded();
            else fail([e instanceof ApiError ? e.message : 'Could not open that data. Check the file or connection and try again.']);
        } finally { wait(false); }
    };
    const refresh = async () => { const [a,b] = await Promise.all([studio(), templates()]); index(a); library(b); };
    useEffect(() => { void run(refresh); }, []);
    useEffect(() => {
        try { if (draft && dirty) sessionStorage.setItem(key, JSON.stringify(draft)); else sessionStorage.removeItem(key); kept(true); }
        catch { kept(false); }
    }, [draft,dirty,key]);
    const reset = (next: Draft, changed: boolean) => {
        set(next); mark(changed); show(undefined); review(undefined); fail([]); say('');
    };
    const mayLeave = () => !dirty || confirm('Discard unsaved edits if this succeeds?');
    const open = (id: string, version: number, base = version) => {
        if (mayLeave()) void run(async () => {
            const item = await edition(id,version);
            reset({ id, base, s: item.scenario, world: await template(item.pin.id,item.pin.version) }, version !== base);
            say('Loaded version ' + version + (version !== base ? ' for review. Save as a new edition to restore it.' : '.'));
        });
    };
    useEffect(()=>{
        const id=new URLSearchParams(location.search).get('scenario');
        const found=data?.items.find(x=>x.id===id);
        if(found) open(found.id,found.version);
    },[data]);
    const preview = async (input: StudioRequest) => {
        const r = await stage(input);
        if (r.kind === 'refused') { fail(r.reasons); return; }
        if (r.kind === 'preview') { show({ input, view: r }); say('Review the plan and playtest below.'); return; }
        const x = r.edition;
        reset({ id: x.id, base: x.version, s: x.scenario, world: { ...x.pin, body: plan!.view.world } }, false);
        installed(x.id); replace(''); say('Saved campaign version ' + x.version + '.'); await refresh();
    };
    const load = (f: File) => void run(async () => {
        show(undefined); review(undefined);
        if (f.size > 1000000) { fail(['Choose a package under 1 MB.']); return; }
        const result = Package.safeParse(JSON.parse(await f.text()));
        if (!result.success) { fail(['Invalid scenario package. No changes made.']); return; }
        const prior = data!.items.find(x => x.id === target);
        await preview({ id: prior?.id ?? uid(), base: prior?.version ?? 0, source: { kind: 'import', bundle: result.data } });
    });
    const download = (bundle: Package) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: 'application/json' }));
        a.download = 'scenario.cn2.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    };
    const s = draft?.s, w = draft?.world.body;
    const change = (part: Partial<Scenario>) => reset({ ...draft!, s: { ...draft!.s, ...part } },true);
    const parsed = Scenario.safeParse(s);
    const issues = !parsed.success ? parsed.error.issues.map(x => x.path.join('.') + ' - ' + x.message) : lintScenario(parsed.data,w!);
    const field = (label: string, k: 'title' | 'vehicle' | 'side' | 'rights' | 'secret') =>
        <label className="part">{label}<input value={s![k]} onChange={e => change({ [k]: e.target.value })} /></label>;
    return <main className="page home library stack" style={{ overflowWrap: 'anywhere' }}>
        <a className="copy" href="/library">Back to Library</a>
        <h1>Campaign Studio</h1>
        <Campaigns studio saved={savedCampaign}/>
        <p>Build a branching scenario from a saved world. Try it here before sharing a copy.</p>
        <fieldset disabled={busy} className="stack"><legend>Your campaigns</legend>
            {data?.items.map(x => <button key={x.id} onClick={() => open(x.id,x.version)}>{x.title} &middot; version {x.version}</button>)}
            <a className="copy" href="/library/worlds">World Studio</a>
            {worlds.map(x => <button key={x.id} onClick={() => {
                if (mayLeave()) void run(async () => reset(initial(await template(x.id,x.version),data!.recommended),true));
            }}>Start in {x.title} (v{x.version})</button>)}
            <label className="part">Install package as<select value={target} onChange={e => { replace(e.target.value); show(undefined); }}>
                <option value="">New campaign</option>{data?.items.map(x => <option key={x.id} value={x.id}>Upgrade {x.title} v{x.version}</option>)}
            </select></label>
            <label className="part">Preview package<input disabled={!data} type="file" accept=".json" onChange={e => {
                const f = e.target.files?.[0]; if (f) load(f); e.target.value = '';
            }} /></label>
        </fieldset>
        {draft && s && w && data && <fieldset disabled={busy} className="stack"><legend>{w.title} &middot; world version {draft.world.version}</legend>
            <h2>1. Setup and cast</h2>
            {field('Campaign name','title')}{field('Rights or licence','rights')}
            <label className="part">Starting place<select value={s.start} onChange={e => change({ start: e.target.value })}>
                {!s.start && <option value="">Choose a world with a visible place</option>}
                {w.places.filter(p => !p.hidden).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <label className="part">Start day<input type="number" value={Number.isFinite(s.day) ? s.day : ''} onChange={e => change({ day: e.target.valueAsNumber })} /></label>
            {field('Vehicle (optional)','vehicle')}{field('Side objective (optional)','side')}{field('Author secret (excluded from sharing)','secret')}
            {s.cast.map((x,i) => {
                const update = (patch: Partial<typeof x>) => change({ cast: s.cast.map(y => y === x ? { ...x, ...patch } : y) });
                return <fieldset key={i} className="stack"><legend>Cast member {i+1}</legend>
                    <label className="part">Resident<select value={x.actor} onChange={e => update({ actor: e.target.value })}>
                        {w.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select></label>
                    <label className="part">Role<input value={x.role} onChange={e => update({ role: e.target.value })} /></label>
                    <label className="part">Personal goal<input value={x.goal} onChange={e => update({ goal: e.target.value })} /></label>
                    <label className="part">Shift start hour<input type="number" value={Number.isFinite(x.hour) ? x.hour : ''} onChange={e => update({ hour: e.target.valueAsNumber })} /></label>
                    <button onClick={() => change({ cast: s.cast.filter(y => y !== x) })}>Remove role</button>
                </fieldset>;
            })}
            {!!w.people.length && <button onClick={() => change({ cast: [...s.cast,{ actor: w.people.find(p => !s.cast.some(x => x.actor === p.id))?.id ?? w.people[0]!.id, role: '', goal: '', hour: 9 }] })}>Add role</button>}
            <Room marks={s.marks} set={marks => change({ marks })} />
            <Branches s={s} change={change} />
            <h2>3. Modules and validation</h2>
            <details><summary>Module versions ({s.modules.length})</summary>
                <button onClick={() => change({ modules: data.recommended })}>Use recommended modules</button>
                <button onClick={() => change({ modules: data.catalog.map(x => ({ id: x.id, version: x.versions.at(-1)! })) })}>Use all latest versions</button>
                {data.catalog.map(x => <label className="part" key={x.id}>{x.id} {x.required.length ? '(latest needs ' + x.required.join(', ') + ')' : ''}
                    <select aria-label={'Module ' + x.id} value={s.modules.find(m => m.id === x.id)?.version ?? ''} onChange={e => {
                        const modules = s.modules.filter(m => m.id !== x.id);
                        if (e.target.value) modules.push({ id: x.id, version: e.target.value });
                        change({ modules });
                    }}><option value="">Off</option>{x.versions.map(v => <option key={v}>{v}</option>)}</select>
                </label>)}
            </details>
            {!!issues.length && <ul>{issues.map((x,i) => <li key={i}>{x}</li>)}</ul>}
            {s.marks.map((x,i) => <a key={x.id} className="copy" onClick={e => {
                e.preventDefault();
                const input = document.getElementById('name-' + x.id);
                const panel = input?.closest('details');
                if (panel) panel.open = true;
                input?.focus();
            }} href={'#name-' + x.id}>Edit marker {i+1} {x.label}</a>)}
            <button disabled={!!issues.length} onClick={() => void run(() => preview({ id: draft.id, base: draft.base, source: { kind: 'author', scenario: s, pin: { id: draft.world.id, version: draft.world.version } } }))}>Preview campaign</button>
            {draft.base > 1 && <label className="part">Restore campaign version<select value="" onChange={e => open(draft.id,Number(e.target.value),draft.base)}>
                <option disabled value="">Choose a version</option>{Array.from({ length: draft.base-1 }, (_,i) => <option key={i} value={i+1}>{i+1}</option>)}
            </select></label>}
            {draft.base > 0 && !dirty && <button onClick={() => void run(async () => review(await publicPackage(draft.id,draft.base)))}>Review public export</button>}
        </fieldset>}
        {file && <section className="stack"><h2>Check the public copy</h2>
            <p>Check names, descriptions, rights and all branches. Anyone with the file can read every field below.</p>
            <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(file.payload,null,2)}</pre>
            <button onClick={() => download(file)}>I have checked privacy and rights. Download package</button>
        </section>}
        <p role="status">{busy ? 'Checking...' : message || (dirty ? protectedDraft ? 'Unsaved draft in this tab.' : 'Keep this tab open. Draft storage unavailable.' : '')}</p>
        {!!errors.length && <div role="alert">{errors.map((x,i) => <p key={i}>{x}</p>)}<button onClick={() => void run(refresh)}>Refresh lists</button></div>}
        {plan && <section className="stack"><h2>Review {plan.view.scenario.title}</h2>
            <p>{plan.view.world.title} &middot; {plan.view.scenario.rights} &middot; {plan.input.base ? 'Upgrade from version ' + plan.input.base : 'New campaign'}</p>
            <ul>{plan.view.changes.map((x,i) => <li key={i}>{x}</li>)}</ul>
            <p>Activation order &middot; {plan.view.order.join(', ')}</p>
            <details><summary>Inspect complete plan</summary><pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify({ world: plan.view.world, scenario: plan.view.scenario },null,2)}</pre></details>
            <button disabled={busy} onClick={() => {
                if (plan.input.source.kind !== 'import' || mayLeave()) void run(() => preview({ ...plan.input, approve: plan.view.approve }));
            }}>Approve and save campaign</button>
            <Sandbox key={plan.view.approve} s={plan.view.scenario} />
        </section>}
    </main>;
}
