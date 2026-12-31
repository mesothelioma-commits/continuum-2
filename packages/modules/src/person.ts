// Person 1.0.0 (P06.4, legacy char.set, char.move, char.profile, char.remove and the details of char.add): what the
// story knows about someone besides who and where they are: how they are positioned in words, their looks, mood, what
// they are doing, notes, a description, the picture look (by hand), and a written profile (by hand). Moving somewhere
// leaves what they were doing behind. A model writing that someone is naked or washing takes off what covers them
// (jewelry stays). Someone who leaves the story takes their place, posture, meters and clothing records with them,
// drops what they carry and wear where they were, owns nothing any more, and ends their lendings, before the actor
// goes. Follows Continuum Next 0.99.160 (src/state/ops.js, physical.js undressIfNaked), except that a borrowed thing
// goes back to its lender when the borrower leaves (v1 dropped it where they were).
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';

const Time = z.string();
const FIELDS = ['posture', 'appearance', 'mood', 'activity', 'notes', 'description', 'visual'] as const;
type Field = typeof FIELDS[number];
const Details = z.strictObject({
    posture: z.string(), appearance: z.string(), mood: z.string(), activity: z.string(), notes: z.string(), description: z.string(), visual: z.string(),
    profile: z.string().optional(), postureAt: Time.optional(), moodAt: Time.optional(), activityAt: Time.optional(), appearanceAt: Time.optional(), doingAt: Time.optional(),
});
type Details = z.infer<typeof Details>;
const State = z.strictObject({ people: z.record(z.string(), Details) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Thing = { id: string; name: string; holder: { kind: string; id: string } | null; owner: string | null; lent?: { to: string; by: string } };
const BLANK: Details = { posture: '', appearance: '', mood: '', activity: '', notes: '', description: '', visual: '' };
const ANY = ['owner', 'player', 'system', 'model'] as const;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');

// ---------- words (legacy tidyPosture, splitPosture, poseOf) ----------
/** A looping posture is cut at its first repeat; second thoughts are dropped; at most 300 characters. */
export function tidyPosture(p: string): string {
    const rep = p.match(/(.{12,}?)(?:\s*\1){2,}/s);
    if (rep) p = p.slice(0, rep.index! + rep[1]!.length);
    p = p.replace(/\?\s*no\s*[—-][\s\S]*$/i, '').trim();
    if (p.length > 300) p = p.slice(0, 300).replace(/[,;]?\s+\S*$/, '');
    return p.replace(/[;,]\s*$/, '');
}
/** "sitting; mood: tired; activity: reading" gives the posture, and a mood and activity not otherwise said. */
function splitPosture(p: { posture?: string; mood?: string; activity?: string }) {
    if (typeof p.posture !== 'string' || !/;\s*(mood|activity|position)\s*:/i.test(p.posture)) return p;
    const parts = p.posture.split(/;\s*(?=(?:mood|activity|position)\s*:)/i);
    const out = { ...p, posture: parts[0]!.trim().replace(/[;,]\s*$/, '') };
    for (const x of parts.slice(1)) {
        const m = x.match(/^(mood|activity|position)\s*:\s*([\s\S]*)$/i);
        if (!m) continue;
        const k = m[1]!.toLowerCase() as 'mood' | 'activity' | 'position', v = m[2]!.trim().replace(/[;,]\s*$/, '');
        if (k !== 'position' && p[k] === undefined && v) out[k] = v;
    }
    return out;
}
/** A pose guessed from words. */
export function poseFrom(text: string): string | null {
    const t = text.toLowerCase();
    if (/\b(walk|pac(e|ing)|strid)/.test(t)) return 'walking';
    if (/\bstraddl/.test(t)) return 'straddling';
    if (/\b(lying|lies|lay|sprawl)/.test(t)) return 'lying down';
    if (/\b(reclin|lounging|leaning back|leans back)/.test(t)) return 'reclining';
    if (/\bkneel/.test(t)) return 'kneeling';
    if (/\b(sit|sits|sitting|seated|cross-legged|perched|curled up)/.test(t)) return 'seated';
    if (/\b(stand|standing|stands)/.test(t)) return 'standing';
    return null;
}

/** Prefer a recorded pose to incompatible prose. Keep matching details and their own timestamp. */
export function currentPosture(d: { posture?: string; postureAt?: string } | null, pose?: string) {
    const detail = d?.posture;
    if (detail && (!pose || poseFrom(detail) === pose)) return { text: detail, since: d.postureAt };
    return { text: pose || null, since: undefined };
}

// ---------- naked or washing (legacy physical.js) ----------
const NAKED = /\b(naked|nude|bare-naked|undressed|wearing nothing)\b/;
const NOT_QUITE = /\b(half|almost|nearly|partly|partially|semi|mostly|not|isn't|wasn't|never)[\s-]*$/;
const OTHER = String.raw`(?! (?:the|a|an|his|her|their|its|my|your|our|him|them|it|us|me|baby|kids?|children|dog|dogs|cat|cats|puppy|pet|horse)\b)`;
const SELF_WASH = String.raw`(?=\s*$|\s*[.,;:!?)\u2014-]|\s+(?:in|under|at|quickly|slowly|alone|herself|himself|themselves|myself|yourself|ourselves|off|now|again|while|and|humming|singing|eyes|with\s+(?:hot|cold|warm|lukewarm|the\s+door|the\s+water|her\s+eyes|his\s+eyes|their\s+eyes|eyes))\b)`;
const FITTING = String.raw`(?! (?:queue|queues|line|lines|room|rooms|block|area|aisle|aisles|section|department|display|store|shop|products?|supplies|catalog|catalogue|curtains? aisle)\b)`;
const WASHING = new RegExp(String.raw`\b(showering${OTHER}${SELF_WASH}|bathing(?! (?:suit|costume|trunks|cap|robe))${OTHER}${SELF_WASH}|in the (?:shower|bath|tub|bathtub)${FITTING}|under the (?:shower|spray)|takes? a (?:shower|bath)|taking a (?:shower|bath)|rinsing off|soaking in the (?:bath|tub))\b`);
const NOT_NOW = /\b(thinking about|thinks about|thought about|considering|considers|wondering|wonders|planning|plans|might|may|could|should|would|needs? to|wish(?:es)?|hop(?:es|ing)|dream(?:s|ing)?|imagin(?:es|ing)|picturing|longing|craving|before|until|to|about to|going to|gonna|wants? to|plans? to|will|ready for|ready to|waiting|waits|while|whilst|when|as|watching|watches|listening|listens|hears?|hearing|not|never|no longer|isn't|aren't|wasn't|won't|stopped)\b[^.;,]{0,40}$/;
const LATER = /^[^.;]{0,30}\b(in (?:a few|a couple of|an?|one|two|three|four|five|six|ten|twenty|thirty|\d+) (?:minutes?|mins?|hours?|hrs?|days?)|tomorrow|later|tonight|next|soon|in the morning|this evening|in an hour|afterwards)\b/;
const WASHED = /\b(after|out of|from|finished|done|post|fresh from|steps? out|stepping out|gets? out|getting out|towel\w*|dried|drying|dressed|dressing)\b[^.;]{0,30}$/;
/** Words that have someone washing right now (not just finished, not planned, not someone else). */
export function washingNow(text: string): boolean {
    const t = text.toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'");
    const m = t.match(WASHING);
    return !!m && !WASHED.test(t.slice(0, m.index)) && !NOT_QUITE.test(t.slice(0, m.index)) && !NOT_NOW.test(t.slice(0, m.index)) && !LATER.test(t.slice(m.index! + m[0].length));
}
/** Words that have this one person naked or washing now. */
export function nakedNow(text: string): boolean {
    const t = text.toLowerCase();
    if (washingNow(t)) return true;
    const m = t.match(NAKED);
    return !!m && !NOT_QUITE.test(t.slice(0, m.index));
}
/** What a model's words take off someone: worn things that cover any part of them, left where they are. */
function undress(c: Ctx, who: string): Operation[] {
    if (!c.read.has('item') || !c.read.has('clothing')) return [];
    const at = c.read.has('place') ? c.read.select<string | null>('place', 'placeOf', who) : null;
    return c.read.select<Thing[]>('item', 'wornBy', who)
        .filter(i => c.read.select<string[]>('clothing', 'zonesOf', i).length)
        .map(i => op('item.move', { item: i.id, to: at ? { kind: 'place', ref: at } : { kind: 'nowhere' } }));
}

type SetIn = Partial<Record<Field, string>> & { who: string };
const people = (s: State, who: string): Details => s.people[who] ?? BLANK;

export const person: ModuleDef<State> = {
    id: 'person', version: '1.0.0', engine: '^1.0.0',
    summary: 'What the story knows about someone besides who and where they are: posture in words, looks, mood, what they are doing, notes, a description, the picture look, a written profile; and someone leaving the story.',
    requires: { actor: '^1.1.0', clock: '^2.0.0', place: '~1.2.1 || ^1.3.1' },
    optional: { scene: '^1.0.0', posture: '^1.0.0', item: '^2.0.0', clothing: '^1.1.0', meter: '^1.1.0' },
    state: State, initial: { people: {} },
    commands: {
        'person.set': {
            summary: 'How someone is (each field in words; "" clears it): posture, appearance, mood, activity, notes, description, and the picture look (visual: by hand). A posture may carry "; mood: …; activity: …". A model writing that they are naked or washing takes off what covers them.',
            schema: 1,
            payload: z.strictObject({ who: Ref, posture: Text(2000).optional(), appearance: Text(2000).optional(), mood: Text(2000).optional(), activity: Text(2000).optional(), notes: Text(2000).optional(), description: Text(2000).optional(), visual: Text(2000).optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p0: SetIn) => {
                const w = findPerson(c.read, p0.who, 'payload.who');
                if ('refuse' in w) return w;
                const model = c.role === 'model';
                if (model && p0.visual !== undefined) return no('payload.visual', 'the picture look is set by the campaign or by hand');
                let p: SetIn = model && p0.posture !== undefined ? { ...p0, posture: tidyPosture(p0.posture) } : p0;
                p = { ...p, ...splitPosture(p) };
                const was = people(c.state, w.id), d: Details = { ...was }, now = nowOf(c.read);
                for (const k of FIELDS) if (p[k] !== undefined) d[k] = p[k]!.trim();
                if (p.appearance !== undefined) { if (model) d.appearanceAt = now; else delete d.appearanceAt; }
                if (p.posture !== undefined || p.activity !== undefined) d.doingAt = now;
                if (p.activity !== undefined) d.activityAt = now;
                if (p.posture !== undefined) d.postureAt = now;
                if (p.mood !== undefined) d.moodAt = now;
                const proposals: Operation[] = [];
                // A pose the posture module holds follows new words for the posture (legacy syncPose).
                if (d.posture !== was.posture && c.read.has('posture')) {
                    const pos = c.read.select<{ pose?: string } | null>('posture', 'get', w.id);
                    if (pos?.pose) { const guess = poseFrom(d.posture); if (guess !== pos.pose) proposals.push(op('posture.set', { who: w.id, pose: guess ?? '' })); }
                }
                if (model && [p.posture, p.appearance].some(t => t && nakedNow(t))) proposals.push(...undress(c, w.id));
                return { events: [{ type: 'person.changed', data: { who: w.id, details: d } }], proposals };
            },
        },
        'person.profile': {
            summary: 'A written profile for someone who is not the card\'s character (looks, voice, history, habits, likes), sent with every turn. By hand; "" clears it.',
            schema: 1, payload: z.strictObject({ who: Ref, text: z.string().max(20000) }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; text: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const d: Details = { ...people(c.state, w.id) };
                const t = p.text.replace(/\r/g, '').trim();
                if (t) d.profile = t.slice(0, 4000); else delete d.profile;
                return { events: [{ type: 'person.changed', data: { who: w.id, details: d } }] };
            },
        },
        'person.moved': {
            summary: 'Someone who changed places left what they were doing behind (the engine, when someone moves).',
            schema: 1, payload: z.strictObject({ who: z.string().min(1) }), permissions: ['system'],
            plan: (c: Ctx, p: { who: string }) => {
                const was = c.state.people[p.who];
                if (!was?.activity && !was?.posture) return {};
                const { activityAt, postureAt, doingAt, ...rest } = was;
                return { events: [{ type: 'person.changed', data: { who: p.who, details: { ...rest, activity: '', posture: '' } } }] };
            },
        },
        'person.remove': {
            summary: 'Someone leaves the story: what they carry and wear is left where they were, they own nothing any more, their lendings end, and their place, posture, meters and clothing records go with them. By hand or the campaign.',
            schema: 1, payload: z.strictObject({ who: Ref }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { who: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const id = w.id, r = c.read, out: Operation[] = [];
                const at = r.select<string | null>('place', 'placeOf', id);
                if (r.has('item')) {
                    const all = r.select<Thing[]>('item', 'all');
                    for (const i of all.filter(x => x.lent && (x.lent.to === id || x.lent.by === id))) {
                        if (i.lent!.to === id) out.push(op('item.return', { item: i.id }));
                        else {
                            // Lent out by them: the borrower keeps it (the lending ends where the borrower is).
                            const there = r.select<string | null>('place', 'placeOf', i.lent!.to);
                            if (there) out.push(op('item.return', { item: i.id, at: there }), op('item.move', { item: i.id, to: { kind: 'carried', ref: i.lent!.to } }));
                        }
                    }
                    for (const i of all.filter(x => (x.holder?.kind === 'carried' || x.holder?.kind === 'worn') && x.holder.id === id && x.lent?.to !== id)) {
                        out.push(op('item.move', { item: i.id, to: at ? { kind: 'place', ref: at } : { kind: 'nowhere' } }));
                    }
                    for (const i of all.filter(x => x.owner === id)) out.push(op('item.update', { item: i.id, owner: '' }));
                }
                if (r.has('posture')) {
                    for (const o of r.select<Array<{ id: string }>>('actor', 'all')) {
                        if (o.id !== id && r.select<{ to?: string } | null>('posture', 'get', o.id)?.to === id) out.push(op('posture.set', { who: o.id, to: '' }));
                    }
                    if (r.select<unknown>('posture', 'get', id)) out.push(op('posture.set', { who: id, pose: '', legs: '', facing: '', distance: '', to: '', seat: '' }));
                }
                if (r.has('scene')) {
                    if (r.select<string | null>('scene', 'player') === id) out.push(op('scene.player', { actor: '' }));
                    if (r.select<string | null>('scene', 'origin', id)) out.push(op('scene.origin', { actor: id, place: '' }));
                }
                if (r.has('clothing')) out.push(op('clothing.forgetPerson', { who: id }));
                if (r.has('meter')) out.push(op('meter.forget', { owner: id }));
                if (at) out.push(op('place.leave', { actor: id }));
                out.push(op('actor.remove', { actor: id }));
                return { events: c.state.people[id] ? [{ type: 'person.removed', data: { who: id } }] : [], proposals: out };
            },
        },
    },
    events: {
        'person.changed': {
            summary: 'What is known about someone is now as given.', data: z.strictObject({ who: z.string(), details: Details }),
            reduce: (s, d: { who: string; details: Details }) => ({ people: { ...s.people, [d.who]: d.details } }), affected: (d: { who: string }) => [d.who],
        },
        'person.removed': {
            summary: 'Someone left the story; what was known about them goes too.', data: z.strictObject({ who: z.string() }),
            reduce: (s, d: { who: string }) => { const people = { ...s.people }; delete people[d.who]; return { people }; }, affected: (d: { who: string }) => [d.who],
        },
    },
    selectors: {
        state: s => s,
        get: (s, who: string) => s.people[who] ?? null,
    },
    hooks: [{
        on: 'place.entered', summary: 'What someone was doing stays in the place they left.',
        react: (c, d: { actor: string; from: string | null }) => d.from ? [op('person.moved', { who: d.actor })] : [],
    }, {
        on: 'place.left', summary: 'Leaving a location ends its posture description and activity.',
        react: (_c, d: { actor: string }) => [op('person.moved', { who: d.actor })],
    }],
    invariants: (s, read) => Object.keys(s.people).filter(k => !read.select<boolean>('actor', 'exists', k)).map(k => `details for unknown actor ${k}`),
    modelView: s => Object.fromEntries(Object.entries(s.people).map(([k, d]) => [k, { posture: d.posture, appearance: d.appearance, mood: d.mood, activity: d.activity, description: d.description }])),
    modelFields: ['posture', 'appearance', 'mood', 'activity', 'description'],
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Bathroom' }, 2), op('place.move', { actor: 'Robin', to: 'Bathroom' })];
        return [
            { name: 'Robin is tired, reading on the couch', setup: robin, ops: [op('person.set', { who: 'Robin', posture: 'curled up on the couch; mood: tired', activity: 'reading' })], expect: 'ok' as const },
            { name: 'the picture look is not the story\'s', role: 'model' as const, setup: robin, ops: [op('person.set', { who: 'Robin', visual: 'tall, freckles' })], expect: 'refused' as const },
            { name: 'into the shower: the robe comes off', role: 'model' as const, setup: [...robin, op('item.create', { name: 'robe', holder: { kind: 'worn', ref: 'Robin' } }, 2)], ops: [op('person.set', { who: 'Robin', posture: 'showering' })], expect: 'ok' as const },
            { name: 'a profile, by hand', setup: robin, ops: [op('person.profile', { who: 'Robin', text: 'Soft-spoken, dry humour.' })], expect: 'ok' as const },
            { name: 'not the story\'s to write', role: 'model' as const, setup: robin, ops: [op('person.profile', { who: 'Robin', text: 'x' })], expect: 'forbidden' as const },
            { name: 'Robin leaves the story', setup: [...robin, op('item.create', { name: 'mug', holder: { kind: 'carried', ref: 'Robin' }, owner: 'Robin' }, 2)], ops: [op('person.remove', { who: 'Robin' })], expect: 'ok' as const },
            { name: 'nobody by that name', ops: [op('person.remove', { who: 'Nobody' })], expect: 'not_found' as const },
            { name: 'only the engine says someone moved', ops: [op('person.moved', { who: 'x1' })], expect: 'forbidden' as const },
        ];
    })(),
};
