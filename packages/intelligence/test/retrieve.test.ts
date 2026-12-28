// P07.3: lexical retrieval, optional semantic search and ranking evaluation. Pass when private material is excluded
// before ranking: no ranker, embedder or statistic is ever given a record its viewer may not see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecords } from '../src/memory/records.ts';
import { localEmbedder, retrieve, type Embedder } from '../src/memory/retrieve.ts';
import type { Visible } from '../src/memory/view.ts';
import { BUNDLE, CANARY, CASES, DECISION, HELD_OUT, KEY, PEOPLE, filler, town, viewerOf } from './corpus.ts';
import { evaluate } from './evaluate.ts';
import { CATALOG, Story, op } from './story.ts';

const b = town();
const store = b.main();

test('P07.3 private material is excluded before ranking: rankers and embedders see only the viewer\'s records', () => {
    for (const person of PEOPLE) {
        const others = Object.entries(CANARY).filter(([p]) => p !== person).map(([, t]) => t);
        const embedded: string[] = [];
        const spy: Embedder = { ...localEmbedder, id: 'spy', embed: texts => { embedded.push(...texts); return localEmbedder.embed(texts); } };
        for (const c of [...CASES, ...HELD_OUT]) {
            let ranked: readonly Visible[] = [];
            const r = retrieve(store, { text: c.q, viewer: { kind: 'actor', id: b.ids[person]! } }, { embedder: spy, onRank: x => { ranked = x; } });
            assert.ok(r.withheld > 0, 'something was withheld from each character');
            assert.ok(r.considered + r.withheld <= store.records.size);
            for (const t of others) {
                assert.ok(!ranked.some(x => x.text === t), `${person} / ${c.name}: another's canary reached ranking`);
                assert.ok(!r.hits.some(h => h.record.text === t), `${person} / ${c.name}: another's canary was given`);
            }
        }
        for (const t of others) assert.ok(!embedded.includes(t), `${person}: another's canary was sent to the embedder`);
        assert.ok(embedded.includes(CANARY[person]!), `${person}'s own canary may be embedded for them`);
    }
});

test('P07.3 the corpus: every labelled case, word matching alone and with meaning; held-out questions scored apart', () => {
    const tuned = [evaluate(b, 'lexical'), evaluate(b, 'hybrid')];
    for (const s of tuned) {
        assert.equal(s.leaks, 0, `${s.mode}: unauthorized recall`);
        assert.equal(s.recall, 1, `${s.mode}: ${s.rows.filter(r => r.recall < 1).map(r => r.name).join(', ')}`);
        assert.ok(s.precision >= 0.95, `${s.mode}: precision ${s.precision}`);
        assert.equal(s.noMatchRight, s.noMatchCases, `${s.mode}: a question with no answer gets "no-match"`);
    }
    const lex = evaluate(b, 'lexical', HELD_OUT, 'held out'), hyb = evaluate(b, 'hybrid', HELD_OUT, 'held out');
    assert.equal(lex.leaks + hyb.leaks, 0);
    assert.ok(lex.recall >= 0.8 && hyb.recall >= 0.95, `held out: lexical ${lex.recall}, hybrid ${hyb.recall}`);
    assert.equal(hyb.noMatchRight, hyb.noMatchCases);
});

test('P07.3 a hit says why: the words, who told whom and when, how long ago', () => {
    const r = retrieve(store, { text: 'Where did Jo say the spare key is?', viewer: viewerOf(b, 'Robin Hale') });
    const key = r.hits.find(h => h.record.text === KEY)!;
    assert.ok(key.why.some(w => /^words: .*spare.*key/.test(w)), key.why.join('; '));
    assert.ok(key.why.some(w => w === `learned: told (from Jo Park) at ${key.record.receipts[b.ids['Robin Hale']!]!.at}`), key.why.join('; '));
    assert.ok(key.why.some(w => /^[56] months ago$/.test(w)), key.why.join('; '));
    // The settled decision is given whatever the question, and says so.
    const any = retrieve(store, { text: 'What is the capital city of Mars?', viewer: viewerOf(b, 'Robin Hale') });
    assert.equal(any.outcome, 'no-match');
    assert.deepEqual(any.hits.map(h => [h.record.text, h.mandatory, h.why.includes('a core fact')]), [[DECISION, true, true]]);
});

