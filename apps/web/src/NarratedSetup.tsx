import { useEffect, useRef, useState } from 'react';
import { BodyMeasures, BodyParts, BodyZones, StanceLevels, type CampaignListing, type InterviewResult, type PersonalProfile, type SavedSetup, type SetupDraft, type Workshop } from '@cn2/contracts';
import { call } from './protocol/api.ts';

const empty=():SetupDraft=>({values:{},profiles:{},sources:{}});
const measures={flaccidLength:'Flaccid length',erectLength:'Erect length',flaccidCirc:'Flaccid circumference',erectCirc:'Erect circumference'};
type Measure=NonNullable<NonNullable<PersonalProfile['measurements']>['erectLength']>;
function PrivateFields({name,baseline,patch,update}:{name:string;baseline:PersonalProfile;patch:PersonalProfile;update:(patch:PersonalProfile)=>void}){
    const current={...baseline,...patch};
    const {piercings=[],limits=[],preferences=[]}=current;
    const [filter,search]=useState('');
    const [units,choose]=useState<Partial<Record<keyof typeof measures,Measure['unit']>>>({});
    const amend=(p:PersonalProfile)=>update({...patch,...p});
    return <details className="stack">
        <summary>{name} · Private details (optional)</summary>
        <p>Only enter details you want to establish. These controls stay out of the interview. A preference never gives permission.</p>
        <fieldset className="stack"><legend>Anatomy</legend>
            <label><input type="checkbox" checked={!!current.anatomy} onChange={e=>amend({anatomy:e.target.checked?[]:baseline.anatomy})}/>Specify all applicable parts</label>
            {current.anatomy && BodyParts.map(part=><label key={part}><input type="checkbox" checked={current.anatomy!.includes(part)}
                onChange={e=>amend({anatomy:e.target.checked?[...current.anatomy!,part]:current.anatomy!.filter(x=>x!==part)})}/>{part}</label>)}
            <p>Penis measurements. Leave unknown values blank.</p>
            {BodyMeasures.map(field=>{
                const m=Object.hasOwn(patch.measurements??{},field)?patch.measurements?.[field]:baseline.measurements?.[field];
                const unit=units[field]??m?.unit??'cm';
                const put=(value:Measure|null)=>amend({measurements:{...patch.measurements,[field]:value}});
                return <div className="row" key={field}>
                    <label>{measures[field]}<input type="number" step="any" min="0.01" placeholder="Unknown" value={m?.value??''} onChange={e=>put(e.target.value?{value:Number(e.target.value),unit}:null)}/></label>
                    <label>Unit<select aria-label={measures[field]+' unit'} value={unit} onChange={e=>{
                        const next=e.target.value as Measure['unit'];
                        choose({...units,[field]:next});if(m)put({...m,unit:next});
                    }}>{['mm','cm','in'].map(x=><option key={x}>{x}</option>)}</select></label>
                </div>;
            })}
        </fieldset>
        <fieldset className="stack"><legend>Piercings</legend>
            <p>Knowledge is separate from visibility. Clothing and the scene determine what can be seen.</p>
            {piercings.map((p,i)=>{
                const put=(v:Partial<typeof p>)=>amend({piercings:piercings.map((t,j)=>i===j?{...t,...v}:t)});
                return <div className="stack notice" key={i}>
                    <label>Site<input maxLength={80} value={p.site} onChange={e=>put({site:e.target.value})}/></label>
                    <label>Coverage zone<select value={p.zone} onChange={e=>put({zone:e.target.value as typeof p.zone})}>{BodyZones.map(z=><option key={z}>{z}</option>)}</select></label>
                    <label>Jewelry (optional)<input value={p.jewelry} maxLength={400} onChange={e=>put({jewelry:e.target.value})}/></label>
                    <label><input type="checkbox" checked={p.known} onChange={e=>put({known:e.target.checked})}/>Partner knows</label>
                    <button onClick={()=>amend({piercings:piercings.filter((_,j)=>i!==j)})}>Remove piercing</button>
                </div>;
            })}
            <button disabled={piercings.length>=30} onClick={()=>amend({piercings:[...piercings,{site:'',jewelry:'',zone:'head',known:false}]})}>Add piercing</button>
        </fieldset>
        <fieldset className="stack"><legend>Preferences</legend>
            <p>Leave activities off the list to keep them unspecified.</p>
            {preferences.length>8&&<label>Filter activities<input type="search" value={filter} onChange={e=>search(e.target.value)}/></label>}
            {preferences.map((p,i)=>{
                if(preferences.length>8&&filter&&!p.activity.toLowerCase().includes(filter.toLowerCase()))return null;
                const locked=baseline.preferences?.some(x=>x.activity===p.activity&&x.level==='hard limit');
                const put=(v:Partial<typeof p>)=>amend({preferences:preferences.map((t,j)=>i===j?{...t,...v}:t)});
                return <div className="row" key={i}>
                    <label>Activity<input disabled={locked} maxLength={80} value={p.activity} onChange={e=>put({activity:e.target.value})}/></label>
                    <label>Stance<select disabled={locked} value={p.level} onChange={e=>put({level:e.target.value as typeof p.level})}>{StanceLevels.map(z=><option key={z}>{z}</option>)}</select></label>
                    {!locked&&<button onClick={()=>amend({preferences:preferences.filter((_,j)=>i!==j)})}>Remove preference</button>}
                </div>;
            })}
            <button disabled={preferences.length>=128} onClick={()=>{search('');amend({preferences:[...preferences,{activity:'',level:'neutral'}]});}}>Add preference</button>
        </fieldset>
        <fieldset className="stack"><legend>Firm limits</legend>
            {limits.map((v,i)=><div key={i} className="row"><label>Boundary<input disabled={baseline.limits?.includes(v)} value={v} maxLength={300} onChange={e=>amend({limits:limits.map((x,j)=>i===j?e.target.value:x)})}/></label>
                {!baseline.limits?.includes(v)&&<button onClick={()=>amend({limits:limits.filter((_,j)=>i!==j)})}>Remove boundary</button>}</div>)}
            <button disabled={limits.length>=40} onClick={()=>amend({limits:[...limits,'']})}>Add boundary</button>
        </fieldset>
    </details>;
}

