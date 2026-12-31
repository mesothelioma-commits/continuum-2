import { z } from 'zod';

// Exports are a positive projection. Never put raw trace strings into the report.
const count = z.int().nonnegative();
const stamp = z.iso.datetime();
const label = z.string().regex(/^[a-z][A-Za-z0-9_.-]{0,79}$/);
const ref = z.int().positive();
export const DiagnosticCause = z.enum([
    'clock-reading','clock-limit','clock-repair','contradiction','not-completed','validation','not-tracked',
    'proposal','held','duplicate','missing-quote','invalid-output','access','capacity','timeout','interrupted',
    'provider','context','correction','unknown-result','dropped','failed','stale','privacy','waiting','slow',
]);
export type DiagnosticCause = z.infer<typeof DiagnosticCause>;
const signal = z.strictObject({ cause:DiagnosticCause, count });
const step = z.strictObject({
    clock:z.strictObject({planned:count,held:count,heldMinutes:count}).optional(),
    role:label, model:ref.nullable(), ok:z.boolean(), ms:count.nullable(), finish:label.nullable(),
    firstTextMs:count.nullable(), attempts:count.nullable(), failure:label.nullable(),
    input:count.nullable(), output:count.nullable(), reasoning:count.optional(), cached:count.optional(), inputEstimate:count.optional(), outputLimit:count.optional(), measured:z.boolean(),
    dropped:count, signals:z.array(signal),
});
const run = z.strictObject({
    ref, at:stamp, used:count.nullable(), room:count.nullable(), corrections:count, clockCorrections:count,
    steps:z.array(step), signals:z.array(signal),
});
const flag = z.strictObject({
    at:stamp, closed:stamp.nullable(), source:label, kind:z.enum(['held','conflict','untracked','suggestion']),
    status:z.enum(['open','applied','dismissed','settled']), branch:ref, run:ref.nullable(),
    cause:DiagnosticCause, code:label.nullable(), operations:z.array(label), citations:count,
});
const task = z.strictObject({ at:stamp, system:label, state:label, attempts:count, run:ref.nullable(), cause:DiagnosticCause.nullable() });
export const DiagnosticReport = z.strictObject({
    format:z.literal('continuum-2/diagnostics@1'), generated:stamp, build:z.string().regex(/^(?:[a-f0-9]{7,64}|local)$/),
    page:count, more:z.boolean(), flags:z.array(flag), runs:z.array(run), tasks:z.array(task),
    totals:z.strictObject({open:count, applied:count, dismissed:count, settled:count}),
    patterns:z.array(signal),
    device:z.array(z.strictObject({
        at:stamp,kind:z.enum(['slow-click','slow-request','http-error','offline']),area:label,
        ms:count.nullable(),http:count.nullable(),
    })).max(50).optional(),
});
export type DiagnosticReport = z.infer<typeof DiagnosticReport>;
// Owner-only labels are deliberately outside the downloadable object.
export const Diagnostics = z.strictObject({ report:DiagnosticReport, models:z.array(z.string().max(200)) });
export type Diagnostics = z.infer<typeof Diagnostics>;
