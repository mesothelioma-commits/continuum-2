import { createHmac, timingSafeEqual, verify } from 'node:crypto';
import { z } from 'zod';
import type { ChatSetup } from '@cn2/contracts';

const id=z.string().regex(/^[A-Za-z0-9]{2,40}$/);
const identity=z.strictObject({app:id,space:id,channel:id,user:id,event:z.string().min(1).max(256),
    name:z.string().regex(/^[a-z-]{1,24}$/), text:z.string().max(4000), round:z.string().optional()});
export type Remote=z.infer<typeof identity>;
export const commands=['link','unlink','action','say','whisper','pass','inventory','balance','character','scene','time','status','latest','gm','help'];
type Headers=Record<string,string|string[]|undefined>;
export function signed(config:ChatSetup, h:Headers, body:Buffer, now:number) {
    const slack=config.platform==='slack';
    const t=h[slack?'x-slack-request-timestamp':'x-signature-timestamp'];
    const sig=h[slack?'x-slack-signature':'x-signature-ed25519'];
    if(typeof t!=='string'||typeof sig!=='string'||!/^\d{10}$/.test(t)||Math.abs(now-Number(t)*1000)>300000) return false;
    if(slack) {
        const hash=createHmac('sha256',config.verify).update('v0:'+t+':').update(body).digest('hex');
        return /^v0=[a-f0-9]{64}$/.test(sig) && timingSafeEqual(Buffer.from(hash),Buffer.from(sig.slice(3)));
    }
    if(!/^[a-f0-9]{128}$/i.test(sig)||!/^[a-f0-9]{64}$/i.test(config.verify)) return false;
    return verify(null,Buffer.concat([Buffer.from(t),body]),{
        key:Buffer.from('302a300506032b6570032100'+config.verify,'hex'),format:'der',type:'spki'
    },Buffer.from(sig,'hex'));
}

const slackAction=z.object({api_app_id:id,team:z.object({id}),channel:z.object({id}),user:z.object({id}),
    trigger_id:z.string(),actions:z.array(z.object({value:z.string()})).length(1)});
const discordEvent=z.object({type:z.union([z.literal(2),z.literal(3)]),id,application_id:id,guild_id:id,channel_id:id,
    member:z.object({user:z.object({id})}),data:z.object({name:z.string().optional(),custom_id:z.string().optional(),
        options:z.array(z.object({name:z.string(),value:z.string()})).optional()})});
export function decode(platform:ChatSetup['platform'],raw:string): Remote | {ping:string} {
    if(platform==='slack') {
        const f=new URLSearchParams(raw);
        if(f.has('payload')){
            const a=slackAction.parse(JSON.parse(f.get('payload')!));
            const [name,round]=a.actions[0]!.value.split(':');
            return identity.parse({app:a.api_app_id,space:a.team.id,channel:a.channel.id,user:a.user.id,event:a.trigger_id,name,round,text:''});
        }
        const cmd=f.get('command')?.slice(1), line=(f.get('text')??'').trim();
        const name=cmd==='cn2' ? line.split(/\s/)[0] || 'help' : cmd;
        return identity.parse({app:f.get('api_app_id'),space:f.get('team_id'),channel:f.get('channel_id'),user:f.get('user_id'),
            event:f.get('trigger_id'),name,text:cmd==='cn2'?line.slice(name!.length).trim():line});
    }
    const data=JSON.parse(raw);
    if(data.type===1) return {ping:data.application_id===undefined?'':id.parse(data.application_id)};
    const d=discordEvent.parse(data);
    const option=(key:string)=>d.data.options?.find(o=>o.name===key)?.value;
    const [name,round]=d.type===3 ? (d.data.custom_id??'').split(':') : [d.data.name==='cn2'?option('command'):d.data.name];
    return identity.parse({app:d.application_id,space:d.guild_id,channel:d.channel_id,user:d.member.user.id,event:d.id,name,round,text:option('text')??''});
}

