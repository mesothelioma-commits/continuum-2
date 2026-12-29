// Accounts, for an administrator and for whoever they belong to (P10.4-1, gap U14). An administrator makes accounts,
// closes and opens them, and gives a new password; they do not see what anyone plays or wrote. Whatever takes rights
// away ends that account's sessions in the same step.
import type { Context } from '@cn2/core';
import type { AccountView, ServerState } from '@cn2/contracts';
import type { AdminResult } from './models.ts';
import type { AccountListed, Ports } from './ports.ts';

const seen = (ctx: Context, a: AccountListed): AccountView => ({ id: a.id, name: a.name, admin: a.admin, closed: a.disabled, createdAt: a.createdAt, lastSignIn: a.lastSignIn, stories: a.stories, you: a.id === ctx.accountId });
const mine = (ctx: Context, p: Ports) => p.admins.isAdmin(ctx.accountId);

export const readAccounts = (ctx: Context, p: Ports): AdminResult<AccountView[]> => (mine(ctx, p) ? { kind: 'ok', value: p.accounts.list().map(a => seen(ctx, a)) } : { kind: 'forbidden' });
const again = (ctx: Context, p: Ports, id: string): AdminResult<AccountView> => { const a = p.accounts.list().find(x => x.id === id); return a ? { kind: 'ok', value: seen(ctx, a) } : { kind: 'missing' }; };

export function addAccount(ctx: Context, p: Ports, x: { name: string; passwordHash: string }): AdminResult<AccountView> {
    if (!mine(ctx, p)) return { kind: 'forbidden' };
    if (p.accounts.byName(x.name)) return { kind: 'refused', reason: 'There is an account with that name already.' };
    const id = p.ids.next();
    p.accounts.create({ id, name: x.name, passwordHash: x.passwordHash, authEpoch: 1, disabled: false, createdAt: ctx.now.toISOString() });
    return again(ctx, p, id);
}
export function changeAccount(ctx: Context, p: Ports, id: string, x: { admin?: boolean | undefined; closed?: boolean | undefined; passwordHash?: string | undefined }): AdminResult<AccountView> {
    if (!mine(ctx, p)) return { kind: 'forbidden' };
    if (id === ctx.accountId && x.closed) return { kind: 'refused', reason: 'You cannot close the account you are using.' };
    if (id === ctx.accountId && x.passwordHash) return { kind: 'refused', reason: 'Change your own password under Your account.' };
    const r = p.accounts.change(id, { ...(x.admin === undefined ? {} : { admin: x.admin }), ...(x.closed === undefined ? {} : { disabled: x.closed }), ...(x.passwordHash === undefined ? {} : { passwordHash: x.passwordHash }) });
    if (r === 'missing') return { kind: 'missing' };
    return r === 'last-admin' ? { kind: 'refused', reason: 'Someone has to be able to look after this server: make another account an administrator first.' } : again(ctx, p, id);
}
/** A new password for one's own account, or only the end of its other sessions. This session (`keep`) goes on. */
export function renewSessions(ctx: Context, p: Ports, keep: string, passwordHash?: string): void {
    p.accounts.change(ctx.accountId, { ...(passwordHash === undefined ? {} : { passwordHash }), renew: true }, keep);
}
/** How background work stands, by kind. Whose story it is for is not said. */
export const workState = (ctx: Context, p: Ports): AdminResult<ServerState['work']> => (mine(ctx, p) ? { kind: 'ok', value: p.jobs.standing() } : { kind: 'forbidden' });
