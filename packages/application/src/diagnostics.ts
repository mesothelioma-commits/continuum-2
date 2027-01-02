// A read-only diagnostic projection. Neither review bodies nor provider errors cross the export boundary.
import type { Context } from '@cn2/core';
import { Diagnostics, type DiagnosticCause as Cause } from '@cn2/contracts';
import { CATALOG } from '@cn2/modules';
import type { Ports, ReviewRecord } from './ports.ts';

const PAGE = 25;
const commands = new Set(CATALOG.modules.flatMap(m => Object.keys(m.commands)));
const origins = new Set('turn tracking memory world npc relate scene campaign simulate summary people persona fans posts autopilot intent character narrate extract review edit work track skip turn-note'.split(' '));
const codes = new Set('malformed empty too_many null unknown_field unknown_operation not_installed schema_version invalid forbidden not_found ambiguous refused undeclared_write undeclared_read cycle invariant'.split(' '));
const failures = new Map<string,Cause>([
    ['none-configured','access'], ['limit','capacity'], ['paused','capacity'], ['auth','access'],
    ['not-found','access'], ['bad-request','provider'], ['too-long','context'], ['busy','capacity'],
    ['unreachable','provider'], ['timeout','timeout'], ['cancelled','interrupted'], ['provider','provider'],
]);
const finishes = new Set('stop length filter incomplete cancelled error'.split(' '));
const group = (s:string) => origins.has(s) ? s : 'other';
const stamp = (value:string) => new Date(value).toISOString();
function why(s:string, fallback:Cause): Cause {
    if (/displayed time alone/i.test(s)) return 'clock-reading';
    if (/moves the clock|more than the limit/i.test(s)) return 'clock-limit';
    if (s === 'unsupported operation' || /story refused this/i.test(s)) return 'validation';
    if (/same change twice|duplicate/i.test(s)) return 'duplicate';
    if (/quote is not|no quote/i.test(s)) return 'missing-quote';
    if (/not done|nothing was paid yet|only planned/i.test(s)) return 'not-completed';
    if (/contradict/i.test(s)) return 'contradiction';
    if (/timeout|timed out|deadline|took too long/i.test(s)) return 'timeout';
    if (/context|fit in|too-long/i.test(s)) return 'context';
    if (/^limit$|budget|spend|rate limit|quota|429|capacity/i.test(s)) return 'capacity';
    if (/credentials|unauthorized|forbidden|api key|401|403/i.test(s)) return 'access';
    if (/json|malformed|schema|invalid answer|could not be read|nothing in the answer/i.test(s)) return 'invalid-output';
    if (/withheld|privacy|told something private/i.test(s)) return 'privacy';
    if (/superseded|stale|changed since/i.test(s)) return 'stale';
    if (/interrupted|stopped|cancelled/i.test(s)) return 'interrupted';
    return fallback;
}
function counts(signals:Cause[]) {
    const result = new Map<Cause,number>();
    for (const c of signals) result.set(c,(result.get(c) ?? 0)+1);
    return [...result].map(([cause,count])=>({cause,count})).sort((a,b)=>b.count-a.count);
}
const fallback:Record<ReviewRecord['finding']['kind'],Cause> = {held:'held',suggestion:'proposal',conflict:'contradiction',untracked:'not-tracked'};

