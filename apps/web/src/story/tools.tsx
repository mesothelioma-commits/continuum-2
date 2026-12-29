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
            <summary>Modules</summary>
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
