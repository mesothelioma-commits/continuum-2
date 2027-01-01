// Campaign commitments live in the same event stream as time, movement and purchases.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, findPerson, no, op } from './shared.ts';
import { addMinutes, diffMinutes, STAMP } from './when.ts';

const Call=z.strictObject({from:Ref,to:Ref,stay:z.array(Ref).max(12),at:z.string().regex(STAMP)});
const Grant=z.strictObject({document:Ref,recipient:Ref});
const Stock=z.strictObject({supplier:Ref,item:Ref,units:z.int().nonnegative(),cents:z.int().positive(),account:Ref});
const Plan=z.strictObject({who:Ref,title:Ref,at:z.string().regex(STAMP),review:z.boolean()});
const State=z.strictObject({
    lastCall:Call.nullable(), call:Call.nullable(), plans:z.array(Plan), grants:z.array(Grant), deliveries:z.array(Grant),
    stock:z.array(Stock), recovery:z.string().nullable(),
});
type State=z.infer<typeof State>;
export type ContinuityState=State;
type Ctx=PlanCtx<State>;
type Grant=z.infer<typeof Grant>;
type Stock=z.infer<typeof Stock>;
type Plan=z.infer<typeof Plan>;
type Order={id:string;from:string;items:string[];status:string;cents:number};
const now=(r:Reader)=>r.select<string>('clock','at');
const state=(r:Reader)=>r.select<State>('continuity','state');
const same=(a:Grant,b:Grant)=>a.document===b.document && a.recipient===b.recipient;
const person=(who:string)=>op('actor.create',{name:who});
const clock=op('clock.begin',{at:'2026-01-01T09:00'});
const sample={document:'Report',recipient:'Editor'};
const stock={supplier:'Market',item:'Cable',units:1,cents:100,account:'Cash'};
const plan={who:'Sam',title:'Lunch',at:'2026-01-01T12:00:00'};
const call={from:'Lee',to:'Sam',stay:['Sam'],minutes:10};