const plain=(text:string)=>({type:'plain_text',text,emoji:false});
const buttons=['status','scene','character','inventory','time','balance','latest','pass'];
export function display(platform:ChatSetup['platform'],text:string,round?:string,portrait?:string) {
    if(platform==='slack') return {text:'Continuum update',unfurl_links:false,unfurl_media:false,blocks:[
        {type:'section',text:plain(text),...(portrait?{accessory:{type:'image',image_url:portrait,alt_text:'Portrait'}}:{})},
        ...(round?[{type:'actions',elements:buttons.map(k=>({type:'button',action_id:k,text:plain(k),value:k+':'+round}))}]:[])
    ]};
    return {content:text.replace(/@(everyone|here)/gi,'@\u200b$1'),allowed_mentions:{parse:[]},
        ...(portrait?{embeds:[{thumbnail:{url:portrait}}]}:{}),
        ...(round?{components:[buttons.slice(0,4),buttons.slice(4)].map(row=>({type:1,components:row.map(k=>({type:2,style:2,label:k,custom_id:k+':'+round}))}))}:{})};
}
export function answer(platform:ChatSetup['platform'],text:string,portrait?:string) {
    const data=display(platform,text,undefined,portrait);
    return platform==='slack'?{...data,response_type:'ephemeral',replace_original:false}:{type:4,data:{...data,flags:64}};
}

export function transport(send:typeof fetch=fetch) {
    async function post(c:ChatSetup,path:string,data:unknown,valid?:()=>boolean,retry=0):Promise<{id?:string|undefined}> {
        const slack=c.platform==='slack';
        const response=await send((slack?'https://slack.com/api/':'https://discord.com/api/v10/')+path,{
            method:'POST',headers:{Authorization:(slack?'Bearer ':'Bot ')+c.token,'Content-Type':'application/json'},
            body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(10000)});
        if(response.status===429 && retry<2 && valid){
            const seconds=Number(response.headers.get('retry-after')||1);
            if(seconds>=0&&seconds<=20){
                await new Promise(resolve=>setTimeout(resolve,Math.ceil(Math.max(1,seconds)*1000)));
                if(valid())return post(c,path,data,valid,retry+1);
            }
        }
        if(!response.ok) throw Error('Delivery unconfirmed');
        const result=z.object({ok:z.boolean().optional(),id:id.optional(),ts:z.string().optional(),message_ts:z.string().optional()}).parse(await response.json());
        if(slack ? !result.ok || (!result.ts&&!result.message_ts) : !result.id) throw Error('Delivery unconfirmed');
        return result;
    }
    return {
        ephemeral:(c:ChatSetup,user:string,text:string,portrait?:string)=>post(c,'chat.postEphemeral',{channel:c.channel,user,...display('slack',text,undefined,portrait)}),
        register:(c:ChatSetup)=>post(c,'applications/'+c.app+'/guilds/'+c.space+'/commands',{
            name:'cn2',description:'Play a Continuum round',type:1,options:[
                {type:3,name:'command',description:'Party action',required:true,choices:commands.map(name=>({name,value:name}))},
                {type:3,name:'text',description:'Action, private note, link code or GM command'}]}),
        async deliver(c:ChatSetup,user:string|null,text:string,valid:()=>boolean,round?:string,portrait?:string) {
            let channel=user??c.channel;
            if(!valid()) return;
            if(c.platform==='discord' && user) channel=(await post(c,'users/@me/channels',{recipient_id:user},valid)).id!;
            const chunks=text.match(/[\s\S]{1,950}/gu)??[];
            for(const [i,part] of chunks.entries()) {
                if(i && c.platform==='slack') await new Promise(resolve=>setTimeout(resolve,1100));
                if(!valid()) return;
                const data=display(c.platform,part,i===chunks.length-1?round:undefined,i===0?portrait:undefined);
                if(c.platform==='slack') await post(c,'chat.postMessage',{...data,channel},valid);
                else await post(c,'channels/'+channel+'/messages',data,valid);
            }
        }
    };
}
