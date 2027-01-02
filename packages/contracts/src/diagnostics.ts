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
const stage=z.enum(['context_fit','configuration','length_no_text','length_partial','json_object','answer_schema','missing_quote','unsupported_operation','ambiguous','cancelled','provider','inconclusive','invalid_timing','evidence']);
const stepDetail=z.strictObject({
    queueMs:count.optional(),pass:ref, receipt:ref.nullable(),stage:stage.nullable(),answer:z.boolean().nullable(),preview:z.boolean().nullable(),
    change:z.enum(['unchanged','missing','introduced','changed','ambiguous','aligned','retired']).nullable(),
    omitted:count.nullable(), uncertain:z.boolean().nullable(), estimatedCostMicros:count.nullable(),
    request:z.strictObject({messages:count,before:count,final:count,system:count,output:count,attempt:z.enum(['ordinary','format','expanded'])}).nullable(),
});
const elapsed=z.strictObject({
    scene:count.optional(),campaign:count.optional(),direction:count.optional(),memory:count.optional(),
    context:count.optional(),narration:count.optional(),checks:count.optional(),validation:count.optional(),
    commit:count.optional(),saved:count.optional(),tracked:count.optional(),
    firstFrame:count.optional(),received:count.optional(),finalFrame:count.optional()
});
const detail=z.strictObject({
    elapsed:elapsed.optional(),
    run:ref, scope:z.enum(['page','linked']),branch:ref.nullable(),turn:ref.nullable(),revision:ref.nullable(),parent:ref.nullable(),
    mode:z.enum(['inline','queued','manual','handoff','restored','background']).nullable(),
    result:z.enum(['applied','held','pending','replaced','retry','unresolved','replay_conflict','commit_conflict','stale','stage_refused','background']).nullable(),
    minutes:z.int().nullable(),net:z.int().nullable(),staged:z.int().nullable(),carryIn:count.nullable(),carryOut:count.nullable(),
    due:count.nullable(),holds:count.nullable(),operations:count.nullable(),steps:z.array(stepDetail),
});
export const DiagnosticReportV2=DiagnosticReport.extend({format:z.literal('continuum-2/diagnostics@2'),details:z.array(detail)});
export type DiagnosticReportV2=z.infer<typeof DiagnosticReportV2>;
/** Observed times only. Stages overlap and queue time is included in call durations. */
export function turnTimings(report:DiagnosticReportV2) {
    const rows=new Map<string,number[]>();
    const add=(name:string,n:number)=>{
        const values=rows.get(name)??[];
        values.push(n);
        rows.set(name,values);
    };
    for(const d of report.details) {
        if(d.scope!=='page') continue;
        for(const [name,n] of Object.entries(d.elapsed??{})) if(n!==undefined) add(name,n);
        for(const step of d.steps) if(step.queueMs!==undefined) add('queue',step.queueMs);
    }
    return [...rows].map(([stage,values])=>{
        const a=values.sort((x,y)=>x-y),n=a.length;
        return {stage,n,medianMs:(a[Math.floor((n-1)/2)]!+a[Math.floor(n/2)]!)/2,p95Ms:a[Math.ceil(n*.95)-1]!,maxMs:a[n-1]!};
    });
}
export const DiagnosticFile=z.discriminatedUnion('format',[DiagnosticReport,DiagnosticReportV2]);

// Scope these totals to a single page. Never count a receipt twice, fill gaps with
// estimates, or conflate cache hits with a smaller request.
export function accountPage(report:DiagnosticReportV2) {
    const seen=new Set<number>(), turns=new Set<number>();
    let measured=0,input=0,output=0,reportedOutput=0,knownCache=0,fresh=0,cached=0,unlinked=0,incomplete=0,pending=0,estimatedCostMicros=0,priced=0;
    const populations={page:{steps:0,failed:0},linked:{steps:0,failed:0}};
    for(const d of report.details) {
        const run=report.runs.find(r=>r.ref===d.run);
        if(!run) {incomplete++;continue;}
        if(d.turn && d.mode==='inline') turns.add(d.turn);
        if(d.result==='pending'||d.result==='retry') pending++;
        run.steps.forEach((s,i)=>{
            const x=d.steps[i];
            if(!x?.receipt) {if(s.attempts!==0) unlinked++;return;}
            if(seen.has(x.receipt)) return;
            seen.add(x.receipt);
            populations[d.scope].steps++;
            if(!s.ok) populations[d.scope].failed++;
            if(!s.measured || s.input===null || s.output===null || s.attempts!==1 || x.uncertain) incomplete++;
            if(s.measured && s.input!==null){
                measured++;input+=s.input;
                if(s.cached!==undefined && s.cached<=s.input) {knownCache++;cached+=s.cached;fresh+=s.input-s.cached;}
            }
            if(s.measured && s.output!==null) {output+=s.output;reportedOutput++;}
            if(x.estimatedCostMicros!==null){estimatedCostMicros+=x.estimatedCostMicros;priced++;}
        });
    }
    return {populations,receipts:seen.size,measured,input:measured?input:null,output:reportedOutput?output:null,knownCache,fresh:knownCache?fresh:null,cached:knownCache?cached:null,incomplete,unlinked,
        acceptedOnPage:turns.size,pendingRecords:pending,estimatedCostMicros:priced?estimatedCostMicros:null,priced};
}
// Owner-only labels are deliberately outside the downloadable object.
export const Diagnostics = z.strictObject({ attempts:z.array(z.string().nullable()).optional(), report:DiagnosticReport,details:z.array(detail).optional(), models:z.array(z.string().max(200)) });
export type Diagnostics = z.infer<typeof Diagnostics>;
