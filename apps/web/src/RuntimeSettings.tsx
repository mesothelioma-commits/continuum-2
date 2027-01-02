import { useState, useEffect, useRef } from 'react';
import { ErrorBody, TrackerTrial, privateModelUrl, RUNTIME_DEFAULTS, type RuntimeContract, type ModelRouting } from '@cn2/contracts';
import { call, ApiError, type ModelSettings } from './protocol/api.ts';

const explanations = {
    legacy:'Uses the assigned connection or the default for each task.',
    external:'Only API connections may be used.',
    hybrid:'Choose a connection for each task. The default is ignored.',
    local:'Only approved private inference addresses may be used. Unavailable tasks cannot fall back to the cloud.',
};

function preview(m:ModelSettings,policy=m.routing,routes=m.assignments) {
    const {mode,local}=policy;
    const allowed=m.connections.filter(c=>c.enabled && (mode==='legacy' || (c.kind==='api'
        ? mode!=='local' : mode!=='external' && local.includes(c.id) && privateModelUrl(c.baseUrl))));
    const route=(id:string)=>routes.find(a=>a.purpose===id);
    const effective=(id:string)=>{
        const a=route(id), fallback=route('*');
        const target=allowed.find(c=>c.id===a?.connectionId);
        if(target) return target.name+' / '+(a?.model??target.model);
        const other=id!=='shadow' && mode!=='hybrid' && (!a || mode==='legacy') && allowed.find(c=>c.id===fallback?.connectionId);
        return other ? other.name+' / '+(fallback?.model??other.model) : null;
    };
    return {allowed,route,effective};
}

export function Routing({settings:m,roles,busy,save}:{
    settings:ModelSettings;roles:Record<string,string>;busy:boolean;
    save:(routing:ModelRouting,assignments:ModelSettings['assignments'])=>void;
}) {
    const [policy,change]=useState(m.routing), [routes,set]=useState(m.assignments);
    const {mode,local}=policy;
    const {allowed,route,effective}=preview(m,policy,routes);
    return <section aria-labelledby="routing" className="stack">
        <h2 id="routing">AI routing</h2>
        <p>Active mode · {m.routing.mode}. Changes here apply to everyone on this server.</p>
        <details><summary>Set up routing</summary><div className="stack">
            <label className="field">Operating mode<select value={mode} onChange={e=>change({...policy,mode:e.target.value as ModelRouting['mode']})}>
                <option value="legacy">Existing assignments</option><option value="external">External only</option>
                <option value="hybrid">Hybrid</option><option value="local">Fully local</option>
            </select></label>
            <p>{explanations[mode]}</p>
            {(mode==='local'||mode==='hybrid') && <>
                <p>Approve only services you control. Block cloud access at the inference host for strict isolation. Messaging bridges are configured separately.</p>
                {m.connections.filter(c=>c.kind==='local').map(c=><label className="check" key={c.id}>
                    <input type="checkbox" checked={local.includes(c.id)} disabled={!privateModelUrl(c.baseUrl) && !local.includes(c.id)}
                        onChange={e=>change({...policy,local:e.target.checked?[...local,c.id]:local.filter(x=>x!==c.id)})}/>
                    Approve {c.name} · {privateModelUrl(c.baseUrl)??'Use a loopback or private IP address'}
                </label>)}
            </>}
            <h3>Preview assignments</h3>
            {Object.entries({'*':'Default task',...roles}).filter(([id])=>mode!=='hybrid'||id!=='*').map(([id,label])=>
                <div className="stack" key={id}><label className="field">{label} · route
                    <select value={route(id)?.connectionId??''} onChange={e=>{
                        const connectionId=e.target.value;
                        set([...routes.filter(a=>a.purpose!==id),...(connectionId?[{connectionId,purpose:id,model:null}]:[])]);
                    }}>
                        <option value="">{id==='*'||id==='shadow'||mode==='hybrid'?'Unassigned':'Use default'}</option>
                        {m.connections.map(c=><option key={c.id} value={c.id} disabled={!allowed.includes(c)}>{c.name}{allowed.includes(c)?'':' (blocked)'}</option>)}
                    </select></label><span className="muted small">{effective(id)??'Unavailable'}</span></div>)}
            <p>New modes require narration and the active tracking and review tasks. Missing routes can pause play. Review assignments before saving.</p>
            <div className="row"><button type="button" disabled={busy} onClick={()=>save(policy,routes)}>Apply routing</button>
                <button type="button" disabled={busy} onClick={()=>{change(m.routing);set(m.assignments);}}>Reset changes</button></div>
        </div></details>
    </section>;
}

