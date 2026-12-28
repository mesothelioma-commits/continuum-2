// Several stories in one made-up town, through the real store and use cases.
import assert from 'node:assert/strict';
import { createWorld, forkStory, readCity, runCommand, setWorld, storyWorld, syncWorlds, undoEvent, viewStory, createStory, changeModules, CATALOG, stateAt, type StoredEvent, type WorldMode } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';
import { ALEX, BLAIR, FILE, id, nowOf, op, type Operation } from './play.ts';

const quiet = new AbortController().signal;
/** A small town told in several stories: each has the same district, workshop and cafe, and its own people. */
export function town(file = FILE()) {
    const store = openStore(file), clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [who, name] of [[ALEX, 'Alex'], [BLAIR, 'Blair']] as const) store.accounts.create({ id: who, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(store, { next: id }, clock), ctx = (who = ALEX) => testContext(who, clock), sent: StoredEvent[] = [], publish = () => (e: StoredEvent) => { sent.push(e); };
    const all = [...new Set(CATALOG.modules.map(m => m.id))].map(m => ({ id: m, version: CATALOG.versions(m).at(-1)! }));
    const story = (title: string, at = '2026-03-02T09:00', who = ALEX) => {
        const s = createStory(ctx(who), p, { title, createKey: null, template: 'blank' }).id, view = () => viewStory(ctx(who), p, s)!, cmd = () => ({ commandId: id(), expectedHead: view().head }), have = new Set(view().modules.installed.map(m => m.id));
        const ok = (r: { kind: string }) => { assert.equal(r.kind, 'committed', JSON.stringify(r)); return r; };
        ok(changeModules(ctx(who), p, s, { ...cmd(), action: 'update', modules: all.filter(m => have.has(m.id)) }, publish));
        for (let i = 0, rest = all.filter(m => !have.has(m.id)); i < rest.length; i += 60) ok(changeModules(ctx(who), p, s, { ...cmd(), action: 'install', modules: rest.slice(i, i + 60) }, publish));
        const ask = (...ops: Operation[]) => runCommand(ctx(who), p, s, { ...cmd(), ops }, publish), run = (...ops: Operation[]) => ok(ask(...ops));
        run(op('actor.create', { name: `${title} Lead` }), op('place.create', { name: 'Harborside', sort: 'district' }), op('place.create', { name: 'Tidewater Workshop', parent: 'Harborside', sort: 'workshop' }), op('place.create', { name: 'Gull Cafe', parent: 'Harborside', sort: 'cafe' }),
            op('place.create', { name: `${title}'s flat`, sort: 'apartment' }), op('scene.player', { actor: `${title} Lead` }), op('clock.begin', { at }));
        const branch = () => p.history.currentBranch(s).id, state = () => stateAt(p, branch());
        return {
            id: s, title, view, cmd, run, ask, branch, now: () => nowOf(state().world), city: () => readCity(ctx(who), p, s)!, world: () => storyWorld(ctx(who), p, s)!.world!, own: () => storyWorld(ctx(who), p, s)!.world!.own!,
            join: (worldId: string, mode: WorldMode = 'shared', more: object = {}) => { const r = setWorld(ctx(who), p, s, { worldId, mode, writer: title, from: 'now', ...more }); assert.equal(r.kind, 'ok', JSON.stringify(r)); },
            shut: () => readCity(ctx(who), p, s)!.closed.map(x => x.place), undo: (seq: number) => ok(undoEvent(ctx(who), p, s, { ...cmd(), seq }, publish)), head: () => p.history.branch(branch())!.head,
            fork: (atSeq: number) => { const r = forkStory(ctx(who), p, s, { ...cmd(), atSeq, makeCurrent: true }, publish); assert.equal(r.kind, 'forked', JSON.stringify(r)); },
            past: (minutes: number) => run(op('clock.advance', { minutes })), raw: () => JSON.stringify(p.history.events(branch())),
        };
    };
    return { file, store, clock, p, ctx, publish, story, sent, sync: () => syncWorlds(p, publish, quiet), world: (name = 'Tidewater') => createWorld(ctx(), p, name).id };
}