type Props={b:CampaignListing;library:boolean;close:()=>void;launch:(s:SavedSetup)=>void};
export function NarratedSetup({b,library,close,launch}:Props){
    const box=useRef<HTMLDialogElement>(null),pending=useRef<AbortController|null>(null);
    const [work,setWork]=useState<Workshop>(),[list,showList]=useState(library);
    const [name,rename]=useState(b.title),[base,select]=useState<SavedSetup>(),[draft,set]=useState(empty);
    const [result,show]=useState<InterviewResult>({}),[busy,wait]=useState(''),[error,fail]=useState('');
    const [message,write]=useState(''),[history,remember]=useState<string[]>([]),[suggest,complete]=useState(false);
    const [question,ask]=useState('What would you like to change about the two of them or their circumstances?');
    function cancel(){pending.current?.abort();pending.current=null;wait('');}
    async function send(action:string){
        cancel();
        const job=pending.current=new AbortController();
        wait(action);fail('');
        try{
            const r=await call<InterviewResult>('POST','/campaigns/setup',null,{id:b.id,version:b.version,action,
                ...(action==='open'?{}:{draft}),
                ...(action==='ask'?{history,message,suggest}:{}),
                ...(action==='save'?{review:result.review,name,base:base&&{id:base.id,revision:base.revision}}:{})
            },undefined,undefined,job.signal);
            if(job.signal.aborted)return;
            if(r.error){fail(r.error);return;}
            if(r.workshop)setWork(r.workshop);
            if(r.saved){
                const saved={...r.saved,draft,name,prologue:result.prologue!,stories:base?.stories??[]};
                setWork(w=>w&&({...w,setups:[saved,...w.setups.filter(x=>x.id!==saved.id)]}));
                showList(true);
            }
            show(r);
        }catch{if(!job.signal.aborted)fail('Connection interrupted. Retry when ready.');}
        finally{if(pending.current===job){pending.current=null;wait('');}}
    }
    useEffect(()=>{
        const d=box.current!;d.showModal();void send('open');
        return ()=>{pending.current?.abort();d.close();};
    },[]);
    function edit(s?:SavedSetup,copy=false){
        select(copy?undefined:s);rename(s?s.name+(copy?' copy':''):b.title);
        set(s?.draft??empty());showList(false);fail('');show({});remember([]);write('');complete(false);
        ask('What would you like to change?');box.current?.scrollTo(0,0);
    }
    function revise(d:SetupDraft){set(d);show({});fail('');}
    function answer(changes:SetupDraft['values'],auto=false){
        const sources={...draft.sources};
        for(const key of Object.keys(changes))sources[key]=auto?'suggestion':'player';
        revise({...draft,values:{...draft.values,...changes},sources});
    }
    const proposal=result.suggestion;
    const title=list?'My Setups':'Customize';
    return <dialog className="page library stack" aria-labelledby="setup-heading" ref={box}
        style={{border:'1px solid var(--line)',borderRadius:16,background:'var(--surface)',color:'var(--ink)',width:'min(46rem,94vw)',maxHeight:'90dvh',overflow:'auto',overflowWrap:'anywhere'}}
        onCancel={e=>{e.preventDefault();if(!busy)close();else if(busy==='ask')cancel();}}>
        <div className="row"><h2 id="setup-heading">{title}</h2><button disabled={!!busy} onClick={close}>Close</button></div>
        <p>{b.title} · v{b.version}</p>
        {work&&list&&<>
            {result.saved&&<p role="status">Saved. Choose Launch to pick a role and world.</p>}
            {!work.setups.length&&<p>No saved setups for this edition yet.</p>}
            {work.setups.map(s=><article className="notice stack" key={s.id}>
                <h3>{s.name} · revision {s.revision}</h3>
                <details><summary>Prologue</summary><p style={{whiteSpace:'pre-wrap'}}>{s.prologue}</p></details>
                <div className="row"><button className="primary" onClick={()=>launch(s)}>Launch</button>
                    <button onClick={()=>edit(s)}>Edit</button><button onClick={()=>edit(s,true)}>Duplicate</button></div>
                {s.stories.map(t=><a key={t.id} href={'/stories/'+t.id}>Continue {t.title} · revision {t.revision}</a>)}
            </article>)}
            <button onClick={()=>edit()}>Customize preset</button>
        </>}
        {work&&!list&&<fieldset disabled={!!busy} className="stack" style={{minWidth:0}}>
            <legend>{base?'Edit revision '+base.revision:'From the preset'}</legend>
            <p>{work.premise}</p>
            <div className="notice stack">
                <h3>Talk with the narrator</h3>
                {history.length>0&&<details><summary>Earlier answers</summary>{history.slice(0,-1).map((s,i)=><p key={i}>{s}</p>)}</details>}
                <p>{question}</p>
                <label>Your answer<textarea rows={3} maxLength={4000} value={message} onChange={e=>{write(e.target.value);show({});}}/></label>
                <p>Ask sends the conversation and ordinary details to your story model. Leave private details in their own sections below. You can finish without a model.</p>
                <label><input type="checkbox" checked={suggest} onChange={e=>{complete(e.target.checked);show({});}}/>Suggest missing details without changing my choices</label>
                <button disabled={!message.trim()} onClick={()=>void send('ask')}>Ask narrator</button>
                {proposal&&<div className="stack" aria-live="polite">
                    {Object.entries(proposal.changes).map(([k,v])=>{
                        const t=work.topics.find(t=>t.key===k)!;
                        return <p key={k}>{t.group} · {t.label} · {draft.values[k]??t.initial} → {v}</p>;
                    })}
                    <p>{proposal.question}</p>
                    <div className="row"><button onClick={()=>{
                        answer(proposal.changes,suggest);remember([...history,message,proposal.question].slice(-12));
                        ask(proposal.question);write('');complete(false);
                    }}>{Object.keys(proposal.changes).length?'Apply changes':'Continue'}</button>
                    <button onClick={()=>show({})}>Dismiss</button></div>
                </div>}
            </div>
            <h3>Review or edit details</h3>
            {[...new Set(work.topics.map(t=>t.group))].map(g=><details key={g??'other'} className="stack">
                <summary>{g??'Other details'}</summary>
                {work.topics.filter(t=>t.group===g).map(f=>{
                    const v=draft.values[f.key]??f.initial;
                    const put=(x:string|number)=>answer({[f.key]:x});
                    return <div key={f.key} className="stack">
                        <label>{f.label}
                        {f.kind==='difficulty'?<select value={v} onChange={e=>put(Number(e.target.value))}>
                            <option value={1}>Easier</option><option value={2}>Standard</option><option value={3}>Harder</option>
                        </select>:f.kind==='choice'?<select value={v} onChange={e=>put(e.target.value)}>
                            {f.options?.map(x=><option key={x} value={x}>{x||'Unspecified'}</option>)}</select>
                        :f.kind==='text'?<textarea aria-label={f.label} rows={String(v).length>80?4:1} value={v} maxLength={f.max??1600} onChange={e=>put(e.target.value)}/>
                        :<input type={f.kind==='date'?'datetime-local':'number'} min={f.min} max={f.max} value={v} onChange={e=>put(f.kind==='number'&&e.target.value?Number(e.target.value):e.target.value)}/>}</label>
                        {draft.sources[f.key]&&<button onClick={()=>{
                            const values={...draft.values},sources={...draft.sources};delete values[f.key];delete sources[f.key];
                            revise({...draft,values,sources});
                        }}>Reset {draft.sources[f.key]==='player'?'my answer':'suggestion'}</button>}
                    </div>;
                })}
            </details>)}
            {Object.entries(work.profiles).map(([id,profile])=><PrivateFields key={id} baseline={profile}
                name={String(draft.values[id+'.name']??work.topics.find(t=>t.key===id+'.name')?.initial)}
                patch={draft.profiles[id]??{}} update={p=>revise({...draft,profiles:{...draft.profiles,[id]:p}})}/>)}
            {result.review&&<article className="notice stack">
                <h3>Your prologue</h3><p style={{whiteSpace:'pre-wrap'}}>{result.prologue}</p>
                {Object.keys(draft.values).length>0&&<details><summary>Review answers</summary>
                    {work.topics.filter(t=>Object.hasOwn(draft.values,t.key)).map(t=><p key={t.key}><strong>{t.group} {t.label}</strong> {draft.values[t.key]}</p>)}
                </details>}
                <p>Make corrections above or save to choose your role and world.</p>
                <label>Setup name<input maxLength={120} value={name} onChange={e=>rename(e.target.value)}/></label>
            </article>}
        </fieldset>}
        <div className="stack" style={{position:'sticky',bottom:0,background:'var(--surface)',paddingBlock:8}}>
            {error&&<p role="alert">{error}</p>}
            {busy&&<p role="status">{busy==='ask'?'Listening…':'Checking setup…'}</p>}
            {busy==='ask'&&<button onClick={cancel}>Cancel interview request</button>}
            {!work&&!busy&&<button onClick={()=>void send('open')}>Retry</button>}
            {work&&!list&&!busy&&<div className="row">
                {message.trim()&&!proposal&&<small>Only applied changes are included in the review.</small>}
                {result.review?<button className="primary" disabled={!name.trim()} onClick={()=>void send('save')}>Save setup</button>
                    :<button className="primary" disabled={!!proposal} onClick={()=>void send('review').then(()=>requestAnimationFrame(()=>box.current?.scrollTo(0,box.current.scrollHeight)))}>Finish and review</button>}
                <button onClick={close}>Cancel</button>
            </div>}
        </div>
    </dialog>;
}
