import type { Operation, World } from '@cn2/core';
import type { Candidate, Scene, Finding } from './director.ts';

type Ref = {id:string;name:string};
type Def = Ref & {forms:Record<string,Ref>};
const key=(s:string)=>s.trim().toLowerCase().replace(/[\u2018\u2019]/g,"'");
function one<T>(rows:T[]){ return rows.length===1?rows[0]:undefined; }

// Only resolve a unique installed reference. The normal validator still checks
// permissions, visibility, containers, actor location and operation schemas.
export function installedReference(world:World, op:Operation):Operation {
    if (!op.payload || typeof op.payload!=='object') return op;
    const p=op.payload as Record<string,unknown>;
    const replace=(changes:Record<string,unknown>)=>({...op,payload:{...p,...changes}});
    if(op.kind==='substance.use'){
        const defs=Object.values((world['substance'] as {defs?:Record<string,Def>}|undefined)?.defs??{});
        if(typeof p['substance']!=='string'||(p['form']!==undefined&&typeof p['form']!=='string'))return op;
        const ref=key(p['substance']),form=key(p['form']??'');
        const d=one(defs.filter(x=>[x.id,x.name].some(s=>key(s)===ref)));
        const matches=(d?[d]:defs).flatMap(x=>Object.values(x.forms).flatMap(f=>{
            const names=[key(f.id),key(f.name)];
            if(!d&&!names.includes(ref))return [];
            if(form&&!names.some(n=>form===n || (d&&form.endsWith(' '+n))))return [];
            return [{substance:x.id,form:f.id}];
        }));
        const match=one(matches);
        if(match)return replace(match);
    }
    if(op.kind.startsWith('media.')&&typeof p['outlet']==='string'){
        const ref=key(p['outlet']);
        const rows=Object.values((world['media'] as {outlets?:Record<string,Ref&{seed?:string}>}|undefined)?.outlets??{});
        const match=one(rows.filter(o=>[o.name,o.seed,o.id].some(s=>s&&key(s)===ref)));
        if(match)return replace({outlet:match.id});
    }
    if(op.kind==='place.move'&&typeof p['to']==='string'&&/['\u2019]/.test(p['to'])){
        const ref=key(p['to']);
        const places=Object.values((world['place'] as {places?:Record<string,Ref&{hidden?:boolean}>}|undefined)?.places??{});
        const match=one(places.filter(x=>key(x.name)===ref));
        if(match&&!match.hidden)return replace({to:match.name});
    }
    return op;
}

// A measured completed interval includes its dialogue. Never infer an elapsed
// interval from an advertised runtime, future intent, quoted plan or countdown.
export function measuredInterval(scene:Scene,reply:string,candidates:readonly Candidate[],findings:readonly Finding[]):Candidate|undefined {
    const clock=scene.state.world['clock'] as {paused?:boolean}|undefined;
    if(!scene.settings.track||!clock||clock.paused||!scene.state.bundle.some(m=>m.id==='clock'&&m.version==='2.0.0')||
       candidates.some(c=>/^(clock|travel)\./.test(c.op.kind)) ||
       findings.some(f=>f.kind==='conflict'||f.ops.some(o=>o.kind.startsWith('clock.'))))return;
    const words=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
    if(/\b(?:yesterday|tomorrow|last (?:night|week|year)|remember(?:s|ed)?|flashback|in the video|on screen|onscreen|would have|used to)\b/i.test(scene.player+' '+reply))return;
    const hits=[scene.player,reply].flatMap(t=>[...t.matchAll(/(?:^|[\n.!?]\s*)\*?((?:we|they|i|he|she) (?:spent|spend|spends|took) (?:the next )?(\d{1,3}|[a-z]+) (?:whole )?minutes? [a-z]+ing\b|(\d{1,3}|[a-z]+) minutes? (?:pass(?:ed)?|go by|went by)\b)(?=[ *.,!\n]|$)/gi)]
        .filter(m=>!(/["\u201c\u201d]/.test(t.slice(0,m.index).split('\n').at(-1)?.replace(/["\u201c][^"\u201d]*["\u201d]/g,'')??'')))
        .map(m=>({quote:m[1]!,n:(m[2]??m[3])!.toLowerCase()})));
    const hit=one(hits);
    if(!hit)return;
    const minutes=Number(hit.n)||words.indexOf(hit.n);
    if(minutes<1||minutes>scene.settings.maxAdvanceMinutes)return;
    return {op:{kind:'clock.advance',schema:1,payload:{minutes}},beat:0,quote:hit.quote};
}

