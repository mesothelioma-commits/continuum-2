import { z } from 'zod';

const id = z.uuid(), checksum = z.string().regex(/^[a-f0-9]{64}$/);
export const Purpose = z.enum(['portrait','place','object','project','reference']);
const labels = z.array(z.strictObject({ name: z.string().trim().min(1).max(100), x: z.number().min(0).max(100), y: z.number().min(0).max(100) })).max(40);
export const PictureInput = z.strictObject({
    id, purpose: Purpose.optional(), variant: id.optional(), caption: z.string().trim().min(1).max(600), head: z.string().min(1).max(120),
    consent: z.literal(true), png: z.string().max(5600000).optional(),
    seed: z.int().min(0).max(2147483647).optional(),
});
export type PictureInput = z.infer<typeof PictureInput>;
export const AssetAction = z.union([
    z.strictObject({ action: z.enum(['cancel','check','unlink','repair']), png: z.string().max(5600000).optional() }),
    z.strictObject({ action: z.enum(['label','archive','restore','choose']), revision: z.int().nonnegative(), labels: labels.optional() }),
]);
export const RestorePicture = z.strictObject({ id, labels: labels.optional(), purpose: Purpose.optional(), caption: z.string().trim().min(1).max(600), hash: checksum, png: z.string().max(5600000).optional() });
export const Album = z.strictObject({ format: z.literal('cn2-pictures-1'), pictures: z.array(RestorePicture).min(1).max(100) });
export type Album = z.infer<typeof Album>;
export type Picture = {
    labels?: z.infer<typeof labels>; purpose?: z.infer<typeof Purpose>; revision?: number; archived?: boolean;
    family?: string; version?: number; selected?: boolean;
    id: string; caption: string; hash: string | null; at: string; source: string; head: string;
    status: 'running' | 'unknown' | 'cancelled' | 'missing' | 'ready' | 'failed';
    seed?: number; note: string;
};
export type AssetPage = { campaign?: string | null; head: string; branch: string; scene: string; pictures: Picture[]; image: string | null; voice: boolean };
export const VoiceRequest = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('listen'), consent: z.literal(true), wav: z.string().min(1).max(4200000) }),
    z.strictObject({ kind: z.literal('read'), consent: z.literal(true), text: z.string().trim().min(1).max(4000) }),
]);
export type VoiceRequest = z.infer<typeof VoiceRequest>;
export const RelayRequest = z.strictObject({ id, cursor: z.int().positive(), asSeat: z.boolean(), consent: z.literal(true) });
export type RelayRequest = z.infer<typeof RelayRequest>;
