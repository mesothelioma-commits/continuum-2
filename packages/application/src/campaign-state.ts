import type { State } from '@cn2/core';
import { CATALOG, available, sceneFrame, type ContinuityState } from '@cn2/modules';
import type { Ports } from './ports.ts';
import { stateAt } from './state.ts';
import { askOf, clockOf } from './worlds.ts';

export function commitments(s:State) {
    const updates:string[]=[];
    const data=s.world['continuity'] as ContinuityState|undefined;
    if(!data)return {updates,callState:'ended',recovering:false};
    const frame=sceneFrame(CATALOG,s.bundle,s.world), read=askOf(s);
    const calls=read.sel<{at:string;from:{actor?:string};to:{actor?:string};status:string}[]>('phone','open')??[];
    const last=data.lastCall;
    const active=last&&calls.find(x=>x.at===last.at&&x.from.actor===last.from&&x.to.actor===last.to);
    if(data.call) updates.push('Agreed call · '+data.call.at+' · stay together until the call ends.');
    for(const plan of data.plans) updates.push((plan.review?'Renegotiate · ':'')+frame.names[plan.who]+' · '+plan.title+' · '+plan.at);
    for(const lot of data.stock) updates.push(lot.item+' · '+available(lot,read.sel('order','all')??[])+' available at '+lot.supplier);
    const hours=data.recovery&&frame.player?read.sel<number>('meter','value',frame.player,data.recovery)??0:0;
    if(hours>0)updates.push('Recovery · '+hours+' hours remaining. '+(hours>48?'Rest and delegate heavy work. ':hours>24?'Light activity only. ':'Reassess limitations. ')+'Ride as a passenger or take a non-driving role.');
    return {updates,callState:data.call?'waiting':active?.status??'ended',recovering:hours>0};
}

type Fact={name:string;knownBy:string[]|'all';tags:string[];until?:string;at:string;learned?:Record<string,{at:string}>};
// A private world projection reads the original branch records. No second copy,
// no public world-log row, and no name matching or narrator injection.
export function privateRecall(p:Ports,account:string,story:string){
    if(p.stories.role(story,account)!=='owner')return [];
    const branch=p.history.currentBranch(story), target=p.worlds.member(branch.id);
    if(!target||target.mode==='alternate')return [];
    const world=p.worlds.get(target.worldId);
    if(!world||world.paused||world.ownerId!==account)return [];
    const script=p.library.instance(story)?.script, s=stateAt(p,branch.id);
    const actor=sceneFrame(CATALOG,s.bundle,s.world).player;
    if(!actor||actor!==script?.controlled)return [];
    const identity=script.identities?.[actor], now=clockOf(s);
    if(!identity||!now)return [];
    const rows:{at:string;text:string}[]=[];
    for(const m of p.worlds.members(world.id)){
        if(m.storyId===story||m.mode!=='shared'||p.stories.role(m.storyId,account)!=='owner')continue;
        const source=p.library.instance(m.storyId)?.script;
        const who=Object.entries(source?.identities??{}).find(([,key])=>key===identity)?.[0];
        if(!who)continue;
        const state=stateAt(p,m.branchId);
        const facts=(state.world['knowledge'] as {facts:Record<string,Fact>}|undefined)?.facts??{};
        for(const f of Object.values(facts)){
            if(!f.tags.includes('world-memory')||f.knownBy==='all'||!f.knownBy.includes(who)||f.until)continue;
            if(f.at>now||(f.learned?.[who]?.at??f.at)>now)continue;
            rows.push({at:f.at,text:f.name});
        }
    }
    return rows.sort((a,b)=>a.at.localeCompare(b.at)).slice(-100);
}
