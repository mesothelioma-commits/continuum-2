import { DeviceLog } from '../shell/device-log.ts';
import { withDeviceTimes } from '../protocol/turn-timing.ts';
import { useContext, useEffect, useState } from 'react';
import { Diagnostics, type DiagnosticCause, type DiagnosticReport } from '@cn2/contracts';
import { call } from '../protocol/api.ts';

const advice: Record<DiagnosticCause, [string, string]> = {
    'clock-reading':['Clock reading held','A displayed time alone cannot move the story. Look for an explicit action or elapsed duration.'],
    'clock-limit':['Time advance over limit','Compare the requested jump with the maximum minutes per reply. Use a deliberate time skip for larger jumps.'],
    'clock-repair':['Clock corrected','A stated time conflicted with the story clock. Check for fixed times in narration guidance and stale reminders.'],
    contradiction:['Continuity conflict','Check the source line and current facts before accepting dependent changes.'],
    'not-completed':['Action not completed','Look for a plan, a question or an interrupted action being counted as done.'],
    validation:['Engine rejected a change','Use the operation and validation code below. Check target names, ownership and required modules before retrying.'],
    'not-tracked':['Tracking incomplete','Check the extractor run and earlier unread turns. Use Read it again after resolving the cause.'],
    proposal:['Suggestion','Check the proposed effect before deciding. Suggestions can be normal.'],
    held:['Decision needed','Inspect the original flag in To review if still active. Compare repeated operations below.'],
    duplicate:['Repeated proposal','Check whether two descriptions refer to the same action. Avoid applying a change twice.'],
    'missing-quote':['Missing evidence','The proposed change lacked matching text. Check the extractor output format.'],
    'invalid-output':['Unexpected model response','Check structured output support, the response format and the output limit.'],
    access:['Connection denied','Check credentials and model access in Administration. Never include keys in a report.'],
    capacity:['Limit reached','Check the provider response limit, quota, rate limit and any spending limit you set.'],
    timeout:['Call timed out','Compare durations for this role and check the service and network before retrying.'],
    interrupted:['Interrupted','Check for a stop, cancellation or restart. Confirm whether the turn was saved.'],
    provider:['Model step failed','Check the affected model connection, finish state and whether a response was recorded.'],
    context:['Context limit','Check context size and reserved reply space. Inspect what the next reply is given.'],
    correction:['Reply corrected','Check recurring conflicts and style instructions. Corrections may be expected.'],
    'unknown-result':['Outcome unknown','Check provider history before retrying. A previous request may already have been billed.'],
    dropped:['Proposal filtered','Compare the affected role across turns. Unsupported or ungrounded output may have been discarded.'],
    failed:['Work failed','Check the associated run, earlier failures and attempt count.'],
    stale:['Story changed','Refresh the story and check for edits or branch changes before retrying.'],
    privacy:['Privacy check','Check the knowledge boundaries of the present cast. Keep hidden information out of public instructions.'],
    waiting:['Work pending','Queued or running work may be normal. Refresh to see whether the queue advances.'],
    slow:['Call took at least 30 seconds','Compare calls to the same model and inspect network and provider latency.'],
};
const date = (x: string) => new Date(x).toLocaleString();
const download = (report: DiagnosticReport | import("@cn2/contracts").DiagnosticReportV2) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    a.download = 'continuum-diagnostics-' + report.generated.slice(0,10) + '-' + (report.page+1) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

