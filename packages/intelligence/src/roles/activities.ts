// A hint is not a command. Only an enacted, completed activity can use it.
// Defaults are whole minutes, with conservative bounds on the tracker's estimate.
import type { Candidate, Scene } from '@cn2/application';
import { outsideSpeech, placesOf, sentences } from './text.ts';

export type Estimate = {quote:string; minutes:number};
const activities: readonly [RegExp,number,number,number][] = [
    [/\b(?:makes?|made|brew(?:s|ed)?|prepare[sd]?) (?:us |them |me )?(?:(?:a |two |some |the |fresh |hot )*(?:(?:cups?|mugs?|pot) of )?)?(?:coffee|tea|espresso)\b/i,4,1,10],
    [/\b(?:(?:takes?|took|ha[ds]|have) (?:a )?(?:quick |long |hot |cold )*(?:shower|bath)|shower(?:s|ed)?)\b/i,10,3,25],
    [/\b(?:(?:gets?|got) dressed|change[sd]? (?:clothes|outfits?|into (?:a |his |her |my |their )?(?:shirt|dress|jeans|suit|uniform|pajamas|clothes)))\b/i,3,1,8],
    [/\b(?:brush(?:es|ed)? (?:my|his|her|their|our) teeth|wash(?:es|ed)? (?:my|his|her|their|our) face)\b/i,2,1,4],
    [/\b(?:cook(?:s|ed)?|makes?|made|prepare[sd]?) (?:a |some |the )?(?:breakfast|lunch|dinner|supper|meal|sandwich|pancakes|eggs)\b/i,15,3,45],
    [/\b(?:eats?|ate|finish(?:es|ed)? eating) (?:my |his |her |their |our |the )?(?:breakfast|lunch|dinner|supper|meal)\b/i,12,3,35],
    [/\b(?:wash(?:es|ed)?|do(?:es)?|did|dry|dries|dried) (?:the )?dishes\b/i,6,2,15],
    [/\b(?:clean(?:s|ed)?|tid(?:y|ies|ied)|vacuum(?:s|ed)?) (?:up )?(?:the |my |our )?(?:kitchen|bedroom|living room|bathroom|apartment)\b/i,12,3,40],
    [/\b(?:work(?:s|ed) out|finish(?:es|ed)? (?:a |the |my |her |his |their )?workout)\b/i,25,5,60],
    [/\b(?:finish(?:es|ed)?|complete[sd]?) (?:the |a |an |my |his |her |their )?(?:report|painting|repair|lesson|interview|meeting|training session|rehearsal|photo shoot|recording session)\b/i,15,3,60],
    [/\b(?:pack(?:s|ed)?|unpack(?:s|ed)?) (?:my |his |her |their |our |the |a )?(?:bags?|suitcases?|luggage|boxes|backpack)\b/i,7,2,25],
    [/\b(?:sets? up|pack(?:s|ed)? up) (?:my |his |her |their |our |the |a )?(?:tent|equipment|gear|workstation|computer|camera|tripod|lighting)\b/i,5,1,25],
    [/\b(?:fold(?:s|ed)?|hangs? up|hung up) (?:the |my |our )?(?:laundry|clothes)\b/i,6,2,20],
    [/\b(?:boil(?:s|ed)?) (?:the |a )?(?:water|kettle)\b/i,3,1,6],
    // For less predictable tasks require a supported verb AND a cited model estimate.
    [/\b(?:assembl(?:e|es|ed)|built|builds?|repair(?:s|ed)?|decorat(?:e|es|ed)|organiz(?:e|es|ed)|writ(?:e|es)|wrote|edit(?:s|ed)?|paint(?:s|ed)?|polish(?:es|ed)?|install(?:s|ed)?|bake[sd]?|roast(?:s|ed)?|rehears(?:e|es|ed)|finish(?:es|ed)?|complete[sd]?) (?:the |a |an |my |his |her |their |our )[\w-]+/i,0,1,45],
];
const uncertain = /\b(?:if|unless|would|should|could|might|may|can|will|shall|must|never|not|no|without|instead|almost|before|about to|going to|let's|remember\w*|plan\w*|suggest\w*|want\w*|promis\w*|imagin\w*|pretend\w*|try|tries|tried|start\w*|begin\w*|began|stop\w*|usually|always|sometimes|yesterday|tomorrow|earlier|ago|already|had been|used to|wish\w*|dream\w*|told|said|asks?|asked|says?)\b|n't\b|'ll\b|[?]/i;
const parallel = /\b(?:while|meanwhile|simultaneously|at the same time|as)\b/i;
const next = /\b(?:then|afterwards?|next|finally|once done)\b/i;

export function activityTime(scene:Scene, reply:string, hints:readonly Estimate[]=[]):Candidate | undefined {
    const clock = scene.state.world['clock'] as {paused?:boolean} | undefined;
    if (!scene.settings.track || !clock || clock.paused || !scene.state.bundle.some(m=>m.id==='clock' && m.version==='2.0.0')) return;
    const both = scene.player+'\n'+reply, bare = outsideSpeech(both);
    // Explicit timing outranks estimates, even when a failed read cannot resolve it.
    if (/\b(?:minutes?|hours?|days?|seconds?)\s+(?:later|pass\w*|elapse\w*)\b|\b(?:for|after|spent|took|lasted|in|skip|advance|wait\w*)\s+\w+(?:[- ]\w+){0,2}\s+(?:minutes?|hours?|days?|seconds?)\b|\b(?:skip|fast-forward|advance) (?:the )?(?:time|clock)\b/i.test(bare)) return;
    const cited = hints.flatMap(h=>{
        if (!h.quote.trim()) return [];
        const spans=placesOf(both,h.quote);
        return spans.length===1 ? [{...spans[0]!,minutes:h.minutes}] : [];
    });
    const seen = new Set<number>(), timeline:{end:number;minutes:number}[] = [];
    let total=0, group=0, previous=0;
    let first=-1;
    for(const part of sentences(bare)) {
        if (part.text.length>600 || uncertain.test(part.text)) continue;
        const hits = activities.flatMap(([re,base,min,max],id)=>{
            const hit=re.exec(part.text);
            if (!hit || seen.has(id)) return [];
            const at=part.at+hit.index, end=at+hit[0].length;
            const prefix=bare.slice(Math.max(part.at,at-50),at);
            if (/^boil/i.test(hit[0]) && /\b(?:makes?|made|brew(?:s|ed)?|prepare[sd]?) [^.!?\n]{0,30}\b(?:coffee|tea|espresso)\b/i.test(bare)) return [];
            if (!prefix.trim() || /\bto (?:quickly|slowly|finally|also|just)\s+$/i.test(prefix) || /\b(?:to|a|an|the|my|his|her|their|our|your|hot|cold|quick|long|new|old|from|in|under|into|of|for|at|after|that|which|who)\s+$/i.test(prefix)) return [];
            if (/\bshower(?:s|ed)?\b/i.test(hit[0]) && /^shower$/i.test(hit[0]) && !/\b(?:I|we|they|you|and|then)\s+$/i.test(prefix)) return [];
            if (/^shower(?:s|ed)?$/i.test(hit[0]) && /^\s+(?:her|him|me|them|us|you|with)\b/i.test(bare.slice(end))) return [];
            const confirmed=cited.filter(h=>h.minutes>=min && h.minutes<=max && h.start>=part.at &&
                h.start<=at && h.end>=end && h.end<=part.at+part.text.length);
            const minutes = confirmed.length===1 ? confirmed[0]!.minutes : base;
            return minutes ? [{id,at,end,minutes,base}] : [];
        }).sort((a,b)=>a.at-b.at);
        for(const hit of hits) {
            if (!hit.base && hits.some(other=>other.base && other.at<hit.end && other.end>hit.at)) continue;
            if (hit.at<previous) continue;
            const gap=bare.slice(previous,hit.at);
            const together=timeline.length && !next.test(gap) && (parallel.test(gap) || (previous>=part.at && parallel.test(part.text.slice(0,hit.at-part.at))));
            if (!together) group=0;
            total+=Math.max(0,hit.minutes-group);
            group=Math.max(group,hit.minutes);
            seen.add(hit.id);
            if (first<0) first=hit.at;
            timeline.push({end:Math.max(0,hit.end-scene.player.length-1),minutes:total});
            previous=hit.end;
        }
    }
    if (!total || previous-first>4000 || total>scene.settings.maxAdvanceMinutes) return;
    return {op:{kind:'clock.advance',schema:1,payload:{minutes:total}},quote:both.slice(first,previous),beat:0,activity:timeline};
}
