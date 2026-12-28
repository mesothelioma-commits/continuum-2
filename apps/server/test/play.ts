// A story played through the real pipeline for tests: a real SQLite file, a scripted Director, the real worker. Made-up
// people. Every module at its newest version; each operation at the schema that version takes.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CATALOG, changeModules, createStory, directorHandlers, editLine, handlers, openReviews, readAi, runAttempt, runCommand, saveAi, sendTurn, stateAt, viewStory, workOnce, AI_DEFAULTS, type AiSettings, type StoredEvent } from '@cn2/application';
import { director, scripted, type Answers, type Double } from '@cn2/intelligence';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';

export const ALEX = '00000000-0000-4000-8000-0000000000a1', BLAIR = '00000000-0000-4000-8000-0000000000b2';
export type Operation = { kind: string; schema: number; payload: unknown };
export const id = () => crypto.randomUUID();
/** Every module at its newest version; each operation at the schema that version takes. */
export const SCHEMA = new Map(CATALOG.modules.flatMap(m => Object.entries(m.commands).map(([k, c]) => [k, c.schema] as const)));
export const op = (kind: string, payload: unknown): Operation => ({ kind, schema: SCHEMA.get(kind) ?? 1, payload });
export const mk = (name: string, who: string) => op('item.create', { name, holder: { kind: 'carried', ref: who }, owner: who });
export const nowOf = (world: Record<string, unknown>) => CATALOG.get('clock', CATALOG.versions('clock').at(-1)!)!.selectors['at']!(world['clock']) as string;
export const FILE = () => join(mkdtempSync(join(tmpdir(), 'cn2-dir-')), 'c.sqlite');
export type Op = { kind: string; payload: object; quote: string; status?: string };
export const read = (...ops: Op[]) => ({ text: JSON.stringify({ ops, nothing: !ops.length }) });
export const NOTHING = read();
export const wait = (minutes: number, quote: string): Op => ({ kind: 'clock.advance', payload: { minutes }, quote });

/** A story with Sam (the player's) and Robin in a kitchen at 15:01, a blue mug in Robin's hands. */
export function setup(script: Record<string, Answers>, opts: { settings?: Partial<AiSettings>; file?: string } = {}) {
    const file = opts.file ?? FILE(), store = openStore(file), clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [who, name] of [[ALEX, 'Alex'], [BLAIR, 'Blair']] as const) if (!store.accounts.byId(who)) store.accounts.create({ id: who, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(store, { next: id }, clock), ctx = (who = ALEX) => testContext(who, clock), sent: StoredEvent[] = [];
    const publish = () => (e: StoredEvent) => { sent.push(e); };
    const models: Double = scripted(script), writer = director({ models, catalog: CATALOG });
    const story = createStory(ctx(), p, { title: 'Kitchen', createKey: null, template: 'blank' }).id;
    const settings: AiSettings = { ...AI_DEFAULTS, background: false, ...opts.settings };
    saveAi(ctx(), p, story, settings);
    const view = () => viewStory(ctx(), p, story)!, cmd = () => ({ commandId: id(), expectedHead: view().head });
    const run = (...ops: Operation[]) => { const r = runCommand(ctx(), p, story, { ...cmd(), ops }, publish); assert.equal(r.kind, 'committed', JSON.stringify(r)); };
    const have = new Set(view().modules.installed.map(m => m.id)), all = [...new Set(CATALOG.modules.map(m => m.id))].map(m => ({ id: m, version: CATALOG.versions(m).at(-1)! }));
    const up = changeModules(ctx(), p, story, { ...cmd(), action: 'update', modules: all.filter(m => have.has(m.id)) }, publish);
    assert.equal(up.kind, 'committed', JSON.stringify(up));
    for (let i = 0, rest = all.filter(m => !have.has(m.id)); i < rest.length; i += 60) { const c = changeModules(ctx(), p, story, { ...cmd(), action: 'install', modules: rest.slice(i, i + 60) }, publish); assert.equal(c.kind, 'committed', JSON.stringify(c)); }
    run(op('actor.create', { name: 'Sam Reed' }), op('actor.create', { name: 'Robin Vale' }), op('place.create', { name: 'Kitchen' }), op('place.create', { name: 'Gallery' }),
        op('place.move', { actor: 'Sam Reed', to: 'Kitchen' }), op('place.move', { actor: 'Robin Vale', to: 'Kitchen' }), op('scene.player', { actor: 'Sam Reed' }), op('clock.begin', { at: '2026-03-02T15:01' }),
        mk('blue mug', 'Robin Vale'));
    const e = {
        file, store, p, clock, ctx, publish, models, writer, story, sent, view, cmd, run, settings,
        state: () => stateAt(p, view().branch.id),
        now: () => nowOf(stateAt(p, view().branch.id).world),
        holder: () => { const s = stateAt(p, view().branch.id).world, i = Object.values((s['item'] as { items: Record<string, { name: string; holder: { id: string } | null }> }).items)[0]!; return (s['actor'] as { actors: Record<string, { name: string }> }).actors[i.holder?.id ?? '']?.name ?? null; },
        async turn(text: string, signal = new AbortController().signal, who = ALEX) {
            const c = { commandId: id(), expectedHead: view().head, text }, r = sendTurn(ctx(who), p, story, c);
            assert.equal(r.kind, 'accepted', JSON.stringify(r));
            if (r.kind !== 'accepted') throw new Error();
            const outcome = await runAttempt(p, writer, story, r.attemptId, text, publish(), signal);
            return { outcome, attemptId: r.attemptId, commandId: c.commandId, reply: view().messages.at(-1)! };
        },
        /** The worker until it has nothing left to do now; `later` also waits out delays. */
        async work(later = true) {
            const hs = { ...handlers, ...directorHandlers(writer, publish) }, done: string[] = [];
            for (let i = 0, idle = 0; i < 2000 && idle < (later ? 8 : 1); i++) {
                const r = await workOnce(p, 'w', { leaseMs: 60_000, handlers: hs });
                if (r === 'idle') { idle++; if (later) clock.advance(60_000); } else { idle = r === 'deferred' ? idle : 0; done.push(r); if (r === 'deferred') clock.advance(10_000); }
            }
            return done;
        },
        edit: (occ: string, text: string) => { const r = editLine(ctx(), p, story, occ, { ...cmd(), text }, publish); assert.equal(r.kind, 'committed', JSON.stringify(r)); },
        reviews: () => openReviews(ctx(), p, story)!,
        unread: () => readAi(ctx(), p, story)!.unread,
    };
    return e;
}
