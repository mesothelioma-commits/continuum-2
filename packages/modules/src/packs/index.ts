import { z } from 'zod';
import { canonical, InvalidEvent, MAX_OPS, plan, resolve, satisfies, type Bundle, type Catalog, type ModuleDef, type World } from '@cn2/core';
import lore0 from './lore-aftermarket.json' with { type: 'json' };
import lore1 from './lore-car-culture.json' with { type: 'json' };
import lore2 from './lore-dynamics.json' with { type: 'json' };
import lore3 from './lore-electronics.json' with { type: 'json' };
import lore4 from './lore-imaging.json' with { type: 'json' };
import lore5 from './lore-powertrain.json' with { type: 'json' };
import lore6 from './lore-vehicles.json' with { type: 'json' };
import lore7 from './lore-weapons.json' with { type: 'json' };
import lore8 from './lore-workshop.json' with { type: 'json' };
import original from './original.json' with { type: 'json' };
import names from './names.json' with { type: 'json' };

type Option = { id:string; label:string; kind:string; default?:boolean|string; choices?:{id:string;label:string}[]; describe?:string; group?:string };
type Values = Record<string,string|boolean>;
type Definition = { op:keyof typeof names; if?:Values; [key:string]:unknown };
type Entry = { id:string; title:string; text:string; keys:string[] };
type Guidance = { id:string; label:string; words?:string[]; narrate?:string; [key:string]:unknown };
export type Pack = {
    id:string; title:string; version:string; kind?:string; adult?:boolean; describe:string; platforms?:boolean;
    options?:Option[]; ops?:Definition[]; promptNotes?:string; extractionNotes?:string;
    actions?:{ id:string; label:string; draft:string; group:string; if?:Values; ops:Definition[] }[];
    lore?:Entry[]; loreNote?:string; loreLimit?:number;
    acts?:Guidance[]; positions?:Guidance[]; mods?:Guidance[];
    rules?:{id:string; when:Record<string,unknown>; note?:string; place?:string; words?:number; replaceIntimate?:boolean; avoid?:string[]; enabled?:boolean}[];
};
export const technicalEditions:Pack[] = [lore0,lore1,lore2,lore3,lore4,lore5,lore6,lore7,lore8];
export const editions:Pack[] = [...original as unknown as Pack[], ...technicalEditions];
const shelf = new Map(editions.map(p=>[p.id,p]));
export type Choice = {id:string; version:string; on:boolean; options:Values};
export const defaults = (p:Pack):Values => Object.fromEntries([
    ...(p.options??[]).map(o=>[o.id,o.default??o.choices?.[0]?.id??'']),
    ...(p.platforms ? p.ops!.filter(o=>o.op==='platform.define').map(o=>['platform-'+o['id'],o['on']!==false]) : []),
]);
export function valid(x:Choice) {
    const p = shelf.get(x.id);
    if (!p || x.version!==p.version) return false;
    const d=defaults(p);
    return Object.entries(x.options).every(([k,v])=>{
        const o=p.options?.find(o=>o.id===k);
        return Object.hasOwn(d,k) && typeof v===typeof d[k] && (!o?.choices || o.choices.some(c=>c.id===v));
    });
}
const entries = z.array(z.strictObject({
    id:z.string(),version:z.string(),on:z.boolean(),options:z.record(z.string(),z.union([z.string().max(1000),z.boolean()])),
})).max(editions.length).refine(xs=>xs.every(valid) && new Set(xs.map(x=>x.id)).size===xs.length);
const settings=z.strictObject({entries,loreTotal:z.number().int().min(1).max(20),loreChars:z.number().int().min(1000).max(20000)});
const empty={entries:[],loreTotal:6,loreChars:5000};
export const packSettings=(bundle:Bundle)=>(bundle.find(m=>m.id==='packs')?.settings??empty) as z.infer<typeof settings>;
export const trackerNote=(p:Pack)=>(p.extractionNotes??'').replace(/[a-zA-Z]+\.[a-zA-Z]+/g,k=>names[k as keyof typeof names]??k);
export const packModule:ModuleDef = {
    id:'packs',version:'1.0.0',engine:'^1.0.0',summary:'Pinned story pack editions, options and reversible definitions.',
    settings:{schema:settings,defaults:empty},initial:{changes:[]},state:z.object({changes:z.array(z.unknown())}),
    commands:{},events:{},selectors:{},examples:[],modelView:()=>({}),modelFields:[],
};
export const choices = (bundle:Bundle) => packSettings(bundle).entries;
export const allowed = (condition:Values|undefined, values:Values) =>
    Object.entries(condition??{}).every(([k,v])=>values[k]===v);
