// Sales (Continuum Next 0.99.160 src/state/production.js sale.record and the lookups it shares): a sale is held for
// the platform's hold time, less its fee, then paid out. Its own file so the audience can sell without a cycle.
import type { Outlet, Project } from './state.ts';
import { type Work, fail, lookup, num, str } from './core.ts';
import { addMinutes } from '../when.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export function outletOf(w: Work, ref: unknown): Outlet {
    const id = lookup(w.s.outlets, ref) ?? Object.values(w.s.outlets).find(o => o.seed !== undefined && o.seed === String(ref ?? '').trim())?.id ?? null;
    if (!id) return fail(`Unknown outlet "${ref}"`, 'payload.outlet', 'not_found');
    return w.s.outlets[id]!;
}
export function projectOf(w: Work, ref: unknown): Project {
    const id = lookup(w.s.projects, ref) ?? sameProject(w, ref);
    if (!id) return fail(`Unknown project "${ref}"`, 'payload.project', 'not_found');
    return w.s.projects[id]!;
}
// The tracker names one video several ways ("X", "X — take 1", "x-take-1"): the same unreleased project.
const plain = (v: unknown, ref = false) => {
    let t = String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\b(take|part|version)\s*\d+$/, '').trim();
    if (ref) t = t.replace(/\s+\d+$/, '').trim();
    return t;
};
export function sameProject(w: Work, ref: unknown, { title = false } = {}): string | null {
    const want = plain(ref, !title);
    if (!want) return null;
    const open = Object.values(w.s.projects).filter(p => p.stage !== 'released' && p.stage !== 'archived');
    const hits = open.filter(p => plain(p.title) === want);
    return hits.length ? hits.sort((a, b) => a.at.localeCompare(b.at))[0]!.id : null;
}
/** Keep at most 500 receipts, dropping only ones already paid, oldest first. */
export function trimReceipts(o: Outlet, max = 500) {
    let over = o.receipts.length - max;
    if (over <= 0) return;
    o.receipts = o.receipts.filter(r => !(r.paid && over-- > 0));
}
/** A sale. internal: the simulation's own (v1 recorded those as the campaign, so the story's limits do not apply). */
export function saleRecord(w: Work, op: In, internal = false) {
    const p = op.project ? projectOf(w, op.project) : null;
    const o = p?.release ? w.s.outlets[p.release.outlet] : outletOf(w, op.outlet);
    if (!o) return fail('sale.record needs a released project or an outlet');
    if (!internal && w.model && o.audience) fail(`Sales on ${o.name} come from the audience simulation`);
    if (p && !p.release) fail(`"${p.title}" is not released yet`);
    const count = Math.round(num(op.count ?? 1, 'count', 1, 1e6));
    const price = op.priceCents != null ? Math.round(num(op.priceCents, 'priceCents', 0, 1e8)) : (p?.release?.priceCents ?? o.priceCents);
    const gross = count * price;
    if (gross <= 0) fail('Sale amount is zero');
    const net = Math.round(gross * (100 - o.feePct) / 100);
    o.receipts.push({ project: p?.id ?? null, count, gross, net, at: w.now, maturesAt: addMinutes(w.now, o.holdHours * 60), paid: false, memo: str(op.memo, 'memo', 120) ?? '' });
    trimReceipts(o);
    o.grossCents += gross;
    if (p) { p.sales += count; p.grossCents += gross; }
}
