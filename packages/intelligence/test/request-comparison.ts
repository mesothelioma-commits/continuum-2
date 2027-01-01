// E1-E4. Offline counterfactuals only. Nothing in the live prompt path imports this file.
import {isDeepStrictEqual} from 'node:util';
import type {ChatMessage, Scene} from '@cn2/application';
import {buildRecords,composeNarration,readMessage,thingsOf} from '@cn2/intelligence';
import {compactReferences} from '../src/roles/references.ts';
import {inventoryText} from '../src/roles/director.ts';
import {coveredHistory} from '../src/roles/history.ts';
import {CATALOG,household,sceneOf} from './scene.ts';

type Count=(s:string)=>number;
export const estimate:Count=s=>Math.ceil(s.length/4.2);
const size=(m:readonly ChatMessage[],count:Count)=>count(JSON.stringify(m));
export function profile(messages:readonly ChatMessage[],count:Count){
    const rows=messages.map(m=>count(m.content)), total=size(messages,count);
    return {total,rows,wrapperResidual:total-rows.reduce((a,b)=>a+b,0)};
}

// Preserve row order even if different holders alternate. Require an identical
// shape, including presence vs null, and round-trip before claiming a saving.
export function trialRows(rows:readonly Record<string,unknown>[],count:Count=estimate) {
    const format=(body:string)=>[{role:'user' as const,content:'<state>\n'+body+'\n</state>\n<message>\nI wait.\n</message>'}];
    const wire=(body:string)=>size(compactReferences('extract',format(body)).messages,count);
    const original=inventoryText(rows);
    const base=wire(original), fallback={text:original,base,net:0};
    if(rows.length<2 || rows.some(r=>typeof r['id']!=='string'||typeof r['name']!=='string'||!Number.isFinite(r['qty'])||!('holder' in r)))return fallback;
    const columns=Object.keys(rows[0]!);
    if(!rows.every(row=>isDeepStrictEqual(Object.keys(row),columns))) return fallback;
    const packed=JSON.stringify({columns,rows:rows.map(row=>Object.values(row))});
    const parsed=JSON.parse(packed) as {columns:string[];rows:unknown[][]};
    const restored=parsed.rows.map(row=>Object.fromEntries(parsed.columns.map((k,i)=>[k,row[i]])));
    if(!isDeepStrictEqual(rows,restored))return fallback;
    const net=base-wire(packed);
    return net>0?{text:packed,base,net}:fallback;
}

type Link={story:string;branch:string;audience:string;revision:string};
// Work with the original eligible exchanges only. A missing, private, stale or
// ambiguous link is a reason to retain the full baseline. No lookup can add a line.
export function localHistory(s:Scene,links:readonly Link[],included:Set<string>,kept:number[]){
    const fallback=new Set<number>();
    if(!links.length || /\?|remember|previous|earlier|yesterday|quote|history|promise|recall|said|before/i.test(s.player))return fallback;
    const protectedTurns=new Set<number>(), budget=new Set(kept);
    for(const link of links){
        if(link.story!==s.storyId||link.branch!==s.branchId||link.audience!==s.frame.player)return fallback;
        const matches=s.lines.flatMap((l,i)=>l.revision===link.revision?[i]:[]);
        if(matches.length!==1||!budget.has(matches[0]!))return fallback;
        const seq=s.lines[matches[0]!]!.seq;
        for(let i=0;i<s.lines.length;i++)if(Math.abs(s.lines[i]!.seq-seq)<=1){
            if(!budget.has(i))return fallback;
            protectedTurns.add(s.lines[i]!.seq);
        }
    }
    const query=s.player.replace(/\bagain\b/gi,'')+' '+s.lines.slice(-4).map(l=>l.text).join(' ');
    const skip=coveredHistory({...s,player:query},kept,included);
    for(const i of skip)if(protectedTurns.has(s.lines[i]!.seq))skip.delete(i);
    return skip;
}