const fields={
    ramMiB:'Usable host RAM (MiB)',threads:'Available CPU threads',vramMiB:'Usable device VRAM (MiB)',
    weightRamMiB:'Resident RAM (MiB)',weightVramMiB:'Resident VRAM (MiB)',
    slotRamMiB:'RAM per request (MiB)',slotVramMiB:'VRAM per request (MiB)',slotThreads:'Threads per request',slots:'Concurrent requests'
};

export function Trial({settings:m}:{settings:ModelSettings}) {
    const control=useRef<AbortController|null>(null);
    useEffect(()=>()=>control.current?.abort(),[]);
    const [result,set]=useState<TrackerTrial|string|null>(null);
    const [busy,working]=useState(false);
    const {effective}=preview(m);
    const current=effective('extract'), candidate=effective('shadow');
    async function compare(){
        const abort=new AbortController();
        control.current=abort;
        working(true);set(null);
        try {
            // JSON whitespace keeps slow comparisons connected. After that first write the server
            // can still send its normal error body, but the HTTP status has already been sent.
            const result=await call('POST','/admin/models/trial',TrackerTrial.or(ErrorBody),{confirm:'synthetic-only',routingRevision:m.routingRevision},undefined,undefined,abort.signal);
            abort.signal.throwIfAborted();
            set('message' in result?result.message:result);
        } catch(e) {
            set(abort.signal.aborted?'Stopped. Completed calls may still be billed.':e instanceof ApiError && e.body?e.body.message:'Could not complete the comparison.');
        } finally { working(false); }
    }
    return <details><summary>Compare trackers</summary><div className="stack">
        <p>Current · {current??'Unavailable'}<br/>Candidate · {candidate??'Unavailable'}</p>
        <p>Six fictional scenes. Up to 12 model requests may incur charges. No stories are read or changed. This never switches your tracker.</p>
        {busy?<><p role="status">Comparing trackers. This can take up to ten minutes. Stay on this page to keep the comparison running.</p>
            <button type="button" onClick={()=>control.current?.abort()}>Stop comparison</button></>:
            <button type="button" disabled={!current||!candidate} onClick={()=>void compare()}>Run 12 synthetic requests</button>}
        {typeof result==='string'?<p role="alert">{result}</p>:result && <>
            <p role="status">{result.passed?'Candidate passed these cases.':'Candidate needs review.'} This small check cannot establish overall quality.</p>
            {result.cases.map(row=><div className="notice" key={row.task}><strong>{row.task}</strong>
                {(['current','candidate'] as const).map(k=>{
                    const s=row[k];
                    return <p key={k}>{k} · {s.invalid?'Invalid response · ':''}{s.grounded} of {s.expected} grounded after checks ({s.proposed} proposed by model) / {s.matched} staged · {s.missed} missed · {s.extra} extra · {s.held} held · {s.ms} ms · {s.input??'?'} in / {s.output??'?'} out</p>;
                })}</div>)}
        </>}
    </div></details>;
}
export function Resources({value:r,onChange:set}:{value:RuntimeContract|undefined;onChange:(next:RuntimeContract|undefined)=>void}) {
    return <div className="stack">
        <label className="check"><input type="checkbox" checked={!!r} onChange={e=>set(e.target.checked?{...RUNTIME_DEFAULTS}:undefined)}/> Schedule inference on shared hardware</label>
        {r && <>
            <p className="muted small">Replace these example budgets with measured values after leaving room for other services. Use the same host and device names for connections sharing hardware. Configure actual device placement in the inference service.</p>
            {(['host','device'] as const).map(k=><label key={k} className="field">{k==='host'?'Host name':'Device name (cpu or gpu-0, for example)'}
                <input value={r[k]} required maxLength={40} pattern="[a-z0-9][a-z0-9\-]*" onChange={e=>set({...r,[k]:e.target.value})}/></label>)}
            {Object.entries(fields).map(([k,label])=><label className="field" key={k}>{label}
                <input type="number" min="0" required value={r[k as keyof RuntimeContract]} onChange={e=>set({...r,[k]:Number(e.target.value)})}/></label>)}
        </>}
    </div>;
}

export function QueueStatus({settings:m,refresh}:{settings:ModelSettings;refresh:()=>void}) {
    if(!m.runtimeStatus?.length) return null;
    return <section aria-labelledby="queues" className="stack"><h2 id="queues">Inference queues</h2>
        {m.runtimeStatus.map(s=>{
            const c=m.connections.find(x=>x.id===s.connection);
            return <div className="notice" key={s.connection}><strong>{c?.name} · {c?.runtime?.host} / {c?.runtime?.device}</strong>
                <p>{s.health} · {s.active} running · {s.queued} waiting · oldest wait {s.oldestMs} ms</p>
                <p>{s.completed} completed · {s.failed} failed · last wait {s.waitMs===null?'unknown':s.waitMs+' ms'}</p></div>;
        })}<button type="button" onClick={refresh}>Refresh queues</button>
    </section>;
}