function Report({ data }: { data: Diagnostics }) {
    const {report:r, models} = data;
    const decisions=new Map(data.details?.map(x=>[x.run,x]));
    const outcome=(id:number)=>{
        const d=decisions.get(id);
        if(!d?.result) return <p>Saved outcome unknown</p>;
        return <p>Turn {d.turn} on branch {d.branch} | Revision {d.revision} | {d.mode} | {d.result.replaceAll('_',' ')}
            {d.mode==='inline' && ' | Prose saved'}
            {d.parent && ' | follows run '+d.parent}
            {d.minutes!==null && ' | Recorded '+d.minutes+' min'}
            {d.net!==null && ' | net '+d.net+' min'}
            {d.carryOut!==null && ' | speech '+d.carryIn+' to '+d.carryOut+' words'}
            {d.holds!==null && ' | '+d.holds+' held'}
            {['unresolved','stage_refused','replay_conflict'].includes(d.result) && ' | Saved text kept. Open Review to check this reply before asking for another read.'}</p>;
    };
    const [filter, choose] = useState('all');
    const flags = r.flags.filter(f => filter === 'all' || f.status === filter);
    const find = (id:number|null) => r.runs.find(x=>x.ref===id);
    const role = (step:DiagnosticReport['runs'][number]['steps'][number]) =>
        step.role + (step.model ? ' / M'+step.model : '') + (step.ok ? '' : ' (failed)');
    const linked = (id:number|null) => {
        const run = find(id);
        return run ? <p className="small">Run {id} | {[...new Set(run.steps.map(role))].join(', ') || 'No model step'}</p> :
            <p className="muted small">No linked trace available.</p>;
    };
    return <div className="stack diagnostic-report">
        <p className="muted small">Snapshot {date(r.generated)} | All branches. Historical open counts include quiet logs and earlier revisions.</p>
        <h4>Review history</h4>
        <p>{r.totals.open} open | {r.totals.applied} applied | {r.totals.dismissed} dismissed | {r.totals.settled} settled</p>
        <details open={r.patterns.length>0}><summary>Signals on this page ({r.patterns.length} types)</summary>
            <p className="small muted">A single event can produce several signals. These are checks to try, not a verdict about a model.</p>
            {r.patterns.map(x=><details key={x.cause}><summary>{advice[x.cause][0]} ({x.count})</summary><p>{advice[x.cause][1]}</p></details>)}
        </details>
        <details><summary>Review decisions ({r.flags.length})</summary>
            <label className="field">Status on page<select value={filter} onChange={e=>choose(e.target.value)}>
                {['all','open','applied','dismissed','settled'].map(x=><option key={x}>{x}</option>)}
            </select></label>
            {!flags.length && <p>No matching decisions on this page.</p>}
            {flags.map((f,i)=><details key={i}><summary>{advice[f.cause][0]} | {f.status} | {date(f.at)}</summary>
                <p>Branch {f.branch} | {f.source} | {f.kind} | {f.citations} citations</p>
                <p>{f.operations.join(', ') || 'No operation'} {f.code && ' / '+f.code}</p>
                <p>{advice[f.cause][1]}</p>
                {f.closed && <p>Closed {date(f.closed)}</p>}{linked(f.run)}
            </details>)}
        </details>
        <details><summary>Model runs ({r.runs.length})</summary>
            {models.map((name,i)=><p className="small" key={i}>M{i+1} | {name}</p>)}
            {r.runs.map(t=><details key={t.ref}><summary>Run {t.ref} | {decisions.get(t.ref)?.scope==="linked"?"Linked history":"Page"} | {date(t.at)} | {t.signals.length ? 'Check signals' : 'No signals'}</summary>
                {outcome(t.ref)}
                {decisions.get(t.ref)?.elapsed && <div className="notice small">
                    <strong>Turn timing in milliseconds</strong>
                    <p>{Object.entries(decisions.get(t.ref)!.elapsed!).map(([k,n])=>
                        (({firstFrame:'First text frame',received:'Save received',finalFrame:'Saved frame',tracked:'Tracking complete',saved:'Server saved'} as Record<string,string>)[k]??k)+' '+n).join(' · ')}</p>
                    <p>Device times start at Send. Frames are estimates. Server times start when processing begins. Direction includes memory, context, narration and checks. Parallel calls overlap.</p>
                </div>}
                {t.used!==null && <p>Prompt {t.used} of {t.room} tokens</p>}
                <p>{t.corrections} corrections including {t.clockCorrections} clock display repairs</p>
                {t.steps.map((s,i)=><p key={i}>{role(s)} | {s.ms===null?'No timing':s.ms+' ms'} | {s.finish ?? 'No finish recorded'} | {s.dropped} filtered
                    {decisions.get(t.ref)?.steps[i]?.stage && ' | '+decisions.get(t.ref)?.steps[i]?.stage?.replaceAll('_',' ')}
                    {decisions.get(t.ref)?.steps[i]?.preview===false?' | Preview unavailable':s.clock && ' | Clock preview +' + s.clock.planned + ' min, ' + s.clock.held + ' held' + (s.clock.heldMinutes ? ' (+'+s.clock.heldMinutes+' min)' : '')}
                    {decisions.get(t.ref)?.steps[i]?.change && ' | Time evidence '+decisions.get(t.ref)?.steps[i]?.change}
                    {s.failure && ' | '+s.failure}{s.attempts!==null && ' | attempts '+s.attempts}
                    {s.firstTextMs!==null && ' | first text '+s.firstTextMs+' ms'}
                    {decisions.get(t.ref)?.steps[i]?.queueMs!==undefined && ' | queued '+decisions.get(t.ref)?.steps[i]?.queueMs+' ms'}
                    {s.input!==null && ' | '+(s.measured?'':'estimated ')+s.input+' input tokens'}
                    {s.output!==null && ' | '+s.output+' output tokens'}
                    {s.cached!==undefined && ' | '+s.cached+' cached input tokens'}
                    {s.inputEstimate!==undefined && ' | '+s.inputEstimate+' predicted input tokens'}
                    {s.outputLimit!==undefined && ' | '+s.outputLimit+' output limit'}
                    {s.reasoning!==undefined && ' | '+s.reasoning+' reasoning tokens'}
                    {s.finish==='length' && s.firstTextMs===null && ' | Limit reached before any visible text'}
                    {s.signals.map(x=><span key={x.cause}> | {advice[x.cause][0]} ({x.count})</span>)}</p>)}
            </details>)}
        </details>
        <details><summary>Stops, pending work and retries ({r.tasks.length})</summary>
            {r.tasks.map((t,i)=><details key={i}><summary>{t.system} | {t.state} | {date(t.at)}</summary>
                <p>Attempts {t.attempts}</p>{t.cause && <p>{advice[t.cause][1]}</p>}{linked(t.run)}</details>)}
        </details>
        <details><summary>This device ({r.device?.length ?? 0})</summary>
            <p className="small muted">Last 50 delays and connection issues since opening this story. A slow click took at least 100 ms to reach the next frame. A slow request took at least 1.5 seconds. HTTP status is available in supporting browsers.</p>
            {r.device?.map((x,i)=><p key={i}>{date(x.at)} | {x.area} | {x.kind}{x.ms!==null && ' | '+x.ms+' ms'}{x.http && ' | HTTP '+x.http}</p>)}
            <p className="small">Repeated slow clicks suggest checking browser load. For delayed requests, compare another device or network before investigating the server.</p>
        </details>
        <p className="small muted">The report includes dates, operations, decisions, timings and numbered models. It excludes model names, prompts, story text and keys. Nothing is shared automatically.</p>
        <button type="button" onClick={()=>download(r)}>Download diagnostic report</button>
        {data.details && <button type="button" onClick={()=>download({...r,format:'continuum-2/diagnostics@2',details:data.details!})}>Download detailed report (v2)</button>}
    </div>;
}

