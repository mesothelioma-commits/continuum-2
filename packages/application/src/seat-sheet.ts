import type { Context } from '@cn2/core';
import { CATALOG, sceneFrame } from '@cn2/modules';
import type { Ports } from './ports.ts';
import { stateAt } from './state.ts';
import { readParty } from './party.ts';

// Explicitly enabled seat projection. Never return another actor's record,
// room contents, private traits, goals, account identifiers or hidden places.
export function seatSheet(ctx: Context,p:Ports,story:string,seatId:string,kind:string) {
    const room=readParty(ctx,p,story);
    const mine=room?.seats.find(s=>s.mine && s.id===seatId && s.status!=='next');
    const seat=p.parties.get(story)?.seats.find(s=>s.id===mine?.id);
    if(!room || !mine || !seat || room.stale) return null;
    const {world,bundle}=stateAt(p,p.history.currentBranch(story).id);
    const frame=sceneFrame(CATALOG,bundle,world);
    if(kind==='time') return world['clock'] ? frame.now.replace('T',' ') : null;
    const who=seat.actor;
    if(!who || !frame.names[who]) return null;
    if(kind==='character') return mine.label+' / '+frame.names[who];
    if(kind==='inventory') {
        const items=world['item'] as {items:Record<string,{name:string;qty?:number;unit?:string;holder:{kind:string;id:string}|null}>}|undefined;
        return Object.values(items?.items??{}).filter(i=>i.qty!==0 && i.holder && ['actor','carried','worn'].includes(i.holder.kind) && i.holder.id===who).map(i=>i.name+(i.qty!==undefined&&(i.qty!==1||i.unit)?' x '+i.qty+' '+(i.unit??''):'')).join(', ') || 'Nothing carried.';
    }
    if(kind==='balance'){
        const money=world['money'] as {accounts:Record<string,{name:string;owner:string|null;cents:number}>}|undefined;
        return Object.values(money?.accounts??{}).filter(x=>x.owner===who).map(x=>x.name+' '+(x.cents/100).toFixed(2)).join('\n') || 'No personal accounts.';
    }
    return null;
}
