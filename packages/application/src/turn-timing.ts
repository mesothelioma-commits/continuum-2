// Operational data only. Do not add performance-dependent values to replay or backups.
import type { Ports } from './ports.ts';

type Stage = 'scene'|'campaign'|'direction'|'memory'|'context'|'narration'|'checks'|'validation'|'commit'|'saved'|'tracked';
type Snapshot = Partial<Record<Stage,number>>;
const byStore = new WeakMap<Ports,Map<string,{story:string; start:number; ms:Snapshot}>>();

export function beginTiming(p:Ports,story:string,attempt:string) {
    const start=performance.now(), ms:Snapshot={};
    let clock=start;
    const samples=byStore.get(p) ?? new Map();
    byStore.set(p,samples);
    if(samples.size>=512) samples.delete(samples.keys().next().value!);
    samples.set(attempt,{story,start,ms});
    return {
        lap(stage:Stage) {
            const now=performance.now();
            ms[stage]=(ms[stage]??0)+Math.round(now-clock);
            clock=now;
        },
        add(stage:Stage,duration:number) { ms[stage]=(ms[stage]??0)+Math.round(duration); },
        saved(tracked:boolean) {
            ms.saved=Math.round(performance.now()-start);
            if(tracked) ms.tracked=ms.saved;
        }
    };
}

export function finishTracking(p:Ports,story:string,attempt:string) {
    const sample=byStore.get(p)?.get(attempt);
    if(sample?.story===story && sample.ms.saved!==undefined)
        sample.ms.tracked??=Math.round(performance.now()-sample.start);
}

export function timingOf(p:Ports,story:string,attempt:string) {
    const sample=byStore.get(p)?.get(attempt);
    return sample?.story===story ? {...sample.ms} : undefined;
}
