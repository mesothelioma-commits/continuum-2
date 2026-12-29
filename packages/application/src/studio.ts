import { canonical, type Context } from '@cn2/core';
import { SaveWorld, type WorldEdition } from '@cn2/contracts';
import type { Ports } from './ports.ts';

export const listTemplates = (ctx: Context, p: Ports) => p.library.templates(ctx.accountId);
export const readTemplate = (ctx: Context, p: Ports, id: string, version?: number) => p.library.template(ctx.accountId, id, version);

export function saveTemplate(ctx: Context, p: Ports, id: string, input: unknown): WorldEdition | 'invalid' | 'changed' {
    const parsed = SaveWorld.safeParse(input);
    if (!parsed.success) return 'invalid';
    const { base, body } = parsed.data;
    return p.library.atomic(() => {
        const current = readTemplate(ctx, p, id);
        if (current && canonical(current.body) === canonical(body)) return current;
        if ((current?.version ?? 0) !== base) return 'changed';
        const next = { id, version: base + 1, body };
        p.library.appendTemplate(ctx.accountId, next);
        return next;
    });
}
