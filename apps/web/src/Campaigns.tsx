import { useEffect, useRef, useState } from 'react';
import { NarratedSetup } from './NarratedSetup.tsx';
import { GuidedCreation } from './GuidedCreation.tsx';
import type { SavedSetup, WorldIndex, WorldEdition, CampaignListing as Edition, CampaignSetup, CampaignResponse, CampaignInstance, LibraryItem } from '@cn2/contracts';
import { call, readLibrary, template, templates, studio } from './protocol/api.ts';

const catalog=()=>call<Edition[]>('GET','/campaigns',null);
const send=(body:unknown)=>call<CampaignResponse>('POST','/campaigns',null,body);
const start=(id:string)=>location.assign('/stories/'+id);
const fresh=(b:Edition,test=false):CampaignSetup=>({
    id:b.id,version:b.version,title:b.title,key:crypto.randomUUID(),legacy:b.legacy,test,
    player:b.cast.find(r=>r.playable)!.id,variants:{...b.pairings[0]?.versions},edits:{},settings:{},optional:[],
});
function Details({b}:{b:Edition}) {
    return <>
        {b.cover && <img alt="" src={b.cover} style={{maxWidth:'100%',maxHeight:180}}/>}
        <h3>{b.title} · v{b.version}</h3>
        <p>{b.description}</p>
        <p>{b.author} · {b.rights} · {b.legacy?'Limited scenario v1':b.authoring?'Author edition':'Play edition'}</p>
        <p>{b.world.title} v{b.world.version} · {b.location} · {b.at.replace('T',' ')} {b.world.timezone}</p>
        <p>Play as {b.cast.filter(r=>r.playable).map(r=>r.label).join(', ')}. {b.problem||'Compatible'}</p>
        {b.legacy && <p>Starts with visible locations, cast and first objective. Branch choices stay in scene rehearsal. The scenario day counts from 1 January 2000 at 09:00 UTC.</p>}
        <details><summary>Required modules ({b.modules.length})</summary><p>{b.modules.map(m=>m.id+' '+m.version).join(', ')}</p></details>
    </>;
}
function Setup({b,test,close,restart,saved}:{saved?:SavedSetup|undefined;b:Edition;test:boolean;close:()=>void;restart?:string|undefined}) {
    const box=useRef<HTMLDialogElement>(null);
    const initial=()=>({...fresh(b,test),...(saved?{title:saved.name,savedSetup:{id:saved.id,revision:saved.revision}}:{})});
    const [x,set]=useState<CampaignSetup>(initial), [people,list]=useState<LibraryItem[]>([]);
    const [busy,wait]=useState(false),[problem,fail]=useState(''),[summary,show]=useState('');
    const inFlight=useRef(false);
    useEffect(()=>{const d=box.current!; d.showModal(); void readLibrary().then(l=>list(l.items.filter(i=>i.kind==='persona'&&!i.archived)),()=>fail('Library unavailable.'));return ()=>d.close();},[]);
    useEffect(()=>{
        let current=true;
        const timer=setTimeout(()=>void send({action:'preview',setup:x}).then(r=>{if(current){show(r.summary??'');fail(r.error??'');}},()=>{if(current) fail('Preview unavailable.');}),220);
        return ()=>{current=false;clearTimeout(timer);};
    },[x]);
    function change(patch:Partial<CampaignSetup>) {show('');fail('');set({...x,...patch,key:crypto.randomUUID()});}
    async function launch() {
        if(inFlight.current) return;
        inFlight.current=true;wait(true);
        try {
            const r=await send({action:'launch',setup:{...x,restart}});
            if(r.story) {start(r.story);return;}
            fail(r.error??'Unable to start.');
        } catch {fail('Connection interrupted. Retry without changing the setup to recover the same story.');}
        inFlight.current=false;wait(false);
    }
    const display=(r:Edition['cast'][number])=>b.customizable?String(saved?.draft.values[r.id+'.name']??r.variants[0]!.card.name):r.label;
    const chosen=b.cast.find(r=>r.id===x.player)!;
    const persona=people.find(p=>p.id===x.persona?.id);
    return <dialog ref={box} aria-labelledby="launch-title" className="page library stack" style={{border:'1px solid var(--line)',borderRadius:16,background:'var(--surface)',color:'var(--ink)',maxHeight:'90dvh',width:'min(44rem,94vw)',overflow:'auto',overflowWrap:'anywhere'}} onCancel={e=>{e.preventDefault();if(!busy)close();}}>
        <h2 id="launch-title">{test?'Full simulation playtest':'Start Campaign'}</h2>
        <Details b={b}/>
        {restart && <p>A successful restart replaces only this disposable playtest.</p>}
        <fieldset className="stack" disabled={busy}><legend>Starting setup</legend>
            <label>Story name<input value={x.title} maxLength={120} onChange={e=>change({title:e.target.value})}/></label>
            <label>Player role<select value={x.player} onChange={e=>change({player:e.target.value,persona:undefined,edits:{}})}>
                {b.cast.filter(r=>r.playable).map(r=><option key={r.id} value={r.id}>{display(r)}</option>)}</select></label>
            {chosen.persona && <label>Library persona<select value={x.persona?.id??''} onChange={e=>{
                const p=people.find(i=>i.id===e.target.value);change({persona:p?{id:p.id,version:p.version}:undefined,edits:{}});
            }}><option value="">Campaign default</option>{people.map(p=><option key={p.id} value={p.id}>{p.body.title} v{p.version}</option>)}</select></label>}
            {!!b.pairings.length && <label>Pairing<select onChange={e=>change({variants:b.pairings[Number(e.target.value)]!.versions,edits:{},answers:{}})} value={b.pairings.findIndex(p=>Object.entries(p.versions).every(([k,v])=>x.variants[k]===v))}>
                {b.pairings.map((p,i)=><option key={i} value={i}>{p.name}</option>)}</select></label>}
            <h3>Starting cast</h3>
            {b.customizable?<p>{b.cast.map(display).join(', ')}</p>:b.cast.map(r=>{
                const v=r.variants.find(v=>v.id===x.variants[r.id])??r.variants[0]!;
                const portrait=v.portrait??r.portrait;
                return <details key={r.id}><summary>{r.label} · {v.card.name}</summary>
                    {portrait && <img src={portrait} alt={r.label} width={100}/>}
                    <p>{v.card.title} {v.card.pronouns} {v.card.looks}</p>
                    {r.variants.length>1 && !b.pairings.length && <label>Version for {r.label}<select value={v.id} onChange={e=>change({variants:{...x.variants,[r.id]:e.target.value},answers:{...x.answers,[r.id]:{}},edits:{...x.edits,[r.id]:{}}})}>
                        {r.variants.map(a=><option key={a.id} value={a.id}>{a.card.title}</option>)}</select></label>}
                    {!r.editable.length && !r.fields?.length && <p>Fixed by the author</p>}
                    {r.fields?.map(f=>{
                        const current=x.answers?.[r.id]?.[f.id]??v.defaults?.[f.id]??f.initial;
                        const update=(value:string|number|boolean)=>change({answers:{...x.answers,[r.id]:{...x.answers?.[r.id],[f.id]:value}}});
                        return <label key={f.id}>{f.label}
                            {f.kind==='toggle'?<input type="checkbox" checked={!!current} onChange={e=>update(e.target.checked)}/>:
                             f.kind==='choice'?<select value={String(current)} onChange={e=>update(e.target.value)}>{f.choices?.map(a=><option key={a}>{a}</option>)}</select>:
                             f.kind==='long'?<textarea value={String(current)} maxLength={f.max??4000} onChange={e=>update(e.target.value)}/>:
                             <input type={f.kind==='number'?'number':'text'} value={String(current)} min={f.min} max={f.max} onChange={e=>update(f.kind==='number'?Number(e.target.value):e.target.value)}/>}
                        </label>;
                    })}
                    {r.editable.map(k=>{
                        const source=r.id===x.player&&persona&&'name' in persona.body?persona.body:v.card;
                        const value=x.edits[r.id]?.[k]??source[k]??'';
                        const update=(s:string)=>change({edits:{...x.edits,[r.id]:{...x.edits[r.id],[k]:k==='age'?Number(s):s}}});
                        return <label key={k}>{r.label} {k}{k==='gender'?<select value={value} onChange={e=>update(e.target.value)}><option value="" disabled>Select</option>{['woman','man','nonbinary'].map(g=><option key={g}>{g}</option>)}</select>
                            :<input type={k==='age'?'number':'text'} value={value} onChange={e=>update(e.target.value)}/>}</label>;
                    })}
                </details>;
            })}
            <label>World instance<select value={x.share?x.share.id??'new':''} onChange={e=>change({share:e.target.value==='new'?{mode:'shared'}:e.target.value?{id:e.target.value,mode:'readonly'}:undefined})}>
                <option value="">New isolated instance</option>
                {!test && b.world.shared && <option value="new">Create a shared instance</option>}
                {!test && b.worlds.map(w=><option key={w.id} value={w.id}>{w.name} · {w.id.slice(0,8)}</option>)}
            </select></label>
            {x.share?.id && <label><input type="checkbox" checked={x.share.mode==='readonly'} onChange={e=>change({share:{...x.share!,mode:e.target.checked?'readonly':'shared'}})}/>Read only from shared world</label>}
            {b.optional.map(m=><label key={m.id}><input type="checkbox" checked={x.optional.includes(m.id)} onChange={e=>change({optional:e.target.checked?[...x.optional,m.id]:x.optional.filter(i=>i!==m.id)})}/> Add {m.id} {m.version}</label>)}
            <details><summary>Campaign settings</summary>
            <p>Model connections stay unchanged. Unspecified settings inherit your usual preset.</p>
            {Object.entries({...b.preset,...x.settings}).filter(([,v])=>!String(v).includes('@{')).map(([k,v])=><p key={k}>{k} · {String(v)}</p>)}
            {b.overrides.map(k=>{
                const value=x.settings[k]??b.preset[k];
                return <label key={k}>{k}{['track','review','background','edit'].includes(k)?
                    <input type="checkbox" checked={!!value} onChange={e=>change({settings:{...x.settings,[k]:e.target.checked}})}/>:
                    <input value={String(value??'')} onChange={e=>change({settings:{...x.settings,[k]:k==='words'?e.target.value.split(',').map(Number):k==='style'?e.target.value:Number(e.target.value)}})}/>}</label>;
            })}</details>
            <button type="button" onClick={()=>set(initial())}>{saved?'Reset launch options':'Reset to campaign defaults'}</button>
        </fieldset>
        {problem && <p role="alert">{problem}</p>}
        <p role="status">{busy?'Creating story...':summary||(!problem?'Checking setup...':'')}</p>
        <div className="row" style={{position:'sticky',bottom:0,background:'var(--surface)',paddingBlock:8,borderTop:'1px solid var(--line)'}}><button className="primary" disabled={!summary||busy} onClick={()=>void launch()}>{test?'Launch playtest':'Start Campaign'}</button>
            <button disabled={busy} onClick={close}>Cancel</button></div>
    </dialog>;
}
function EditPackage({source,done,close}:{source?:string;done:(b:Edition)=>void;close:()=>void}) {
    const [body,set]=useState(source??''),[file,setFile]=useState<unknown>(),[result,show]=useState<CampaignResponse>(),[busy,wait]=useState(false);
    async function preview(approve?:string) {
        wait(true);
        try {
            const r=await send(file?{action:'install',file,approve}:{action:'author',payload:JSON.parse(body),approve});
            if(approve && r.campaign) done(r.campaign);
            else show(r);
        } catch { show({error:'Check the JSON format and the 16 MiB package limit.'}); }
        finally {wait(false);}
    }
    function download() {
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([JSON.stringify(result!.file)],{type:'application/json'}));
        a.download='edition.campaign.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
    }
    return <fieldset disabled={busy} className="stack"><legend>Install or author a full campaign</legend>
        <label>Campaign file<input type="file" accept=".json" onChange={async e=>{
            const f=e.target.files?.[0]; if(!f) return;
            show(undefined);setFile(undefined);set('');
            if(f.size>16*1024*1024){show({error:'File exceeds 16 MiB.'});return;}
            try { const data=JSON.parse(await f.text());setFile(data);set(f.name); }
            catch{show({error:'Invalid JSON file.'});}
        }}/></label>
        {file?<p>{body}</p>:<label>Author payload (campaign@2 JSON)<textarea rows={10} value={body} onChange={e=>{set(e.target.value);show(undefined);}}/></label>}
        <button disabled={!body} onClick={()=>void preview()}>Validate campaign</button>
        {result?.error && <p role="alert">{result.error}</p>}
        {result?.campaign && <><Details b={result.campaign}/><p>{result.summary}</p>
            {result.file!==undefined && <button onClick={download}>Download {result.campaign.authoring?'private author':'play'} package</button>}
            <button className="primary" onClick={()=>void preview(result.approval)}>Approve and install</button></>}
        <button onClick={close}>Cancel</button>
    </fieldset>;
}
export function Campaigns({studio=false,saved}:{studio?:boolean;saved?:string}) {
    const [interview,open]=useState<{b:Edition;library:boolean}>();
    const [creating,create]=useState(false);
    const [guiding,guide]=useState(false);
    const [items,list]=useState<Edition[]>([]),[selected,choose]=useState<{b:Edition;test:boolean;saved?:SavedSetup}>(),[error,fail]=useState('');
    const [installed,done]=useState<Edition>(),[edit,write]=useState<string>(),[versions,setVersions]=useState<Record<string,number>>({});
    const refresh=()=>catalog().then(xs=>{list(xs);if(saved)done(xs.find(x=>x.id===saved&&x.legacy));
        const again=new URLSearchParams(location.search).get('again');
        const match=xs.find(x=>x.id+'-'+x.version+'-'+String(x.legacy)===again);
        if(match) choose({b:match,test:false});},()=>fail('Campaigns unavailable.'));
    useEffect(()=>{void refresh();},[saved]);
    async function author(b:Edition) {
        try {
            const r=await send({action:'edit',id:b.id,version:b.version});
            if(!r.file) {fail('Edition unavailable.');return;}
            write(JSON.stringify({...r.file,version:Math.max(...items.filter(e=>e.id===b.id).map(e=>e.version),b.version)+1},null,2));
            done(undefined);
        } catch {fail('Could not load edition.');}
    }
    const controls=(b:Edition)=><div className="row">
        <button type="button" className="primary" disabled={!!b.problem} onClick={()=>choose({b,test:false})}>{b.customizable?'Play Preset':'Start Campaign'}</button>
        {b.customizable&&<><button type="button" onClick={()=>open({b,library:false})}>Customize</button>
            <button type="button" onClick={()=>open({b,library:true})}>My Setups</button></>}
        <button type="button" disabled={!!b.problem} onClick={()=>choose({b,test:true})}>Playtest</button>
        {b.authoring && (b.legacy?<a href={'/library/campaigns?scenario='+b.id}>Edit</a>:<button type="button" onClick={()=>void author(b)}>Edit</button>)}
    </div>;
    const groups=[...new Set(items.map(b=>String(b.legacy)+b.id))];
    return <section className="stack" aria-label="Campaigns">
        <h2>{studio?'Full campaigns':'Campaigns'}</h2>
        {error && <p role="alert">{error}</p>}
        {installed && <div className="notice stack"><p role="status">Ready to play · {installed.title}</p>{controls(installed)}
            <a href="/library">Return to Library</a>
            {installed.authoring && <button onClick={()=>installed.legacy?done(undefined):void author(installed)}>Continue Editing</button>}</div>}
        {studio && edit===undefined && !creating && !guiding && <button type="button" onClick={()=>guide(true)}>Guided campaign creation</button>}
        {guiding && <GuidedCreation close={()=>guide(false)} done={b=>{guide(false);done(b);void refresh();}}/>}
        {studio && edit===undefined && !guiding && <button type="button" onClick={()=>create(!creating)}>{creating?'Close campaign builder':'New full campaign'}</button>}
        {creating && <FromLibrary edit={text=>{create(false);write(text);}}/>}
        {guiding?null:edit!==undefined?<EditPackage key={edit} source={edit} close={()=>write(undefined)} done={b=>{write(undefined);done(b);void refresh();}}/>:
            <button type="button" onClick={()=>write('')}>Install campaign</button>}
        {!groups.length && <p>Choose an approved campaign file or create one in Campaign Studio.</p>}
        {groups.map(key=>{
            const matches=items.filter(b=>String(b.legacy)+b.id===key);
            const b=matches.find(x=>x.version===versions[key])??matches[0]!;
            return <article key={key} className="stack notice" style={{overflowWrap:'anywhere'}}>
                <Details b={b}/>
                <details><summary>View Details</summary><p>{b.cast.map(c=>c.label+' · '+c.variants[0]?.card.name).join(', ')}</p><p>{b.world.shared?'Supports shared and isolated play':'Isolated play'}</p></details>
                <label>Manage Versions<select value={b.version} onChange={e=>setVersions({...versions,[key]:Number(e.target.value)})}>{matches.map(m=><option key={m.version} value={m.version}>Version {m.version}</option>)}</select></label>
                {controls(b)}
            </article>;
        })}
        {interview&&<NarratedSetup {...interview} close={()=>open(undefined)} launch={s=>{open(undefined);choose({b:interview.b,test:false,saved:s});}}/>}
        {selected && <Setup saved={selected.saved} b={selected.b} test={selected.test} close={()=>choose(undefined)}/>}
    </section>;
}

