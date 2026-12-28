// The media module's state: outlets (platforms and channels), projects (videos, photo sets) and the gallery (every
// photo, video and clip, with each copy), shaped as Continuum Next kept them so their rules port as they were.
import { z } from 'zod';
import { STAMP } from '../when.ts';

const Time = z.string().regex(STAMP);
export const STAGES = ['idea', 'planned', 'recording', 'recorded', 'editing', 'ready', 'released', 'archived'] as const;
export const ACCESS = ['ppv', 'subscribers', 'free'] as const;

export const Receipt = z.strictObject({ project: z.string().nullable(), count: z.number().int(), gross: z.number().int(), net: z.number().int(), at: Time, maturesAt: Time, paid: z.union([z.literal(false), Time]), memo: z.string() });
export const Outlet = z.strictObject({
    id: z.string(), name: z.string().min(1).max(80), registered: z.boolean(), registeredAt: Time.optional(), handle: z.string(), feePct: z.number(), holdHours: z.number(), settleHour: z.number().nullable(),
    minPayoutCents: z.number().int(), payoutAccount: z.string().nullable(), priceCents: z.number().int(), metrics: z.record(z.string(), z.number()), receipts: z.array(Receipt).max(500),
    grossCents: z.number().int(), paidCents: z.number().int(), detail: z.string(), suggested: z.array(z.enum(['price', 'sub'])).optional(), autoPromote: z.array(z.string()).optional(),
    kind: z.string().optional(), audience: z.record(z.string(), z.number().nullable()).optional(),
});
export type Outlet = z.infer<typeof Outlet>;
export const Asset = z.strictObject({ kind: z.string(), label: z.string(), at: Time, detail: z.string() });
export const Release = z.strictObject({ outlet: z.string(), at: Time, access: z.enum(ACCESS), priceCents: z.number().int(), title: z.string() });
export const Project = z.strictObject({
    id: z.string(), title: z.string().min(1).max(120), stage: z.enum(STAGES), kind: z.string(), participants: z.array(z.string()), deal: z.string().nullable(),
    recording: z.boolean(), recordingSince: Time.nullable(), assets: z.array(Asset).max(100), release: Release.nullable(), sales: z.number().int(), grossCents: z.number().int(),
    notes: z.string(), script: z.string(), at: Time, priceCents: z.number().int().optional(), access: z.enum(ACCESS).optional(), quality: z.number().optional(), gear: z.number().optional(),
    custom: z.strictObject({ user: z.string(), at: Time }).optional(), views: z.number().int().optional(),
});
export type Project = z.infer<typeof Project>;
export const MEDIA_KINDS = ['photo', 'video', 'audio'] as const;
export const PURPOSES = ['private', 'channel', 'other'] as const;
export const Copy = z.strictObject({
    id: z.string(), item: z.string().nullable(), where: z.string(), holder: z.string().nullable(), at: Time, via: z.string().optional(), from: z.string().optional(), online: z.literal(true).optional(), public: z.boolean().optional(),
});
export type Copy = z.infer<typeof Copy>;
export const Media = z.strictObject({
    id: z.string(), kind: z.enum(MEDIA_KINDS), title: z.string().min(1).max(120), at: Time, by: z.array(z.string()), shows: z.array(z.string()), purpose: z.enum(PURPOSES), project: z.string().nullable(),
    minutes: z.number().int().nullable(), detail: z.string(), copies: z.array(Copy), log: z.array(z.strictObject({ at: Time, text: z.string() })).max(40),
});
export type Media = z.infer<typeof Media>;
export const State = z.strictObject({ outlets: z.record(z.string(), Outlet), projects: z.record(z.string(), Project), media: z.record(z.string(), Media) });
export type State = z.infer<typeof State>;
export const INITIAL: State = { outlets: {}, projects: {}, media: {} };