function Snapshot({ story }: { story:string }) {
    const log=useContext(DeviceLog);
    const [page,go] = useState(0), [revision,refresh] = useState(0);
    const [data,set] = useState<Diagnostics | 'failed' | null>(null);
    useEffect(()=>{
        const abort = new AbortController();
        void call('GET','/stories/'+story+'/diagnostics?page='+page+'&detail=3',Diagnostics,undefined,undefined,undefined,abort.signal)
            .then(value=>{if(!abort.signal.aborted) set({...withDeviceTimes(value),report:{...value.report,device:log.slice()}});},()=>{if(!abort.signal.aborted) set('failed');});
        return ()=>abort.abort();
    },[story,page,revision,log]);
    function load(n:number) { set(null); go(n); refresh(x=>x+1); }
    return <div className="stack">
        <div className="row"><button type="button" disabled={!data} onClick={()=>load(0)}>Refresh diagnostics</button>
            {page>0 && <button type="button" disabled={!data} onClick={()=>load(page-1)}>Newer</button>}
            {data && data!=='failed' && data.report.more && <button type="button" onClick={()=>load(page+1)}>Older</button>}</div>
        <p className="small muted">Page {page+1} | Up to 25 of each type, plus linked runs. Traces expire after 30 days.</p>
        {!data ? <p role="status">Loading diagnostics...</p> : data==='failed' ? <p role="alert">Could not load diagnostics. Refresh to retry.</p> : <Report data={data}/>}
    </div>;
}
export function StoryDiagnostics({story}:{story:string}) {
    const [open,toggle] = useState(false);
    return <details className="story-diagnostics" onToggle={e=>toggle(e.currentTarget.open)}>
        <summary>Story diagnostics</summary>{open && <Snapshot key={story} story={story}/>}
    </details>;
}
