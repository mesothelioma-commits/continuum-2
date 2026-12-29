// A change in words (P10.3-1, docs/UX-INTEGRATION.md U12): what the player's character can tell before it and after it,
// side by side. Written from their two views, never from the events, so that nothing they could not tell is named; that
// there is more to it is said, not what. The same account is given for a correction, a decision and any other preview.
import type { ModuleEvent, World } from '@cn2/core';
import type { ChangeRow, ChangeWords } from '@cn2/contracts';
import type { ThingKnown } from '@cn2/modules';
import type { Ports } from './ports.ts';
import { knowBoth, type Know } from './things.ts';
import type { Role } from '@cn2/core';

const HOW = { carried: 'with', worn: 'worn by', in: 'in the', on: 'on the', place: 'in' } as const;
export const whereWords = (where: ThingKnown['where'], you: string | undefined): string =>
    where.map(s => (s.id === you ? (s.how === 'worn' ? 'worn by you' : 'with you') : `${HOW[s.how]} ${s.name}`)).join(', ');

type Rec = { kind: ChangeRow['kind']; name: string; /** What is said of all of it, when it comes or goes. */ head: string; parts: Map<string, string> };
const STATUS: Readonly<Record<string, string>> = {
    open: 'Open', paused: 'Put off', done: 'Done', dropped: 'Let go', pending: 'Waiting for answers', revised: 'Changed, and waiting for answers', agreed: 'Agreed', recheck: 'To be asked again', declined: 'Declined', withdrawn: 'Withdrawn', cancelled: 'Cancelled',
    proposed: 'Proposed', waiting: 'Not settled yet', unanswered: 'Never answered', off: 'Called off', set: 'Set', late: 'Its time has passed',
};
const MIND: Readonly<Record<string, string>> = { know: 'What you know', think: 'What you think', remember: 'What you remember' };

/** Everything they can tell, record by record. The key is the record's id, which an event about it carries. */
function told(k: Know): Map<string, Rec> {
    const out = new Map<string, Rec>(), you = k.you?.id;
    const put = (key: string, kind: Rec['kind'], name: string, head: string, parts: Array<[string, string | null | undefined]>) => { out.set(key, { kind, name, head, parts: new Map(parts.filter((p): p is [string, string] => !!p[1])) }); };
    put('time', 'time', '', '', [['Time', k.at]]);
    put('place', 'place', '', '', [['Where you are', k.scene?.place?.name]]);
    for (const id of k.items) {
        const t = k.thing(id); if (!t) continue;
        const where = whereWords(t.where, you) || 'you do not know where';
        put(id, 'thing', t.name, t.away ? `Last known: ${where}` : where, [
            ['Name', t.name], [t.away ? 'Last known' : 'Where', where], ['Belongs to', t.owner?.name ?? 'Nobody you can tell'], ['How many', [t.count, t.unit].filter(Boolean).join(' ')],
            ['Condition', t.condition], ['Description', t.detail], ['Kind', t.sort], ['Lent', t.lent && `to ${t.lent.to.name} by ${t.lent.by.name}`],
        ]);
    }
    for (const id of k.people) {
        const p = k.person(id); if (!p) continue;
        put(id, 'person', p.name, p.here ? 'Here with you' : 'Not in sight', [
            ['Name', p.name], ...(p.self ? [] : [['Where', p.here ? 'Here with you' : 'Not in sight'] as [string, string]]),
            // What is in the character's mind is told once, below.
            ...p.facts.filter(f => !/^(fact|belief):/.test(f.id)).map((f): [string, string] => [f.name || f.group, f.text]),
        ]);
    }
    for (const m of k.lived()) if (MIND[m.kind]) put(m.id.slice(m.id.indexOf(':') + 1), 'mind', '', m.text, [[MIND[m.kind]!, m.text]]);
    const j = k.journal(), ties = k.ties(), bank = k.bank();
    for (const g of j?.goals ?? []) put(g.id, 'plan', g.title, STATUS[g.status]!, [['Goal', STATUS[g.status]], ['By', g.deadline]]);
    for (const t of j?.threads ?? []) put(t.id, 'plan', t.title, STATUS[t.status]!, [['Thread', STATUS[t.status]], ['Detail', t.detail]]);
    for (const c of j?.coming ?? []) if (c.kind === 'plan') put(c.id, 'plan', c.title, STATUS[c.state]!, [['Plan', STATUS[c.state]], ['When', c.at], ['Where', c.place]]);
    for (const p of ties?.people ?? []) {
        for (const d of p.deals) put(d.id, 'plan', d.name, STATUS[d.status]!, [['Agreement', STATUS[d.status]], ['Terms', d.terms.join('; ')]]);
        for (const m of p.meetings) put(m.id, 'plan', m.title, STATUS[m.status]!, [['Meeting', STATUS[m.status]], ['When', m.at], ['Where', m.place]]);
        put(`tie ${p.key}`, 'person', p.name, p.status.join(', '), [['What you are to each other', p.status.join(', ')], ['How you stand', p.summary?.text]]);
    }
    for (const l of ties?.limits ?? []) put(l.id, 'mind', '', l.text, [['Your limit', `${l.text}${l.firm ? '' : ' (soft)'}`]]);
    for (const a of bank?.accounts ?? []) put(a.id, 'money', a.name, (a.cents / 100).toFixed(2), [['Balance', (a.cents / 100).toFixed(2)]]);
    return out;
}