export function example(length=160,player='I glance at the window again.'){
    const scene=sceneOf(household(),player);
    const lines=Array.from({length},(_,i)=>({
        occurrence:'o'+i,revision:'r'+i,seq:Math.floor(i/2)+1,role:i%2?'reply' as const:'player' as const,
        text:i===12?'"Will you stay?"':i===13?'"Until the call ends."':i===41?'"Please retire that joke."':
            i===40?'"The old lighthouse routine?"':i===length-1?'"The brass key by the window. Keep it?"':
                i%2?'Robin sets the next envelope down.':'I check the next envelope.'
    }));
    const notes=Array.from({length:Math.floor((length-32)/16)},(_,n)=>({
        kind:'summary',for:'narrator' as const,ofSeq:(n+1)*8,text:'They sorted a stack of letters.',
        covers:lines.slice(16*n,16*(n+1)).map(l=>l.revision)
    }));
    const s:Scene={...scene,lines,notes};
    const links=[13,40,41].map(i=>({story:s.storyId,branch:s.branchId,audience:s.frame.player!,revision:lines[i]!.revision}));
    return {s,links};
}

export function compose(s:Scene,contextTokens:number){
    return composeNarration(s,buildRecords(CATALOG,{story:s.storyId,branch:s.branchId},s.events),
        readMessage(s.player,thingsOf(s),[]),{contextTokens,maxOutput:2000});
}

export function trialHistory(length:number,window:number,count:Count=estimate){
    const {s,links}=example(length);
    const base=compose(s,window);
    if(!base.ok)throw Error('Mandatory evidence does not fit.');
    const included=new Set(base.manifest.entries.filter(e=>e.status==='included').map(e=>e.id));
    const kept=s.lines.flatMap((l,i)=>included.has('line/'+l.occurrence)?[i]:[]);
    const skip=localHistory(s,links,included,kept);
    const candidate=base.messages.filter((_,i)=>i===0||i===base.messages.length-1||!skip.has(kept[i-1]!));
    if(skip.size)candidate[0]={role:'system',content:candidate[0]!.content+'\nOlder exchanges are excerpts with gaps. Use chapter summaries for sequence and current state for present facts.'};
    const original=profile(base.messages,count), measured=profile(candidate,count);
    const accept=measured.total<original.total && candidate.at(-1)!.content===s.player;
    return {candidate:accept?candidate:base.messages,base:original.total,net:accept?original.total-measured.total:0,
        gross:accept?original.rows.slice(1,-1).reduce((sum,n,i)=>sum+(skip.has(kept[i]!)?n:0),0):0,
        eligible:kept.length,omitted:accept?skip.size:0,output:base.maxOutput};
}

// Keep old chapter prose intact. Compare the same pre-rendered state on synthetic
// chapter records whose historical text and live suffix are separately known.
export function trialRefill(window:number,count:Count=estimate) {
    const {s}=example(320);
    const optional=Array.from({length:250},(_,i)=>({id:'x'+i,text:'Envelope '+i+' is in the top drawer.',for:'all' as const}));
    const sections=[...s.sections,{id:'optional',title:'Furniture',tier:3 as const,keep:0,lines:optional}];
    const suffix=' Still open: Studio check-in, in five minutes.';
    const candidate=compose({...s,sections},window);
    const baseline=compose({...s,sections,notes:s.notes.map(n=>({...n,text:n.text+suffix}))},window);
    if(!candidate.ok||!baseline.ok)throw Error('Mandatory overflow');
    const kept=(c:typeof candidate)=>new Set(c.manifest.entries.filter(e=>e.status==='included').map(e=>e.id));
    const old=kept(baseline), next=kept(candidate);
    return {window,base:size(baseline.messages,count),gross:count(suffix)*s.notes.filter(n=>old.has('note/summary/'+n.ofSeq)).length,
        net:size(baseline.messages,count)-size(candidate.messages,count),refilled:[...next].filter(x=>!old.has(x)).length,
        lost:[...old].filter(x=>!next.has(x)).length,sameOutput:candidate.maxOutput===baseline.maxOutput};
}
