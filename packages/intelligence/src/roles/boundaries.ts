import type { Edit, Scene } from '@cn2/application';
import { outsideSpeech, plain, sentences } from './text.ts';
import { displayOffsets, elapsedAction } from './timing.ts';

export function enRoute(scene:Scene) {
    return scene.sections.some(s=>s.id==='now' && s.lines.some(l=>l.id==='way'));
}

// A resolved scene has no second tracking pass. Do not commit an arrival
// against a still-active journey, or a present device time outside the step.
export function beyondStep(scene:Scene,text:string):string|undefined {
    if(!scene.campaignStart)return;
    const start=Date.parse(scene.campaignStart.slice(0,16)+'Z'), end=Date.parse(scene.frame.now.slice(0,16)+'Z');
    const travelling=enRoute(scene);
    const duration=elapsedAction(text);
    if(duration && (duration.op.payload as {minutes:number}).minutes>(end-start)/60000)
        return 'The narrated passage of time exceeds this step. Stay within the confirmed interval.';
    for(const {text:part} of sentences(outsideSpeech(text))){
        if(/\b(if|when|before|until|once|will|would|could|might|imagin\w*|rememb\w*|recal\w*|earlier|yesterday|tomorrow|broken|wrong|fast|slow|stuck|scheduled|due|alarm|back then)\b/i.test(part))continue;
        if(travelling && /\b(?:we|you|they|the two of (?:you|them)) (?:finally )?(?:arrive(?:d)?(?: at|[.!*]|$)|reach(?:ed)? (?:our|your|their|the) destination|pull(?:ed)? (?:up to|into) (?:the |your |their )?(?:driveway|garage|destination|parking lot|gate)\b)/i.test(part))
            return 'The journey is still in progress. End on the way, before arrival or any interaction at the destination.';
        const m=/(?:\b(?:clock|watch|display|phone|dashboard)(?: on the dash(?:board)?)? (?:reads|shows|displays) (?:now )?|\b(?=\d{1,2}:\d\d(?:\s*[ap]m)? on the (?:dash(?:board)?|clock|display|watch)\b))(\d{1,2}):(\d\d)(?:\s*([ap])m)?\b/i.exec(part);
        if(!m || !Number.isFinite(start+end) || end<start || end-start>=86400000)continue;
        const offsets=displayOffsets(scene.campaignStart,m);
        if(offsets.length && !offsets.some(n=>n<=(end-start)/60000))
            return 'A displayed time falls outside the confirmed interval. Leave out device readings and respect the final clock.';
    }
}

const name=/^\p{Lu}[\p{L}'-]{1,39}$/u;
/** Only correct a direct second-person address by the sole other speaker.
 * A nickname needs explicit direction in the present character's public profile. */
export function addressEdits(scene:Scene,text:string):Edit[] {
    const {player,present,names}=scene.frame;
    if(!player || present.length!==2 || !present.includes(player) ||
        /\b(?:mimic\w*|impersonat\w*|echo\w*|mock\w*|repeat\w*|quot\w*|read\w* aloud|to (?:himself|herself|themselves)|mirror|recording|phone|intercom|voice ?mail|flashback|remember\w*|you (?:say|ask|said|call))\b/i.test(outsideSpeech(text)))return [];
    const other=present.find(x=>x!==player);
    if(!other)return [];
    const first=(id:string)=>names[id]?.split(/\s+/)[0]??'';
    const listener=first(player),speaker=first(other);
    if(!name.test(listener)||!name.test(speaker)||listener===speaker)return [];
    const voices=scene.sections.find(s=>s.id==='voices');
    const card=voices?.lines.find(l=>l.id==='profile:'+other && l.for==='all');
    const aliases=new Set([speaker]);
    if(card){
        const direction=listener+' calls '+speaker+' "';
        for(const piece of plain(card.text).split(direction).slice(1)){
            const alias=piece.split('"')[0]!;
            if(name.test(alias))aliases.add(alias);
        }
    }
    const edits:Edit[]=[];
    for(const speech of plain(text).matchAll(/"([^"\n]+)"/g)){
        for(const hit of speech[1]!.matchAll(/(?:^|[.!?]\s+)(\p{Lu}[\p{L}'-]{1,39}),\s+(?=(?:you\b|(?:I|we)\b[^.!?"]{0,55}\byou\b))/gu)){
            const before=hit[1]!;
            if(!aliases.has(before) || Object.keys(names).some(id=>id!==other && names[id]!.split(/\s+/).includes(before)))continue;
            const start=speech.index+1+hit.index+hit[0].indexOf(before);
            edits.push({start,end:start+before.length,before,after:listener,cite:(before===speaker?'present/present:':'voices/profile:')+other});
        }
    }
    return edits;
}
