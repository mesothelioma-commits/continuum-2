// Putting a wrong fact right from its own page (P10.3-1, UX02-49, INT-10): what can be chosen, and the change itself
// as a preview in words. Nothing is written until that preview is applied (applyPreview), once, on the story it was
// made for. It is a change by hand after everything else: the line that said otherwise and all that happened stay, and
// it can be undone. The story's owner only, for it says what is true rather than what someone does.
import type { Context, Operation } from '@cn2/core';
import type { Correction, CorrectionChoices } from '@cn2/contracts';
import { bind, headOf } from './change.ts';
import { fixFor, opIn } from './fixes.ts';
import type { Ports } from './ports.ts';
import { previewCommand, type PreviewResult } from './preview.ts';
import { know, type Know } from './things.ts';

const OWNERS = 'Only the story\'s owner corrects what is set.', NOTHING = 'That is what the story says already.';
/** Where a thing can be said to be, and whose: only what the character knows of. Null when they cannot know of the thing. */
export function readChoices(ctx: Context, p: Ports, storyId: string, id: string): CorrectionChoices | null {
    if (p.stories.role(storyId, ctx.accountId) !== 'owner') return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, 'owner');
    return k.thing(id) && { head: headOf(b), where: k.spots(id), owners: ownersOf(k, id), can: !!opIn(k.state, 'item.update', {}), remove: !!opIn(k.state, 'item.remove', {}) };
}
const ownersOf = (k: Know, id: string) => k.spots(id).filter(s => s.how === 'carried').map(({ id: i, name }) => ({ id: i, name }));

/** The operations that make the story say this, or why not. */
function build(k: Know, c: Correction['of']): Operation[] | { refused: string } | null {
    if (c.kind === 'thing') {
        const t = k.thing(c.id), x = c.set; if (!t) return null;
        if (x.gone) { const op = opIn(k.state, 'item.remove', { item: c.id }); return op ? [op] : { refused: 'This story\'s modules cannot do that.' }; }
        const out: Array<Operation | null> = [];
        const w = x.where, at = t.where[0];
        if (w && (t.away || w.how !== at?.how || w.id !== at.id)) {
            if (!k.spots(c.id).some(s => s.how === w.how && s.id === w.id)) return { refused: 'It cannot be there.' };
            out.push(opIn(k.state, 'item.move', { item: c.id, to: { kind: w.how, ref: w.id } }));
        }
        const set: Record<string, unknown> = {};
        if (x.owner !== undefined && x.owner !== (t.owner?.id ?? null)) { if (x.owner !== null && !ownersOf(k, c.id).some(o => o.id === x.owner)) return { refused: 'It cannot be theirs.' }; set['owner'] = x.owner ?? ''; }
        if (x.name !== undefined && x.name !== t.name) set['name'] = x.name;
        // Out of sight these are not known, so the page does not offer them.
        if (!t.away) { if (x.detail !== undefined && x.detail !== t.detail) set['detail'] = x.detail; if (x.condition !== undefined && x.condition !== t.condition) set['condition'] = x.condition; if (x.count !== undefined && x.count !== t.count) set['qty'] = x.count; }
        if (Object.keys(set).length) out.push(opIn(k.state, 'item.update', { item: c.id, ...set }));
        return out.includes(null) ? { refused: 'This story\'s modules cannot do that.' } : out.length ? out as Operation[] : { refused: NOTHING };
    }
    const who = k.person(c.id), f = who?.facts.find(x => x.id === c.fact && x.name === c.name); if (!who || !f) return null;
    const fix = k.you && fixFor(k.state, c.id, f, k.you.id);
    if (!fix || (fix.by === 'removal' && c.text)) return { refused: 'That cannot be put right here. Correct the line it came with.' };
    if (c.text === f.text) return { refused: NOTHING };
    if (f.id.startsWith('about:') && f.name === 'Age' && c.text && !/^\d{1,3}$/.test(c.text)) return { refused: 'An age is a number.' };
    const op = fix.op(c.text);
    return op ? [op] : { refused: 'This story\'s modules cannot do that.' };
}

/** The correction in words, under a token that applies exactly this once. The refusal never says why the engine would not: its reason can name what the character does not know of. */
export function previewCorrection(ctx: Context, p: Ports, storyId: string, c: Correction): PreviewResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role !== 'owner') return { kind: 'refused', reason: OWNERS };
    if (p.turns.running(storyId)) return { kind: 'busy' };
    const { current: b, fresh } = bind(p, storyId, c.expectedHead);
    if (!fresh) return { kind: 'stale', head: b.head, branchId: b.id };
    const ops = build(know(p, b.id, role), c.of);
    if (!ops) return { kind: 'not-found' };
    if ('refused' in ops) return { kind: 'refused', reason: ops.refused };
    const r = previewCommand(ctx, p, storyId, { expectedHead: c.expectedHead, ops });
    if (r.kind === 'refused') return { kind: 'refused', reason: 'That does not fit the story as it is now.' };
    return r.kind === 'preview' && !r.events.length ? { kind: 'refused', reason: NOTHING } : r;
}
