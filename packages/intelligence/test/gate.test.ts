// P07.5 phase gate: reconstruct a six-month callback for one actor without exposing the same fact to another. In
// January Jo tells Robin, privately, where the spare key is; six months of town life pass; in July Robin asks. Robin's
// memory gives it back, with its source and a cited summary; nobody else's memory, summaries, ranking or embedding ever
// holds it, in this branch or in a fork from before the telling, and a new chat over the same history agrees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Provider } from '@cn2/application';
import { SummaryCache, consolidate, localEmbedder, memoryContext, retrieve, visibleTo, type Embedder, type Viewer } from '@cn2/intelligence';
import { CANARY, KEY, PEOPLE, town, viewerOf } from './corpus.ts';

test('P07.5 gate: a six-month callback for Robin, and for nobody else', async () => {
    const b = town(120);
    const store = b.main();
    const robin = viewerOf(b, 'Robin Hale');
    const keyRec = [...store.records.values()].find(r => r.text === KEY)!;
    const told = keyRec.receipts[b.ids['Robin Hale']!]!;
    assert.equal(told.channel, 'told');
    assert.ok(store.now! > '2027-06-25' && told.at! < '2027-01-05', `told on ${told.at}, asked on ${store.now}: about six months`);

    // A summary for Robin, written by a model from Robin's records only.
    const seen: string[] = [];
    const model: Provider = { id: 'm', kind: 'mock', async *stream(prompt) {
        seen.push(prompt);
        const n = prompt.split('\n').filter(l => /^R\d+: /.test(l)).findIndex(l => l.includes('spare key')) + 1;
        yield JSON.stringify({ sentences: [{ text: 'The spare key is in the blue tin under the porch.', cites: [`R${n}`] }] });
    } };
    const mine = visibleTo(store, robin).filter(r => /key|shop/.test(r.text));
    const sum = await consolidate(store, robin, mine, model, { id: 'robin-key', signal: new AbortController().signal });
    assert.ok(sum.ok, sum.ok ? '' : sum.reason);
    const cache = new SummaryCache();
    cache.put(sum.summary);

    // July: Robin asks.
    const embedded: Record<string, string[]> = {};
    const spyFor = (who: string): Embedder => ({ ...localEmbedder, embed: t => { (embedded[who] ??= []).push(...t); return localEmbedder.embed(t); } });
    const ctx = memoryContext(store, { text: 'Where did Jo say the spare key was?', viewer: robin }, { embedder: spyFor('Robin Hale'), summaries: cache });
    assert.equal(ctx.outcome, 'found');
    const line = ctx.lines.find(l => l.text === KEY)!;
    assert.deepEqual(line.cites.map(c => c.id), [keyRec.id]);
    assert.ok(line.why.some(w => w.startsWith('learned: told (from Jo Park)')) && line.why.some(w => /months ago/.test(w)), line.why.join('; '));
    assert.ok(ctx.lines.some(l => l.kind === 'summary' && /blue tin/.test(l.text)), 'and the cited summary');

    // Everyone else asks the same, and other ways: the key is nowhere in what they are given, ranked or embedded.
    for (const person of PEOPLE.filter(p => p !== 'Robin Hale' && p !== 'Jo Park')) {
        const v: Viewer = viewerOf(b, person);
        for (const q of ['Where did Jo say the spare key was?', 'blue tin porch', 'spare kee', 'What do I know about Robin?', 'What did Jo tell Robin?']) {
            let ranked: string[] = [];
            const c = memoryContext(store, { text: q, viewer: v }, { embedder: spyFor(person), summaries: cache, onRank: x => { ranked = x.map(r => r.text); } });
            assert.ok(!c.text.includes('spare key') && !c.text.includes('blue tin'), `${person} / ${q}: ${c.text}`);
            assert.ok(!ranked.includes(KEY), `${person} / ${q}: reached ranking`);
            assert.ok(!c.text.includes(CANARY['Robin Hale']!), `${person}: Robin's canary`);
        }
        assert.ok(!(embedded[person] ?? []).includes(KEY), `${person}: the record was embedded for them`);
        assert.equal(cache.read(store, v).length, 0, `${person}: Robin's summary is not theirs`);
    }
    assert.ok(seen.every(p => !Object.entries(CANARY).some(([who, t]) => who !== 'Robin Hale' && p.includes(t))), 'the model was given only Robin\'s records');

    // Jo told Robin, so Jo has it too; it is Jo's to know.
    assert.equal(retrieve(store, { text: 'the spare key', viewer: viewerOf(b, 'Jo Park') }).hits.find(h => !h.mandatory)!.record.text, KEY);

    // A fork from before the telling: Robin never learned it there, and the summary does not hold there.
    const fork = b.forked();
    assert.equal(retrieve(fork, { text: 'Where did Jo say the spare key was?', viewer: robin }).outcome, 'no-match');
    assert.equal(cache.read(fork, robin).length, 0);

    // A new chat rebuilt from the same history gives Robin the same answer.
    const again = memoryContext(b.main(), { text: 'Where did Jo say the spare key was?', viewer: robin }, { embedder: localEmbedder, summaries: cache });
    assert.deepEqual(again.lines.map(l => [l.kind, l.text]), ctx.lines.map(l => [l.kind, l.text]));

    // And if the player has Robin forget it, it is gone from Robin's memory and the summary is revoked.
    b.story.do([{ kind: 'knowledge.remove', schema: 1, payload: { fact: KEY } }], 'player');
    const after = memoryContext(b.main(), { text: 'Where did Jo say the spare key was?', viewer: robin }, { summaries: cache });
    assert.ok(!after.text.includes('spare key'));
    assert.equal(cache.size, 0);
    assert.ok('errors' in b.story.try([{ kind: 'knowledge.add', schema: 1, payload: { text: KEY, knownBy: ['Robin Hale'] } }], 'model'), 'and the model cannot put it back');
});
