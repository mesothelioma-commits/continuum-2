// The ways the story went (P10.2-1, U05): every branch by name, where it parted and how it ends, and what two differ in.
import { useEffect, useState, type FormEvent } from 'react';
import type { BranchDiff, BranchInfo } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { ApiError, compareBranch, listBranches, updateBranch } from '../protocol/api.ts';
import { dateLong, timeOf } from './when.ts';

export const nameOfBranch = (b: Pick<BranchInfo, 'name' | 'number'>) => b.name ?? `Branch ${b.number}`;
const lines = (n: number) => (n === 1 ? '1 line of its own' : `${n.toLocaleString('en-US')} lines of its own`);

export function Branches({ s, client, blocked, notice }: { s: StoryState; client: StoryClient; blocked: boolean; notice: boolean }) {
    const [all, set] = useState<BranchInfo[] | 'failed' | null>(null), [renaming, setRenaming] = useState<string | null>(null), [comparing, setComparing] = useState<string | null>(null), [why, setWhy] = useState<string | null>(null);
    const story = s.story!.id, mayWrite = s.story!.role !== 'viewer';
    useEffect(() => { let on = true; listBranches(story).then(x => { if (on) set(x); }, () => { if (on) set('failed'); }); return () => { on = false; }; }, [story, s.branch, s.branches, s.head]);
    if (all === null) return <p className="muted">Loading…</p>;
    if (all === 'failed') return <p className="muted">The branches could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>;
    const change = (id: string, c: { name?: string | null; archived?: boolean }) => updateBranch(story, id, c).then(x => { set(x); setWhy(null); client.reload(); return true; }, (e: unknown) => { setWhy(e instanceof ApiError && e.body ? e.body.message : 'No answer from the server.'); return false; });
    const rename = (b: BranchInfo) => (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name')).trim(); void change(b.id, { name: name || null }).then(ok => { if (ok) setRenaming(null); }); };
    const one = (b: BranchInfo) => {
        const name = nameOfBranch(b);
        return (
            <li key={b.id} data-testid="branch" aria-current={b.current || undefined}>
                <strong>{name}{b.current && <span className="good"> · you are here</span>}</strong>
                <span className="muted small">{lines(b.lines)}{b.alternate ? ' · made for another reply' : ''}</span>
                {b.from && <span className="small">Parts after: <q className="muted">{b.from}</q></span>}
                {b.last && <span className="small">Ends with: <q className="muted">{b.last}</q></span>}
                {renaming === b.id
                    ? <form className="row" onSubmit={rename(b)} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); setRenaming(null); } }}><label className="sr-only" htmlFor="branch-name">New name for {name}</label><input id="branch-name" name="name" maxLength={80} defaultValue={b.name ?? ''} placeholder={`Branch ${b.number}`} autoFocus /><button type="submit">Save name</button></form>
                    : <div className="row">
                        {!b.current && mayWrite && <button type="button" aria-label={`Go to it: ${name}`} disabled={blocked} onClick={() => void client.goToBranch(b.id)}>Go to it</button>}
                        {!b.current && <button type="button" aria-label={`Compare: ${name}`} aria-pressed={comparing === b.id} onClick={() => setComparing(comparing === b.id ? null : b.id)}>Compare</button>}
                        {mayWrite && <button type="button" className="quiet" aria-label={`Rename: ${name}`} onClick={() => setRenaming(b.id)}>Rename</button>}
                        {!b.current && mayWrite && !b.archived && <button type="button" className="quiet" aria-label={`Put away: ${name}`} onClick={() => void change(b.id, { archived: true })}>Put away</button>}
                        {b.archived && mayWrite && <button type="button" className="quiet" aria-label={`Take out again: ${name}`} onClick={() => void change(b.id, { archived: false })}>Take out again</button>}
                    </div>}
                {comparing === b.id && !b.current && <Compare story={story} id={b.id} name={name} head={s.head} />}
            </li>
        );
    };
    const away = all.filter(b => b.archived);
    return (
        <div className="here">
            <p className="muted small">{all.length === 1 ? 'The story has gone one way so far. A line\u2019s options can make another.' : 'Every way the story went is kept. What happens on one does not touch the others.'}</p>
            {why && <p role="alert" className="alert">{why}</p>}
            <ul>{all.filter(b => !b.archived).map(one)}</ul>
            {away.length > 0 && <details><summary>Put away ({away.length})</summary><ul>{away.map(one)}</ul></details>}
            {notice && s.notice && <p role="status" className="warn">{s.notice}</p>}
        </div>
    );
}

const when = (v: string) => (/^\d{4}-/.test(v) ? `${dateLong(v)}, ${timeOf(v)}` : v);
function Compare({ story, id, name, head }: { story: string; id: string; name: string; head: string }) {
    const [d, set] = useState<BranchDiff | 'failed' | null>(null);
    useEffect(() => { let on = true; compareBranch(story, id).then(x => { if (on) set(x); }, () => { if (on) set('failed'); }); return () => { on = false; }; }, [story, id, head]);
    if (d === null) return <p className="muted">Loading…</p>;
    if (d === 'failed') return <p className="muted">They could not be compared.</p>;
    const side = (title: string, x: BranchDiff['here']) => <section><h3>{title}</h3>{x.next.length ? <ol className="next">{x.next.map((l, i) => <li key={i} className={l.role}><span className="sr-only">{l.role === 'player' ? 'You: ' : 'Narrator: '}</span>{l.text}</li>)}</ol> : <p className="muted">Nothing after they part.</p>}{x.lines > x.next.length && <p className="muted small">And {(x.lines - x.next.length).toLocaleString('en-US')} more.</p>}</section>;
    return (
        <div className="compare" data-testid="compare">
            {side('Here', d.here)}{side(name, d.there)}
            <section><h3>Different now, as your character can tell</h3>
                {d.facts.length ? <table><thead><tr><th scope="col">What</th><th scope="col">Here</th><th scope="col">{name}</th></tr></thead><tbody>{d.facts.map((f, i) => <tr key={i}><th scope="row">{f.what}</th>{[f.here, f.there].map((v, j) => <td key={j}>{v === null ? 'Not to be seen' : v === '' ? 'Not said' : f.kind === 'time' ? when(v) : v}</td>)}</tr>)}</tbody></table> : <p className="muted">Nothing.</p>}
            </section>
        </div>
    );
}
