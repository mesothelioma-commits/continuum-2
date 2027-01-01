// A hint is not a command. Only an enacted, completed activity can use it.
// Defaults are whole minutes, with conservative bounds on the tracker's estimate.
import type { Candidate, Scene } from '@cn2/application';
import { outsideSpeech, placesOf, sentences } from './text.ts';
import { displayOffsets } from './timing.ts';

export type Estimate = {quote:string; minutes:number};
const activities: readonly [RegExp,number,number,number][] = [
    [/\b(?:makes?|made|brew(?:s|ed)?|prepare[sd]?) (?:us |them |me )?(?:(?:a |two |some |the |fresh |hot )*(?:(?:cups?|mugs?|pot) of )?)?(?:coffee|tea|espresso)\b/i,4,1,10],
    [/\b(?:(?:gets?|got|steps?|stepped) into (?:a |the )?shower|(?:takes?|took|ha[ds]|have) (?:a )?(?:quick |long |hot |cold )*(?:shower|bath)|shower(?:s|ed)?)\b/i,10,3,25],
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
// Recognize one trip and one shopping session across player and reply. A
// street cue needs a subsequent arrival. A checkout cue needs earlier shopping.
// Estimate through the approach to checkout, never assume payment or a return.
const walk = /\b(?:walk(?:s|ed)?|stroll(?:s|ed)?|hik(?:e|es|ed)) (?:over |back |together )?(?:(?:one|two|three|four|five|six|\d{1,2}) blocks?\b|home\b|to (?:the |a |our |their )?(?:market|supermarket|store|shop|mall|park|station|office|school|cafe|library|beach|restaurant|bakery|pharmacy|hotel|apartment|bus stop)\b)/i;
const street = /\b(?:halfway (?:down|along) (?:the |a )?(?:block|street)|(?:walk(?:s|ed)?|stroll(?:s|ed)?) (?:down|along) (?:the |a )?(?:block|street|sidewalk))\b/i;
const cart = /\b(?:grabs?|grabbed|takes?|took|gets?|got|pulls?|pulled|picks? up) (?:a |the )?(?:shopping )?(?:cart|basket|trolley)\b/i;
const arrival = /\b(?:arriv(?:e|es|ed) at|enter(?:s|ed)?|reach(?:es|ed)?|step(?:s|ped)? (?:inside|into)) (?:the |a )?(?:market|supermarket|store|shop|mall|park|station|office|school|cafe|library|bakery|pharmacy)\b/i;
const aisles = /\b(?:aisles?|produce section|dairy case|grocery shelves)\b/i;
const checkout = /\b(?:heads?|headed|makes?|made|steers?|steered|walk(?:s|ed)?|go(?:es)?|went|reach(?:es|ed)?|join(?:s|ed)?) (?:straight )?(?:(?:for|to|towards?) )?(?:the )?(?:checkout|register|cashier)\b/i;
const shopping = /\b(?:shop(?:s|ped)? for (?:groceries|food|clothes|supplies)|(?:do|does|did|finish(?:es|ed)?|complete[sd]?) (?:the |our |their |her |his |my )?(?:grocery )?shopping|(?:browse[sd]?|search(?:es|ed)?|work(?:s|ed)? (?:their|her|his|our) way through) (?:the |several |multiple )?aisles)\b/i;

const uncertain = /\b(?:if|unless|would|should|could|might|may|can|will|shall|must|never|not|no|without|instead|almost|before|about to|going to|let's|remember\w*|plan\w*|suggest\w*|want\w*|promis\w*|imagin\w*|pretend\w*|try|tries|tried|start\w*|begin\w*|began|stop\w*|usually|always|sometimes|yesterday|tomorrow|earlier|ago|already|had been|used to|wish\w*|dream\w*|told|said|asks?|asked|says?)\b|n't\b|'ll\b|[?]/i;
const parallel = /\b(?:while|meanwhile|simultaneously|at the same time|as)\b/i;
const next = /\b(?:then|afterwards?|next|finally|once done)\b/i;

// Only one plainly current, unquoted device reading can constrain an estimate.
// The activity must independently support the interval. Never infer a day jump.
function currentReading(scene:Scene,reply:string) {
    if (reply.match(/\b\d{1,2}:\d\d\b/g)?.length!==1) return;
    const line=sentences(reply).find(s=>/\d:\d\d/.test(s.text));
    if (!line) return;
    const match=/^[*_]*(?:(?:my|his|her|their|your|the) )?(?:phone|watch|(?:dash(?:board)? )?(?:clock|display)(?: on the dash(?:board)?)?) (?:reads|shows|displays) (?:now )?(\d{1,2}):(\d\d)(?:\s*([ap])m)?[.*_]*$/i.exec(line.text);
    if (!match || !outsideSpeech(reply).slice(line.at,line.at+line.text.length).includes(':')) return;
    const valid=displayOffsets(scene.frame.now,match)
        .filter(n=>n>0 && n<=Math.min(60,scene.settings.maxAdvanceMinutes));
    if(valid.length===1) return {...line,minutes:valid[0]!};
}

// A single estimate for the entire exchange, anchored at the final completed
// action. A tracker supplies the semantic judgment. No activity vocabulary is
// required. Never use a model estimate to establish an absolute time.
function contextual(scene: Scene, both: string, bare: string, estimate: Estimate): Candidate | undefined {
    const { minutes, quote } = estimate;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > Math.min(60,scene.settings.maxAdvanceMinutes)) return;
    const start = both.indexOf(quote);
    if (start < 0 || !quote.trim() || both.lastIndexOf(quote) !== start || quote.includes('\n')) return;
    const end = start + quote.length;
    const part = sentences(bare).find(s=>s.at<=start && s.at+s.text.length>=end);
    if (!part || /\b(?:planning|planned|intended|attempted|considered)\b/i.test(part.text) || uncertain.test(part.text) || bare.slice(start,end).trim() !== outsideSpeech(quote).trim()) return;
    if (/\b(?:minutes?|hours?|seconds?|days?|tomorrow|yesterday|later|last week|used to|would|until|intend\w*|expect\w*|hop(?:e|es|ing)|about to|going to|gonna|decid\w* to|will)\b|\d:\d\d/i.test(part.text)) return;
    const action = bare.slice(start,end);
    if (/\b(?:used to|could have|last night|in the past|the next day|back then|flashback|recall\w*|hope[sd]?|intends?|needs? to|supposed to|meant to|prepar(?:e|es|ed) to)\b/i.test(part.text)) return;
    if (/^\W*(?:i|he|she|it|we|you|they|\p{L}+)\s+(?:is|are|was|were|am|nods?|smiles?|shrugs?|blinks?|glances?|grins?|sighs?)\b/iu.test(action)) return;
    if ((action.match(/\p{L}+/gu)?.length ?? 0) < 3 || /["\u201c\u201d]/.test(quote)) return;
    return { op:{kind:'clock.advance',schema:1,payload:{minutes}}, quote, beat:0,
        activity:[{end:Math.max(0,end-scene.player.length-1),minutes}] };
}

export function activityTime(scene:Scene, reply:string, hints:readonly Estimate[]=[], elapsed?:Estimate):(Candidate & {reading?:string}) | undefined {
    const clock = scene.state.world['clock'] as {paused?:boolean} | undefined;
    if (!scene.settings.track || !clock || clock.paused || !scene.state.bundle.some(m=>m.id==='clock' && m.version==='2.0.0')) return;
    const reading=currentReading(scene,reply);
    const both = scene.player+'\n'+reply, bare = outsideSpeech(both);
    // Explicit timing outranks estimates, even when a failed read cannot resolve it.
    if (/\b(?:minutes?|hours?|days?|seconds?)\s+(?:later|pass\w*|elapse\w*)\b|\b(?:for|after|spent|took|lasted|skip|advance|wait\w*)\s+\w+(?:[- ]\w+){0,2}\s+(?:minutes?|hours?|days?|seconds?)\b|\b(?:skip|fast-forward|advance) (?:the )?(?:time|clock)\b/i.test(bare)) return;
    const interval=/\bin\s+\w+(?:[- ]\w+){0,2}\s+minutes?\b/i;
    if (!reading && interval.test(bare)) return;
    if (/\bin\s+\w+(?:[- ]\w+){0,2}\s+(?:hours?|days?|seconds?)\b/i.test(bare)) return;
    if (elapsed && reading) {
        const task=contextual(scene,both,bare,elapsed);
        if(task && elapsed.minutes===reading.minutes && task.activity![0]!.end<=reading.at)
            return {...task,reading:reading.text};
    }
    if (elapsed && !reading && !/\b\d{1,2}:\d\d\b|\b(?:minutes?|hours?|days?|seconds?)\b/i.test(bare)) {
        const estimate = contextual(scene,both,bare,elapsed);
        if (estimate) return estimate;
    }
    const cited = hints.flatMap(h=>{
        if (!h.quote.trim()) return [];
        const spans=placesOf(both,h.quote);
        return spans.length===1 ? [{...spans[0]!,minutes:h.minutes}] : [];
    });
    const seen = new Set<number>(), timeline:{end:number;minutes:number}[] = [];
    let total=0, group=0, previous=0, low=0, high=0, groupLow=0, groupHigh=0;
    let first=-1;
    let onFoot = false, hasCart = false, browsing = false;
    for(const part of sentences(bare)) {
        if (part.text.length>600) continue;
        // A later clause can negate something unrelated to taking the cart.
        const pickup = cart.exec(part.text);
        const clearPickup = pickup && !uncertain.test(part.text.slice(0,pickup.index + pickup[0].length)) &&
            !part.text.includes('?') && !/\b(?:if|unless)\b/i.test(part.text);
        const ambiguous = uncertain.test(part.text);
        if (ambiguous && !clearPickup) continue;
        const entered = clearPickup ? cart : arrival;
        const trip = onFoot && entered.test(part.text) ? entered : walk;
        const shop = hasCart && browsing && checkout.test(part.text) ? checkout : shopping;
        // A completed checkout can anchor a short interval independently
        // of a narrated clock. It does not establish an amount or account.
        const options: (typeof activities[number])[] = [...activities, [trip,5,2,20], [shop,12,4,40]];
        if(!hasCart && !browsing && /\b(?:receipt|register|card reader|cashier|checkout)\b/i.test(bare) &&
            !/\b(?:later|someday|usually|tomorrow|yesterday|intend|plan|going to|will)\b/i.test(part.text))
            options.push([/(?<=\b(?:i|we|he|she|they) )p(?:ay[s]?|aid) (?:for|at)\b/i,2,1,8]);
        if (!ambiguous && street.test(part.text)) onFoot = true;
        if (clearPickup) hasCart = true;
        if (!ambiguous && aisles.test(part.text)) browsing = true;
        const hits = options.flatMap(([re,base,min,max],id)=>{
            if (ambiguous && re !== cart) return [];
            const hit=re.exec(part.text);
            if (!hit || seen.has(id)) return [];
            const at=part.at+hit.index, end=at+hit[0].length;
            const prefix=bare.slice(Math.max(part.at,at-50),at);
            if (/^boil/i.test(hit[0]) && /\b(?:makes?|made|brew(?:s|ed)?|prepare[sd]?) [^.!?\n]{0,30}\b(?:coffee|tea|espresso)\b/i.test(bare)) return [];
            if (!prefix.trim() || /\bto (?:quickly|slowly|finally|also|just)\s+$/i.test(prefix) || /\b(?:to|a|an|the|my|his|her|their|our|your|hot|cold|quick|long|new|old|from|in|under|into|of|for|at|after|that|which|who)\s+$/i.test(prefix)) return [];
            if (/\bshower(?:s|ed)?\b/i.test(hit[0]) && /^shower$/i.test(hit[0]) && !/\b(?:I|we|they|you|and|then)\s+$/i.test(prefix)) return [];
            if (/^shower(?:s|ed)?$/i.test(hit[0]) && /^\s+(?:her|him|me|them|us|you|with)\b/i.test(bare.slice(end))) return [];
            if (/\binto (?:a |the )?shower\b/i.test(hit[0])) {
                const finish=bare.slice(end,end+900).match(/\b(?:(?:get[s]?|got|step[s]?|stepped|climb[s]?|climbed) out|dr(?:y|ies|ied) off|towel(?:s|ed|led|ing|ling)? off|get[s]? dressed)\b/i);
                if (!finish || uncertain.test(bare.slice(end,end+finish.index!)) ||
                    (reading && end+finish.index! >= scene.player.length+1+reading.at)) return [];
            }
            const confirmed=cited.filter(h=>h.minutes>=min && h.minutes<=max && h.start>=part.at &&
                h.start<=at && h.end>=end && h.end<=part.at+part.text.length);
            const blocks = re === walk && /\b(one|two|three|four|five|six|\d{1,2}) blocks?\b/i.exec(hit[0]);
            const count = blocks ? Number(blocks[1]) || ['','one','two','three','four','five','six'].indexOf(blocks[1]!.toLowerCase()) : 0;
            const fallback = count ? Math.min(max, count * 2) : base;
            const minutes = confirmed.length===1 ? confirmed[0]!.minutes : fallback;
            return minutes ? [{id,at,end,minutes,base,min,max}] : [];
        }).sort((a,b)=>a.at-b.at);
        for(const hit of hits) {
            if (!hit.base && hits.some(other=>other.base && other.at<hit.end && other.end>hit.at)) continue;
            if (hit.at<previous) continue;
            const gap=bare.slice(previous,hit.at);
            const separateTrip = hit.id === activities.length+1 && seen.has(activities.length) && shop === checkout;
            const together=!separateTrip && timeline.length && !next.test(gap) && (parallel.test(gap) || (previous>=part.at && parallel.test(part.text.slice(0,hit.at-part.at))));
            if (interval.test(part.text)) return;
            if (!together) group=groupLow=groupHigh=0;
            low+=Math.max(0,hit.min-groupLow);
            high+=Math.max(0,hit.max-groupHigh);
            groupLow=Math.max(groupLow,hit.min);
            groupHigh=Math.max(groupHigh,hit.max);
            total+=Math.max(0,hit.minutes-group);
            group=Math.max(group,hit.minutes);
            seen.add(hit.id);
            if (first<0) first=hit.at;
            timeline.push({end:Math.max(0,hit.end-scene.player.length-1),minutes:total});
            previous=hit.end;
        }
    }
    if (!total || previous-first>4000) return;
    const anchored=reading && previous<=scene.player.length+1+reading.at && reading.minutes>=low && reading.minutes<=high;
    if (anchored) {
        total=reading.minutes;
        // A single end reading fixes the total, never an additional interval.
        for (const step of timeline) step.minutes=Math.min(step.minutes,total);
        timeline[timeline.length-1]!.minutes=total;
    } else if (interval.test(bare) || total>scene.settings.maxAdvanceMinutes) return;
    return {op:{kind:'clock.advance',schema:1,payload:{minutes:total}},quote:both.slice(first,previous),beat:0,activity:timeline,...(anchored ? {reading:reading.text} : {})};
}
