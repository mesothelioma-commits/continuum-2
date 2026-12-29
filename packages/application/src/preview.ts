// A change planned and kept, not made (P05.2, P10.3-1): what it would do, in words, under a token that applies it once.
import { validate, InvalidEvent, type Context, type EventBody } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import type { ChangeWords } from '@cn2/contracts';
import { bind, planAtHead, refusedBy, staleOf, type WireProblem } from './change.ts';
import type { Ports } from './ports.ts';
import { wordsFor } from './wording.ts';

export const PREVIEW_MINUTES = 10;
export type PreviewResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string; problems?: WireProblem[] } | { kind: 'busy' } | { kind: 'stale'; head: number; branchId: string }
    | { kind: 'preview'; token: string; head: number; branchId: string; events: Array<{ type: string; data: unknown }>; affected: string[]; words: ChangeWords; expiresAt: string };

/**
 * Plan without committing: the same pipeline as runCommand, on a disposable copy. The plan is kept under a single-use
 * token for this account and head; applying it commits exactly this plan or asks for a new preview. A refused or
 * stale preview stores nothing.
 */
export function previewCommand(ctx: Context, p: Ports, storyId: string, c: { expectedHead: string; ops: unknown }): PreviewResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    if (p.turns.running(storyId)) return { kind: 'busy' };
    const { current: b, fresh } = bind(p, storyId, c.expectedHead);
    if (!fresh) return staleOf(b);
    const r = planAtHead(p, b.id, c.ops, role);
    if (!r.ok) { const x = refusedBy(r.errors); return { kind: 'refused', reason: x.refused, problems: x.problems }; }
    const body: EventBody = { type: 'module', ops: [...r.ops], events: [...r.events] };
    try { validate(CATALOG, p.history.events(b.id), body); }
    catch (e) { if (e instanceof InvalidEvent) return { kind: 'refused', reason: e.message }; throw e; }
    const token = p.ids.next();
    const expiresAt = new Date(ctx.now.getTime() + PREVIEW_MINUTES * 60_000).toISOString();
    p.history.savePreview({ token, storyId, branchId: b.id, principal: ctx.accountId, head: b.head, body, createdAt: ctx.now.toISOString(), expiresAt, consumedAt: null });
    return { kind: 'preview', token, head: b.head, branchId: b.id, events: r.events.map(e => ({ type: e.type, data: e.data })), affected: [...r.affected], words: wordsFor(p, b.id, role, r), expiresAt };
}
