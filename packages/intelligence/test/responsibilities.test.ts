// P08.5: the fourteen responsibilities of docs/AI-ORCHESTRATION.md, each with four cases: what it is given (and what it
// must not be), what it gives, what stands when it fails, and which wrong answer is refused. Through the Director as the
// application uses it, with scripted models and made-up people. The list is read from the specification's own table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { callError, director, scripted, type Answers, type Double } from '@cn2/intelligence';
import type { Background, Draft, Proposal, Scene, StoryNote } from '@cn2/application';
import { CATALOG, household, op, sceneOf } from './scene.ts';

const SECRET = 'The boat was sold to settle a gambling debt', JOS = 'Jo keeps a spare passport under the floorboards';
const DOWN: Answers = { error: callError('unreachable', { retryable: true }) };
type Lines = ReadonlyArray<readonly ['player' | 'reply', string]>;
function scene(player: string, lines: Lines = [['player', 'I come in.'], ['reply', 'Robin looks up from the table.']], notes: StoryNote[] = []): Scene {
    const s = household();
    s.do([op('knowledge.add', { text: SECRET, knownBy: ['Robin Vale'] }), op('knowledge.add', { text: JOS, knownBy: ['Jo Park'] }),
        op('goal.set', { who: 'Jo Park', title: 'repaint the ferry sign', kind: 'project', motive: 'it is peeling', priority: 4 }), op('story.thread', { title: 'The missing ledger' }), op('clock.advance', { minutes: 300 })]);
    return sceneOf(s, player, { lines, notes });
}
const text = (m: Double, purpose: string, nth = 0) => m.calls.filter(c => c.purpose === purpose)[nth]?.messages.map(x => x.content).join('\n') ?? '';
const json = (o: unknown): Answers => ({ text: JSON.stringify(o) });
async function turn(script: Record<string, Answers>, sc: Scene): Promise<{ d: Draft; m: Double }> {
    const m = scripted(script);
    return { m, d: await director({ models: m, catalog: CATALOG }).turn(sc, new AbortController().signal, () => {}) };
}
async function work(kind: Background, answer: Answers, sc: Scene, role: string = kind): Promise<{ p: Proposal; m: Double; ops: unknown[]; dropped: string[] }> {
    const m = scripted({ [role]: answer }), p = await director({ models: m, catalog: CATALOG }).background(kind, sc, new AbortController().signal);
    return { p, m, ops: p.kind === 'proposed' ? p.ops.map(o => o.kind) : [], dropped: p.trace.steps.flatMap(s => [...s.dropped]) };
}
const told = (d: Draft) => { assert.ok(d.kind === 'reply', JSON.stringify(d)); return d; };
test('language and privacy share one retry and never publish an unsafe or incomplete replacement', async () => {
    const mixed = { text: '"Good morning, друг."' }, leak = { text: SECRET + '.' };
    for (const next of [leak, { text: 'Cut short', finish: 'length' as const }, {text:'Still mixed混合 here.'}, {error:callError('busy')}]) {
        const {d,m} = await turn({narrate:[mixed,next]},scene('I wave.'));
        assert.equal(m.count('narrate'),2);
        assert.equal(told(d).text,mixed.text);
        assert.ok(told(d).findings.some(f=>f.quote==='друг'));
    }
    const privacy = await turn({narrate:[leak,mixed]},scene('I wave.'));
    assert.equal(privacy.m.count('narrate'),2);
    assert.equal(told(privacy.d).text,mixed.text);
    const limited = await turn({narrate:[mixed,{error:callError('limit')}]},scene('I wave.'));
    assert.ok(limited.d.kind==='stopped' && limited.d.reason==='limit');
});
/** A failed piece of background work proposes nothing and may be tried again. */
async function stands(kind: Background, sc: Scene, role: string = kind) {
    const { p } = await work(kind, DOWN, sc, role);
    assert.ok(p.kind === 'nothing' && p.retry && !p.ambiguous, `${kind}: ${JSON.stringify(p)}`);
    const cut = await work(kind, { text: '{"', finish: 'length' }, sc, role);
    assert.equal(cut.p.kind, 'nothing', `${kind}: a cut answer`);
}