export function active(bundle:Bundle) {
    return choices(bundle).filter(x=>x.on).map(x=>{
        const pack=shelf.get(x.id)!;
        return {pack,values:{...defaults(pack),...x.options}};
    });
}

function operations(bundle:Bundle) {
    const ops: {kind:string;schema:number;payload:Record<string,unknown>}[]=[];
    for (const {pack,values} of active(bundle)) {
        for (const {op,if:condition,...payload} of pack.ops??[]) {
            if (allowed(condition,values)) ops.push({kind:names[op],schema:1,payload});
        }
        if (pack.platforms) {
            const platforms=Object.keys(values).filter(k=>k.startsWith('platform-')&&values[k]).map(k=>k.slice(9));
            for(const id of platforms) ops.push({kind:names['platform.enable'],schema:1,payload:{platforms:[id]}});
        }
    }
    // The content and chat editions can contribute identical definitions.
    return [...new Map(ops.map(op=>[canonical(op),op])).values()];
}

// Add only requested modules and required dependencies, leaving compatible pins alone.
export function packBundle(cat:Catalog, from:Bundle, input:Choice[], limits?:{loreTotal:number;loreChars:number}):Bundle {
    const parsed=settings.safeParse({...packSettings(from),...limits,entries:input});
    if (!parsed.success) throw new InvalidEvent('Check pack versions and options.');
    const next=new Map(from.map(m=>[m.id,m]));
    next.set('packs',{id:'packs',version:'1.0.0',settings:parsed.data});
    for(const {pack} of active([...next.values()])) {
        for(const op of pack.extractionNotes?.match(/[a-zA-Z]+\.[a-zA-Z]+/g)??[]) {
            const kind=names[op as keyof typeof names];
            if(!kind) continue;
            const id=kind.split('.')[0]!, prior=next.get(id);
            if(prior && cat.get(id,prior.version)?.commands[kind]) continue;
            const version=cat.versions(id).filter(v=>cat.get(id,v)?.commands[kind]).at(-1);
            if(version) next.set(id,{...prior,id,version});
        }
    }
    for (const {kind} of operations([...next.values()])) {
        const id=kind.split('.')[0]!;
        if (!next.has(id)) next.set(id,{id,version:cat.versions(id).at(-1)!});
    }
    for (let pass=0;pass<cat.modules.length;pass++) {
        let changed=false;
        for (const m of next.values()) {
            const def=cat.get(m.id,m.version)!;
            for (const [id,range] of [...Object.entries(def.requires??{}),...Object.entries(def.optional??{}).filter(([id])=>next.has(id))]) {
                const prior=next.get(id);
                if (prior && satisfies(prior.version,range)) continue;
                const version=cat.versions(id).filter(v=>satisfies(v,range)).at(-1);
                if (!version) throw new InvalidEvent('Missing dependency: '+id);
                next.set(id,{...prior,id,version});
                changed=true;
            }
        }
        if (!changed) break;
    }
    const out=[...next.values()], r=resolve(cat,out);
    if (!r.ok) throw new InvalidEvent(r.problems.map(x=>x.message).join('. '));
    return out;
}

type Dict=Record<string,unknown>;
type Change={path:string[]; was?:unknown; set?:unknown};
function object(v:unknown): v is Dict { return !!v && typeof v==='object' && !Array.isArray(v); }
function diff(before:unknown,after:unknown,path:string[],out:Change[]) {
    if (before===after) return;
    if (object(before)&&object(after)) {
        for (const id of new Set([...Object.keys(before),...Object.keys(after)])) diff(before[id],after[id],[...path,id],out);
    } else if (canonical(before)!==canonical(after)) out.push({path,...(before===undefined?{}:{was:before}),...(after===undefined?{}:{set:after})});
}

