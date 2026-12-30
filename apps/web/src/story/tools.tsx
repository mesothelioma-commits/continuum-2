// What the story's own tools show today: who holds what and the time (P04), and its modules (P05). Used by both shells.
import { useEffect, useState } from 'react';
import type { ModuleCatalog } from '@cn2/contracts';
import type { Modules, Scene, StoryClient, World } from '../protocol/story.ts';
import { moduleCatalog } from '../protocol/api.ts';
import { dateLong, timeOf } from './when.ts';

export const clock = (minute: number) => `Day ${Math.floor(minute / 1440) + 1}, ${String(Math.floor(minute / 60) % 24).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

export function StoryTime({ world, scene, client, disabled }: { world: World; scene: Scene; client: StoryClient; disabled: boolean }) {
    return world.minute === null ? null : <>
        <p data-testid="clock">{scene?.at ? `${dateLong(scene.at)}, ${timeOf(scene.at)}` : clock(world.minute)}</p>
        <button type="button" disabled={disabled} onClick={() => void client.world({ op: 'advance', minutes: 10 })}>Advance 10 minutes</button>
    </>;
}

/** Who holds what, and the time (P04's mug test). Only shown when the story has a world. */
export function WorldPanel({ world, scene = null, client, disabled }: { world: World; scene?: Scene; client: StoryClient; disabled: boolean }) {
    const actors = world.entities.filter(e => e.kind === 'actor');
    const items = world.entities.filter(e => e.kind === 'item');
    if (!world.entities.length && world.minute === null) return null;
    const holders = [...actors, ...world.places, ...items];
    const name = (id: string | null) => holders.find(a => a.id === id)?.name ?? 'nobody';
    const where = (id: string | null) => (world.places.some(p => p.id === id) ? `in ${name(id)}` : items.some(x => x.id === id) ? `with the ${name(id)}` : `held by ${name(id)}`);
    const place = (id: string | null) => world.places.find(p => p.id === id)?.name;
    return (
        <section className="world" aria-label="World">
            <StoryTime world={world} scene={scene} client={client} disabled={disabled} />
            {!scene && actors.some(a => a.place) && <p data-testid="places">{actors.map(a => `${a.name}: ${place(a.place) ?? 'nowhere'}`).join(' · ')}</p>}
            {items.map(i => (
                <div key={i.id} className="item">
                    <p data-testid={`holder-${i.name}`}>{i.name}: {where(i.holder)}</p>
                    {actors.filter(a => a.id !== i.holder).map(a => (
                        <button key={a.id} type="button" disabled={disabled} onClick={() => void client.world({ op: 'transfer', item: i.id, to: a.id })}>Give the {i.name} to {a.name}</button>
                    ))}
                </div>
            ))}
        </section>
    );
}

const byVersion = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
/** Versions of a module in the catalog newer than `than`, oldest first. */
const newer = (cat: ModuleCatalog | null, id: string, than: string) => (cat?.modules.filter(m => m.id === id).map(m => m.version) ?? []).filter(v => byVersion(v, than) > 0).sort(byVersion);

/** The story's modules (P05): what is installed, what can be updated, enabled again or rolled back. Owners only; the server checks the whole set. */
export function ModulesPanel({ modules, client, disabled, open }: { modules: Modules; client: StoryClient; disabled: boolean; open?: boolean }) {
    const [cat, setCat] = useState<ModuleCatalog | null>(null);
    useEffect(() => { moduleCatalog().then(setCat, () => setCat(null)); }, []);
    const installed = new Set(modules.installed.map(m => m.id));
    const available = [...new Set(cat?.modules.map(m => m.id) ?? [])].filter(id => !installed.has(id)).sort();
    return (
        <details className="modules" open={open}>
            <summary className="module-title">Modules</summary>
            {cat && cat.packs.length > 0 && modules.packs && <PackPanel lore={modules.lore} packs={cat.packs} saved={modules.packs} client={client} disabled={disabled} />}
            <ul aria-label="Installed modules">
                {modules.installed.map(m => {
                    return (
                        <li key={m.id} data-testid={`module-${m.id}`}>
                            {m.id} {m.version}{' '}
                            {newer(cat, m.id, m.version).map(v => <span key={v}><button type="button" disabled={disabled} onClick={() => void client.modules('update', [{ id: m.id, version: v }])}>Update {m.id} to {v}</button>{' '}</span>)}
                            <button type="button" disabled={disabled} onClick={() => void client.modules('disable', [{ id: m.id }])}>Disable {m.id}</button>
                        </li>
                    );
                })}
            </ul>
            {available.length > 0 && <p>{available.map(id => <button key={id} type="button" disabled={disabled} onClick={() => void client.modules('install', [{ id }])}>Install {id}{modules.dormant.some(d => d.id === id) ? ' (restores its records)' : ''}</button>)}</p>}
            {modules.canRollBack && <button type="button" disabled={disabled} onClick={() => void client.modules('rollback')}>Roll back the last module change</button>}
        </details>
    );
}

type Edition = ModuleCatalog['packs'][number];
type Selection = NonNullable<Modules['packs']>;
function PackEditor({pack, saved, client, disabled}: {pack:Edition; saved:Selection; client:StoryClient; disabled:boolean}) {
    const entry = saved.find(x => x.id === pack.id);
    const initial = {...pack.defaults, ...entry?.options};
    const [values,set] = useState(initial);
    const [on,toggle] = useState(entry?.on ?? false);
    const dirty = on !== !!entry?.on || Object.keys(initial).some(k => values[k] !== initial[k]);
    const actions = pack.actions.filter(a => Object.entries(a.if ?? {}).every(([k,v]) => values[k] === v));
    return <div>
        <p><strong>{pack.title}</strong> v{pack.version} {pack.adult && '(Adults only)'}</p>
        <p>{pack.describe}</p>
        <fieldset disabled={disabled}>
            <legend>Story settings</legend>
            <label><input type="checkbox" checked={on} onChange={e => toggle(e.target.checked)} /> Enable this pack</label>
            {pack.options.map((o,i) => {
                const update = (value:string|boolean) => set({...values,[o.id]:value});
                return <div key={o.id}>
                    {o.group && o.group !== pack.options[i-1]?.group && <h4>{o.group}</h4>}
                    <label>{o.label}{' '}
                        {o.kind === 'toggle' ? <input type="checkbox" checked={!!values[o.id]} onChange={e => update(e.target.checked)} />
                            : o.choices ? <select style={{maxWidth:'100%'}} value={String(values[o.id])} onChange={e => update(e.target.value)}>
                                {o.choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
                            : <textarea maxLength={1000} value={String(values[o.id])} onChange={e => update(e.target.value)} />}
                    </label>
                    {o.describe && <p><small>{o.describe}</small></p>}
                </div>;
            })}
            <p>Saving adds required modules to this branch. Enabled packs can send guidance and your settings to the configured models.</p>
            <button type="button" onClick={() => set(pack.defaults)}>Restore defaults</button>{' '}
            <button type="button" disabled={!dirty} onClick={() => void client.packs([...saved.filter(x => x.id !== pack.id), {id:pack.id,version:pack.version,on,options:values}])}>Save pack</button>
            {on && !dirty && actions.length > 0 && <details><summary>Pack actions</summary>
                <p>Draft adds text to your message. Record changes the story immediately.</p>
                {actions.map(a => <p key={a.id}>{a.label}{' '}
                    <button type="button" onClick={() => client.packDraft(a.draft)}>Draft {a.label}</button>{' '}
                    <button type="button" onClick={() => void client.packAction(a.id)}>Record {a.label}</button></p>)}
            </details>}
        </fieldset>
        <details><summary>Original pack data</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'24rem',overflow:'auto'}}>{pack.source}</pre></details>
    </div>;
}
function PackPanel({packs,saved,client,disabled,lore}:{lore:Modules['lore']; packs:Edition[]; saved:Selection; client:StoryClient; disabled:boolean}) {
    const [id,choose] = useState('');
    const active = saved.filter(x => x.on).map(x => x.id);
    const pack = packs.find(p => p.id === id);
    return <details>
        <summary>Story packs ({active.length} enabled)</summary>
        {lore && <details><summary>Lore limits for all packs</summary>
            <form key={JSON.stringify(lore)} onSubmit={e=>{
                e.preventDefault();
                const data=new FormData(e.currentTarget);
                void client.packs(saved,{loreTotal:Number(data.get('total')),loreChars:Number(data.get('chars'))});
            }}>
                <label>Entries per reply <input name="total" type="number" required min={1} max={20} defaultValue={lore.loreTotal}/></label>
                <label>Characters per reply <input name="chars" type="number" required min={1000} max={20000} defaultValue={lore.loreChars}/></label>
                <button disabled={disabled}>Save lore limits</button>
            </form>
        </details>}
        <label>Choose a pack <select style={{maxWidth:'100%'}} value={id} onChange={e => choose(e.target.value)}>
            <option value="">Select a pack</option>
            {['content','switchable','narration'].map(kind => <optgroup key={kind} label={kind}>
                {packs.filter(p => p.kind === kind).map(p => <option key={p.id} value={p.id}>{p.title}{p.id.endsWith('-chat') && ' (chat)'}{active.includes(p.id) && ' - enabled'}</option>)}
            </optgroup>)}
        </select></label>
        {pack && <PackEditor key={id+JSON.stringify(saved)} pack={pack} saved={saved} client={client} disabled={disabled} />}
    </details>;
}
