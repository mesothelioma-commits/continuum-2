// Naming a business to fans (Continuum Next 0.99.160 src/state/business.js business.tag and simulateBusinesses):
// naming one in a reply to a fan, or on a release, tells people who to look up; the business itself never sees the site.
// Some of the people told actually go: weeks later they get work done and mention where they saw it. Those are
// referrals, which the business module counts (business.referred: perks unlock, the client gets a text). Seeded by
// the business's and the item's ids, so a story replays exactly.
import { type Work, fail, localId, lookup } from './core.ts';
import { addMinutes, diffMinutes, hash } from '../when.ts';

const rnd = (k: string) => parseInt(hash(String(k)), 36) / 2 ** 53;
const between = (lo: number, hi: number, k: string) => lo + (hi - lo) * rnd(k);
const DEFAULTS = { askConvert: 0.25, viewerRate: 0.0015, delayDays: [7, 42] as const };
type Biz = { id: string; name: string; askConvert?: number; viewerRate?: number };
type Refs = Work['s']['bizRefs'][string];

function bizOf(w: Work, ref: unknown): Biz {
    if (!w.read.has('business')) fail('Businesses need the business module');
    const f = w.read.select<{ id: string } | { refuse: { message: string; code: string } }>('business', 'find', String(ref ?? ''));
    if ('refuse' in f) fail(`Unknown business "${ref}"`, 'payload.business', 'not_found');
    return w.read.select<Biz>('business', 'get', (f as { id: string }).id);
}
const refsOf = (w: Work, b: Biz): Refs => (w.s.bizRefs[b.id] ??= { seed: localId({}, b.name), told: 0, tags: [], leads: [] }); // v1's id for it: the seed its rolls are keyed by
function addLead(r: Refs, user: string | null, at: string, k: string) {
    const goAt = addMinutes(at, Math.round(between(DEFAULTS.delayDays[0], DEFAULTS.delayDays[1], k + 'when') * 24 * 60));
    r.leads.push({ user, goAt, done: false });
    if (r.leads.length > 500) r.leads.splice(0, r.leads.findIndex(l => !l.done) > 0 ? 1 : 0);
}
type Item = { id: string; user?: string; project?: string | null; tags?: string[] };
function tagTarget(w: Work, op: { project?: unknown; item?: unknown }) {
    if (op.project) {
        const pid = lookup(w.s.projects, op.project) ?? Object.values(w.s.projects).find(x => x.seed === String(op.project))?.id ?? fail(`Unknown project "${op.project}"`, 'payload.project', 'not_found');
        const p = w.s.projects[pid]!;
        if (!p.release) fail(`"${p.title}" is not released`);
        return { outlet: w.s.outlets[p.release!.outlet], project: p, item: null as Item | null };
    }
    const ref = String(op.item ?? '').trim();
    if (!ref) fail('Say what is tagged: item (a comment or message id) or project (a release)');
    for (const o of Object.values(w.s.outlets)) {
        const x = [...(o.comments ?? []), ...(o.inbox ?? [])].find(y => y['id'] === ref) as Item | undefined;
        if (x) return { outlet: o, project: x.project ? w.s.projects[x.project] ?? null : null, item: x };
    }
    return fail(`Nothing matching "${ref}"`, 'payload.item', 'not_found');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const REFERRALS = {
    'business.tag': (w: Work, op: In) => {
        const b = bizOf(w, op.business);
        const { outlet, project, item } = tagTarget(w, op);
        if (!outlet) fail('That is not on a platform');
        const r = refsOf(w, b);
        if (item) {
            if (r.tags.some(t => t.item === item.id)) fail(`${b.name} is already named there`);
            (item.tags ??= []).push(b.id);
        } else {
            if (r.tags.some(t => t.project === project!.id && !t.item)) fail(`${b.name} is already named on "${project!.title}"`);
            (project!.release!.tags ??= []).push(b.id);
        }
        const k = `${r.seed}|${item?.id ?? project!.seed ?? project!.id}`;
        r.tags.push({ at: w.now, outlet: outlet!.id, item: item?.id ?? null, project: item ? null : project!.id, views0: item ? 0 : (project!.views ?? 0), seen: 0 });
        if (r.tags.length > 300) r.tags.shift();
        // A fan who asked: told once, and decides now (seeded) whether they will really go.
        if (item?.user && !r.leads.some(l => l.user === item.user)) {
            r.told += 1;
            if (rnd(k + 'go') < (b.askConvert ?? DEFAULTS.askConvert)) addLead(r, item.user, w.now, k);
        }
    },
};
/** As story time passes: viewers of tagged releases look the business up; people who decided to go, go. */
export function referralPass(w: Work, to: string) {
    if (!w.read.has('business')) return;
    for (const [id, r] of Object.entries(w.s.bizRefs)) {
        const b = w.read.select<Biz | null>('business', 'get', id);
        if (!b) continue;
        for (const t of r.tags) {
            if (!t.project) continue;
            const p = w.s.projects[t.project];
            const views = Math.max(0, (p?.views ?? 0) - t.views0);
            const goers = Math.floor(views * (b.viewerRate ?? DEFAULTS.viewerRate));
            for (let n = t.seen; n < goers; n++) { r.told += 1; addLead(r, null, to, `${r.seed}|${p?.seed ?? t.project}|v${n}`); }
            t.seen = Math.max(t.seen, goers);
        }
        let came = 0;
        for (const l of r.leads) if (!l.done && diffMinutes(l.goAt, to) >= 0) { l.done = true; came += 1; }
        if (came) w.propose('business.referred', { business: id, count: came, at: to });
    }
}
export const referralsBusy = (s: Work['s']) => Object.values(s.bizRefs).some(r => r.leads.some(l => !l.done) || r.tags.some(t => t.project));
