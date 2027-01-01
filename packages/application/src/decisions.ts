// Diagnostic metadata lives with the trace, never in the event stream.
import type { ModuleEvent } from '@cn2/core';
import type { ReadDecision, Scene } from './director.ts';
import { priorSpeech } from './stage.ts';

function elapsed(events:readonly ModuleEvent[]) {
    let minutes=0, due=0;
    for (const e of events) {
        const d=e.data as {minutes:number; minute:number; from:number; ids:string[]};
        if (e.type==='clock.advanced') minutes+=d.minutes;
        if (e.type==='clock.set') minutes+=d.minute-d.from;
        if (e.type==='schedule.due') due+=d.ids.length;
    }
    return {minutes,due};
}
export function atCommit(scene:Scene,events:readonly ModuleEvent[],carry:number|undefined,
    holds:number,operations:number,prior?:readonly ModuleEvent[],proposal:readonly ModuleEvent[]=events):Partial<ReadDecision> {
    if (!scene.state.bundle.some(m=>m.id==='clock' && m.version==='2.0.0')) return {holds,operations};
    const delta=elapsed(events), carryIn=priorSpeech(scene);
    return {...delta,staged:elapsed(proposal).minutes,carryIn,carryOut:events.some(e=>e.type==="clock.set"||e.type==="clock.began")?0:carry??carryIn,holds,operations,
        ...(prior ? {net:delta.minutes-elapsed(prior).minutes} : {})};
}
