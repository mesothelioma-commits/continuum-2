// Media 1.1.0 (P10.2-3): one post at a set time of the story, and time passing in order. Its own file: 1.0.0 is
// released and stays as it is.
//
// A post is set for a time by media.post. What it would go up as (where, how it is sold, the price) is settled and
// checked then, by trying it; at its time it goes up as it was set, dated then, or it fails and says why. As time
// passes the module now works through it in order, stopping at each such time, so what a post brings comes after it;
// and what a platform without a hold sells is paid out in the same pass (in 1.0.0 it waited for the next sale).
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Role } from '@cn2/core';
import { op } from '../shared.ts';
import { STAMP, diffMinutes, stamp } from '../when.ts';
import { State } from './state.ts';
import { Refused, type Work, fail, lookup, run } from './core.ts';
import { ACCESS } from './state.ts';
import { PRODUCTION, settleOutlets } from './production.ts';
import { projectOf } from './sales.ts';
import { simulateAudience } from './audience.ts';
import { socialPass } from './marketing.ts';
import { livePass } from './live.ts';
import { tubePass } from './tube.ts';
import { POSTPLAN, runBank } from './postplan.ts';
import { runDeals } from './deals.ts';
import { referralPass } from './referrals.ts';
import type { State as State100 } from './state.ts';

const Time = z.string().regex(STAMP);
/** `failed`: its time came and it could not go up. */
export const Dated = z.strictObject({ outlet: z.string(), at: Time, access: z.enum(ACCESS), priceCents: z.number().int(), title: z.string(), set: Time, failed: z.strictObject({ at: Time, why: z.string() }).optional() });
export type Dated = z.infer<typeof Dated>;
export const State110 = State.extend({ dated: z.record(z.string(), Dated) });
export type State110 = z.infer<typeof State110>;
type Ctx = PlanCtx<State110>;
type Draft = Work & { s: State110 };
/** The parts written for 1.0.0 work on the same state and leave `dated` alone. */
const go = (c: Ctx, body: (w: Draft) => void) => run(c as unknown as PlanCtx<State100>, w => body(w as Draft));

/** Someone in it said no to its agreement: then nobody sets it to go up, and it does not go up by itself. */
function agreed(w: Work, project: string) {
    const p = w.s.projects[project]!;
    const st = p.deal && w.read.has('consent') ? w.read.select<string | null>('consent', 'status', p.deal) : null;
    if (st === 'declined' || st === 'withdrawn') fail(`The agreement for "${p.title}" is ${st}: someone said no to posting it`);
}
type Post = { project: string; outlet?: string | undefined; at?: string | undefined; access?: (typeof ACCESS)[number] | undefined; priceCents?: number | undefined; title?: string | undefined; cancel?: boolean | undefined };
function setPost(w: Draft, d: Post) {
    const p = projectOf(w, d.project);
    if (d.cancel) { if (!w.s.dated[p.id]) fail(`"${p.title}" is not set to go up`); delete w.s.dated[p.id]; return; }
    const at = stamp(d.at ?? '') ?? fail('at must be a time like 2026-10-05T22:00', 'payload.at', 'invalid');
    if (diffMinutes(w.now, at) <= 0) fail('Set a time that is still to come', 'payload.at');
    if (Object.values(w.s.postBanks).some(b => b.includes(p.id))) fail(`"${p.title}" is banked for the posting schedule: take it out first`);
    if (!d.outlet) fail('Say where it goes up (outlet)', 'payload.outlet');
    agreed(w, p.id);
    // Tried on a copy: what would refuse it now is said now, and the price is the one it would have.
    const kept = structuredClone(w.s), before = w.proposals.length;
    PRODUCTION['project.release'](w, { project: p.id, outlet: d.outlet, access: d.access, priceCents: d.priceCents, title: d.title });
    const r = w.s.projects[p.id]!.release!;
    w.s = kept; w.dropProposals(before);
    w.s.dated[p.id] = { outlet: r.outlet, at, access: r.access, priceCents: r.priceCents, title: r.title, set: w.now };
}
/** Posts whose time is now. */
function postDue(w: Draft) {
    for (const [id, d] of Object.entries(w.s.dated)) {
        if (d.failed || diffMinutes(d.at, w.now) < 0) continue;
        if (w.s.projects[id]?.release) { delete w.s.dated[id]; continue; }
        const kept = structuredClone(w.s), before = w.proposals.length;
        try {
            agreed(w, id);
            PRODUCTION['project.release'](w, { project: id, outlet: d.outlet, access: d.access, priceCents: d.priceCents, title: d.title });
            delete w.s.dated[id];
        } catch (e) {
            if (!(e instanceof Refused)) throw e;
            w.s = kept; w.dropProposals(before);
            w.s.dated[id] = { ...d, failed: { at: w.now, why: e.message } };
        }
    }
}
function pass(w: Draft, from: string, to: string) {
    const real = w.now;
    const stops = [...new Set(Object.values(w.s.dated).filter(d => !d.failed && diffMinutes(d.at, to) > 0).map(d => (diffMinutes(from, d.at) > 0 ? d.at : from)))].filter(t => t !== from).sort();
    let at = from;
    for (const end of [...stops, to]) {
        w.now = end;
        settleOutlets(w, at, end); postDue(w); runBank(w, at, end); simulateAudience(w, at, end); socialPass(w, at, end); referralPass(w, end); runDeals(w, at, end); tubePass(w); livePass(w, at, end);
        // What was sold just now and is not held.
        settleOutlets(w, at, end);
        at = end;
    }
    w.now = real;
}

