// How this story is told (P10.2-6, UX02-12, UX02-48): the preset under it, each setting with where it comes from, which
// model does what, and what a reply was given to write from. The last shows only what the player's character may know;
// everything else is one number, for the owner of a story plays in it too.
import { StoryDiagnostics } from './Diagnostics.tsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AiSettingsBody, AiView, GivenView, LibraryItem } from '@cn2/contracts';
import type { z } from 'zod';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { ApiError, readAi, readGiven, readLibrary, saveAi, usePreset } from '../protocol/api.ts';
import { draftStore } from '../protocol/drafts.ts';
import { useLoaded } from '../present/loaded.ts';
import { whenOf } from '../present/Source.tsx';

type Settings = z.infer<typeof AiSettingsBody>;
type Key = keyof Settings;
const words = (e: unknown) => (e instanceof ApiError && e.body ? e.body.message : 'The server did not answer. Try again.');
const YES: ReadonlyArray<readonly [Exclude<Key, 'words' | 'maxAdvanceMinutes' | 'style'>, string, string]> = [
    ['track', 'Read each reply for what changed', 'Off, what happens in a reply does not reach the rest of the app by itself.'],
    ['review', 'Check each reply before it is saved', 'Against the story, and what does not fit is put right.'],
    ['edit', 'Smooth out repeated phrases', 'Only the places that repeat are touched.'],
    ['background', 'Work after a turn', 'Memories, other people’s lives, news and summaries.'],
];
const DOES = { write: 'Writes the replies', read: 'Reads them for changes', check: 'Checks them', edit: 'Smooths them', background: 'Works after a turn' } as const;
const show = (k: Key, v: Settings[Key]) => (k === 'words' ? (v as number[]).join(' to ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v === '' ? 'nothing' : String(v));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function Teller({ s, client, account, given, library }: { s: StoryState; client: StoryClient; account: string; given: () => void; library: () => void }) {
    const story = s.story!.id, [again, setAgain] = useState(0), got = useLoaded<AiView>(s, client, 'ai', () => readAi(story), again), [presets, setPresets] = useState<LibraryItem[]>([]), [want, setWant] = useState<string | null>(null), [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
    useEffect(() => { readLibrary().then(l => setPresets(l.items.filter(x => x.kind === 'preset' && !x.archived)), () => undefined); }, []);
    if (got === null) return <p className="muted">Loading…</p>;
    if (got === 'gone' || got === 'failed') return <p className="muted">This could not be loaded. <button type="button" onClick={() => setAgain(n => n + 1)}>Try again</button></p>;
    const act = async (f: () => Promise<unknown>, text: string) => { setBusy(true); setSaid(null); try { await f(); setSaid({ ok: true, text }); setAgain(n => n + 1); return true; } catch (e) { setSaid({ ok: false, text: words(e) }); return false; } finally { setBusy(false); } };
    const on = got.preset, chosen = want ?? on?.id ?? '', pick = presets.find(x => x.id === chosen);
    const use = () => void act(() => usePreset(story, pick ? { id: pick.id, version: pick.version } : null), pick ? `${pick.body.title} is used from the next reply on.` : 'No preset is used.').then(ok => { if (ok) setWant(null); });
    return (
        <div className="here teller">
            <p className="muted small">For this story, on every branch, from the next reply on. Nothing already written changes.</p>
            <StoryDiagnostics story={story} />
            <section aria-labelledby="preset" className="stack"><h3 id="preset">Preset</h3>
                <p className="small">{on ? `${on.title}, version ${on.version}, as it was when you chose it.` : 'None: the standard settings.'}{on && on.newest === null && ' It is not in your library any more.'}</p>
                {on && on.newest !== null && on.newest > on.version && <div className="row"><span className="small">There is a version {on.newest}.</span><button type="button" disabled={busy} onClick={() => void act(() => usePreset(story, { id: on.id, version: on.newest! }), `Version ${on.newest} is used from the next reply on.`)}>Use version {on.newest}</button></div>}
                {(presets.length > 0 || on) && <><label className="field">Use<select value={chosen} onChange={e => setWant(e.target.value)}><option value="">No preset</option>{presets.map(x => <option key={x.id} value={x.id}>{x.body.title}</option>)}{on && !presets.some(x => x.id === on.id) && <option value={on.id}>{on.title}</option>}</select></label>
                    <button type="button" disabled={busy || chosen === (on?.id ?? '')} onClick={use}>Use it</button></>}
                <button type="button" onClick={library}>Your presets</button></section>
            <Form key={JSON.stringify([got.settings, got.inherited])} v={got} busy={busy} box={draftStore({ account, story, branch: '', surface: 'storyteller' })} save={x => act(() => saveAi(story, x), 'Saved. It holds from the next reply on.')} />
            {said && <p role={said.ok ? 'status' : 'alert'} className={said.ok ? 'good' : 'alert'}>{said.text}</p>}
            {got.models && <section aria-labelledby="models"><h3 id="models">Which model does what</h3><ul>{got.models.map(m => <li key={m.does}><strong>{DOES[m.does]}</strong><span className="muted small">{m.model ? `${m.model}${m.local ? ', on a computer of yours' : ''}` : 'No model is set up for this'}</span></li>)}</ul></section>}
            <section aria-labelledby="given" className="stack"><h3 id="given">What the next reply is given</h3><p className="muted small">The rules, and what your character knows of what the storyteller is told.</p><button type="button" data-thing="next" onClick={given}>Look at it</button></section>
        </div>
    );
}

type Draft = Omit<Settings, 'words' | 'maxAdvanceMinutes'> & { from: string; to: string; minutes: string };
const draftOf = (x: Settings): Draft => ({ track: x.track, review: x.review, edit: x.edit, background: x.background, style: x.style, from: String(x.words[0]), to: String(x.words[1]), minutes: String(x.maxAdvanceMinutes) });
const whole = (t: string) => (/^\d{1,7}$/.test(t.trim()) ? Number(t) : NaN);
function Form({ v, busy, box, save }: { v: AiView; busy: boolean; box: ReturnType<typeof draftStore>; save: (x: Settings) => Promise<boolean> }) {
    const was = draftOf(v.settings), [f, set] = useState<Draft>(() => { try { return { ...was, ...JSON.parse(box.read('draft')?.text ?? '{}') as Partial<Draft> }; } catch { return was; } });
    const put = (p: Partial<Draft>) => { const n = { ...f, ...p }, diff = Object.fromEntries(Object.entries(n).filter(([k, x]) => x !== was[k as keyof Draft])); set(n); box.write('draft', Object.keys(diff).length ? { text: JSON.stringify(diff) } : null); };
    const from = whole(f.from), to = whole(f.to), minutes = whole(f.minutes), long = from >= 20 && to <= 5000 && from <= to, far = minutes >= 1 && minutes <= 525_600, dirty = !same(f, was);
    const now: Settings = { track: f.track, review: f.review, edit: f.edit, background: f.background, style: f.style.trim(), words: [from, to], maxAdvanceMinutes: minutes }, std = draftOf(v.inherited);
    /** Where a value comes from, and the way back to that. */
    const origin = (k: Key, name: string, back: Partial<Draft>) => same(now[k], v.inherited[k])
        ? <p className="muted small">{same(now[k], v.settings[k]) && v.from[k] === 'preset' ? 'From the preset' : v.preset ? 'As without your own choice here' : 'Standard'}</p>
        : <p className="small">This story’s own. <button type="button" className="quiet" aria-label={`${name}: back to ${show(k, v.inherited[k])}`} onClick={() => put(back)}>Back to {k === 'style' ? (v.inherited.style ? 'the preset’s' : 'nothing') : show(k, v.inherited[k])}</button></p>;
    return (
        <form className="stack" aria-labelledby="own-settings" onSubmit={e => { e.preventDefault(); if (long && far) void save(now).then(ok => { if (ok) box.write('draft', null); }); }}>
            <h3 id="own-settings">Settings</h3>
            <div className="part"><label htmlFor="style">How it is told</label><textarea id="style" className="edit" rows={4} maxLength={2000} value={f.style} aria-describedby="style-help" onChange={e => put({ style: e.target.value })} /><p id="style-help" className="muted small">In your own words. What is true in the story comes first.</p>{origin('style', 'How it is told', { style: std.style })}</div>
            <fieldset className="part"><legend>Length of a reply, in words</legend><div className="row"><label htmlFor="from">From</label><input id="from" inputMode="numeric" value={f.from} aria-invalid={!long || undefined} onChange={e => put({ from: e.target.value })} /><label htmlFor="to">to</label><input id="to" inputMode="numeric" value={f.to} aria-invalid={!long || undefined} onChange={e => put({ to: e.target.value })} /></div>{!long && <p className="warn small">From 20 to 5,000, the smaller first.</p>}{long && origin('words', 'Length of a reply', { from: std.from, to: std.to })}</fieldset>
            <div className="part"><label htmlFor="minutes">Minutes a reply may move time on by itself</label><input id="minutes" inputMode="numeric" value={f.minutes} aria-invalid={!far || undefined} onChange={e => put({ minutes: e.target.value })} />{!far ? <p className="warn small">From 1 to 525,600, which is a year.</p> : origin('maxAdvanceMinutes', 'Minutes', { minutes: std.minutes })}</div>
            {YES.map(([k, name, what]) => <div key={k} className="part"><label className="check"><input type="checkbox" checked={f[k]} onChange={e => put({ [k]: e.target.checked })} /><span>{name}<span className="muted small under">{what}</span></span></label>{origin(k, name, { [k]: std[k] })}</div>)}
            <div className="row"><button type="submit" className="primary" disabled={busy || !dirty || !long || !far}>Save settings</button>{dirty && <button type="button" onClick={() => { set(was); box.write('draft', null); }}>Leave them as they were</button>}</div>
        </form>
    );
}

const STEP: Record<string, string> = { write: 'Wrote the reply', read: 'Read it for changes', check: 'Checked it', edit: 'Smoothed it', understand: 'Read your turn', think: 'Thought for someone in the scene', background: 'Other work' };
const n = (x: number) => x.toLocaleString('en-US');
/** `line` null: what the next reply would be given if you sent now. */
export function Given({ s, client, line, back }: { s: StoryState; client: StoryClient; line: string | null; back: () => void }) {
    const [again, setAgain] = useState(0), got = useLoaded<GivenView>(s, client, `given ${line ?? ''}`, () => readGiven(s.story!.id, line), again), top = useRef<HTMLHeadingElement>(null), ready = got !== null && typeof got === 'object';
    useLayoutEffect(() => { top.current?.focus({ preventScroll: true }); }, [ready]);
    const head = <button type="button" onClick={back}>Back</button>;
    if (got === null) return <div className="here">{head}<p className="muted">Loading…</p></div>;
    if (got === 'gone' || got === 'failed') return <div className="here">{head}<p className="muted">{got === 'gone' ? 'There is nothing of that here. The line may be on another branch, or was not written by the storyteller.' : 'This could not be loaded.'} {got === 'failed' && <button type="button" onClick={() => setAgain(x => x + 1)}>Try again</button>}</p></div>;
    const lines = got.groups.reduce((x, g) => x + g.lines.length, 0);
    return (
        <div className="here given">
            {head}
            <h3 id="given-for" ref={top} tabIndex={-1}>{line ? 'What this reply was given' : 'What the next reply is given'}</h3>
            {got.at && <p className="muted small">{whenOf(got.at)}</p>}
            {line && got.delivery === 'unknown' && <p className="small">This record does not confirm whether the prompt was sent.</p>}
            {line && got.delivery === 'rejected' && <p className="small">The prompt was refused before it was sent.</p>}
            {line && got.delivery === 'attempted' && <p className="small">The request was attempted. A complete reply was not confirmed.</p>}
            {line && !got.sent && (!got.delivery || got.delivery === 'composed') && <p className="small">No account of that reply was kept. This is built again from the story as it stood then, with today’s rules.</p>}
            {!line && <p className="muted small">As it stands now, before your next turn is added.</p>}
            {got.model && <p className="small">Model: {got.model}</p>}
            {got.room && <p className="small">{n(got.room.used)} of the {n(got.room.holds)} tokens the model holds, with {n(got.room.reply)} left for the reply.</p>}
            {!got.fits && <p className="warn">It does not fit this model. A turn sent now would be refused.</p>}
            <details><summary>The rules ({got.rules.length})</summary><ul>{got.rules.map((r, i) => <li key={i}>{r}</li>)}</ul></details>
            {got.groups.map((g, i) => <details key={i} open={i === 0 || undefined}><summary>{g.title} ({g.lines.length})</summary><ul>{g.lines.map((l, j) => <li key={j}><span>{l.text}</span>{!l.given && <span className="warn small">Left out: no room</span>}</li>)}</ul></details>)}
            {!lines && <p className="muted">Nothing your character knows was among it.</p>}
            {got.talk.of > 0 && <p className="small">The story so far: {got.talk.given === got.talk.of ? `all ${n(got.talk.of)}` : `the ${n(got.talk.given)} that fit, of ${n(got.talk.of)}`} lines.</p>}
            {got.unseen > 0 && <p data-testid="unseen">And {n(got.unseen)} {got.unseen === 1 ? 'line' : 'lines'} about things your character does not know. What they say is not shown.</p>}
            {got.left > 0 && <p className="small">{n(got.left)} less important {got.left === 1 ? 'line' : 'lines'} did not fit.</p>}
            {got.steps.length > 0 && <section aria-labelledby="steps"><h3 id="steps">How it was made</h3><ol>{got.steps.map((x, i) => <li key={i}><strong>{STEP[x.does] ?? STEP['background']}</strong><span className="muted small">{[x.model, x.ms !== null && `${(x.ms / 1000).toFixed(1)} s`, x.input !== null && `${n(x.input)} tokens in, ${n(x.output ?? 0)} out`, x.costMicros !== null && `$${(x.costMicros / 1e6).toFixed(4)}`].filter(Boolean).join(' · ')}</span>{!x.ok && <span className="warn small">It did not work{x.why ? `: ${x.why}` : ''}</span>}</li>)}</ol>{got.corrected > 0 && <p className="small">{got.corrected === 1 ? 'One place' : `${got.corrected} places`} in it {got.corrected === 1 ? 'was' : 'were'} put right before it was saved.</p>}</section>}
        </div>
    );
}