export function InstanceTools({id,client,head}:{id:string;client:import('./protocol/story.ts').StoryClient;head:string}) {
    const [loaded,setLoaded]=useState('');
    const [recall,showRecall]=useState(false);
    const [notes,setNotes]=useState<{at:string;text:string}[]>([]);
    useEffect(()=>{
        let active=true;
        setNotes([]);
        if(recall)void call<{at:string;text:string}[]>('GET','/stories/'+id+'/private-recall',null)
            .then(rows=>{if(active)setNotes(rows);},()=>{if(active)fail('Private recall unavailable.');});
        return ()=>{active=false;};
    },[id,head,recall]);
    const [menu,update]=useState<{choices:string[];actions:string[];updates?:string[]}>({choices:[],actions:[]});
    const [run,set]=useState<CampaignInstance|null>(null),[issue,fail]=useState(''),[inspect,show]=useState(''),[b,select]=useState<Edition>();
    useEffect(()=>{
        let active=true;
        void call<{run:CampaignInstance|null;choices:string[];actions:string[];updates?:string[]}>('GET','/stories/'+id+'/campaign',null)
            .then(r=>{if(active){set(r.run);if(r.run) update(r);setLoaded(id+head);}},()=>fail('Campaign status unavailable.'));
        return ()=>{active=false;};
    },[id,head]);
    if(!run || loaded!==id+head) return issue?<p>{issue}</p>:null;
    async function act(action:string) {
        try {
            if(action==='restart'){
                const found=(await catalog()).find(x=>x.id===run!.id&&x.version===run!.version&&x.legacy===run!.legacy);
                if(!found) fail('Original edition unavailable.');else select(found);
                return;
            }
            if(action==='discard'&&!confirm('Permanently discard this playtest?'))return;
            const r=await send({action,story:id});
            if(r.error) fail(r.error);
            else if(action==='discard') location.assign('/');
            else if(action==='keep') {set({...run!,test:false});show('');}
            else show(JSON.stringify(r.inspection,null,2));
        } catch {fail('Request failed. Reload to confirm.');}
    }
    return <section className="stack">
        <h3>{run.test?'Simulation playtest':'Campaign'} · v{run.version}</h3>
        <p>{run.timezone}</p>
        {menu.updates?.map((line,i)=><p key={i}>{line}</p>)}
        <button onClick={()=>showRecall(!recall)}>{recall?'Close private recall':'Private world recall'}</button>
        {recall && (notes.length?notes.map((n,i)=><p key={i}>{n.at} · {n.text}</p>):<p>No eligible records.</p>)}
        {menu.choices.map((label,i)=><button key={'c'+i} onClick={()=>void client.campaignMove('choice',i,head)}>{label}</button>)}
        {menu.actions.map((label,i)=><button key={'a'+i} onClick={()=>void client.campaignMove('action',i,head)}>{label}</button>)}
        <button onClick={()=>void act('restart')}>{run.test?'Restart playtest':'Start Again'}</button>
        {run.test && <>
            {run.authoring && <button onClick={()=>inspect?show(''):void act('inspect')}>{inspect?'Close inspection':'Inspect simulation'}</button>}
            {inspect && <pre style={{maxHeight:'40vh',overflow:'auto'}}>{inspect}</pre>}
            <button onClick={()=>void act('keep')}>Save as normal story</button>
            <button onClick={()=>void act('discard')}>Discard playtest</button>
        </>}
        {issue && <p role="alert">{issue}</p>}
        {b && <Setup b={b} test={run.test} restart={run.test?id:undefined} close={()=>select(undefined)}/>}
    </section>;
}

