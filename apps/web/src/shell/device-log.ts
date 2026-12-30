// Only coarse timings for the mounted owner workspace. No event target, text, URL or request data is retained.
import { createContext, useEffect, useMemo, useRef } from 'react';
import type { DiagnosticReport } from '@cn2/contracts';
import type { PanelId } from './places.ts';

type Log = NonNullable<DiagnosticReport['device']>;
export const DeviceLog = createContext<Log>([]);

export function useDeviceLog(ownerStory:string | undefined, panel:PanelId|null, status:string) {
    const log=useMemo<Log>(()=>[],[ownerStory]);
    const tool=useRef(panel);
    useEffect(()=>{ tool.current=panel; },[panel]);
    useEffect(()=>{
        if (!ownerStory) return;
        const record=(kind:Log[number]['kind'], ms:number|null, area:string, http:number|null=null)=>{
            log.unshift({at:new Date().toISOString(),kind,ms,area,http});
            if (log.length>50) log.pop();
        };
        let frame=0;
        const click=(e:MouseEvent)=>{
            if (frame || document.hidden) return;
            const start=e.timeStamp;
            frame=requestAnimationFrame(()=>{
                frame=0;
                const ms=Math.round(performance.now()-start);
                if (!document.hidden && ms>=100 && ms<60000) record('slow-click',ms,tool.current ?? 'story');
            });
        };
        document.addEventListener('click',click,true);
        const prefix='/api/v2/stories/'+ownerStory+'/';
        let observer:PerformanceObserver|undefined;
        if (typeof PerformanceObserver!=='undefined' && PerformanceObserver.supportedEntryTypes?.includes('resource')) {
            observer=new PerformanceObserver(list=>{
                for (const entry of list.getEntries()) {
                    const req=entry as PerformanceResourceTiming;
                    if (req.initiatorType!=='fetch') continue;
                    const http=req.responseStatus || null;
                    if (req.duration<1500 && (!http || http<400)) continue;
                    const url=new URL(req.name);
                    if (url.origin!==location.origin) continue;
                    const preferences=url.pathname==='/api/v2/me/preferences';
                    if (!preferences && !url.pathname.startsWith(prefix)) continue;
                    record(http && http>=400?'http-error':'slow-request',Math.round(req.duration),
                        preferences?'preferences':tool.current ?? 'story',http);
                }
            });
            observer.observe({type:'resource'});
        }
        return ()=>{
            observer?.disconnect();
            document.removeEventListener('click',click,true);
            cancelAnimationFrame(frame);
        };
    },[log,ownerStory]);
    useEffect(()=>{
        if (ownerStory && status==='offline') {
            log.unshift({at:new Date().toISOString(),kind:'offline',ms:null,area:tool.current ?? 'story',http:null});
            if (log.length>50) log.pop();
        }
    },[status,log,ownerStory]);
    return log;
}
