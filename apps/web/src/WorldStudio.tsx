import { useEffect, useState } from 'react';
import { WorldTemplate, type WorldEdition, type WorldIndex } from '@cn2/contracts';
import { ApiError, template, templates, saveTemplate } from './protocol/api.ts';

const uuid = () => crypto.randomUUID();
const blank = (): WorldEdition => ({
    id: uuid(), version: 0, body: {
        title: '', calendar: { name: 'Local calendar', firstYear: 1, week: 7, months: [31,28,31,30,31,30,31,31,30,31,30,31] },
        places: [{ id: uuid(), name: '', hidden: false }], routes: [], people: [], rules: [],
    },
});
const draftOf = (x: WorldEdition) => ({ ...x, copyId: uuid(), lengths: x.body.calendar.months.join(', '), dirty: false });
type Draft = ReturnType<typeof draftOf>;
function resume(key: string): Draft {
    try {
        const value = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Draft | null;
        if (value?.dirty && value.body?.places?.length && typeof value.lengths === 'string') return value;
    } catch { /* A blocked store still permits editing. */ }
    return draftOf(blank());
}

export function WorldStudio({ account, onEnded }: { account: string; onEnded: () => void }) {
    const key = 'cn2.world.' + account;
    const [draft, set] = useState(() => resume(key)), [index, list] = useState<WorldIndex>([]);
    const [busy, wait] = useState(true), [error, fail] = useState(''), [status, say] = useState(''), [local, kept] = useState(true);
    const { body: w, lengths, version, dirty } = draft, c = w.calendar;
    const failed = (e: unknown) => {
        if (e instanceof ApiError && e.status === 401) return onEnded();
        fail(e instanceof ApiError && e.status === 409 ? 'A newer version exists. Save a copy to keep both.' : 'Could not reach this world. Your work is still here. Try again.');
    };
    useEffect(() => { void templates().then(list, failed).finally(() => wait(false)); }, []);
    useEffect(() => {
        try { if (dirty) sessionStorage.setItem(key, JSON.stringify(draft)); else sessionStorage.removeItem(key); kept(true); }
        catch { kept(false); }
    }, [draft, key]);
    const change = (part: Partial<WorldTemplate>, months = lengths) => {
        set({ ...draft, dirty: true, lengths: months, body: { ...w, ...part } });
        fail(''); say('');
    };
    const open = async (id?: string, old?: number) => {
        if (dirty && !confirm('Discard the unsaved changes in this tab?')) return;
        wait(true); fail('');
        try {
            const next = id ? await template(id, old) : blank();
            const base = old ? version : next.version;
            set({ ...draftOf(next), version: old ? base : next.version, dirty: !!old });
            say(old ? 'Review version ' + old + ' before saving it as a new version.' : id ? 'Opened version ' + next.version + '.' : 'New world.');
        } catch (e) { failed(e); } finally { wait(false); }
    };
    const parsed = WorldTemplate.safeParse({ ...w, calendar: { ...c, months: lengths.split(',').map(s => Number(s.trim())) } });
    const save = async (copy: boolean) => {
        if (!parsed.success) { fail('Check the validation list before saving.'); return; }
        wait(true); fail('');
        try {
            const result = await saveTemplate(copy ? draft.copyId : draft.id, copy ? 0 : version, parsed.data);
            set(draftOf(result)); say('Saved as version ' + result.version + '.');
            list(items => [{ id: result.id, title: result.body.title, version: result.version }, ...items.filter(x => x.id !== result.id)]);
        } catch (e) { failed(e); } finally { wait(false); }
    };
    const number = (label: string, value: number, update: (n: number) => void) =>
        <label className="part">{label}<input type="number" value={Number.isFinite(value) ? value : ''} onChange={e => update(e.target.valueAsNumber)} /></label>;
    const choose = (label: string, value: string, update: (id: string) => void) =>
        <label className="part">{label}<select value={w.places.some(p => p.id === value) ? value : ""} onChange={e => update(e.target.value)}>
            <option value="">Choose a place</option>{w.places.map((p,i) => <option key={p.id} value={p.id}>{p.name || 'Place ' + (i+1)}</option>)}
        </select></label>;
    const remove = (group: 'places' | 'routes' | 'people' | 'rules', id: string, label: string) =>
        <button type="button" disabled={group === 'places' && w.places.length === 1}
            onClick={() => change({ [group]: w[group].filter(x => x.id !== id) })}>Remove {label}</button>;
    return <main className="page home library stack" style={{ overflowWrap: 'anywhere' }}>
        <a className="copy" href="/library">Back to Library</a>
        <h1>World Studio</h1>
        <p>Only you can see these templates. Saving a version leaves every story unchanged.</p>
        <fieldset className="stack" disabled={busy}><legend>Your worlds</legend>
            {index.map(x => <button key={x.id} onClick={() => void open(x.id)}>{x.title} · version {x.version}</button>)}
            <button onClick={() => void open()}>New world</button>
        </fieldset>
        <fieldset disabled={busy} className="stack"><legend>{version ? 'Editing version ' + version : 'New template'}</legend>
            <label className="part">World name<input maxLength={100} value={w.title} onChange={e => change({ title: e.target.value })} /></label>
            <h2>Calendar</h2>
            <label className="part">Calendar name<input value={c.name} onChange={e => change({ calendar: { ...c, name: e.target.value } })} /></label>
            {number('First year', c.firstYear, firstYear => change({ calendar: { ...c, firstYear } }))}
            {number('Days per week', c.week, week => change({ calendar: { ...c, week } }))}
            <label className="part">Days in each month, separated by commas<input value={lengths} onChange={e => change({}, e.target.value)} /></label>
            <h2>Places</h2>
            {w.places.map((p,i) => {
                const update = (part: Partial<typeof p>) => change({ places: w.places.map(x => x === p ? { ...p, ...part } : x) });
                return <fieldset key={p.id} className="stack"><legend>Place {i+1}</legend>
                    <label className="part">Place name<input value={p.name} onChange={e => update({ name: e.target.value })} /></label>
                    <label><input type="checkbox" checked={p.hidden} onChange={e => update({ hidden: e.target.checked })} /> Hidden from players</label>
                    {remove('places', p.id, 'place')}
                </fieldset>;
            })}
            <button onClick={() => change({ places: [...w.places, { id: uuid(), name: '', hidden: false }] })}>Add place</button>
            <h2>Routes</h2>
            {w.routes.map((r,i) => {
                const update = (part: Partial<typeof r>) => change({ routes: w.routes.map(x => x === r ? { ...r, ...part } : x) });
                return <fieldset key={r.id} className="stack"><legend>Route {i+1}</legend>
                    {choose('From', r.from, from => update({ from }))}{choose('To', r.to, to => update({ to }))}
                    {number('Travel minutes', r.minutes, minutes => update({ minutes }))}
                    <label><input type="checkbox" checked={r.bothWays} onChange={e => update({ bothWays: e.target.checked })} /> Both directions</label>
                    {remove('routes', r.id, 'route')}
                </fieldset>;
            })}
            <button disabled={w.places.length < 2} onClick={() => change({ routes: [...w.routes, { id: uuid(), from: w.places[0]!.id, to: w.places[1]!.id, minutes: 15, bothWays: true }] })}>Add route</button>
            <h2>Population</h2>
            {w.people.map((p,i) => {
                const update = (part: Partial<typeof p>) => change({ people: w.people.map(x => x === p ? { ...p, ...part } : x) });
                return <fieldset key={p.id} className="stack"><legend>Resident {i+1}</legend>
                    <label className="part">Resident name<input value={p.name} onChange={e => update({ name: e.target.value })} /></label>
                    {choose('Home place', p.home, home => update({ home }))}
                    <label className="part">Institution (optional)<input value={p.institution} onChange={e => update({ institution: e.target.value })} /></label>
                    {remove('people', p.id, 'resident')}
                </fieldset>;
            })}
            <button onClick={() => change({ people: [...w.people, { id: uuid(), name: '', institution: '', home: w.places[0]!.id }] })}>Add resident</button>
            <h2>Rules</h2>
            {w.rules.map((r,i) => {
                const update = (part: Partial<typeof r>) => change({ rules: w.rules.map(x => x === r ? { ...r, ...part } : x) });
                return <fieldset key={r.id} className="stack"><legend>Rule {i+1}</legend>
                    <label className="part">Rule text<textarea value={r.text} onChange={e => update({ text: e.target.value })} /></label>
                    <label><input type="checkbox" checked={r.shared} onChange={e => update({ shared: e.target.checked })} /> Include in shared rules</label>
                    {remove('rules', r.id, 'rule')}
                </fieldset>;
            })}
            <button onClick={() => change({ rules: [...w.rules, { id: uuid(), text: '', shared: false }] })}>Add rule</button>
            <h2>Campaign preview</h2>
            {parsed.success ? <>
                <p>Valid world · {parsed.data.calendar.months.reduce((a,b) => a+b)} days per year</p>
                <p>Visible places · {w.places.filter(p => !p.hidden).map(p => p.name).join(', ') || 'None'}</p>
                <p>Shared rules · {w.rules.filter(r => r.shared).map(r => r.text).join(' · ') || 'None'}</p>
            </> : <ul>{parsed.error.issues.map((issue,i) => <li key={i}>{issue.path.map(x => typeof x === 'number' ? x+1 : x).join(' ')} — {issue.message}</li>)}</ul>}
            <div className="row"><button disabled={!parsed.success} onClick={() => void save(false)}>Save world</button>
                {!!version && <button disabled={!parsed.success} onClick={() => void save(true)}>Save a copy</button>}</div>
            {version > 1 && <label className="part">Review earlier version<select value="" onChange={e => void open(draft.id, Number(e.target.value))}>
                <option value="" disabled>Choose a version</option>{Array.from({ length: version - 1 }, (_,i) => <option key={i} value={version-i-1}>{version-i-1}</option>)}
            </select></label>}
        </fieldset>
        <p role="status">{busy ? 'Working…' : status || (dirty ? local ? 'Unsaved changes in this tab.' : 'Unsaved. Keep this page open.' : '')}</p>
        {error && <p role="alert" className="alert">{error}</p>}
    </main>;
}