/** The ids in what an event holds, keys included. */
function idsIn(x: unknown, out = new Set<string>()): Set<string> {
    if (typeof x === 'string') out.add(x);
    else if (Array.isArray(x)) for (const y of x) idsIn(y, out);
    else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { out.add(k); idsIn(y, out); }
    return out;
}
const TIMES = new Set(['Time', 'When', 'By']);

export function inWords(was: Know, now: Know, events: readonly ModuleEvent[]): ChangeWords {
    const a = told(was), b = told(now), rows: ChangeRow[] = [], touched = new Set<string>();
    for (const [key, n] of b) {
        const w = a.get(key), row = (what: string, from: string | null, to: string | null) => { touched.add(key.replace(/^tie /, '')); rows.push({ kind: n.kind, name: n.name, what, was: from, then: to, time: TIMES.has(what) }); };
        if (!w) { if (n.head || n.name) row(n.kind === 'mind' ? [...n.parts.keys()][0]! : '', null, n.head); continue; }
        for (const what of new Set([...w.parts.keys(), ...n.parts.keys()])) { const x = w.parts.get(what) ?? null, y = n.parts.get(what) ?? null; if (x !== y) row(what, x, y); }
    }
    for (const [key, w] of a) if (!b.has(key)) { touched.add(key.replace(/^tie /, '')); rows.push({ kind: w.kind, name: w.name, what: w.kind === 'mind' ? [...w.parts.keys()][0]! : '', was: w.head, then: null, time: false }); }
    /** A row tells of an event when it is about the same record. What someone else keeps to themself is no row's. */
    const shown = (e: ModuleEvent) => {
        if (e.type.startsWith('clock.')) return touched.has('time');
        const ids = idsIn(e.data);
        if (e.type === 'person.changed' && !ids.has(now.you?.id ?? '')) {
            const who = (e.data as { who: string }).who, of = (w: World) => (w['person'] as { people?: Record<string, Record<string, unknown>> } | undefined)?.people?.[who] ?? {}, x = of(was.state.world), y = of(now.state.world);
            if (['mood', 'notes', 'description', 'visual'].some(f => (x[f] ?? '') !== (y[f] ?? ''))) return false;
        }
        return [...ids].some(i => touched.has(i)) || (touched.has('place') && !!now.you && ids.has(now.you.id));
    };
    return { rows, more: events.some(e => !shown(e)) };
}
/** What a plan made at the branch's head would change, in words. */
export function wordsFor(p: Ports, branchId: string, role: Role, planned: { world: World; events: readonly ModuleEvent[] }): ChangeWords {
    const { was, now } = knowBoth(p, branchId, role, planned);
    return inWords(was, now, planned.events);
}
