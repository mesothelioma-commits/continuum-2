// What a story's AI is told to do (P08.3, P10.2-6), in layers: the standard, the preset the owner chose for the story at
// one version, and what the story says itself. A preset's values are kept with the story as they were when it was chosen:
// changing or deleting the preset changes no story, and a story's file carries them.
import type { Context } from '@cn2/core';
import { PresetValues, type PresetBody } from '@cn2/contracts';
import { AI_DEFAULTS, type AiSettings, type StorySettings } from './director.ts';
import type { Ports } from './ports.ts';

export const AI_KEYS = Object.keys(AI_DEFAULTS) as Array<keyof AiSettings>;
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Only what may be there: a story's file can bring anything. */
export function clean(x: unknown): Partial<AiSettings> {
    const out: Record<string, unknown> = {};
    for (const k of AI_KEYS) { const r = PresetValues.shape[k].safeParse((x as Record<string, unknown> | null | undefined)?.[k]); if (r.success && r.data !== undefined) out[k] = r.data; }
    return out as Partial<AiSettings>;
}
/** What needs a model stays off in a practice story, whatever it says itself. */
const NOTHING = { track: false, review: false, edit: false, background: false } as const;
export type Settled = Readonly<{ settings: AiSettings; inherited: AiSettings; own: Partial<AiSettings>; preset: NonNullable<StorySettings['preset']> | null }>;
export function settingsOf(p: Ports, storyId: string): Settled {
    const kept = p.direction.settings(storyId), given = kept?.preset;
    const preset = given && typeof given.id === 'string' && typeof given.title === 'string' && Number.isInteger(given.version) ? { id: given.id, version: given.version, title: given.title.slice(0, 120), values: clean(given.values) } : null;
    const inherited = { ...AI_DEFAULTS, ...preset?.values }, own = clean(kept);
    return { settings: { ...inherited, ...own, ...(kept?.practice ? NOTHING : {}) }, inherited, own, preset };
}
/** Kept is only what differs from what would hold anyway. */
function keep(p: Ports, storyId: string, wanted: AiSettings, preset: Settled['preset']): void {
    const inherited = { ...AI_DEFAULTS, ...preset?.values }, own = Object.fromEntries(AI_KEYS.filter(k => !same(wanted[k], inherited[k])).map(k => [k, wanted[k]])) as Partial<AiSettings>;
    p.direction.saveSettings(storyId, { ...own, ...(preset ? { preset } : {}), ...(p.direction.settings(storyId)?.practice ? { practice: true } : {}) });
}

export type AiResult = { kind: 'not-found' | 'forbidden' } | { kind: 'refused'; reason: string } | { kind: 'ok'; settings: AiSettings };
/** All of them, as they are to be. One that is what would hold anyway follows the preset or the standard again. */
export function saveAi(ctx: Context, p: Ports, storyId: string, s: AiSettings): AiResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (role !== 'owner') return { kind: role ? 'forbidden' : 'not-found' };
    keep(p, storyId, s, settingsOf(p, storyId).preset);
    return { kind: 'ok', settings: settingsOf(p, storyId).settings };
}
/** A preset at one version under the story's own settings, or none. What the story says itself stays. */
export function usePreset(ctx: Context, p: Ports, storyId: string, want: { id: string; version: number } | null): AiResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (role !== 'owner') return { kind: role ? 'forbidden' : 'not-found' };
    const { own } = settingsOf(p, storyId), preset = want && presetAt(p, ctx.accountId, want.id, want.version);
    if (want && !preset) return { kind: 'refused', reason: 'That preset is not in your library.' };
    keep(p, storyId, { ...AI_DEFAULTS, ...preset?.values, ...own }, preset);
    return { kind: 'ok', settings: settingsOf(p, storyId).settings };
}
function presetAt(p: Ports, accountId: string, id: string, version: number): Settled['preset'] {
    const x = p.library.get(id), body = x?.accountId === accountId && x.kind === 'preset' ? p.library.body(id, version) as PresetBody | null : null;
    return body && { id, version, title: body.title, values: body.values as Partial<AiSettings> };
}
/** The preset this account wants new stories to start with. */
export function startWithStandard(p: Ports, accountId: string, storyId: string): void {
    const x = p.library.list(accountId).find(i => i.standard), preset = x && presetAt(p, accountId, x.id, x.version);
    if (preset) p.direction.saveSettings(storyId, { preset });
}
