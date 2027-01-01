// An account can opt an installed edition into public, narration-only references.
// Branch settings always win, including explicit off switches. Never mutate replay state.
import { technicalEditions, packChoices, type PackChoice } from '@cn2/modules';
import type { Bundle, Context } from '@cn2/core';
import type { Ports } from './ports.ts';

type Pin = {id:string;version:string};
const key=(id:string,version:number)=>'campaignLore:'+id+':'+version;
const find=(x:Pin)=>technicalEditions.find(p=>p.id===x?.id && p.version===x?.version);

export function setCampaignLore(ctx:Context,p:Ports,id:string,version:number,pins:Pin[]) {
    const owner=ctx.accountId;
    return p.library.atomic(()=>{
        if(ctx.principal.kind!=='account'||ctx.principal.id!==owner||!p.library.campaign(owner,id,version))
            throw Error('Owned installed edition required.');
        if(new Set(pins.map(x=>x.id)).size!==pins.length || pins.some(x=>!find(x)))
            throw Error('Unknown or duplicate reference edition.');
        const k=key(id,version), before=p.preferences.get(owner);
        const clean=pins.map(x=>({id:x.id,version:x.version}));
        if(JSON.stringify(before?.chosen[k]??[])===JSON.stringify(clean)) return before?.rev??0;
        return p.preferences.change(owner,{[k]:clean.length?clean:null},ctx.now.toISOString()).rev;
    });
}

export function inheritedLore(p:Ports,story:string,bundle:Bundle,run=p.library.instance(story)) {
    if(!run || run.legacy) return [];
    const owner=p.stories.get(story)?.ownerId;
    const pins=owner && p.preferences.get(owner)?.chosen[key(run.id,run.version)];
    if(!Array.isArray(pins)) return [];
    const explicit=new Set(packChoices(bundle).map(c=>c.id));
    return pins.flatMap(pin=>{
        const pack=find(pin);
        if(!pack || explicit.has(pack.id)) return [];
        explicit.add(pack.id);
        return [{pack,values:{}}];
    });
}
export function storyPackChoices(p:Ports,story:string,bundle:Bundle):PackChoice[] {
    return [...packChoices(bundle),...inheritedLore(p,story,bundle).map(({pack})=>({
        id:pack.id,version:pack.version,on:true,options:{},
    }))];
}