test('P07.3 a new chat over the same history gives the same answers; a changed record is embedded again', () => {
    const again = b.main();
    for (const c of [...CASES, ...HELD_OUT]) {
        const q = { text: c.q, viewer: viewerOf(b, c.viewer) };
        assert.deepEqual(retrieve(again, q, { embedder: localEmbedder }).hits.map(h => [h.record.id, h.score]), retrieve(store, q, { embedder: localEmbedder }).hits.map(h => [h.record.id, h.score]), c.name);
    }
    const s = new Story('e', BUNDLE);
    s.do([op('clock.begin', { at: '2027-01-04T09:00' }), op('actor.create', { name: 'Robin' })]);
    s.do([op('knowledge.add', { text: 'The boat is moored at pier four', knownBy: ['Robin'] })]);
    const cache = new Map<string, number[]>();
    const seen: string[] = [];
    const spy: Embedder = { ...localEmbedder, embed: t => { seen.push(...t); return localEmbedder.embed(t); } };
    const ask = () => retrieve(buildRecords(CATALOG, { story: 'e', branch: 'main' }, s.events), { text: 'Where is the boat moored?', viewer: { kind: 'story' } }, { embedder: spy, cache });
    assert.equal(ask().hits[0]!.record.text, 'The boat is moored at pier four');
    s.do([op('knowledge.update', { fact: 'The boat is moored at pier four', text: 'The boat is moored at pier nine' })], 'player');
    assert.equal(ask().hits[0]!.record.text, 'The boat is moored at pier nine');
    assert.deepEqual(seen.filter(t => /pier/.test(t)), ['The boat is moored at pier four', 'The boat is moored at pier nine'], 'each version embedded once; the cache is keyed by fingerprint');
    s.do([op('knowledge.remove', { fact: 'The boat is moored at pier nine' })], 'player');
    assert.equal(ask().outcome, 'no-match', 'a forgotten fact is not found through the cache');
});

test('P07.3 G05 (retrieval): 250 optional facts, one settled decision, one private fact; asked under pressure', () => {
    const s = new Story('g', BUNDLE);
    s.do([op('clock.begin', { at: '2027-01-04T09:00' }), op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Jo' }), op('actor.create', { name: 'Lee' })]);
    s.do([op('knowledge.add', { text: 'Robin and Jo decided to sell the van to the boatyard, not to Lee', knownBy: ['Robin', 'Jo'], tags: ['core'] })]);
    s.do([op('knowledge.add', { text: 'Jo is quietly saving to buy the van back', knownBy: ['Jo'] })]);
    for (const t of [...filler(120), ...filler(250).slice(120).map(x => x.replace('The ', 'Down the coast, the '))]) s.do([op('knowledge.add', { text: t })]);
    const st = buildRecords(CATALOG, { story: 'g', branch: 'main' }, s.events);
    const ids = Object.fromEntries(Object.entries(st.names).map(([k, v]) => [v, k]));
    assert.equal([...st.records.values()].filter(r => !r.mandatory).length, 251);
    for (const who of ['Robin', 'Jo', 'Lee']) {
        const r = retrieve(st, { text: 'What did we decide about the van?', viewer: { kind: 'actor', id: ids[who]! }, limit: 3, budget: 160 });
        const texts = r.hits.map(h => h.record.text);
        if (who === 'Lee') assert.ok(!texts.some(t => /van/.test(t)), 'Lee is not told the decision or Jo\'s plan');
        else assert.equal(texts[0], 'Robin and Jo decided to sell the van to the boatyard, not to Lee', `${who}: the settled decision first`);
        if (who !== 'Jo') assert.ok(!texts.some(t => /saving/.test(t)), `${who}: Jo's private plan is not given`);
        assert.ok(texts.join('').length <= 160 || r.hits.every(h => h.mandatory), 'within the budget');
    }
});