const CASES: Record<string, { input: () => Promise<void>; output: () => Promise<void>; failure: () => Promise<void>; evaluation: () => Promise<void> }> = {
    'Narrative Director': {
        input: async () => {
            const { m } = await turn({ narrate: { text: 'Robin nods.' } }, scene('I wave.'));
            assert.equal(m.calls[0]!.messages.at(-1)!.content, 'I wave.');
            assert.match(text(m, 'narrate'), /Robin Vale/);
            assert.doesNotMatch(text(m, 'narrate'), /passport/, 'nobody here knows it');
        },
        output: async () => assert.equal(told((await turn({ narrate: { text: 'Robin nods.' } }, scene('I wave.'))).d).text, 'Robin nods.'),
        failure: async () => { const { d } = await turn({ narrate: { text: 'Robin nods and', finish: 'length' } }, scene('I wave.')); assert.ok(d.kind === 'stopped' && d.reason === 'incomplete' && d.text === 'Robin nods and'); },
        evaluation: async () => {
            const leak = { text: 'Robin nods. The boat was sold to settle a gambling debt, and it shows.' };
            const once = await turn({ narrate: [leak, { text: 'Robin nods.' }] }, scene('I wave.'));
            assert.equal(told(once.d).text, 'Robin nods.', 'written again without the secret');
            const { d } = await turn({ narrate: leak }, scene('I wave.'));
            assert.ok(d.kind === 'stopped' && d.reason === 'withheld' && d.text === '');
        },
    },
    'Intent Interpreter': (() => {
        const msg = 'I hand Robin the brass key, then I open the window. Tomorrow I will take the steel key to Jo.';
        const go = async (intent: Answers) => { const r = await turn({ intent, narrate: { text: 'Robin nods.' } }, scene(msg)); assert.equal(r.m.count('intent'), 1); return r; };
        const plan = 'Tomorrow I will take the steel key to Jo';
        return {
            input: async () => { const { m } = await go(json({ parts: [] })); assert.match(text(m, 'intent'), /brass key/); assert.doesNotMatch(text(m, 'intent'), /gambling|passport/); },
            output: async () => { const { m } = await go(json({ parts: [{ quote: 'I hand Robin the brass key', mode: 'does', act: 'give', object: 'brass key', to: 'Robin Vale' }, { quote: plan, mode: 'plans' }] })); assert.match(text(m, 'narrate'), /brass key/); },
            failure: async () => { const { d } = await go(DOWN); assert.equal(told(d).trace.steps.find(s => s.role === 'intent')!.ok, false); },
            evaluation: async () => {
                const { d } = await go(json({ parts: [{ quote: 'I burn the house down', mode: 'does' }, { quote: 'I open the window', mode: 'does' }] }));
                assert.match(told(d).trace.steps.find(s => s.role === 'intent')!.dropped.join(), /not in the message/);
            },
        };
    })(),
    'State Extractor': (() => {
        const reply = 'Robin hands Sam the blue mug. Tomorrow they will sell it.', give = { kind: 'item.give', payload: { item: 'blue mug', to: 'Sam Reed' }, quote: 'Robin hands Sam the blue mug.' };
        const go = async (extract: Answers) => { const m = scripted({ extract }); return { m, t: await director({ models: m, catalog: CATALOG }).track(scene('I hold out my hand.'), reply, new AbortController().signal) }; };
        return {
            input: async () => { const { m } = await go(json({ ops: [], nothing: true })); for (const x of [/item\.give/, /I hold out my hand/, /Robin hands Sam/, /blue mug/]) assert.match(text(m, 'extract'), x); },
            output: async () => { const { t } = await go(json({ ops: [give] })); assert.ok(t.kind === 'read' && t.candidates.length === 1 && t.candidates[0]!.quote === give.quote); },
            failure: async () => { for (const a of [DOWN, { text: 'nothing much' }, json({ ops: [{ bad: 1 }] })]) { const { t } = await go(a); assert.ok(t.kind === 'unread' && t.retry); } },
            evaluation: async () => {
                const { t } = await go(json({ ops: [give, { ...give, quote: 'Sam steals the mug' }, { kind: 'item.create', payload: { name: 'receipt' }, quote: 'Tomorrow they will sell it.', status: 'planned' }] }));
                assert.ok(t.kind === 'read' && t.candidates.length === 1 && t.trace.steps[0]!.dropped.length === 2);
            },
        };
    })(),
    'Continuity Reviewer': (() => {
        const wrong = 'Robin turns the brass key over in one hand.';
        const claim = (more: object) => (req: { messages: ReadonlyArray<{ content: string }> }) => {
            const fact = /\[([^\]]+)\] [^\n]*brass key/.exec(req.messages.map(m => m.content).join('\n'))![1]!;
            return { text: JSON.stringify({ claims: [{ quote: 'Robin turns', verdict: 'contradicted', cite: fact, why: 'Sam has it', replace: 'Sam turns', ...more }] }) };
        };
        const go = (review: Answers) => turn({ narrate: { text: wrong }, review }, scene('I look at the key.'));
        return {
            input: async () => { const { m } = await go(json({ claims: [] })); assert.match(text(m, 'review'), /\] [^\n]*brass key/); assert.match(text(m, 'review'), /Robin turns/); },
            output: async () => { const { d } = await go((r, n) => (n ? { text: '{"claims":[]}' } : claim({})(r))); assert.equal(told(d).text, 'Sam turns the brass key over in one hand.'); assert.equal(told(d).trace.edits.length, 1); assert.equal(told(d).draft, wrong); },
            failure: async () => { const { d } = await go(DOWN); assert.equal(told(d).text, wrong); assert.match(told(d).trace.notes.join(), /not checked/); },
            evaluation: async () => {
                for (const more of [{ cite: 'made/up' }, { verdict: 'unknown' }, { verdict: 'consistent' }]) assert.equal(told((await go(claim(more))).d).text, wrong, JSON.stringify(more));
                for (const more of [{ replace: '' }, { replace: 'Captain Morrow, who paid $900, turns' }, { serious: true }]) { const d = told((await go(claim(more))).d); assert.equal(d.text, wrong); assert.equal(d.findings[0]!.kind, 'conflict', 'a person decides'); }
            },
        };
    })(),
    'Character Director': (() => {
        const go = (character: Answers) => turn({ character, narrate: { text: 'Robin nods.' } }, scene('I ask Robin to come sailing with me.'));
        const note = json({ wants: 'to change the subject', likely: ['says no', 'asks when'] });
        return {
            input: async () => { const { m } = await go(note); assert.equal(m.count('character'), 1); assert.match(text(m, 'character'), /gambling debt/, 'their own secret'); assert.doesNotMatch(text(m, 'character'), /passport/, 'not Jo\'s'); },
            output: async () => { const { m } = await go(note); assert.match(text(m, 'narrate'), /Robin Vale wants: to change the subject/); },
            failure: async () => { const { m, d } = await go(DOWN); assert.equal(told(d).text, 'Robin nods.'); assert.doesNotMatch(text(m, 'narrate'), /Robin Vale wants/); },
            evaluation: async () => { const { m } = await go(json({ wants: 'x', likely: [] })); assert.doesNotMatch(text(m, 'narrate'), /Robin Vale wants/, 'an answer without one plausible response is none'); },
        };
    })(),
    'Memory Manager': (() => {
        const sc = () => scene('Will you?', [['player', 'Will you?'], ['reply', 'Robin promises to teach Sam to sail.']]), m = (over: object) => json({ memories: [{ text: 'Robin promised to teach Sam to sail.', about: ['Robin'], weight: 4, quote: 'Robin promises to teach Sam to sail', ...over }] });
        return {
            input: async () => assert.match(text((await work('memory', m({}), sc())).m, 'memory'), /Robin promises to teach/),
            output: async () => assert.deepEqual((await work('memory', m({}), sc())).ops, ['memory.add']),
            failure: () => stands('memory', sc()),
            evaluation: async () => { for (const over of [{ quote: 'Robin swears an oath' }, { text: 'Robin promised Sam $5000.' }, { text: 'Robin promised Captain Morrow to sail.' }]) { const r = await work('memory', m(over), sc()); assert.deepEqual([r.ops, r.dropped.length], [[], 1], JSON.stringify(over)); } },
        };
    })(),
    'World Director': (() => {
        const w = (t: string) => json({ events: [{ text: t, place: 'Pier' }] });
        return {
            input: async () => assert.doesNotMatch(text((await work('world', w('A squall tore two awnings.'), scene('I wait.'))).m, 'world'), /gambling|passport/),
            output: async () => assert.deepEqual((await work('world', w('A squall tore two awnings.'), scene('I wait.'))).ops, ['city.event']),
            failure: () => stands('world', scene('I wait.')),
            evaluation: async () => { for (const t of ['Robin was seen at the pier.', 'Someone sold a boat to settle a gambling debt.']) assert.deepEqual((await work('world', w(t), scene('I wait.'))).ops, [], t); },
        };
    })(),
    'NPC Director': (() => {
        const act = (over: object = {}) => json({ acts: [{ what: 'repainted the sign', minutes: 60, where: 'Pier', goal: 'repaint the ferry sign', ...over }] });
        return {
            input: async () => { const t = text((await work('npc', act(), scene('I wait.'))).m, 'npc'); assert.match(t, /passport/, 'what Jo knows'); assert.doesNotMatch(t, /gambling/, 'not what Robin does'); },
            output: async () => assert.deepEqual((await work('npc', act(), scene('I wait.'))).ops, ['goal.offscreen']),
            failure: () => stands('npc', scene('I wait.')),
            evaluation: async () => { for (const over of [{ minutes: 700 }, { what: 'talked Sam into leaving' }, { where: 'Paris' }]) assert.deepEqual((await work('npc', act(over), scene('I wait.'))).ops, [], JSON.stringify(over)); },
        };
    })(),
    'Relationship Analyst': (() => {
        const sc = () => scene('I say sorry.', [['player', 'I say sorry.'], ['reply', 'Robin smiles and forgives Sam.']]), c = (from: string, to: string) => ({ from, to, key: 'trust', delta: 4, why: 'the apology', quote: 'Robin smiles and forgives Sam' });
        return {
            input: async () => assert.match(text((await work('relate', json({ changes: [] }), sc())).m, 'relate'), /forgives Sam/),
            output: async () => assert.deepEqual((await work('relate', json({ changes: [c('Robin Vale', 'Sam Reed')] }), sc())).ops, ['relation.add']),
            failure: () => stands('relate', sc()),
            evaluation: async () => { const r = await work('relate', json({ changes: [c('Robin Vale', 'Sam Reed'), c('Sam Reed', 'Robin Vale'), { ...c('Jo Park', 'Robin Vale') }] }), sc()); assert.equal(r.ops.length, 1, 'never returned by assumption, never the player\'s'); },
        };
    })(),
    'Narrative Editor': (() => {
        const lines: Lines = [['reply', 'The kettle hums again. Robin waits.'], ['reply', 'The kettle hums again. Robin yawns.'], ['reply', 'The kettle hums again. Robin stretches.']];
        const reply = 'The kettle hums again for 3 minutes. Robin pours.', go = (replace: string) => turn({ narrate: { text: reply }, edit: json({ edits: [{ quote: 'The kettle hums again for 3 minutes.', replace }] }) }, scene('I wait.', lines));
        return {
            input: async () => assert.match(text((await go('x')).m, 'edit'), /opened with the same words/),
            output: async () => assert.equal(told((await go('For 3 minutes there is only the kettle.')).d).text, 'For 3 minutes there is only the kettle. Robin pours.'),
            failure: async () => assert.equal(told((await turn({ narrate: { text: reply }, edit: DOWN }, scene('I wait.', lines))).d).text, reply),
            evaluation: async () => { for (const bad of ['For 9 minutes there is only the kettle.', 'Jo hums for 3 minutes.', 'Someone opened a door for 3 minutes.', '']) assert.equal(told((await go(bad)).d).text, reply, bad); },
        };
    })(),
    'Scene Director': (() => {
        const a = json({ people: [{ who: 'Robin Vale', where: 'at the table' }, { who: 'Jo Park', where: 'at the door' }], light: 'low', camera: 'from the door' });
        return {
            input: async () => assert.doesNotMatch(text((await work('scene', a, scene('I sit.'))).m, 'scene'), /gambling|passport/),
            output: async () => { const { p, ops } = await work('scene', a, scene('I sit.')); assert.ok(p.kind === 'proposed' && p.note?.kind === 'scene' && /Robin Vale/.test(p.note.text)); assert.deepEqual(ops, []); },
            failure: () => stands('scene', scene('I sit.')),
            evaluation: async () => { const { p, dropped } = await work('scene', a, scene('I sit.')); assert.ok(p.kind === 'proposed' && !/Jo Park/.test(p.note!.text)); assert.match(dropped.join(), /Jo Park: not here/); },
        };
    })(),
    'Campaign Director': (() => {
        const h = (t: string, from = 'The missing ledger') => json({ hooks: [{ text: t, from }] });
        return {
            input: async () => assert.match(text((await work('campaign', h('x'), scene('I wait.'))).m, 'campaign'), /missing ledger/),
            output: async () => { const { p, ops } = await work('campaign', h('A page of the ledger turns up in a library book.'), scene('I wait.')); assert.ok(p.kind === 'proposed' && p.note?.for === 'narrator'); assert.deepEqual(ops, []); },
            failure: () => stands('campaign', scene('I wait.')),
            evaluation: async () => { for (const a of [h('Sam solved it and won.'), h('A stranger calls.', 'an old war')]) assert.equal((await work('campaign', a, scene('I wait.'))).p.kind, 'nothing'); },
        };
    })(),
    'Simulation Reviewer': (() => {
        const sc = () => scene('I fill the tank.', [['player', 'I fill the tank.'], ['reply', 'The pump clicks off and Sam pays the clerk.']]), f = (quote: string, kind = 'clock.advance') => json({ missing: [{ kind, payload: { minutes: 10 }, why: 'filling up takes time', quote }] });
        return {
            input: async () => { const t = text((await work('simulate', f('x'), sc())).m, 'simulate'); assert.match(t, /pays the clerk/); assert.match(t, /clock\.advance/); },
            output: async () => { const { p, ops } = await work('simulate', f('The pump clicks off'), sc()); assert.ok(p.kind === 'proposed' && p.review[0]!.kind === 'suggestion'); assert.deepEqual(ops, [], 'it writes nothing itself'); },
            failure: () => stands('simulate', sc()),
            evaluation: async () => { for (const a of [f('the tank explodes'), f('The pump clicks off', 'made.up')]) assert.equal((await work('simulate', a, sc())).p.kind, 'nothing'); },
        };
    })(),
    'Summary Manager': (() => {
        const lines: Lines = Array.from({ length: 26 }, (_, i) => [i % 2 ? 'reply' : 'player', i % 2 ? `They mend net ${i}.` : `I mend net ${i}.`] as const), s = (t: string, n: number[]) => json({ sentences: [{ text: t, lines: n }] });
        return {
            input: async () => { const t = text((await work('summary', s('They mended nets.', [2]), scene('Go on.', lines))).m, 'summary'); assert.match(t, /\[1\] player: I mend net 0/); assert.doesNotMatch(t, /net 25/, 'the newest lines are not summed up yet'); },
            output: async () => { const { p } = await work('summary', s('They mended nets.', [2, 4]), scene('Go on.', lines)); assert.ok(p.kind === 'proposed' && p.note?.kind === 'summary' && p.note.upTo === 16); assert.match(p.note.text, /missing ledger/, 'what is still open is kept, whatever the model forgot'); },
            failure: () => stands('summary', scene('Go on.', lines)),
            evaluation: async () => { for (const a of [s('They mended nets.', [99]), s('Captain Morrow paid them.', [2]), s('They mended 40 nets.', [2])]) assert.equal((await work('summary', a, scene('Go on.', lines))).p.kind, 'nothing'); },
        };
    })(),
};

