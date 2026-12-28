// Voice 1.0.0 (P06.4, legacy voice.set, voice.tic, narration.set): how each person talks (a short voice sheet the story
// carries from the first message, so the voice holds instead of being corrected after it drifts), and how this story's
// narration reads. Set by the campaign or by hand, never by the story. What a field had to drop is noted on the sheet,
// so a full list never loses entries unseen. A habit is what someone does when a topic comes up ("title, caption:
// pitches three ideas at once"). Follows Continuum Next 0.99.160 (src/state/voice.js).
import { z } from 'zod';
import type { ModuleDef, PlanCtx } from '@cn2/core';
import { Ref, findNamed, findPerson, no, op } from './shared.ts';

const LABEL: Record<string, string> = { dialect: 'Dialect', manner: 'Manner', names: 'Names', upset: 'When upset', phrases: 'Sounds like', never: 'Never', examples: 'Example lines', habits: 'Habits', rhythm: 'Rhythm', humor: 'Humor', notices: 'Notices first', affection: 'Affection', flirts: 'Flirting', argues: 'Arguing', unlike: 'Unlike the others', bits: 'Their own bits', avoid: 'Never in the narration', home: 'Home', 'tone signs': 'Tone signs', 'tone drift': 'Tone drift' };
const MORE = ['rhythm', 'humor', 'notices', 'affection', 'flirts', 'argues', 'unlike'] as const;
export const LIMITS = { phrases: 10, never: 16, examples: 4, habits: 8, bits: 8 } as const;
const FIELDS = ['dialect', 'manner', 'names', 'upset', 'phrases', 'never', 'examples', 'habits', 'home', 'tone', ...MORE, 'bits'] as const;
type Cut = Record<string, string>;

const str = (v: unknown, max: number, cut: Cut, k: string) => {
    const t = String(v ?? '').trim();
    if (t.length > max) cut[k] = `${LABEL[k]}: cut to ${max} characters (lost "…${t.slice(max, max + 40)}")`;
    return t.slice(0, max);
};
const list = (v: unknown, n: number, len: number, cut: Cut, k: string) => {
    const all = (Array.isArray(v) ? v : String(v ?? '').split(/\s*[;\n]\s*/)).map(x => String(x).trim()).filter(Boolean);
    const long = all.slice(0, n).filter(x => x.length > len), notes: string[] = [];
    if (all.length > n) notes.push(`full at ${n}: ${all.length - n} more dropped (${all.slice(n).map(x => `"${x.slice(0, 40)}"`).join(', ')})`);
    if (long.length) notes.push(`${long.length} entr${long.length === 1 ? 'y' : 'ies'} cut to ${len} characters (${long.map(x => `"${x.slice(0, 30)}…"`).join(', ')})`);
    if (notes.length) cut[k] = `${LABEL[k]}: ${notes.join('; ')}`;
    return all.slice(0, n).map(x => x.slice(0, len));
};
const Habit = z.strictObject({ when: z.array(z.string().max(40)).min(1).max(8), does: z.string().max(300) });
type Habit = z.infer<typeof Habit>;
function habit(h: unknown, cut: Cut): Habit | string {
    const o = h as { when?: unknown; does?: unknown };
    const raw = typeof h === 'string' ? h : `${([] as unknown[]).concat(o?.when ?? []).join(', ')}: ${o?.does ?? ''}`;
    const m = /^([^:]{1,200}):\s*(.+)$/s.exec(raw.trim());
    if (!m) return `A habit is written "topic words: what they do" ("${raw.slice(0, 40)}")`;
    const when = m[1]!.split(',').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 8).map(x => x.slice(0, 40));
    if (!when.length) return 'A habit needs topic words before the colon';
    const does = m[2]!.trim();
    if (does.length > 300) cut['habits'] = `Habits: "${when[0]}" cut to 300 characters`;
    return { when, does: does.slice(0, 300) };
}