// Reapply only definitions whose operations changed. Restore fields still owned
// by the old edition, retaining later edits and accumulated consequences.
function retain(old:unknown,live:unknown,next:unknown):unknown {
    if (canonical(old)===canonical(live)) return next;
    if (!object(old)||!object(live)||!object(next)) return live;
    const result={...next};
    for(const k of new Set([...Object.keys(old),...Object.keys(live)])) {
        const v=retain(old[k],live[k],next[k]);
        if(v===undefined) delete result[k]; else result[k]=v;
    }
    return result;
}

export function configurePacks(cat:Catalog,from:Bundle,to:Bundle,world:Record<string,unknown>) {
    const old=choices(from), next=choices(to);
    if (!world['packs']) return world;
    for(const {pack} of active(to)) for(const op of pack.extractionNotes?.match(/[a-zA-Z]+\.[a-zA-Z]+/g)??[]) {
        const kind=names[op as keyof typeof names];
        if(kind && !to.some(e=>cat.get(e.id,e.version)?.commands[kind])) throw new InvalidEvent('Turn off '+pack.title+' before removing '+kind+'.');
    }
    const ops=operations(to);
    const owner=(op:{kind:string})=>op.kind.split('.')[0]!;
    for (const op of ops) if (!to.some(e=>e.id===owner(op))) throw new InvalidEvent('Turn off the pack using '+op.kind+' first.');
    if (canonical(old)===canonical(next)) return world;
    const earlier=operations(from);
    const changed=new Set([...earlier,...ops].map(owner));
    for(const id of changed) if(canonical(earlier.filter(x=>owner(x)===id))===canonical(ops.filter(x=>owner(x)===id))) changed.delete(id);
    if(!changed.size) return world;
    const media=world['media'] as {outlets:Record<string,{seed:string;registered:boolean}>;projects:Record<string,{release?:{outlet:string}}>}|undefined;
    const enabled=(list:typeof ops)=>new Set(list.filter(x=>x.kind===names['platform.enable']).flatMap(x=>x.payload['platforms'] as string[]));
    const wasOn=enabled(earlier), nowOn=enabled(ops);
    if(media) for(const [id,o] of Object.entries(media.outlets)) {
        if(wasOn.has(o.seed) && !nowOn.has(o.seed) && (o.registered || Object.values(media.projects).some(p=>p.release?.outlet===id)))
            throw new InvalidEvent('A platform with a channel or posted video must stay enabled.');
    }
    const prior=world['packs'] as {changes:Change[]};
    const base=structuredClone(world);
    const changes:Change[]=[], edits:Change[]=[];
    function field(root:World,path:string[]) {
        let t:unknown=root;
        for(const part of path.slice(0,-1)) t=object(t)&&Object.hasOwn(t,part)?t[part]:undefined;
        return object(t)?t:undefined;
    }
    for (const change of prior.changes) {
        if (!changed.has(change.path[0]!)) { changes.push(change); continue; }
        const key=change.path.at(-1)!;
        const target=field(base,change.path);
        if (!target) continue;
        if(canonical(target[key])!==canonical(change.set)) edits.push(change);
        if (Object.hasOwn(change,'was')) target[key]=structuredClone(change.was);
        else delete target[key];
    }
    let w:World=base;
    const todo=ops.filter(op=>changed.has(owner(op)));
    for(let i=0;i<todo.length;) {
        const op=todo[i]!;
        const platform=op.kind===names['platform.enable'] ? (op.payload['platforms'] as string[])[0] : undefined;
        let end=i+1;
        while(!platform && end<todo.length && end-i<MAX_OPS && todo[end]!.kind!==names['platform.enable']) end++;
        let seq=0;
        const r=plan(cat,to,w,{ops:todo.slice(i,end),role:'owner',actorId:null,newId:()=> 'pack-'+(platform??i)+'-'+(++seq)});
        if (!r.ok) throw new InvalidEvent(r.errors.map(x=>x.message).join('. '));
        w=r.world;
        i=end;
    }
    for(const id of changed) diff(base[id],w[id],[id],changes);
    const result=edits.length?structuredClone(w):w;
    for(const {path,set} of edits) {
        const key=path.at(-1)!, target=field(result,path);
        if (!target) continue;
        const value=retain(set,field(world,path)?.[key],target[key]);
        if(value===undefined) delete target[key]; else target[key]=value;
    }
    return {...result,packs:{changes}};
}
