import { useEffect, useState } from 'react';
import { PartyFeed, type PartyControl, type PartyDecision, type PartyRules, type PartyView } from '@cn2/contracts';
import { call } from './protocol/api.ts';

type WithoutMeta<T> = T extends PartyControl ? Omit<T, 'commandId' | 'revision'> : never;
type Props = { room: PartyView; busy: boolean; act: (x: WithoutMeta<PartyControl>) => Promise<void> };

function Rules({ room, act, busy }: Props) {
    const [r, set] = useState(room.rules);
    return <details><summary>Round rules and invitations</summary>
        <form className="stack" onSubmit={e => { e.preventDefault(); void act({ action: 'rules', rules: r }); }}>
            <label>Play order<select value={r.mode} onChange={e => set({ ...r, mode: e.target.value as PartyRules['mode'] })}>
                <option value="simultaneous">Everyone together</option><option value="ordered">In seat order</option>
            </select></label>
            <label>Missing players<select value={r.missing} onChange={e => set({ ...r, missing: e.target.value as PartyRules['missing'] })}>
                <option value="wait">Wait for everyone</option><option value="abstain">Leave them out</option>
                <option value="standing">Use their standing action if given</option>
            </select></label>
            {r.missing !== 'wait' && <label>Earliest lock with missing players (local time, optional)
                <input type="datetime-local" defaultValue={r.deadline ? new Date(Date.parse(r.deadline) - new Date(r.deadline).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''}
                    onChange={e => set({ ...r, deadline: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>}
            <label><input type="checkbox" checked={r.joining} onChange={e => set({ ...r, joining: e.target.checked })} /> Allow signed-in players with the party ID to join</label>
            <button disabled={busy || room.paused}>Save rules</button>
        </form>
    </details>;
}

function Decide({ room, act, busy }: Props) {
    const [choices, set] = useState<PartyDecision[]>(() => room.seats.filter(s => s.words && !s.words.pass).map(s =>
        ({ seatId: s.id, allow: true, initiative: 0, claim: '', item: null, after: null })));
    const patch = (seat: string, c: Partial<PartyDecision>) => set(old => old.map(d => d.seatId === seat ? { ...d, ...c } : d));
    return <section><h2>Resolve actions</h2>
        <p>Give competing actions the same claim. {room.rules.mode === 'ordered' ? 'Seat order decides.' : 'Higher initiative goes first. Ties use seat order.'} A dependency must succeed first.</p>
        <form className="stack" onSubmit={e => { e.preventDefault(); void act({ action: 'resolve', decisions: choices }); }}>
            {choices.map(d => {
                const s = room.seats.find(a => a.id === d.seatId)!;
                return <fieldset className="stack" key={s.id}><legend>{s.label}</legend>
                    <p>{s.words?.publicText || 'Private action'}</p>
                    <label><input type="checkbox" checked={d.allow} onChange={e => patch(s.id, { allow: e.target.checked })} /> Allow action</label>
                    {d.allow && <>
                        <label>Claim (optional)<input maxLength={120} value={d.claim} onChange={e => patch(s.id, { claim: e.target.value })} /></label>
                        {room.rules.mode === 'simultaneous' && <label>Initiative<input type="number" min={-10000} max={10000} required defaultValue={d.initiative}
                            onChange={e => patch(s.id, { initiative: Number(e.target.value) })} /></label>}
                        <label>Depends on<select value={d.after ?? ''} onChange={e => patch(s.id, { after: e.target.value || null })}>
                            <option value="">Independent</option>{room.seats.filter(a => a.id !== s.id && a.words && !a.words.pass).map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
                        </select></label>
                        {s.actor && <label>Give to {room.options?.actors.find(a => a.id === s.actor)?.name ?? s.label}
                            <select value={d.item ?? ''} onChange={e => patch(s.id, { item: e.target.value || null })}>
                                <option value="">No item</option>{room.options?.items.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                            </select></label>}
                    </>}
                </fieldset>;
            })}
            <p>Resolving records outcomes and moves awarded items in the story now. Cancelling a reply later leaves those changes in place.</p>
            <button className="primary" disabled={busy || room.paused}>Resolve round</button>
        </form>
    </section>;
}

function Review({ room, act, busy }: Props) {
    const r = room.review!;
    const selected = r.versions.filter(v => v.selected);
    const blocked = busy || room.paused || r.generating;
    return <section><h2>Review replies</h2>
        {r.generating && <p role="status">Waiting for the narrator. <button disabled={busy} onClick={() => void act({ action: 'interrupt' })}>Discard pending reply</button></p>}
        {room.state === 'recovery' && <p role="alert">A reply is incomplete. Choose a complete version, write a replacement or generate another.</p>}
        {selected.map(v => {
            const name = v.target ? room.seats.find(s => s.id === v.target)!.label : 'Everyone';
            const finding = r.findings.find(f => f.seatId === v.target);
            return <fieldset className="stack" key={v.id}><legend>{name}{v.target && ' only'}</legend>
                {finding && <p>Result: {finding.outcome}</p>}
                {v.finish !== 'stop' && <strong>Unfinished ({v.finish})</strong>}
                <p>{v.text}</p>
                <details><summary>Write another version</summary>
                    <form className="stack" onSubmit={e => { e.preventDefault(); void act({ action: 'write', target: v.target, text: String(new FormData(e.currentTarget).get('reply')) }); }}>
                        <label>New reply for {name}<textarea name="reply" rows={4} maxLength={32000} required defaultValue={v.finish === 'stop' ? v.text : ''} /></label>
                        <button disabled={blocked}>Save version</button>
                    </form>
                </details>
                {r.versions.filter(a => a.target === v.target && !a.selected).map(a => <details key={a.id}>
                    <summary>Earlier version ({a.finish === 'stop' ? a.source : 'unfinished'})</summary><p>{a.text}</p>
                    {a.finish === 'stop' && <button disabled={blocked} onClick={() => void act({ action: 'choose', version: a.id })}>Use this version</button>}
                </details>)}
                <details><summary>Ask the configured narrator</summary>
                    <p>This sends the recorded public actions{v.target && ' and this seat outcome'} to your configured service. Charges may apply.</p>
                    <button disabled={blocked} onClick={() => void act({ action: 'generate', target: v.target })}>Generate for {name}</button>
                </details>
            </fieldset>;
        })}
        <p>Only the displayed versions will be delivered. Editing or selecting a different version clears approval.</p>
        {r.approval ? <button className="primary" disabled={blocked} onClick={() => void act({ action: 'publish', approval: r.approval! })}>Publish approved replies</button> :
            <button className="primary" disabled={blocked || room.state === 'recovery'} onClick={() => void act({ action: 'approve', versions: selected.map(v => v.id) })}>Approve selected replies</button>}
    </section>;
}

export function Round(props: Props) {
    const { room, act, busy } = props;
    const done = room.state === 'published' || room.state === 'cancelled';
    return <>
        {room.state === 'collecting' && !room.seats.some(s => s.words) && <Rules {...props} key={JSON.stringify(room.rules)} />}
        {room.state === 'collecting' && <details><summary>Brief new arrivals</summary>
            <form className="stack" onSubmit={e => { e.preventDefault(); void act({ action: 'brief', text: String(new FormData(e.currentTarget).get('brief')) }); }}>
                <label>Shared summary for every seat<textarea name="brief" key={room.briefing} defaultValue={room.briefing} maxLength={4000} /></label>
                <button disabled={busy || room.paused}>Share summary</button>
            </form>
        </details>}
        {room.rules.joining && <p>Party ID for joining: <code>{room.id}</code></p>}
        {room.state === 'locked' && !room.stale && <Decide {...props} key={room.lock} />}
        {room.review && <Review {...props} />}
        {done ? <button disabled={busy || room.paused} onClick={() => void act({ action: 'next' })}>Start next round</button> :
            ['review', 'recovery'].includes(room.state) && <details><summary>Cancel publication</summary>
                <p>Keep recorded outcomes and end the round without delivering replies.</p>
                <button disabled={busy} onClick={() => void act({ action: 'cancel' })}>End without publication</button>
            </details>}
    </>;
}

export function Transcript({ room, mine }: { room: PartyView; mine: boolean }) {
    const [routes, allow] = useState<(string|null)[]>([]), [results, report] = useState<Record<string,string>>({});
    useEffect(() => {
        let active = true;
        void call<{ seats: (string|null)[] }>('GET','/parties/' + room.id + '/destination',null).then(x => { if (active) allow(x.seats); },() => {});
        return () => { active = false; };
    }, [room.id]);
    const relay = async (id: string, cursor: number) => {
        if (!confirm(mine ? 'Send this reply including your own part to the configured private destination?' : 'Send this approved public reply to the configured group?')) return;
        report(old => ({ ...old, [id]: 'sending' }));
        try {
            const r = await call<{ status: string }>('POST','/parties/' + room.id + '/deliver',null,{ id,cursor,asSeat: mine,consent: true });
            report(old => ({ ...old,[id]: r.status }));
        } catch { report(old => ({ ...old,[id]: 'unconfirmed' })); }
    };
    const [rows, set] = useState<PartyFeed['deliveries']>([]);
    const [failed, fail] = useState(false), [retry, again] = useState(0);
    useEffect(() => {
        let alive = true;
        async function load() {
            const next: PartyFeed['deliveries'] = [];
            let more = true;
            while (more && alive) {
                const page = await call('GET', '/parties/' + room.id + '/feed?after=' + (next.at(-1)?.cursor ?? 0) + (mine ? '&as=seat' : ''), PartyFeed);
                next.push(...page.deliveries);
                more = page.more;
            }
            if (alive) { set(next.reverse()); fail(false); }
        }
        void load().catch(() => { if (alive) { set([]); fail(true); } });
        return () => { alive = false; };
    }, [room.id, room.revision, mine, retry]);
    return <section><h2>Transcript</h2>
        {failed ? <button onClick={() => again(retry + 1)}>Retry transcript</button> : !rows.length && <p>No published replies yet.</p>}
        {rows.map(r => <article key={r.id}><h3>{new Date(r.at).toLocaleString()}</h3><p>{r.shared}</p>
            {r.personal && <p><strong>Only for you</strong> {r.personal}</p>}
            {routes.includes(r.seatId) && <div className="row"><button disabled={results[r.id] === 'sent'} onClick={() => void relay(r.id,r.cursor)}>{results[r.id] ? 'Check delivery' : mine ? 'Send to private destination' : 'Send to group'}</button>
                <span role="status">{results[r.id]}</span></div>}</article>)}
    </section>;
}
