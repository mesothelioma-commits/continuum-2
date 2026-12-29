// A long made-up story (P10.1-4): a small one played for real, saved as a file, its last turn repeated with new words
// and ids, ten minutes of story time each, and brought back through the import, which checks and replays all of it.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { canonical, exportStory, importStory } from '@cn2/application';
import type { StoryFile } from '@cn2/contracts';
import { id, op, setup } from './play.ts';

const PLACES = ['the harbor', 'the stairs', 'the lamp', 'the window', 'the old map'];
export const said = (n: number) => ({ player: `Turn ${n}. I look at ${PLACES[n % 5]}.`, reply: `Reply ${n}. Robin nods towards ${PLACES[(n + 2) % 5]}. ${'"Wait a moment," she says, and the rain goes on. '.repeat(1 + (n % 4))}` });

/** The file's text for a story of so many turns. */
export async function longFile(turns: number): Promise<string> {
    const e = setup({ narrate: { text: 'Robin nods.' }, extract: { text: JSON.stringify({ ops: [], nothing: true }) }, review: { text: '{"claims":[]}' } });
    await e.turn('I look around.');
    const r = exportStory(e.ctx(), e.p, e.story);
    assert.ok(r.kind === 'ok');
    const f = JSON.parse(JSON.stringify(r.file)) as StoryFile, s = f.story, b = s.branches[0]!, last = s.events.at(-1)!;
    assert.ok(last.body.type === 'turn.committed');
    const was = last.body, day = 86_400_000;
    const line = (occ: string) => ({ o: s.occurrences.find(x => x.id === occ)!, r: s.revisions.find(x => x.occurrence === occ)! }), first = { player: line(was.player.occurrence), reply: line(was.reply.occurrence) };
    s.notes = [];
    for (let n = 2; n <= turns; n++) {
        const seq = last.seq + n - 1, words = said(n), body = { ...was, attemptId: id(), player: { occurrence: id(), revision: id() }, reply: { occurrence: id(), revision: id() }, ops: [op('clock.advance', { minutes: 10 })], events: [{ type: 'clock.advanced', data: { minutes: 10 } }] };
        const createdAt = new Date(Date.parse(last.createdAt) + Math.floor(n / 100) * day).toISOString();
        for (const k of ['player', 'reply'] as const) {
            s.occurrences.push({ ...first[k].o, id: body[k].occurrence, seq, createdAt });
            s.revisions.push({ ...first[k].r, id: body[k].revision, occurrence: body[k].occurrence, text: words[k], createdAt });
        }
        s.events.push({ ...last, id: id(), seq, body, createdAt });
    }
    b.head = s.events.at(-1)!.seq;
    f.check.reducer = 0; // written by hand: there is no state from this version to compare it with
    f.check.sum = e.p.archive.digest(canonical(f.story));
    return JSON.stringify(f);
}
/** An installation with that story in it. */
export async function longStory(turns: number) {
    const e = setup({}), r = importStory(e.ctx(), e.p, JSON.parse(await longFile(turns)), id());
    assert.ok(r.kind === 'ok', JSON.stringify(r).slice(0, 500));
    return { ...e, story: r.receipt.story.id };
}
// node long.ts <turns> <file>: for the browser tests and measurements, which bring it back through the app.
if (process.argv[1] && import.meta.filename === process.argv[1]) writeFileSync(process.argv[3]!, await longFile(Number(process.argv[2])));