// Audit the resulting outfit, not an earlier draft. Ambiguous locations and
// possession stay with the player, never silently move things to a guessed room.
export function wardrobeGap(scene:Scene,world:World):Finding[] {
    const player=scene.frame.player;
    if(!player||!scene.settings.track)return [];
    type Item=Ref&{holder:{kind:string;id:string}|null};
    const worn=(w:World)=>Object.values((w['item'] as {items?:Record<string,Item>}|undefined)?.items??{}).filter(i=>i.holder?.kind==='worn'&&i.holder.id===player);
    const before=worn(scene.state.world),after=worn(world);
    if(!before.length || !after.length)return [];
    const gaps:Finding[]=[];
    for(const m of scene.player.matchAll(/(?:^|\n)\s*\*?(I (?:take off|remove|pull off|slip off|slide off) my ([a-z -]{2,60})|I (?:pull|slide|slip|take) my ([a-z -]{2,60}) off)(?=[.*!,\n]|$)/gi)){
        for(const noun of (m[2]??m[3]!).toLowerCase().split(' and ')){
            const item=one(before.filter(i=>(' '+key(i.name)).endsWith(' '+noun.trim())));
            if(item&&after.some(i=>i.id===item.id))gaps.push({kind:'held',why:'Still worn after a stated removal. Check the garment and destination.',quote:m[1]!,ops:[],cites:[]});
        }
    }
    return gaps;
}
// Drop only textual repeats for the same audience. Similar wording may record
// a different choice or a correction, so do not collapse paraphrases.
export function repeatedMemory(world:World,o:Operation){
    if(o.kind!=='memory.add')return false;
    const p=o.payload as {text?:unknown;about?:unknown;event?:unknown}|null;
    if(typeof p?.text!=='string'||p.about!==undefined||p.event!==undefined)return false;
    const plain=(s:string)=>key(s).replace(/\s+/g,' ').replace(/[.!]$/,'');
    const text=plain(p.text);
    const memories=(world['memory'] as {memories?:{name:string;about?:string[];archived?:boolean}[]}|undefined)?.memories;
    return Array.isArray(memories)&&memories.slice(-32).some(m=>!m.archived&&!m.about?.length&&plain(m.name)===text);
}
// The same floor destination as clothing.strip, limited to an unambiguous
// first-person removal. Never strip other garments, act on speech or undo a plan.
export function explicitRemoval(scene:Scene,reply:string,candidates:readonly Candidate[],findings:readonly Finding[]):Candidate[] {
    const {player,place}=scene.frame;
    if(!player||!place||!scene.settings.track||scene.deferTracking||findings.length||
       candidates.some(c=>/^(?:place|scene|clothing|item|travel)\./.test(c.op.kind)))return [];
    const match=scene.player.trim().match(/^\*?(I (?:take off|remove|pull off|slip off|slide off) my ([a-z -]{2,60})|I (?:pull|slide|slip|take) my ([a-z -]{2,60}) off)[.!]?\*?$/i);
    if(!match||/\b(?:back on|redress|put on|still wearing|stop(?:s|ped)?|prevent\w*)\b/i.test(reply))return [];
    const items=(scene.state.world['item'] as {items?:Record<string,Ref&{holder:{kind:string;id:string}|null}>}|undefined)?.items;
    const worn=Object.values(items??{}).filter(i=>i.holder?.kind==='worn'&&i.holder.id===player);
    const ids=new Set<string>();
    for(const noun of (match[2]??match[3]!).split(/ and /i)){
        const item=one(worn.filter(i=>(' '+key(i.name)).endsWith(' '+key(noun))));
        if(!item)return [];
        ids.add(item.id);
    }
    return [...ids].map(item=>({op:{kind:'item.move',schema:1,payload:{item,to:{kind:'place',ref:place}}},beat:0,quote:match[1]!}));
}

// Only a completed, first-person pass of a single carried object. Leave
// ownership, quantity and inferred hand use alone when the holder is unclear.
export function handoff(scene:Scene,reply:string,candidates:readonly Candidate[],findings:readonly Finding[]):Candidate[] {
    const {player,present,names}=scene.frame;
    if(!player||!scene.settings.track||scene.deferTracking||findings.length||
        candidates.some(c=>/^(item|place|scene|travel|clothing)\./.test(c.op.kind)))return [];
    const action=scene.player.trim().match(/^\*?(I (?:hand|pass) (?:my|the) ([\p{L} '-]{1,70}) to ([\p{L} '-]{1,60}))[.!]?\*?$/iu);
    if(!action || /\b(?:refus\w*|won't|doesn't|not|can't|cannot|unable|declin\w*|drop\w*|instead|back|miss\w*)\b/i.test(reply))return [];
    const who=one(present.filter(id=>id!==player && names[id] && [key(names[id]!),key(names[id]!.split(' ')[0]!)].includes(key(action[3]!))));
    if(!who)return [];
    const items=(scene.state.world['item'] as {items:Record<string,Ref&{holder:{id:string;kind:string}|null}>}|undefined)?.items;
    const it=one(Object.values(items??{}).filter(i=>key(i.name)===key(action[2]!) && i.holder?.kind==='carried' && i.holder.id===player));
    if(!it)return [];
    return [{op:{kind:'item.move',schema:1,payload:{item:it.id,to:{kind:'carried',ref:who},hands:1}},beat:0,quote:action[1]!}];
}
