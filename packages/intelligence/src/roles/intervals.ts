import type {Candidate, Edit, Step} from '@cn2/application';
import {placesOf} from './text.ts';
import {elapsedAction} from './timing.ts';
import {identity} from './evidence.ts';

const movement=(c:Candidate)=>c.op.kind.startsWith('clock.');
const minutes=(c:Candidate)=>(c.op.payload as {minutes?:number}).minutes;
type Comparison={change:NonNullable<Step['comparison']>; recover?:Candidate; equivalent?:Candidate; uncertain?:Candidate[]};

// Edits use offsets in the text after each edit. A surviving number does not
// establish the same action. Require the full final sentence and its position.
function aligned(before:string,after:string,edits:readonly Edit[],quote:string){
    const hits=placesOf(before,quote), next=placesOf(after,quote);
    if(hits.length!==1 || next.length!==1)return false;
    let {start,end}=hits[0]!;
    for(const e of edits){
        if(e.start>=end)continue;
        if(e.start+e.before.length>start)return false;
        start+=e.after.length-e.before.length;
        end+=e.after.length-e.before.length;
    }
    return next[0]!.start===start && next[0]!.end===end;
}

export function compareIntervals(before:string,after:string,edits:readonly Edit[],old:readonly Candidate[],now:readonly Candidate[]):Comparison {
    const prior=old.filter(movement),current=now.filter(movement);
    if(prior.length===current.length && prior.every((c,i)=>identity(c)===identity(current[i]!)))return {change:'unchanged'};
    const action=elapsedAction(after);
    const covers=(c:Candidate)=>!!action && c.op.kind==='clock.advance' && minutes(c)===minutes(action) &&
        placesOf(after,c.quote).length===1 && placesOf(action.quote,c.quote).length===1;
    const one=prior[0],other=current[0];
    if(!one && other){
        return current.length===1 && covers(other)?{change:'introduced'}:{change:'ambiguous',uncertain:current};
    }
    if(!one)return {change:'unchanged'};
    if(prior.length===1 && action && covers(one) && aligned(before,after,edits,action.quote)){
        if(current.length===1 && other && covers(other))return {change:'aligned',equivalent:one};
        if(!current.length && !now.some(c=>/^(schedule|travel)\./.test(c.op.kind)))return {change:'missing',recover:action,equivalent:one};
    }
    if(!placesOf(after,one.quote).length && prior.length===1 && aligned(before,after,edits,one.quote)===false){
        if(!current.length)return {change:'retired'};
        if(current.length===1 && other && covers(other))return {change:'changed'};
    }
    const introduced=current.filter(c=>!prior.some(p=>identity(p)===identity(c)));
    return {change:current.length?'ambiguous':'missing',uncertain:introduced};
}
