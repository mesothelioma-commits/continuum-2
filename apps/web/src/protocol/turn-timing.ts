import type { Diagnostics } from '@cn2/contracts';

// This tab only. Wall time spans reloads. No story text, session credentials or model names.
type Mark = { command:string; start:number; attempt?:string; firstFrame?:number; received?:number; finalFrame?:number };
const key='cn2.turn-times';
function marks():Mark[] {
    try {
        const data:unknown=JSON.parse(sessionStorage.getItem(key)??'[]');
        return Array.isArray(data) ? data.slice(-50).filter(x=>x && Number.isSafeInteger(x.start) &&
            x.start<=Date.now() && Date.now()-x.start<86400000) : [];
    } catch { return []; }
}
function save(list:Mark[]) {
    try { sessionStorage.setItem(key,JSON.stringify(list.slice(-50))); } catch { /* storage optional */ }
}
export function sentAt(command:string) {
    save([...marks().filter(x=>x.command!==command),{command,start:Date.now()}]);
}
export function correlate(command:string,attempt:string) {
    const all=marks(), mark=all.find(x=>x.command===command);
    if(mark && !mark.attempt) { mark.attempt=attempt; save(all); }
}
function note(attempt:string,stage:'received'|'firstFrame'|'finalFrame') {
    const all=marks(), mark=all.find(x=>x.attempt===attempt);
    if(!mark || mark[stage]!==undefined) return;
    if(stage==='firstFrame' && mark.received!==undefined) return;
    mark[stage]=Date.now()-mark.start;
    save(all);
}
export function rendered(attempt:string,final:boolean,visible=true) {
    if(final) note(attempt,'received');
    if(!visible || typeof document==='undefined' || document.hidden || typeof requestAnimationFrame!=='function') return;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(!document.hidden) note(attempt,final?'finalFrame':'firstFrame');
    }));
}
export function withDeviceTimes(data:Diagnostics):Diagnostics {
    const all=marks();
    data.details?.forEach((d,i)=>{
        const attempt=data.attempts?.[i], mark=attempt && all.find(x=>x.attempt===attempt);
        if(!mark || !d.elapsed) return;
        for(const k of ['firstFrame','received','finalFrame'] as const) {
            const ms=mark[k];
            if(typeof ms==='number' && Number.isSafeInteger(ms) && ms>=0 && ms<86400000) d.elapsed[k]=ms;
        }
    });
    delete data.attempts;
    return data;
}
