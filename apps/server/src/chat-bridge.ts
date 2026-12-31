import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ChatCommand, ChatStatus, PartySubmission, PartyControl, type ChatSetup, type ChatPlatform, type PartyView } from '@cn2/contracts';
import { changeParty, generateParty, readParty, readPartyFeed, seatSheet, type Context, type Ports, type Secrets, type Models, type Publish } from '@cn2/application';
import { answer, commands, decode, signed, transport, type Remote } from './chat-wire.ts';

type Link={account:string; auth:number; seat:string|null; actor:string|null; direct:boolean; portrait:string; user:string; cursor:number};
type Route=ChatSetup & {story:string;owner:string;auth:number;audience:string[];links:Link[];cursor:number;notice:string;problem?:string; seen:[string,number][]};
type Pair={route:Route;link:Link;until:number};
type Kit={p:Ports; secrets:Secrets; models:Models|undefined; publish:Publish; send?:typeof fetch};
const refusal='Unavailable. Check your party, seat, link and round in Continuum.';
const no=()=>{throw Error('Unavailable')};
const context=(id:string,auth:number,p:Ports):Context=>({
    accountId:id,principal:{kind:'account',id},authEpoch:auth,now:p.clock.now(),worldId:null,campaignId:null,
    branchId:null,actorId:null,baseRevision:null,signal:AbortSignal.timeout(120000),traceId:randomUUID()
});
const page=(s:string,n:string)=> {
    const parts=s.match(/[\s\S]{1,900}/gu)??[];
    const i=Number(n||1);
    return (parts[i-1]??'No entry.')+(parts.length>1?' (page '+i+' of '+parts.length+')':'');
};