const spec = readFileSync(new URL('../../../docs/AI-ORCHESTRATION.md', import.meta.url), 'utf8').split('\n');
const start = spec.findIndex(l => l.startsWith('| Responsibility |')), rows: string[] = [];
for (let i = start + 2; spec[i]?.startsWith('|'); i++) rows.push(spec[i]!.split('|')[1]!.trim());

test('P08.5 every responsibility in the specification has its cases, and nothing else does', () => {
    assert.equal(rows.length, 14);
    assert.deepEqual(Object.keys(CASES).sort(), [...rows].sort());
});
for (const [name, c] of Object.entries(CASES)) for (const part of ['input', 'output', 'failure', 'evaluation'] as const) test(`P08.5 ${name}: ${part}`, c[part]);

test('LLM-005: a fan\'s message in new words keeps every amount exactly', async () => {
    const s = household();
    s.do([op('media.outlet', { name: 'Fansite', registered: true }), op('media.fans', { outlet: 'Fansite' })]);
    const m = structuredClone(s.state.world['media']) as { outlets: Record<string, { inbox: unknown[] }> };
    Object.values(m.outlets)[0]!.inbox = ['n1', 'n2', 'n3'].map(id => ({ id, at: '2026-03-02T14:00:00', user: 'quietfan', kind: 'message', text: 'I would pay $90 for a longer one.' }));
    const sc = { ...sceneOf(s, 'I wait.'), state: { ...s.state, world: { ...s.state.world, media: m } } };
    const { p, dropped } = await work('fans', json({ n1: 'ok hear me out, $90 for a longer cut??', n2: 'id do $900 for that', n3: 'take my money' }), sc, 'world');
    assert.ok(p.kind === 'proposed' && p.note?.kind === 'fan-words');
    assert.deepEqual(Object.keys(JSON.parse(p.note.text)), ['n1']);
    assert.equal(dropped.length, 2);
});