/** A reviewed starting document. References are copied at the chosen editions. */
function FromLibrary({edit}:{edit:(body:string)=>void}) {
    const [items,list]=useState<LibraryItem[]>([]),[worlds,show]=useState<WorldIndex>([]),[world,set]=useState<WorldEdition>();
    const [issue,fail]=useState(''),[busy,wait]=useState(false);
    useEffect(()=>{void Promise.all([readLibrary(),templates()]).then(([l,w])=>{list(l.items.filter(i=>!i.archived));show(w);},()=>fail('Library unavailable.'));},[]);
    const place=world?.body.places.filter(p=>!p.hidden);
    async function create(data:FormData) {
        wait(true);
        try {
            const pick=(k:string)=>String(data.get(k)??'').trim();
            const catalog=await studio();
            const person=items.find(i=>i.id===pick('persona'));
            const others=items.filter(i=>data.getAll('cast').includes(i.id));
            const preset=items.find(i=>i.id===pick('preset'));
            const location=pick('place');
            const cast=[person,...others].map((c,i)=>({
                id:'role-'+i,label:c?.body.title??'Player',playable:!i,persona:!i,editable:i?[]:['name','pronouns','looks'],
                variants:[{id:'default',card:c?{...c.body,note:''}:{name:pick('name')||'Player',title:'Player'}}],
            }));
            const places=place??[{name:location}];
            const payload={format:'continuum-2/campaign@2',id:crypto.randomUUID(),version:1,title:pick('title'),author:pick('author'),
                rights:pick('rights'),description:pick('description'),publication:'author',at:pick('at'),location,
                world:{id:world?.id??crypto.randomUUID(),version:world?.version??1,title:world?.body.title??location,
                    timezone:pick('timezone'),shared:data.has('shared'),
                    operations:places.map(p=>({kind:'place.create',payload:{name:p.name}}))},
                cast,modules:catalog.catalog.map(m=>({id:m.id,version:m.versions.at(-1)})),
                operations:cast.map(r=>({kind:'place.move',payload:{actor:'@{'+r.id+'}',to:location}})),
                opening:String(data.get('opening')??''),preset:preset&&'values' in preset.body?preset.body.values:{},
            };
            edit(JSON.stringify(payload,null,2));
        } catch {fail('Could not prepare the campaign.');}
        finally {wait(false);}
    }
    return <form className="stack" onSubmit={e=>{e.preventDefault();void create(new FormData(e.currentTarget));}}>
        <fieldset className="stack" disabled={busy}><legend>Open-ended campaign</legend>
        <label>Campaign title<input name="title" required maxLength={120}/></label>
        <label>Author<input name="author" required maxLength={120}/></label>
        <label>Rights or licence<input name="rights" required defaultValue="Private use"/></label>
        <label>Public description<textarea name="description" maxLength={4000}/></label>
        <label>World edition<select value={world?.id??''} onChange={async e=>{
            const w=worlds.find(w=>w.id===e.target.value);
            try {set(w?await template(w.id,w.version):undefined);}catch{fail('Could not load world.');}
        }}><option value="">Single location</option>{worlds.map(w=><option key={w.id} value={w.id}>{w.title} v{w.version}</option>)}</select></label>
        {place && <p>Copies visible places only. Add routes, residents and rules as native commands when reviewing the payload.</p>}
        <label>Opening location{place?<select name="place" required>{place.map(p=><option key={p.id}>{p.name}</option>)}</select>:<input name="place" required maxLength={100}/>}</label>
        <label>Starting date and time<input type="datetime-local" name="at" required/></label>
        <label>Time zone<input name="timezone" defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone} required/></label>
        <label><input name="shared" type="checkbox"/> Allow compatible shared worlds</label>
        <label>Starting persona<select name="persona"><option value="">New player</option>
            {items.filter(i=>i.kind==='persona').map(i=><option key={i.id} value={i.id}>{i.body.title} v{i.version}</option>)}</select></label>
        <label>New player name<input name="name" maxLength={80}/></label>
        {items.filter(i=>i.kind==='card').map(i=><label key={i.id}><input type="checkbox" name="cast" value={i.id}/>Include {i.body.title} v{i.version}</label>)}
        <label>Writing preset<select name="preset"><option value="">Use story defaults</option>
            {items.filter(i=>i.kind==='preset').map(i=><option key={i.id} value={i.id}>{i.body.title} v{i.version}</option>)}</select></label>
        <label>Opening message<textarea name="opening" rows={5} maxLength={50000}/></label>
        <button type="submit">Review campaign payload</button>{issue && <p role="alert">{issue}</p>}
        </fieldset>
    </form>;
}
