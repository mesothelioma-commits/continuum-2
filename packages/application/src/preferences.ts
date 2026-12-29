// What an account chose for itself in the app (P10.4-1, gap U13). It follows the account to any device and is nobody
// else's to read. Only what was chosen is kept: anything missing is the standard, also for a page that knows more.
import type { Context } from '@cn2/core';
import type { PreferencesPatch, PreferencesView } from '@cn2/contracts';
import type { Ports } from './ports.ts';

export const readPreferences = (ctx: Context, p: Ports): PreferencesView => p.preferences.get(ctx.accountId) ?? { rev: 0, chosen: {} };
/** Each named choice replaces the one before, null takes it back to the standard; the others stay, so two devices changing different things do not undo each other. */
export function savePreferences(ctx: Context, p: Ports, patch: PreferencesPatch): PreferencesView {
    // The days are counted from this choice at the earliest: nothing already in the trash goes at once.
    const now = ctx.now.toISOString(), days = patch.trashDays, same = days !== undefined && p.preferences.get(ctx.accountId)?.chosen['trashDays'] === days;
    return p.preferences.change(ctx.accountId, { ...patch, ...(days === undefined || same ? {} : { trashSince: days === null ? null : now }) }, now);
}