test('P09.2 the NPC Director may have someone ask, never have the other answer; the player\'s answer counts only in the player\'s own words', async () => {
    const asked = (message: string, reply: string, late = false) => {
        const s = household();
        s.do([op('goal.set', { who: 'Jo Park', title: 'row to the island', needs: { with: ['Sam Reed'] } }), op('clock.advance', { minutes: 300 }), ...(late ? [] : [op('goal.ask', { goal: 'row to the island', at: '2026-05-05T10:00' })])]);
        return sceneOf(s, message, { lines: [['player', message], ['reply', reply]] });
    };
    const act = (ask: object) => json({ acts: [], ask });
    const world = asked('I wait.', 'Robin nods.', true), at = `${String(world.frame.now).slice(0, 4)}-12-30T10:00`;
    assert.deepEqual((await work('npc', act({ goal: 'row to the island', when: at }), world)).ops, ['goal.ask']);
    assert.deepEqual((await work('npc', act({ goal: 'repair the roof', when: at }), world)).ops, [], 'not an aim of theirs');
    const track = (quote: string, payload: object = { from: 'Jo Park', answer: 'yes' }) => json({ ops: [{ kind: 'goal.answer', payload, quote, status: 'done' }] });
    const run = async (quote: string, payload?: object) => { const { d } = await turn({ narrate: { text: 'Jo waves from the pier. Sam says yes, gladly.' }, extract: track(quote, payload) }, asked('Tell Jo yes, I will come.', 'Robin nods.')); return told(d); };
    const own = await run('Tell Jo yes, I will come'), put = await run('Sam says yes, gladly'), named = await run('Sam says yes, gladly', { who: 'Sam', answer: 'yes' });
    assert.ok(own.candidates.some(c => c.op.kind === 'goal.answer'), 'the player said so');
    for (const d of [put, named]) {
        assert.ok(!d.candidates.some(c => c.op.kind === 'goal.answer'), 'the reply said it for them');
        assert.ok(d.findings.some(f => /Only you answer/.test(f.why)));
    }
});
