import { z } from 'zod';

export const TrackerTrialRequest=z.strictObject({routingRevision:z.int().nonnegative(),confirm:z.literal('synthetic-only')});
const count=z.int().nonnegative();
const score=z.strictObject({
    proposed:count,expected:count,grounded:count,matched:count,missed:count,extra:count,held:count,invalid:z.boolean(),ms:count,
    input:count.nullable(),output:count.nullable(),costMicros:count.nullable(),attempts:count,
});
export const TrackerTrial=z.strictObject({
    version:z.literal(1),
    cases:z.array(z.strictObject({task:z.string().max(60),current:score,candidate:score})),
    passed:z.boolean(),
});
export type TrackerTrial=z.infer<typeof TrackerTrial>;