export function chatBridge({p,secrets,models,publish,send}:Kit){
    const api=transport(send);
    const routes:Route[]=JSON.parse(secrets.get('routes')??'[]');
    const pairs=new Map<string,Pair>(), working=new Set<Route>();
    const save=()=>secrets.set('routes',JSON.stringify(routes));
    const cursor=(r:PartyView)=>['review','locked','recovery'].includes(r.state)?Math.max(0,r.lock-1):r.lock;
    const valid=(r:Route,l?:Link)=>{
        if(!routes.includes(r)||p.stories.get(r.story)?.ownerId!==r.owner||!p.admins.isAdmin(r.owner)||
            p.stories.role(r.story,r.owner)!=='owner') return false;
        const a=p.accounts.byId(r.owner);
        if(!a||a.disabled||a.authEpoch!==r.auth) return false;
        if(!l) return true;
        const b=p.accounts.byId(l.account);
        if(!b||b.disabled||b.authEpoch!==l.auth) return false;
        if(!l.seat) return l.account===r.owner;
        const s=p.parties.get(r.story)?.seats.find(s=>s.id===l.seat && s.account===l.account && s.auth===l.auth);
        return !!s && (s.actor??null)===l.actor;
    };
    const active=(r:Route)=>{
        if(!r.links.some(l=>l.account===r.owner&&valid(r,l)))return false;
        const seats=p.parties.get(r.story)?.seats??[];
        return r.audience.every(id=>seats.some(s=>s.id===id&&p.accounts.byId(s.account)?.authEpoch===s.auth&&!p.accounts.byId(s.account)?.disabled));
    };
    async function settings(ctx:Context,story:string,raw?:unknown):Promise<ChatStatus>{
        const room=readParty(ctx,p,story)??no();
        const manage=room.gm && p.admins.isAdmin(ctx.accountId);
        const mine=room.seats.find(s=>s.mine);
        let code:string|undefined;
        if(raw!==undefined){
            const q=ChatCommand.parse(raw);
            const r=routes.find(c=>c.story===story && c.platform===q.platform);
            if(q.action==='pair'||q.action==='unlink'){
                if(!r||!valid(r)) return no();
                for(const [key,pair] of pairs) if(pair.until<=Date.now()||(pair.route===r&&pair.link.account===ctx.accountId)) pairs.delete(key);
                if(q.action==='unlink'){
                    r.links=r.links.filter(l=>l.account!==ctx.accountId);save();
                }else{
                    if(q.action!=='pair'||(!room.gm&&!mine)) return no();
                    const seat=p.parties.get(story)?.seats.find(s=>s.id===mine?.id);
                    code=randomBytes(16).toString('hex');
                    pairs.set(code,{route:r,until:Date.now()+300000,link:{account:ctx.accountId,auth:ctx.authEpoch,seat:seat?.id??null,
                        actor:seat?.actor??null,direct:q.direct,portrait:q.portrait,user:'',cursor:cursor(room)}});
                }
            }else if(!manage) return no();
            else if(q.action==='connect'){
                if(r||routes.length>=100||routes.some(x=>x.platform===q.platform && ((x.channel===q.channel&&x.space===q.space) ||
                    (x.app===q.app && x.verify!==q.verify)))) return no();
                if(q.platform==='discord'&&(!/^[\da-f]{64}$/i.test(q.verify)||![q.space,q.channel,q.app].every(x=>/^\d{15,22}$/.test(x)))) return no();
                const {action,...config}=q;
                routes.push({...config,story,owner:ctx.accountId,auth:ctx.authEpoch,cursor:cursor(room),notice:'',seen:[],links:[],audience:[]});save();
            }else if(q.action==='disconnect'&&r){routes.splice(routes.indexOf(r),1);save();}
            else if(q.action==='register'&&r?.platform==='discord'&&valid(r)) await api.register(r);
            else return no();
        }
        return ChatStatus.parse({manage,code,channels:routes.filter(r=>r.story===story).map(r=>{
            const link=r.links.find(l=>l.account===ctx.accountId && valid(r,l));
            return {platform:r.platform,channel:r.channel,space:r.space,active:active(r),linked:!!link,direct:!!link?.direct,gm:r.gm,sheets:r.sheets,
                problem:manage?(!valid(r)?'Reconnect after account changes.':r.problem):undefined};
        })});
    }
    function control(ctx:Context,room:PartyView,action:string,fields:object={}){
        const body=PartyControl.parse({action,revision:room.revision,commandId:randomUUID(),...fields});
        if(changeParty(ctx,p,{kind:'control',round:room.roundId,body},publish).kind!=='ok')return no();
        return readParty(ctx,p,room.id)??no();
    }
    function generate(r:Route,ctx:Context,room:PartyView,target:string|null){
        if(!models||!models.ready('narrate')||r.gm==='manual'||!valid(r)||room.review?.generating||!room.review?.versions.some(v=>v.target===target)) return no();
        void generateParty(ctx,p,room.roundId,{action:'generate',target,revision:room.revision,commandId:randomUUID()},models,ctx.signal)
            .catch(()=>{r.problem='Check the narrator in Parties.';});
        return 'Draft requested. Review in Parties or use gm drafts. Nothing was published.';
    }
    function gm(r:Route,ctx:Context,room:PartyView,text:string){
        const [verb,arg,more]=text.trim().split(/\s+/);
        const selected=room.review?.versions.filter(v=>v.selected)??[];
        if(verb==='actions')return page(room.seats.map((s,i)=>(i+1)+'. '+s.label+' '+(s.words?.publicText||s.status)+(s.words?.gmNote?' [GM only] '+s.words.gmNote:'')).join('\n'),arg??'');
        if(verb==='drafts')return page('Revision '+room.revision+'\n'+selected.map(v=>(room.seats.find(s=>s.id===v.target)?.label??'Group')+' ['+v.finish+'] '+v.text).join('\n'),arg??'');
        if(verb==='generate')return generate(r,ctx,room,arg?room.seats[Number(arg)-1]?.id??no():null);
        if(verb==='write')return 'Saved revision '+control(ctx,room,'write',{target:null,text:text.slice(5).trim()}).revision;
        if(!verb||!['lock','resolve','approve','publish','next','reopen','pause','resume'].includes(verb))return 'gm actions | lock | resolve | generate [seat number] | write text | drafts [page] | approve REV | publish REV | next | reopen | pause | resume';
        if((verb==='approve'||verb==='publish') && (String(room.revision)!==arg||more))return 'Check gm drafts and use the displayed revision.';
        const fields=verb==='resolve'?{decisions:decisions(room)}:verb==='approve'?{versions:selected.map(v=>v.id)}:
            verb==='publish'?{approval:room.review?.approval}:verb==='lock'||verb==='reopen'?{expectedHead:room.currentHead}:
            verb==='pause'||verb==='resume'?{paused:verb==='pause'}:{};
        const updated=control(ctx,room,verb==='resume'?'pause':verb,fields);
        return 'Round '+updated.number+' / '+updated.state+' / revision '+updated.revision;
    }
    const decisions=(room:PartyView)=>room.seats.filter(s=>s.status==='ready').map(s=>({seatId:s.id,initiative:0,allow:true,claim:'',after:null,item:null}));
    function command(r:Route,e:Remote){
        if(e.name==='link'){
            const pair=pairs.get(e.text);
            if(!pair||pair.until<=Date.now()||pair.route!==r||!valid(r,pair.link)||r.links.some(l=>l.user===e.user&&l.account!==pair.link.account)) return no();
            if(pair.link.account===r.owner){
                const room=readParty(context(r.owner,r.auth,p),p,r.story)??no();
                r.cursor=cursor(room);
                r.audience=room.seats.filter(s=>s.status!=='inactive').map(s=>s.id);
                r.notice='';
            }else if(!active(r))return no();
            pairs.delete(e.text);
            r.links=r.links.filter(l=>l.account!==pair.link.account);
            r.links.push({...pair.link,user:e.user});save();return 'Linked to this party. Use /cn2 status.';
        }
        const l=r.links.find(x=>x.user===e.user);
        if(!l||!valid(r,l))return no();
        const ctx=context(l.account,l.auth,p);
        const room=readParty(ctx,p,r.story)??no(), mine=room.seats.find(s=>s.mine&&s.id===l.seat);
        if(e.round!==undefined&&e.round!==room.roundId+'.'+room.lock) return 'This button is from an older round.';
        if(e.name==='unlink'){
            for(const [k,pair] of pairs)if(pair.route===r&&pair.link.account===l.account)pairs.delete(k);
            r.links=r.links.filter(x=>x!==l);save();return 'Disconnected.';}
        if(!active(r))return no();
        if(e.name==='gm' && room.gm) return gm(r,ctx,room,e.text);
        if(e.name==='status')return 'Round '+room.number+' / '+room.state+(room.paused?' / paused':'')+' / '+room.seats.map(s=>s.label+': '+s.status+(s.id===room.turn?' (to act)':'')).join(', ');
        if(e.name==='latest'){
            const row=readPartyFeed(ctx,p,r.story,Math.max(0,room.lock-1),!!mine)?.deliveries.at(-1);
            return row?page([row.shared,row.personal].filter(Boolean).join('\n'),e.text):'No published result this round.';
        }
        if(e.name==='scene')return page(room.briefing||'No shared briefing yet.',e.text);
        if(e.name==='help')return '/cn2 '+commands.join(' | ');
        if(!mine||mine.status==='next')return no();
        if(['time','character','inventory','balance'].includes(e.name)){
            if(!r.sheets)return 'Seat information is disabled for this channel.';
            return page(seatSheet(ctx,p,r.story,mine.id,e.name)??'Ask the GM to bind your character.',e.text);
        }
        if(!['action','say','whisper','pass'].includes(e.name)||(!e.text.trim()&&e.name!=='pass'))return no();
        if(e.name==='pass'&&mine.words)return 'Use Parties to replace an existing submission with a pass.';
        const words={publicText:e.name==='whisper'?mine.words?.publicText??'':e.name==='pass'?'':e.name==='say'?'"'+e.text+'"':e.text,
            gmNote:e.name==='whisper'?e.text:mine.words?.gmNote??'',pass:e.name==='pass'};
        const body=PartySubmission.parse({commandId:randomUUID(),roundId:room.roundId,seatId:mine.id,revision:mine.revision,epoch:mine.epoch,words});
        return changeParty(ctx,p,{kind:'submit',story:r.story,body}).kind==='ok'?'Submitted for round '+room.number+'.':refusal;
    }

    function receive(platform:ChatPlatform,headers:Parameters<typeof signed>[1],body:Buffer) {
        const event=decode(platform,body.toString('utf8')),now=Date.now();
        if('ping' in event) {
            if(!routes.some(x=>x.platform===platform&&(!event.ping||x.app===event.ping)&&signed(x,headers,body,now)&&valid(x))) return no();
            return {type:1};
        }
        const r=routes.find(x=>x.platform===platform&&x.app===event.app&&x.space===event.space&&x.channel===event.channel);
        if(!r||!signed(r,headers,body,now)||!valid(r))return no();

        const key=createHash('sha256').update(event.event).digest('hex');
        r.seen=r.seen.filter(([,until])=>until>now);
        let text=refusal;
        if(r.seen.some(([id])=>id===key))text='Already received. Check status.';
        else if(r.seen.length<1024){
            // Reserve before a side effect, even across a service restart.
            r.seen.push([key,now+610000]);save();
            try{text=command(r,event);}catch{ text=refusal; }
        }
        const pic=event.name==='character'&&r.sheets&&text!==refusal?r.links.find(l=>l.user===event.user&&valid(r,l))?.portrait:undefined;
        if(event.round && platform==='slack'){
            void api.ephemeral(r,event.user,text,pic).catch(()=>{r.problem='Button response unconfirmed.';});
            return '';
        }
        return answer(platform,text,pic);
    }
    let stopped=false;
    async function sync(r:Route) {
        if(stopped||working.has(r)||!valid(r)||!active(r))return;
        working.add(r);
        try{
            const ctx=context(r.owner,r.auth,p);
            let room=readParty(ctx,p,r.story);
            if(!room||!room.gm||room.paused||room.stale)return;
            const added=room.seats.filter(s=>s.status!=='inactive'&&!r.audience.includes(s.id));
            if(added.length){r.audience.push(...added.map(s=>s.id));save();}
            if(r.gm==='automatic' && models?.ready('narrate') && room.state==='collecting' && room.seats.length &&
                room.seats.every(s=>s.status==='ready'&&!s.words?.gmNote)){
                room=control(ctx,room,'lock',{expectedHead:room.currentHead});
                room=control(ctx,room,'resolve',{decisions:decisions(room)});
                generate(r,ctx,room,null);
            }
            const permitted=(l?:Link)=>!stopped && valid(r,l) && active(r) && (!l||r.links.includes(l)) && !p.parties.get(r.story)?.paused;
            // Advance before handing a delivery to a remote service. An unknown
            // acknowledgement stays uncertain. The native feed is authoritative.
            const pending=readPartyFeed(ctx,p,r.story,r.cursor)?.deliveries??[];
            for(const row of pending){
                if(!permitted())return;
                r.cursor=row.cursor;save();
                await api.deliver(r,null,row.shared,()=>permitted());
            }
            for(const link of r.links){
                if(!link.direct||!link.seat||!permitted(link))continue;
                const local=context(link.account,link.auth,p);
                for(const row of readPartyFeed(local,p,r.story,link.cursor,true)?.deliveries??[]){
                    if(row.seatId!==link.seat||!permitted(link))break;
                    link.cursor=row.cursor;save();
                    if(row.personal)await api.deliver(r,link.user,row.personal,()=>permitted(link),undefined,link.portrait);
                }
            }
            const notice=[room.roundId,room.lock,room.state,room.turn,room.review?.generating?'writing':''].join(':');
            if(r.notice!==notice && (room.state==='collecting'||(room.state==='review'&&!room.review?.generating))){
                r.notice=notice;save();
                const next=room.seats.find(s=>s.id===room.turn);
                const message='Round '+room.number+(room.state==='review'?' is waiting for GM review.':next?' / '+next.label+' to act.':' is open. Use /cn2 action, say or pass.');
                await api.deliver(r,null,message,()=>permitted()&&p.parties.get(r.story)?.roundId===room!.roundId,room.roundId+'.'+room.lock);
            }
        } catch {r.problem='Delivery or automation unconfirmed. Check the native transcript before taking further action.';save();}
        finally {working.delete(r);}
    }
    return {settings,receive,stop:()=>{stopped=true;},tick:async()=>{
        for(const [k,v] of pairs) if(v.until<Date.now())pairs.delete(k);
        await Promise.all(routes.map(sync));
    }};
}