import { timingOf } from './turn-timing.ts';
export function diagnostics(ctx:Context, p:Ports, story:string, page=0, build='local', timing=false): Diagnostics | null {
    if (p.stories.role(story,ctx.accountId)!=='owner' || !Number.isSafeInteger(page) || page<0 || page>100000) return null;
    const data=p.direction.diagnosticPage(story,page*PAGE,PAGE+1);
    const models:string[]=[], branches:string[]=[], signals:Cause[]=[];
    const number=(list:string[],value:string) => list.indexOf(value)===-1 ? list.push(value) : list.indexOf(value)+1;
    const refs = new Map(data.traces.map((t,i)=>[t.key,i+1]));
    const flags=data.reviews.slice(0,PAGE).map(r=>{
        const f=r.finding, code=f.validationCode && codes.has(f.validationCode) ? f.validationCode : null;
        const cause=code ? 'validation' : why(f.why,fallback[f.kind]);
        signals.push(cause);
        return {at:stamp(r.createdAt),closed:r.closedAt ? stamp(r.closedAt) : null,kind:f.kind,status:r.status,
            source:group(r.source),branch:number(branches,r.branchId),run:r.traceKey ? refs.get(r.traceKey) ?? null : null,
            cause,code,operations:[...new Set(f.ops.map(o=>commands.has(o.kind) ? o.kind : 'other'))].slice(0,20),citations:f.cites.length};
    });
    const runs=data.traces.map(({key,createdAt,trace})=>{
        const local:Cause[]=[];
        const clockCorrections=trace.edits.filter(e=>e.clock || e.cite==='now/time').length;
        for (const edit of trace.edits) local.push(edit.clock || edit.cite==='now/time'?'clock-repair':'correction');
        const m=trace.manifest;
        if (m && m.used+m.reply>m.contextTokens) local.push('context');
        const steps=trace.steps.map(s=>{
            const receipt=s.receipt, ms=receipt ? Math.max(0,Math.round(receipt.totalMs)) : null;
            const issues=s.dropped.map(d=>why(d,'dropped'));
            const failure = receipt?.failure && failures.has(receipt.failure) ? receipt.failure : null;
            if (receipt?.uncertain) issues.push('unknown-result');
            if (!s.ok) issues.push(failures.get(failure ?? '') ?? why(s.why ?? '',receipt?.finish==='length'?'capacity':'provider'));
            if (ms!==null && ms>=30000) issues.push('slow');
            local.push(...issues);
            const timing = s.clock;
            const clock = timing && [timing.planned,timing.held,timing.heldMinutes].every(x=>Number.isSafeInteger(x) && x>=0)
                ? {planned:timing.planned,held:timing.held,heldMinutes:timing.heldMinutes} : undefined;
            return {...(clock ? {clock} : {}),role:group(s.role),model:receipt?.model ? number(models,receipt.model) : null,ok:s.ok,ms,
                failure, attempts:receipt?.attempts ?? null, firstTextMs:receipt?.firstTextMs == null ? null : Math.max(0,Math.round(receipt.firstTextMs)),
                input:receipt?.usage?.input ?? null,output:receipt?.usage?.output ?? null,
                ...(receipt?.usage?.cached == null ? {} : {cached:receipt.usage.cached}),
                ...(receipt?.inputEstimate == null ? {} : {inputEstimate:receipt.inputEstimate}),
                ...(receipt?.outputLimit == null ? {} : {outputLimit:receipt.outputLimit}),
                ...(receipt?.usage?.reasoning === undefined ? {} : {reasoning:receipt.usage.reasoning}),measured:receipt?.usage?.measured ?? false,
                finish:receipt && finishes.has(receipt.finish) ? receipt.finish : null,dropped:s.dropped.length,signals:counts(issues)};
        });
        signals.push(...local);
        return {ref:refs.get(key)!,at:stamp(createdAt),used:m?.used ?? null,room:m?.contextTokens ?? null,
            corrections:trace.edits.length,clockCorrections,steps,signals:counts(local)};
    });
    const tasks=data.tasks.slice(0,PAGE).map(t=>{
        const cause:Cause|null=t.state==='unknown'?'unknown-result':t.state==='completed'?null:
            why(t.reason,['queued','running'].includes(t.state)?'waiting':t.state==='cancelled'?'interrupted':'failed');
        if (cause) signals.push(cause);
        return {at:stamp(t.at),system:group(t.system),state:t.state,attempts:t.attempts,run:refs.get(t.key) ?? null,cause};
    });
    const receipts:string[]=[], turns:string[]=[], revisions:string[]=[];
    const attempts:(string|null)[]=[];
    const details=data.traces.map(({key,trace},i)=>{
        const elapsed=timing ? timingOf(p,story,key) : undefined;
        attempts.push(elapsed ? key : null);
        const d=trace.decision, passes=new Map<string,number>();
        return {...(elapsed ? {elapsed}:{}),run:i+1,scope:i<(data.selected??PAGE)?'page':'linked',
            branch:d?number(branches,d.branch):null,turn:d?number(turns,d.occurrence):null,
            revision:d?number(revisions,d.revision):null,parent:d?.parent?refs.get(d.parent)??null:null,
            mode:d?.mode??null,result:d?.result??null,minutes:d?.minutes??null,net:d?.net??null,
            staged:d?.staged??null,carryIn:d?.carryIn??null,carryOut:d?.carryOut??null,
            due:d?.due??null,holds:d?.holds??null,operations:d?.operations??null,
            steps:trace.steps.map(s=>{
                const r=s.receipt, pass=(passes.get(s.role)??0)+1;
                passes.set(s.role,pass);
                const q=s.request;
                return {...(timing && r?.queueMs!==undefined?{queueMs:r.queueMs}:{}),pass,receipt:r?.id && r.attempts!==0?number(receipts,r.id):null,
                    answer:s.answerPresent??null,stage:s.stage??null,preview:s.previewAvailable??null,change:s.comparison??null,
                    omitted:s.omittedOperations??null,uncertain:r?r.uncertain??false:null,estimatedCostMicros:r?.costMicros??null,
                    request:q?{messages:q.messages,before:q.before,final:q.final,system:q.system,output:q.output,attempt:q.attempt}:null};
            })};
    });
    return Diagnostics.parse({...(timing?{attempts}:{}),details,models:models.map(m=>m.slice(0,200)),report:{
        format:'continuum-2/diagnostics@1',generated:ctx.now.toISOString(),build:/^[a-f0-9]{7,64}$/.test(build)?build:'local',
        page,more:data.moreTraces || data.reviews.length>PAGE || data.tasks.length>PAGE,
        totals:data.totals,flags,runs,tasks,patterns:counts(signals),
    }});
}
