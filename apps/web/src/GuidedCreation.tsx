import { useEffect, useRef, useState } from 'react';
import { CreativeBrief, DraftSections, type CampaignListing, type CampaignResponse, type DraftAuthor, type DraftSection, type GuidedResult } from '@cn2/contracts';
import { call } from './protocol/api.ts';

const sections:DraftSection[]=['synopsis','world','cast','mechanics','opening'];
const titles={brief:'Brief',synopsis:'Synopsis',world:'World',cast:'Cast',mechanics:'Mechanics',opening:'Opening',review:'Review'};
type Step=keyof typeof titles;
const steps:Step[]=['brief',...sections,'review'];
type Draft=Partial<DraftSections>;
const blankPerson={name:'',role:'',pronouns:'',looks:'',about:'',manner:''};
const empty:DraftSections={
    synopsis:{title:'',description:'',guidance:''},world:{title:'',places:[{name:'',x:0,y:0}]},
    cast:{people:[blankPerson]},mechanics:{items:[],accounts:[],reminders:[]},opening:{text:''},
};
const briefLabels:Record<keyof CreativeBrief,string>={
    premise:'Premise (required)',tone:'Tone and style',world:'World and starting place',cast:'Player and supporting cast',
    boundaries:'Narrative boundaries',mechanics:'Mechanics and starting resources',opening:'Opening scene idea',
};

function Fields({section,draft,change}:{section:DraftSection;draft:Draft;change:(patch:Draft)=>void}) {
    const value={...empty,...draft};
    const text=(label:string,v:string,set:(x:string)=>void,max=80)=> <label>{label}
        {max>120?<textarea rows={max>2000?10:3} value={v} maxLength={max} onChange={e=>set(e.target.value)}/>:
            <input value={v} maxLength={max} onChange={e=>set(e.target.value)}/>}</label>;
    const number=(label:string,v:number,set:(x:number)=>void)=>
        <label>{label}<input type="number" value={Number.isNaN(v)?'':v} onChange={e=>set(e.target.valueAsNumber)}/></label>;
    function list<T>(label:string,rows:T[],set:(next:T[])=>void,initial:T,limit:number,
        fields:(r:T,edit:(patch:Partial<T>)=>void)=>React.ReactNode,min=0) {
        return <>{rows.map((r,i)=><fieldset className="stack" key={i}><legend>{label} {i+1}</legend>
            {fields(r,patch=>set(rows.map((x,k)=>k===i?{...x,...patch}:x)))}
            {rows.length>min&&<button onClick={()=>set(rows.filter((_,k)=>k!==i))}>Remove {label.toLowerCase()} {i+1}</button>}
        </fieldset>)}
        {rows.length<limit&&<button onClick={()=>set([...rows,initial])}>Add {label.toLowerCase()}</button>}</>;
    }
    const {synopsis,world,cast,mechanics,opening}=value;
    switch(section){
        case 'synopsis':return <>
            {text('Campaign title',synopsis.title,title=>change({synopsis:{...synopsis,title}}),120)}
            {text('Public description',synopsis.description,description=>change({synopsis:{...synopsis,description}}),2000)}
            {text('Narrator guidance',synopsis.guidance,guidance=>change({synopsis:{...synopsis,guidance}}),2000)}
        </>;
        case 'world':return <>
            <p>The first place is where everyone starts. Each place needs a distinct pair of map coordinates.</p>
            {text('World name',world.title,title=>change({world:{...world,title}}))}
            {list('Place',world.places,places=>change({world:{...world,places}}),{name:'',x:world.places.length,y:0},60,(p,set)=><>
                {text('Place name',p.name,name=>set({name}))}
                <div className="row">{number('Map X',p.x,x=>set({x}))}{number('Map Y',p.y,y=>set({y}))}</div>
            </>,1)}
        </>;
        case 'cast':return <>
            <p>The first character is the player. Use distinct names. If you change a name, check item ownership and the opening.</p>
            {list('Character',cast.people,people=>change({cast:{people}}),blankPerson,24,(p,set)=><>
                {text('Character name',p.name,name=>set({name}))}
                {text('Role',p.role,role=>set({role}))}
                {text('Pronouns',p.pronouns,pronouns=>set({pronouns}),30)}
                {text('Appearance',p.looks,looks=>set({looks}),2000)}
                {text('History, goals and ties',p.about,about=>set({about}),2000)}
                {text('Voice and manner',p.manner,manner=>set({manner}),1000)}
            </>,1)}
        </>;
        case 'mechanics':return <>
            <p>Optional starting state. You can leave these lists empty.</p>
            {list('Item',mechanics.items,items=>change({mechanics:{...mechanics,items}}),{name:'',owner:cast.people[0]!.name,worn:false},100,(item,set)=><>
                {text('Item name',item.name,name=>set({name}))}
                <label>Owner<select value={item.owner} onChange={e=>set({owner:e.target.value})}>
                    {!cast.people.some(c=>c.name===item.owner)&&<option value={item.owner}>Choose owner</option>}
                    {cast.people.map((c,i)=><option key={i}>{c.name}</option>)}
                </select></label>
                <label><input type="checkbox" checked={item.worn} onChange={e=>set({worn:e.target.checked})}/> Worn at the start</label>
            </>)}
            {list('Account',mechanics.accounts,accounts=>change({mechanics:{...mechanics,accounts}}),{name:'',cents:0},16,(a,set)=><>
                {text('Account name',a.name,name=>set({name}))}
                {number('Balance in cents',a.cents,cents=>set({cents}))}
            </>)}
            {list('Reminder',mechanics.reminders,reminders=>change({mechanics:{...mechanics,reminders}}),{title:'',at:''},32,(r,set)=><>
                {text('Reminder title',r.title,title=>set({title}))}
                <label>Due after the opening<input type="datetime-local" value={r.at} onChange={e=>set({at:e.target.value})}/></label>
            </>)}
        </>;
        case 'opening':return text('Exact opening message',opening.text,text=>change({opening:{text}}),12000);
    }
}