const ANY: readonly Role[] = ['owner', 'player', 'system', 'model'];
export const media110 = (media: ModuleDef<State100>): ModuleDef<State110> => {
    const old = media as unknown as ModuleDef<State110>;
    return {
        ...old, version: '1.1.0', state: State110, initial: { ...media.initial, dated: {} } as State110,
        commands: {
            ...old.commands,
            'media.post': {
                summary: 'A finished project set to go up at a time still to come (at): outlet, access (ppv, subscribers, free), priceCents, title; or no longer (cancel). It goes up by itself then. To post it now: media.release.',
                schema: 1, permissions: [...ANY],
                payload: z.strictObject({ project: z.string().min(1).max(200), outlet: z.string().min(1).max(200).optional(), at: z.string().max(40).optional(), access: z.enum(ACCESS).optional(), priceCents: z.number().int().min(0).max(1e8).optional(), title: z.string().max(120).optional(), cancel: z.boolean().optional() }),
                plan: (c: Ctx, d: Post) => go(c, w => setPost(w, d)),
            },
            // Posted by hand, it is no longer waiting for its time.
            'media.release': { ...old.commands['media.release']!, plan: (c: Ctx, d: Record<string, unknown>) => go(c, w => { PRODUCTION['project.release'](w, d); for (const id of Object.keys(w.s.dated)) if (w.s.projects[id]?.release) delete w.s.dated[id]; }) },
            'media.bank': { ...old.commands['media.bank']!, plan: (c: Ctx, d: Record<string, unknown>) => go(c, w => { const id = lookup(w.s.projects, d['project']); if (id && !d['remove'] && w.s.dated[id]) fail(`"${w.s.projects[id]!.title}" is set to go up at a time of its own`); POSTPLAN['post.bank'](w, d); }) },
            'media.pass': { ...old.commands['media.pass']!, plan: (c: Ctx, d: { from: string; to: string }) => go(c, w => pass(w, d.from, d.to)) },
        },
        selectors: { ...old.selectors, dated: s => s.dated, busy: s => Object.values(s.dated).some(d => !d.failed) || !!media.selectors['busy']!(s as unknown as State100) },
        invariants: (s, r) => [...media.invariants!(s as unknown as State100, r), ...Object.entries(s.dated).filter(([id, d]) => !s.projects[id] || !s.outlets[d.outlet]).map(([id]) => `the post set for ${id} has no project or no platform`)],
        migration: {
            summary: 'Up from 1.0.0: the same, with nothing set to go up. Down: what was set to go up is forgotten.',
            up: (prev: unknown) => ({ ...structuredClone(prev) as object, dated: {} }), down: (cur: unknown) => { const { dated: _d, ...rest } = structuredClone(cur) as State110; return rest; },
        },
        examples: [
            ...media.examples,
            { name: 'up at ten tonight', role: 'model', setup: [op('media.outlet', { name: 'Fansite', registered: true, priceCents: 1200 }), op('media.project', { title: 'Beach day', stage: 'ready' })], ops: [op('media.post', { project: 'Beach day', outlet: 'Fansite', at: '2099-10-05T22:00' })], expect: 'ok' },
            { name: 'a time that has passed', setup: [op('media.outlet', { name: 'Fansite', priceCents: 1200 }), op('media.project', { title: 'Beach day' })], ops: [op('media.post', { project: 'Beach day', outlet: 'Fansite', at: '1999-10-05T22:00' })], expect: 'refused' },
            { name: 'not set to go up', setup: [op('media.project', { title: 'Beach day' })], ops: [op('media.post', { project: 'Beach day', cancel: true })], expect: 'refused' },
        ],
    };
};