export const continuity:ModuleDef<State>={
    id:'continuity',version:'1.0.0',engine:'^1.0.0',
    summary:'Agreed calls and plans, driving restrictions, finite supplier stock and document permissions.',
    requires:{clock:'^2.0.0',actor:'^1.0.0',place:'^1.2.0',phone:'^1.0.0',order:'^1.1.0',money:'^1.0.0',meter:'^1.0.0',travel:'^1.1.0'},
    state:State,initial:{lastCall:null,call:null,plans:[],grants:[],deliveries:[],stock:[],recovery:null},
    commands:{
        'continuity.call':{
            summary:'Agree on one upcoming call. Named participants stay in place until it rings or the commitment is cancelled.',
            schema:1,permissions:['owner'],payload:Call.omit({at:true}).extend({minutes:z.int().min(1).max(10080)}),
            plan:(c:Ctx,p:{from:string;to:string;stay:string[];minutes:number})=>{
                if(c.state.call) return no('payload.minutes','A call is already scheduled.');
                const ids:string[]=[];
                for(const ref of [p.from,p.to,...p.stay]){
                    const w=findPerson(c.read,ref,'payload.stay');
                    if('refuse' in w)return w;
                    ids.push(w.id);
                }
                if(ids[0]===ids[1])return no('payload.from','Choose two different people.');
                return {events:[{type:'continuity.call_set',data:{from:ids[0],to:ids[1],stay:ids.slice(2),at:addMinutes(now(c.read),p.minutes)}}]};
            },
        },
        'continuity.wait':{
            summary:'Wait only the remaining time for the agreed call, or explicitly cancel it.',
            schema:1,permissions:['owner'],payload:z.strictObject({cancel:z.boolean().optional()}),
            plan:(c:Ctx,p:{cancel?:boolean})=>{
                const x=c.state.call;
                if(!x)return no('payload','No agreed call.');
                return p.cancel?{events:[{type:'continuity.call_set',data:null}]}:
                    {proposals:[op('clock.advance',{minutes:diffMinutes(now(c.read),x.at)})]};
            },
        },
        'continuity.ring':{
            summary:'Ring the agreed call at the exact boundary.',schema:1,permissions:['system'],payload:z.strictObject({}),
            plan:(c:Ctx)=>{
                const x=c.state.call;
                if(!x || now(c.read)!==x.at)return no('payload','An agreed call interrupts this skip. Wait until the call first.');
                return {events:[{type:'continuity.rang',data:x}],proposals:[op('phone.call',{from:x.from,to:x.to})]};
            },
        },
        'continuity.plan':{
            summary:'Accept or renegotiate a named personal plan. A conflict flags it for review without moving it.',
            schema:1,permissions:['owner'],payload:Plan.omit({review:true}).extend({review:z.boolean().optional()}),
            plan:(c:Ctx,p:Plan)=>{
                const w=findPerson(c.read,p.who,'payload.who');
                if('refuse' in w)return w;
                const old=c.state.plans.find(x=>x.who===w.id&&x.title===p.title);
                if(p.review&&!old)return no('payload.title','No such agreement.','not_found');
                if(!p.review&&p.at<=now(c.read))return no('payload.at','Choose a future time.');
                return {events:[{type:'continuity.planned',data:{who:w.id,title:p.title,at:p.review?old!.at:p.at,review:!!p.review}}]};
            },
        },
        'continuity.shift':{
            summary:'Flag the named person’s overlapping plans when a shift runs late.',
            schema:1,permissions:['owner'],payload:z.strictObject({who:Ref,start:z.string().regex(STAMP),end:z.string().regex(STAMP)}),
            plan:(c:Ctx,p:{who:string;start:string;end:string})=>{
                const w=findPerson(c.read,p.who,'payload.who');
                if('refuse' in w)return w;
                if(p.end<=p.start)return no('payload.end','Check the shift interval.');
                return {events:c.state.plans.filter(x=>x.who===w.id&&x.at>=p.start&&x.at<p.end&&!x.review)
                    .map(x=>({type:'continuity.planned',data:{...x,review:true}}))};
            },
        },
        'continuity.stock':{
            summary:'Register a supplier lot once. Available units exclude every uncancelled order.',
            schema:1,permissions:['owner'],payload:Stock,
            plan:(c:Ctx,p:Stock)=>c.state.stock.some(x=>x.item===p.item&&x.supplier===p.supplier)?
                no('payload.item','Lot already registered.'):{events:[{type:'continuity.stocked',data:p}]},
        },
        'continuity.allow':{
            summary:'Record or revoke permission for one document and one recipient.',
            schema:1,permissions:['owner'],payload:Grant.extend({revoke:z.boolean().optional()}),
            plan:(_c:Ctx,p:Grant&{revoke?:boolean})=>({events:[{type:'continuity.allowed',data:p}]}),
        },
        'continuity.release':{
            summary:'Record a single authorized disclosure. Copies and other recipients need separate permission.',
            schema:1,permissions:['owner'],payload:Grant,
            plan:(c:Ctx,p:Grant)=>!c.state.grants.some(x=>same(x,p))||c.state.deliveries.some(x=>same(x,p))?
                no('payload.document','Disclosure unavailable.'):{events:[{type:'continuity.released',data:p}]},
        },
        'continuity.limit':{
            summary:'Use a named recovery meter to suspend driving until it reaches zero.',
            schema:1,permissions:['owner'],payload:z.strictObject({meter:Ref}),
            plan:(c:Ctx,p:{meter:string})=>!c.read.select('meter','def',p.meter)?no('payload.meter','Unknown meter.','not_found'):
                {events:[{type:'continuity.limited',data:p.meter}]},
        },
        'continuity.block':{
            summary:'Reject a conflicting movement or drive.',schema:1,permissions:['system'],payload:z.strictObject({}),
            plan:()=>no('payload','Stay through the agreed call or cancel it. During recovery, choose a passenger or non-driving role.'),
        },
    },
    events:{
        'continuity.rang':{summary:'The scheduled call started.',data:Call,reduce:(s,lastCall)=>({...s,call:null,lastCall})},
        'continuity.call_set':{summary:'The call agreement changed.',data:Call.nullable(),reduce:(s,call)=>({...s,call})},
        'continuity.planned':{summary:'An agreement was made or flagged.',data:Plan,reduce:(s,x:Plan)=>({...s,plans:[...s.plans.filter(p=>p.who!==x.who||p.title!==x.title),x]})},
        'continuity.stocked':{summary:'A finite lot was registered.',data:Stock,reduce:(s,x:Stock)=>({...s,stock:[...s.stock,x]})},
        'continuity.allowed':{summary:'Disclosure permission changed.',data:Grant.extend({revoke:z.boolean().optional()}),
            reduce:(s,{revoke,...x}:Grant&{revoke?:boolean})=>({...s,grants:[...s.grants.filter(g=>!same(g,x)),...revoke?[]:[x]]})},
        'continuity.released':{summary:'A specific recipient received the approved document.',data:Grant,reduce:(s,x:Grant)=>({...s,deliveries:[...s.deliveries,x]})},
        'continuity.limited':{summary:'A recovery meter restricts driving.',data:Ref,reduce:(s,recovery)=>({...s,recovery})},
    },
    selectors:{state:s=>s},
    hooks:[
        ...['clock.advanced','clock.set'].map(on=>({on,summary:'Stop at the agreed time.',react:({read}:{read:Reader})=>{
            const x=state(read).call;
            return x&&now(read)>=x.at?[op('continuity.ring',{})]:[];
        }})),
        {on:'place.entered',summary:'Keep participants together for an agreed call.',react:({read},d:{actor:string;from:string|null;place:string})=>
            d.from!==d.place&&(state(read).call?.stay.includes(d.actor)||holding(read,d.actor))?[op('continuity.block',{})]:[]},
        ...['travel.went','travel.under_way'].map(on=>({on,summary:'Keep recovering drivers off the road.',react:({read}:{read:Reader},d:{who:string[];by:string})=>{
            const m=state(read).recovery;
            return m&&!['walk','bike','ferry','bus','rideshare'].includes(d.by)&&(read.select<number|null>('meter','value',d.who[0],m)??0)>0?[op('continuity.block',{})]:[];
        }})),
    ],
    invariants:(s,r)=>s.stock.flatMap(lot=>available(lot,r.select<Order[]>('order','all'))<0?['Supplier stock exhausted.']:[]),
    modelView:()=>({}),modelFields:[],
    examples:[
        {name:'an agreed call',setup:[clock,person('Sam'),person('Lee')],ops:[op('continuity.call',call),op('continuity.wait',{})],expect:'ok'},
        {name:'no agreed call',ops:[op('continuity.wait',{})],expect:'refused'},
        {name:'no manual trigger',ops:[op('continuity.ring',{})],expect:'forbidden'},
        {name:'a later shift',setup:[clock,person('Sam')],ops:[op('continuity.plan',plan),op('continuity.shift',{who:'Sam',start:'2026-01-01T11:00:00',end:'2026-01-01T13:00:00'})],expect:'ok'},
        {name:'one finite lot',ops:[op('continuity.stock',stock)],expect:'ok'},
        {name:'specific permission',ops:[op('continuity.allow',sample),op('continuity.release',sample)],expect:'ok'},
        {name:'no permission',ops:[op('continuity.release',sample)],expect:'refused'},
        {name:'unknown recovery rule',ops:[op('continuity.limit',{meter:'Missing'})],expect:'not_found'},
        {name:'internal guard',ops:[op('continuity.block',{})],expect:'forbidden'},
    ],
};

function holding(read:Reader,actor:string){
    const last=state(read).lastCall;
    return last?.stay.includes(actor)&&read.select<{at:string;from:{actor?:string};to:{actor?:string}}[]>('phone','open')
        .some(c=>c.at===last.at&&c.from.actor===last.from&&c.to.actor===last.to);
}

export function available(lot:Stock,orders:Order[]) {
    return orders.reduce((n,o)=>o.from===lot.supplier&&o.status!=='cancelled'?n-o.items.filter(i=>i===lot.item).length:n,lot.units);
}