export function GuidedCreation({close,done}:{close:()=>void;done:(edition:CampaignListing)=>void}) {
    const [brief,setBrief]=useState<CreativeBrief>({premise:'',tone:'',cast:'',world:'',mechanics:'',opening:'',boundaries:''});
    const [author,setAuthor]=useState<DraftAuthor>({author:'',rights:'Private use',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,at:''});
    const [draft,setDraft]=useState<Draft>({mechanics:empty.mechanics});
    const [step,select]=useState<Step>('brief'),[locked,lock]=useState<DraftSection[]>([]),[undo,remember]=useState<Partial<Record<DraftSection,Draft>>>({});
    const [preview,show]=useState<GuidedResult>(),[error,fail]=useState(''),[busy,wait]=useState('');
    const flight=useRef<AbortController|null>(null),heading=useRef<HTMLHeadingElement>(null);
    useEffect(()=>()=>flight.current?.abort(),[]);
    const section=step==='brief'||step==='review'?null:step;
    const index=steps.indexOf(step);
    const fixed=section&&locked.includes(section);
    function reset(){show(undefined);fail('');}
    function change(patch:Draft){reset();setDraft({...draft,...patch});}
    function move(next:Step){select(next);fail('');heading.current?.focus();}
    async function submit(action:'generate'|'rehearse'|'install'){
        if(flight.current)return;
        const ac=new AbortController();
        flight.current=ac;
        wait(action);fail('');
        try{
            if(action==='install'){
                const r=await call<CampaignResponse>('POST','/campaigns',null,{action:'author',payload:preview?.payload,approve:preview?.approval});
                if(r.campaign&&!r.approval)done(r.campaign);
                else fail(r.error??'Rehearse again before installing.');
                return;
            }
            const existing={...draft};
            if(section&&!DraftSections.shape[section].safeParse(existing[section]).success)delete existing[section];
            const request=action==='generate'?{action,section,brief,at:author.at,locked,draft:existing}:{action,brief,author,draft};
            const r=await call<GuidedResult>('POST','/campaigns/guide',null,request,undefined,undefined,ac.signal);
            if(ac.signal.aborted)return;
            if(r.error)fail(r.error);
            else if(section&&r.proposal?.[section]){
                remember({...undo,[section]:draft});
                change({[section]:r.proposal[section]});
            }else if(action==='rehearse'&&r.approval)show(r);
            else fail('The response was incomplete. Your draft is unchanged.');
        }catch{fail(ac.signal.aborted?'Request cancelled. Your draft is unchanged.':action==='install'?'Unable to confirm installation. Retry the same approval.':'Unable to reach the server. Check the connection and draft size.');}
        finally{flight.current=null;wait('');}
    }
    const active=section?draft[section]:undefined;
    const ready=section?DraftSections.shape[section].safeParse(active).success:
        step==='brief'?CreativeBrief.safeParse(brief).success&&!!author.at&&!!author.author.trim()&&!!author.rights.trim()&&!!author.timezone.trim():
        DraftSections.safeParse(draft).success;
    return <section className="stack notice" aria-label="Guided creation">
        <h3 tabIndex={-1} ref={heading}>{index+1} of {steps.length} · {titles[step]}</h3>
        <p>Private draft in this tab. Install it before leaving to keep it. Generation sends your brief, start time and drafted sections to the configured creation model. Use details safe for players. Keep secrets and keys out.</p>
        <fieldset disabled={!!busy} className="stack"><legend>Open-ended campaign</legend>
            <div className="row">{steps.map(s=><button key={s} aria-current={s===step?'step':undefined} disabled={step===s} onClick={()=>move(s)}>{titles[s]}</button>)}</div>
            {step==='brief'&&<>
                <p>Draft each section yourself or ask for a proposal. The author and rights fields stay out of generation.</p>
                <label>Author<input maxLength={120} value={author.author} onChange={e=>{reset();setAuthor({...author,author:e.target.value});}}/></label>
                <label>Rights or licence<input maxLength={120} value={author.rights} onChange={e=>{reset();setAuthor({...author,rights:e.target.value});}}/></label>
                <label>Starting date and time<input type="datetime-local" value={author.at} onChange={e=>{reset();setAuthor({...author,at:e.target.value});}}/></label>
                <label>Time zone<input value={author.timezone} onChange={e=>{reset();setAuthor({...author,timezone:e.target.value});}}/></label>
                {(Object.keys(briefLabels) as (keyof CreativeBrief)[]).map(k=><label key={k}>{briefLabels[k]}
                    <textarea rows={2} maxLength={2000} value={brief[k]} onChange={e=>{reset();setBrief({...brief,[k]:e.target.value});}}/></label>)}
            </>}
            {section&&<>
                <div className="row">
                    <button disabled={!!fixed||!brief.premise.trim()||!author.at}
                        onClick={()=>void submit('generate')}>{active&&ready?'Regenerate':'Generate'} {titles[section].toLowerCase()}</button>
                    <button disabled={!undo[section]||!!fixed} onClick={()=>{
                        const before=undo[section]![section],next={...draft,[section]:before},history={...undo};
                        if(!before)delete next[section];
                        delete history[section];remember(history);reset();setDraft(next);
                    }}>Undo generation</button>
                    <button disabled={!ready&&!fixed} onClick={()=>lock(fixed?locked.filter(s=>s!==section):[...locked,section])}>{fixed?'Unlock':'Lock'} section</button>
                </div>
                <fieldset className="stack" disabled={!!fixed}><legend>{titles[section]}{fixed?' (locked)':''}</legend>
                    <Fields section={section} draft={draft} change={change}/>
                </fieldset>
            </>}
            {step==='review'&&<>
                <h4>{draft.synopsis?.title}</h4>
                <p>{draft.synopsis?.description}</p>
                <p>{author.author} · {author.rights}</p>
                <p>{draft.world?.title} · {draft.world?.places[0]?.name} · {author.at} {author.timezone}</p>
                <p>Present at the start · {draft.cast?.people.map(c=>c.name).join(', ')}</p>
                <p style={{whiteSpace:'pre-wrap'}}>{draft.opening?.text}</p>
                {!ready&&<p>Check these sections before rehearsing · {sections.filter(s=>!DraftSections.shape[s].safeParse(draft[s]).success).map(s=>titles[s]).join(', ')}</p>}
                <button disabled={!ready} onClick={()=>void submit('rehearse')}>Rehearse initialization</button>
                {preview?.approval&&<>
                    <p role="status">{preview.summary}</p>
                    <details><summary>Review full private payload</summary><pre style={{whiteSpace:'pre-wrap'}}>{JSON.stringify(preview.payload,null,2)}</pre></details>
                    <button className="primary" onClick={()=>void submit('install')}>Approve and install</button>
                </>}
            </>}
            <div className="row">{index>0&&<button onClick={()=>move(steps[index-1]!)}>Previous</button>}
                {step!=='review'&&<button className="primary" disabled={!ready} onClick={()=>move(steps[index+1]!)}>Next · {titles[steps[index+1]!]}</button>}
                <button onClick={()=>{if(confirm('Discard this private draft?'))close();}}>Discard draft</button></div>
        </fieldset>
        {busy&&<p role="status">{busy==='install'?'Installing…':busy==='rehearse'?'Rehearsing…':'Generating…'}</p>}
        {busy==='generate'&&<button onClick={()=>flight.current?.abort()}>Cancel generation</button>}
        {error&&<p role="alert">{error}</p>}
    </section>;
}
