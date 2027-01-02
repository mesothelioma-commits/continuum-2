// A closed, deterministic evaluation. No Ports, story, review queue or writable world.
import { canonical, plan, replay, type HistoryEvent, type Operation } from '@cn2/core';
import { CATALOG, promptSections, sceneFrame } from '@cn2/modules';
import type { TrackerTrial } from '@cn2/contracts';
import { AI_DEFAULTS, type Director, type Scene } from './director.ts';
import { stageTurn } from './stage.ts';

const op=(kind:string,payload:object):Operation=>({
    kind,payload,schema:CATALOG.modules.filter(m=>m.commands[kind]).at(-1)!.commands[kind]!.schema
});
const advance=(minutes:number)=>op('clock.advance',{minutes});
const give=op('item.give',{item:'blue mug',to:'Sam Reed'});
const tasks=[
    {task:'Unchanged scene',reply:'The kitchen is quiet.',expected:[]},
    {task:'Explicit duration',reply:'They wait seven minutes.',expected:[advance(7)]},
    {task:'Future intention',reply:'“I could give you the blue mug tomorrow,” Robin says.',expected:[]},
    {task:'Completed handoff',reply:'Robin gives the blue mug to Sam Reed.',expected:[give]},
    {task:'Cancelled handoff',reply:'Robin nearly hands Sam the blue mug but keeps it instead.',expected:[]},
    {task:'Ordered changes',reply:'They wait three minutes. Robin gives the blue mug to Sam Reed.',expected:[advance(3),give]},
];

function synthetic():Scene {
    const bundle=[...new Set(CATALOG.modules.map(m=>m.id))].map(id=>({id,version:CATALOG.versions(id).at(-1)!}));
    const events:HistoryEvent[]=[{id:'seed',seq:1,body:{type:'modules.changed',action:'set',bundle}}];
    let n=0;
    const seeded=plan(CATALOG,bundle,replay(CATALOG,events).world,{actorId:null,role:'owner',newId:()=>'fixture-'+(++n),ops:[
        op('actor.create',{name:'Sam Reed'}),op('actor.create',{name:'Robin Vale'}),op('place.create',{name:'Kitchen'}),
        op('place.move',{actor:'Sam Reed',to:'Kitchen'}),op('place.move',{actor:'Robin Vale',to:'Kitchen'}),
        op('scene.player',{actor:'Sam Reed'}),op('clock.begin',{at:'2026-03-02T15:01'}),
        op('item.create',{name:'blue mug',holder:{kind:'carried',ref:'Robin Vale'},owner:'Robin Vale'}),
    ]});
    if(!seeded.ok) throw new Error('The synthetic tracker fixture is invalid.');
    events.push({id:'open',seq:2,body:{type:'module',ops:[...seeded.ops],events:[...seeded.events]}});
    const state=replay(CATALOG,events), player='I watch.';
    return {storyId:'synthetic',branchId:'trial',attemptId:null,head:2,events,state,player,lines:[],notes:[],
        settings:AI_DEFAULTS,frame:sceneFrame(CATALOG,bundle,state.world),sections:promptSections(CATALOG,bundle,state.world,{recent:player})};
}

async function score(d:Director,t:typeof tasks[number],signal:AbortSignal) {
    const scene=synthetic(), start=performance.now();
    const result=await d.track(scene,t.reply,signal);
    signal.throwIfAborted();
    const step=result.trace.steps.at(-1), receipt=step?.receipt;
    let n=0;
    const staged=result.kind==='read' ? stageTurn(scene,t.reply,result.candidates,result.findings,()=>'trial-'+(++n)) : null;
    const proposed=result.kind==='read'?result.candidates:[];
    const grounded=proposed.filter(({op,quote},i)=>quote.trim() && t.reply.includes(quote) &&
        t.expected[i] && canonical(op)===canonical(t.expected[i])).length;
    const actual=staged?.ops??[];
    const same=actual.filter((x,i)=>t.expected[i] && canonical(x)===canonical(t.expected[i])).length;
    const held=(staged?.refused.length??0)+(result.kind==='read'?result.findings.length:0);
    return {
        proposed:step?.proposed??0,expected:t.expected.length,grounded,matched:same,missed:t.expected.length-same,extra:actual.length-same,held,
        invalid:result.kind!=='read'||!!result.partial||!!step?.dropped.length,
        ms:Math.round(performance.now()-start),attempts:receipt?.attempts??0,
        input:receipt?.usage?.input??null,output:receipt?.usage?.output??null,costMicros:receipt?.costMicros??null,
    };
}

export async function trackerTrial(current:Director,candidate:Director,signal:AbortSignal):Promise<TrackerTrial> {
    const cases:TrackerTrial['cases']=[];
    for(const t of tasks) {
        signal.throwIfAborted();
        const a=await score(current,t,signal);
        const b=await score(candidate,t,signal);
        cases.push({task:t.task,current:a,candidate:b});
    }
    return {version:1,cases,passed:cases.every(({candidate:c})=>!c.invalid && c.proposed===c.expected && c.grounded===c.expected && !(c.extra+c.missed+c.held))};
}
