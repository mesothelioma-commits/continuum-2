import test from 'node:test';
import assert from 'node:assert/strict';
import { editions } from '@cn2/modules';
import { director, scripted } from '@cn2/intelligence';
import { lore } from '../src/roles/packs.ts';
import { CATALOG, household, id, op, sceneOf } from './scene.ts';

const entry = (title: string) => ({ id: title, title, keys: [title], text: 'Reference' });
const pack = (id: string, note: string, ...titles: string[]) => ({
    pack: { ...editions[0]!, id, loreNote: note, loreLimit: 2, lore: titles.map(entry) }, values: {},
});
const heading = 'Real-world reference. Characters know only what the story says they know.';

test('AUD-12 counts the complete block and skips oversized entries without orphan notes', () => {
    const packs = [pack('a', 'First', 'Alpha'), pack('b', 'Second', 'Beta')];
    const render = (n: number) => lore(packs, 'Alpha Beta', 'Beta', 2, n);
    const one = heading + '\nSecond\n- Beta: Reference';
    const both = heading + '\nSecond\nFirst\n- Beta: Reference\n- Alpha: Reference';
    assert.equal(render(both.length), both);
    assert.equal(render(both.length - 1), one);
    assert.equal(render(one.length - 1), '');
    assert.equal(render(one.length), one);
    assert.equal(lore([pack('a', 'x'.repeat(500), 'Alpha'), packs[1]!], 'Alpha Beta', 'Alpha', 1, one.length), one);
});

test('AUD-12 fresh hits win, identical lines and notes count once, pack and total caps hold', () => {
    const packs = [pack('a', 'Note', 'Alpha', 'Gamma', 'Beta'), pack('b', 'Note', 'Delta', 'Gamma')];
    const render = (n: number) => lore(packs, 'Alpha Beta Gamma Delta', 'Gamma', n);
    assert.equal(render(0), '');
    assert.equal(render(1), heading + '\nNote\n- Gamma: Reference');
    assert.equal(render(6), heading + '\nNote\n- Gamma: Reference\n- Alpha: Reference\n- Delta: Reference');
});

test('AUD-14 initial extraction and delayed tracking omit absent knowledge but retain named actors and accessible facts', async () => {
    const s = household();
    const hidden = 'Jo stores the cobalt ledger beneath the stairs';
    const visible = 'Robin stores the amber ledger in the cupboard';
    s.do([op('knowledge.add', { text: hidden, knownBy: ['Jo Park'] }), op('knowledge.add', { text: visible, knownBy: ['Robin Vale'] })]);
    const base = sceneOf(s, 'I wave.');
    const restricted = 'Jo hid the spare chart at the pier';
    const sc = { ...base, sections: [...base.sections, { id: 'away', title: 'Away', tier: 1 as const, keep: 1,
        lines: [{ id: 'chart', text: restricted, for: [id(s, 'Jo')] }, { id:'visible', text:visible, for:[id(s,'Robin')] }] }] };
    const reply = 'Jo Park waves from the pier.';
    const models = scripted({ narrate: { text: reply }, extract: { text: '{"ops":[],"nothing":true}' } });
    const d = director({ models, catalog: CATALOG }), signal = new AbortController().signal;
    await d.turn(sc, signal, () => {});
    await d.track(sc, reply, signal);
    const calls = models.calls.filter(c => c.purpose === 'extract');
    assert.equal(calls.length, 2);
    for (const c of calls) {
        const input = JSON.stringify(c.messages);
        assert.ok(!input.includes(hidden) && !input.includes(restricted));
        assert.ok(input.includes(visible) && input.includes('Jo Park') && input.includes(reply));
    }
});

test('AUD-14 tracking a fork excludes later main facts and the summary sees only chapter lines', async () => {
    const main = household(), point = main.head;
    const other = 'The cellar door is painted scarlet';
    const own = 'The kitchen door is painted violet';
    main.do([op('knowledge.add', { text: other, knownBy: 'all' })]);
    const fork = main.fork('fork', point);
    fork.do([op('knowledge.add', { text: own, knownBy: 'all' })]);
    const lines = Array.from({ length: 26 }, (_, i) => [i % 2 ? 'reply' : 'player', 'We mend the nets.'] as const);
    const onBranch = (s: typeof main, fact: string) => {
        const base = sceneOf(s, 'Go on.', {lines});
        return {...base, sections:[...base.sections,{ id:'scene', title:'Scene', tier:1 as const,keep:1,lines:[{id:'door',text:fact,for:'all' as const}] }]};
    };
    const sc = { ...onBranch(fork, own), branchId: 'fork' };
    const models = scripted({ extract: { text: '{"ops":[],"nothing":true}' }, summary: { text: '{"sentences":[]}' } });
    const d = director({ models, catalog: CATALOG }), signal = new AbortController().signal;
    await d.track(onBranch(main,other), 'We mend the nets.', signal);
    await d.track(sc, 'We mend the nets.', signal);
    await d.background('summary', sc, signal);
    const inputs = models.calls.map(c => JSON.stringify(c.messages));
    assert.deepEqual(models.calls.map(c => c.purpose), ['extract', 'extract', 'summary']);
    assert.ok(inputs[0]!.includes(other) && !inputs[0]!.includes(own));
    assert.ok(inputs[1]!.includes(own) && !inputs[1]!.includes(other));
    assert.ok(inputs[2]!.includes('We mend the nets.') && !inputs[2]!.includes(own) && !inputs[2]!.includes(other));
});
