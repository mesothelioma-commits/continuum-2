import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Context } from '@cn2/application';
import { ChatPlatform, Id } from '@cn2/contracts';
import type { chatBridge } from './chat-bridge.ts';

export function chatRoutes(app:FastifyInstance,bridge:ReturnType<typeof chatBridge>,session:(req:FastifyRequest,res:FastifyReply)=>Context|null){
    app.route<{Params:{id:string}}>({method:['GET','POST'],url:'/api/v2/parties/:id/chat',bodyLimit:8192,
        async handler(req,res){
            const ctx=session(req,res);
            if(!ctx)return res;
            try{return await bridge.settings(ctx,Id.parse(req.params.id),req.method==='GET'?undefined:req.body);}
            catch{return res.code(400).send({error:{code:'refused',message:'Check connection settings and party access.'}});}
        }});
    // Preserve the exact bytes signed by the chat service. No session credentials accepted.
    void app.register(async server=>{
        server.removeContentTypeParser('application/json');
        server.addContentTypeParser(['application/json','application/x-www-form-urlencoded'],{parseAs:'buffer'},(_req,buf,done)=>done(null,buf));
        server.post<{Params:{platform:string};Body:Buffer}>('/hooks/chat/:platform',{bodyLimit:65536},async(req,res)=>{
            try{
                if(req.headers.cookie||!Buffer.isBuffer(req.body))return res.code(401).send();
                return bridge.receive(ChatPlatform.parse(req.params.platform),req.headers,req.body);
            }catch{return res.code(401).send();}
        });
    });
    const timer=setInterval(()=>{void bridge.tick().catch(()=>{});},5000);
    timer.unref();
    app.addHook('onClose',async()=>{clearInterval(timer);bridge.stop();});
}