const Words = z.array(z.string().max(200)).max(40);
const Sheet = z.strictObject({
    dialect: z.string().optional(), manner: z.string().optional(), names: z.string().optional(), upset: z.string().optional(),
    phrases: Words.optional(), never: Words.optional(), examples: Words.optional(), habits: z.array(Habit).max(LIMITS.habits).optional(),
    home: z.string().optional(), tone: z.strictObject({ signs: Words, drift: Words.optional() }).optional(),
    rhythm: z.string().optional(), humor: z.string().optional(), notices: z.string().optional(), affection: z.string().optional(), flirts: z.string().optional(), argues: z.string().optional(), unlike: z.string().optional(),
    bits: Words.optional(), ticsOk: z.array(z.string().max(80)).max(40).optional(), cut: z.record(z.string(), z.string()).optional(),
});
type Sheet = z.infer<typeof Sheet>;
const Narration = z.strictObject({ voice: z.string().optional(), rhythm: z.string().optional(), description: z.string().optional(), humor: z.string().optional(), avoid: Words.optional() });
type Narration = z.infer<typeof Narration>;
const State = z.strictObject({ voices: z.record(z.string(), Sheet), narration: Narration.nullable() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const HAND = ['owner', 'player', 'system'] as const;
const Any = z.union([z.string(), z.array(z.string())]);

type SetIn = { who: string; clear?: boolean; habits?: unknown; tone?: { signs?: unknown; drift?: unknown } } & Record<string, unknown>;

export const voice: ModuleDef<State> = {
    id: 'voice', version: '1.0.0', engine: '^1.0.0',
    summary: 'How each person talks (a voice sheet), and how this story\'s narration reads. By the campaign or by hand.',
    requires: { actor: '^1.0.0' },
    state: State, initial: { voices: {}, narration: null },
    commands: {
        'voice.set': {
            summary: 'Someone\'s voice sheet: dialect, manner, names, when upset, phrases, never, examples, habits ("topics: what they do"), home mood, tone signs and drift, rhythm, humor, notices, affection, flirts, argues, unlike, bits. A field given again replaces it; "" or [] takes it out; clear: true removes the sheet.',
            schema: 1,
            payload: z.strictObject({
                who: Ref, clear: z.boolean().optional(), dialect: z.string().max(4000).optional(), manner: z.string().max(4000).optional(), names: z.string().max(4000).optional(), upset: z.string().max(4000).optional(),
                phrases: Any.optional(), never: Any.optional(), examples: Any.optional(), habits: z.union([z.string(), z.array(z.union([z.string(), z.strictObject({ when: Any, does: z.string() })]))]).optional(),
                home: z.string().max(4000).optional(), tone: z.strictObject({ signs: Any.optional(), drift: Any.optional() }).optional(),
                rhythm: z.string().max(4000).optional(), humor: z.string().max(4000).optional(), notices: z.string().max(4000).optional(), affection: z.string().max(4000).optional(),
                flirts: z.string().max(4000).optional(), argues: z.string().max(4000).optional(), unlike: z.string().max(4000).optional(), bits: Any.optional(),
            }),
            permissions: [...HAND],
            plan: (c: Ctx, p: SetIn) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (p.clear) return c.state.voices[w.id] ? { events: [{ type: 'voice.sheet', data: { who: w.id, sheet: null } }] } : {};
                const v: Record<string, unknown> = { ...(c.state.voices[w.id] ?? {}) }, cut: Cut = {};
                // Every check first: a bad habit leaves the sheet as it was.
                let habits: Habit[] | null = null;
                if (p.habits != null) {
                    habits = [];
                    for (const h of (Array.isArray(p.habits) ? p.habits : String(p.habits).split(/\s*\n\s*/)).filter(h => typeof h !== 'string' || h.trim())) {
                        const x = habit(h, cut);
                        if (typeof x === 'string') return no('payload.habits', x);
                        habits.push(x);
                    }
                }
                for (const [k, max] of [['dialect', 60], ['manner', 1000], ['names', 300], ['upset', 300]] as const) if (p[k] != null) v[k] = str(p[k], max, cut, k);
                if (p['phrases'] != null) v['phrases'] = list(p['phrases'], LIMITS.phrases, 80, cut, 'phrases');
                if (p['never'] != null) v['never'] = list(p['never'], LIMITS.never, 80, cut, 'never');
                if (p['examples'] != null) v['examples'] = list(p['examples'], LIMITS.examples, 200, cut, 'examples');
                for (const k of MORE) if (p[k] != null) v[k] = str(p[k], 300, cut, k);
                if (p['bits'] != null) v['bits'] = list(p['bits'], LIMITS.bits, 60, cut, 'bits');
                if (p['home'] != null) v['home'] = str(p['home'], 60, cut, 'home');
                if (p.tone != null) {
                    const signs = list(p.tone.signs ?? [], 20, 40, cut, 'tone signs'), drift = list(p.tone.drift ?? [], 20, 40, cut, 'tone drift');
                    v['tone'] = signs.length ? { signs, ...(drift.length ? { drift } : {}) } : '';
                }
                if (habits) {
                    if (habits.length > LIMITS.habits) cut['habits'] = `Habits: full at ${LIMITS.habits}: ${habits.length - LIMITS.habits} more dropped (${habits.slice(LIMITS.habits).map(h => `"${h.when[0]}"`).join(', ')})`;
                    v['habits'] = habits.slice(0, LIMITS.habits);
                }
                for (const k of FIELDS) if (v[k] === '' || (Array.isArray(v[k]) && !(v[k] as unknown[]).length)) delete v[k];
                if (!FIELDS.some(k => v[k] != null)) return no('payload', 'A voice needs at least one field');
                const notes: Cut = { ...((v['cut'] as Cut | undefined) ?? {}) };
                for (const k of FIELDS) if (p[k] != null) delete notes[k];
                Object.assign(notes, cut);
                if (Object.keys(notes).length) v['cut'] = notes; else delete v['cut'];
                return { events: [{ type: 'voice.sheet', data: { who: w.id, sheet: v } }] };
            },
        },
        'voice.tic': {
            summary: 'A phrase the tic check found: ban it (it joins the Never list, quoted, with its other forms) or mark it fine (it is not flagged again).',
            schema: 1, payload: z.strictObject({ who: Ref, phrase: z.string().max(400), ban: z.boolean().optional(), forms: Any.optional() }), permissions: [...HAND],
            plan: (c: Ctx, p: { who: string; phrase: string; ban?: boolean; forms?: string | string[] }) => {
                const w = findNamed(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const phrase = p.phrase.replace(/^["“]|["”]$/g, '').trim().toLowerCase().slice(0, 78);
                if (!phrase) return no('payload.phrase', 'Which phrase?');
                const v: Sheet = { ...(c.state.voices[w.id] ?? {}) };
                if (p.ban === false) v.ticsOk = [...new Set([...(v.ticsOk ?? []), phrase])].slice(-40);
                else {
                    const forms = ([] as string[]).concat(p.forms ?? []).map(x => x.trim().toLowerCase()).filter(Boolean);
                    const add = [...new Set([phrase, ...forms])].map(x => `"${x}"`).filter(x => !(v.never ?? []).includes(x));
                    if ((v.never?.length ?? 0) + add.length > LIMITS.never) return no('payload.phrase', `${w.name}'s Never list is full (${v.never!.length} of ${LIMITS.never}): take one out first`);
                    v.never = [...(v.never ?? []), ...add];
                }
                return { events: [{ type: 'voice.sheet', data: { who: w.id, sheet: v } }] };
            },
        },
        'voice.narration': {
            summary: 'How this story\'s narration reads (its own, not any other story\'s): voice, rhythm, description, humor, and words it never uses. "" or [] takes a field out; clear: true removes it all.',
            schema: 1, payload: z.strictObject({ clear: z.boolean().optional(), voice: z.string().max(4000).optional(), rhythm: z.string().max(4000).optional(), description: z.string().max(4000).optional(), humor: z.string().max(4000).optional(), avoid: Any.optional() }),
            permissions: [...HAND],
            plan: (c: Ctx, p: { clear?: boolean } & Record<string, unknown>) => {
                if (p.clear) return c.state.narration ? { events: [{ type: 'voice.narrationSet', data: { narration: null } }] } : {};
                const n: Record<string, unknown> = { ...(c.state.narration ?? {}) };
                for (const k of ['voice', 'rhythm', 'description', 'humor']) if (p[k] != null) n[k] = String(p[k]).trim().slice(0, 400);
                if (p['avoid'] != null) n['avoid'] = list(p['avoid'], 24, 60, {}, 'avoid');
                for (const k of Object.keys(n)) if (n[k] === '' || (Array.isArray(n[k]) && !(n[k] as unknown[]).length)) delete n[k];
                if (!Object.keys(n).length) return no('payload', 'Narration needs at least one field');
                return { events: [{ type: 'voice.narrationSet', data: { narration: n } }] };
            },
        },
    },
    events: {
        'voice.sheet': {
            summary: 'Someone\'s voice sheet is now as given (null: none).', data: z.strictObject({ who: z.string(), sheet: Sheet.nullable() }),
            reduce: (s, d: { who: string; sheet: Sheet | null }) => { const voices = { ...s.voices }; if (d.sheet) voices[d.who] = d.sheet; else delete voices[d.who]; return { ...s, voices }; },
            affected: (d: { who: string }) => [d.who],
        },
        'voice.narrationSet': {
            summary: 'How the narration reads.', data: z.strictObject({ narration: Narration.nullable() }),
            reduce: (s, d: { narration: Narration | null }) => ({ ...s, narration: d.narration }),
        },
    },
    selectors: {
        of: (s, who: string) => s.voices[who] ?? null,
        narration: s => s.narration,
    },
    invariants: (s, read) => Object.keys(s.voices).filter(k => !read.select<boolean>('actor', 'exists', k)).map(k => `a voice for unknown actor ${k}`),
    modelView: () => ({}), modelFields: [],
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' })];
        return [
            { name: 'Robin\'s voice', setup: robin, ops: [op('voice.set', { who: 'Robin', dialect: 'Coastal', phrases: ['no worries', 'right then'], habits: ['coffee, tea: has strong views on brewing'] })], expect: 'ok' as const },
            { name: 'a habit needs its topics', setup: robin, ops: [op('voice.set', { who: 'Robin', habits: ['just talks a lot'] })], expect: 'refused' as const },
            { name: 'not the story\'s to set', role: 'model' as const, setup: robin, ops: [op('voice.set', { who: 'Robin', manner: 'blunt' })], expect: 'forbidden' as const },
            { name: 'ban a tic', setup: robin, ops: [op('voice.tic', { who: 'Robin', phrase: 'a beat', forms: ['beats'] })], expect: 'ok' as const },
            { name: 'how the narration reads', ops: [op('voice.narration', { voice: 'close third, dry', avoid: ['suddenly'] })], expect: 'ok' as const },
            { name: 'narration needs something', ops: [op('voice.narration', { voice: '' })], expect: 'refused' as const },
        ];
    })(),
};
