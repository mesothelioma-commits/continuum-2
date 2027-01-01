// Story-local minutes, never wall time. Only a named, visible scheduled event can
// anchor a countdown. A timer, estimate or a possible plan is not such an event.
import type { Candidate, Edit, Scene } from '@cn2/application';
import { outsideSpeech, placesOf, plain, sentences } from './text.ts';

/** Possible elapsed minutes to a device display within one story day.
 * A leading zero fixes 24-hour notation. The caller must bound the interval. */
export function displayOffsets(start:string,match:RegExpExecArray):number[] {
    const hour=Number(match[1]), minute=Number(match[2]), suffix=match[3];
    if(hour>23 || minute>59 || (suffix && (hour<1 || hour>12)))return [];
    const hours=suffix ? [hour%12+(/^p/i.test(suffix)?12:0)] :
        hour>=1 && hour<=12 && !match[1]!.startsWith('0') ? [hour%12,hour%12+12] : [hour];
    const from=new Date(Date.parse(start.slice(0,16)+'Z'));
    return hours.map(h=>((h-from.getUTCHours())*60+minute-from.getUTCMinutes()+1440)%1440);
}

const small = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const words = (n: number): string => n < 20 ? small[n]! : tens[Math.floor(n/10)]! + (n%10 ? '-' + small[n%10] : '');
const units = new Map(Array.from({length:100},(_,i) => [words(i),i] as const));
const amount = [...units.keys()].reverse().join('|').replaceAll('-', '[- ]');
const quantity = new RegExp('\\b(\\d{1,3}|' + amount + ')\\s+minutes?\\b','gi');
const value = (s:string) => units.get(s.toLowerCase().replace(' ','-')) ?? Number(s);
const stamp = (s:string) => Date.parse(s.slice(0,16)+'Z');
export const timeClaim = (s:string) => /\b(?:minutes?|hours?|\d{1,2}:\d{2})\b/i.test(s);

const filledPrefix = /\b(?:they|we|he|she|I|you|the two of them)\s+(?:burn(?:s|ed|t)?(?: through)?|kill(?:s|ed)?|waste[sd]?|pass(?:es|ed)?|spends?|spent)\s+(?:(?:the|those|another)\s+)?(?:next\s+)?$/i;
export function mentionsTimeFilled(text:string):boolean {
    const bare=outsideSpeech(text).replace(/[*_]/g,'').trim();
    return [...bare.matchAll(quantity)].some(hit=>filledPrefix.test(bare.slice(0,hit.index)));
}

/** Completed time-filling narration. Require an actor, not a suggestion or an instruction. */
export function timeFilled(text:string):number|null {
    const bare=outsideSpeech(text).replace(/[*_]/g,'').trim();
    if (/\b(?:maybe|if|would|may|could|will|shall|should|might|can|must|almost|roughly|about|not|never|no|without|plan\w*|hope\w*|remember\w*|imagin\w*|usually|always|every day|ago|yesterday|tomorrow|earlier|left|remaining)\b|n't\b|\?/i.test(bare)) return null;
    const hits=[...bare.matchAll(quantity)];
    if (hits.length!==1) return null;
    const hit=hits[0]!;
    if (!filledPrefix.test(bare.slice(0,hit.index))) return null;
    return value(hit[1]!) || null;
}

// A completed, timed activity can be tracked even if the extractor only returned
// "nothing". Do not estimate durations for dialogue, gestures or off-screen cuts.
export function completedDuration(s:string): number | null {
    const filled=timeFilled(s);
    if (filled!==null) return filled;
    const bare = outsideSpeech(s).replace(/[*_]/g,'').trim();
    if (/\b(?:would|may|could|might|should|if|will|can|must|always|normally|sometimes|plan\w*|expect\w*|about|almost|roughly|another|not|never|ago|earlier|remember\w*|yesterday|tomorrow|usually|until|left|before|remaining)\b|n't\b|\?/i.test(bare)) return null;
    const hits = [...bare.matchAll(quantity)];
    if (hits.length !== 1) return null;
    const hit = hits[0]!, before = bare.slice(0,hit.index), after = bare.slice(hit.index+hit[0].length);
    const done = /^(?:they|we|i|she|he|you)\s+wait(?:ed|s)?\s+$/i.test(before.trimStart()) && /^[.!\s]*$/.test(after)
        || (!before.trim() && /^\s+(?:pass(?:ed)?|elapse[ds]?|later)\b/i.test(after))
        || /\b(?:took|takes|spent|spends?|lasted|lasts|(?:walked|walks?|worked|works?|drove|drives?|talked|talks?|waited|waits?|ran|runs?|practiced|practices?) for)\s+$/i.test(before);
    return done && value(hit[1]!) > 0 ? value(hit[1]!) : null;
}

export function elapsedAction(reply:string): Candidate | null {
    const bare = outsideSpeech(reply);
    const hits = sentences(reply).filter(s => completedDuration(bare.slice(s.at,s.at+s.text.length)) !== null);
    if (hits.length !== 1) return null;
    const quote = hits[0]!.text, minutes = completedDuration(quote);
    if (/\b(?:takes|lasts)\b/i.test(quote) || /\b(?:ago|remember\w*|yesterday|back then|used to)\b/i.test(reply)) return null;
    if (!minutes || quote.length > 400 || placesOf(reply,quote).length !== 1) return null;
    return { op:{kind:'clock.advance',schema:1,payload:{minutes}}, beat:0, quote };
}

// Generate regular English forms on both sides instead of stripping a final
// letter from names. Count all matching plans, even when one is an exact match.
function forms(word:string): string[] {
    if (/[^aeiou]y$/.test(word)) return [word,word.slice(0,-1)+'ies'];
    if (/(?:ss|sh|ch|x|z)$/.test(word)) return [word,word+'es'];
    return word.endsWith('s') ? [word] : [word,word+'s'];
}
const tokens = (s:string) => plain(s).toLowerCase().match(/[a-z]{3,}/g)?.filter(w=>!['the','and','for','with','from','her','his','our','their','this','that','your','into','have','time','today','tomorrow'].includes(w)).flatMap(forms) ?? [];
type Plan = {id:string;name:string;status:string;at:string};
export function countdowns(scene:Scene, reply:string, beats:readonly Candidate[], speech?:(at:number)=>number):Edit[] {
    const schedule = scene.state.world['schedule'] as {plans:Record<string,Plan>} | undefined;
    if (!schedule || !/minutes?\b/i.test(reply)) return [];
    const visible = scene.sections.find(s=>s.id==='schedule')?.lines ?? [];
    const plans = Object.values(schedule.plans).filter(p=>p.status==='pending' && visible.some(l=>l.id==='plan:'+p.id &&
        (l.for==='all' || (scene.frame.player && Array.isArray(l.for) && l.for.includes(scene.frame.player)))));
    if (!plans.length) return [];
    const moves = [];
    for (const b of beats) {
        const spans = placesOf(reply,b.quote);
        if (spans.length!==1 || b.op.kind!=='clock.advance') return [];
        moves.push({end:spans[0]!.end,beat:b.beat,minutes:(b.op.payload as {minutes:number}).minutes});
    }
    const text = plain(reply), parts = sentences(reply), edits:Edit[]=[];
    for (const hit of text.matchAll(quantity)) {
        const at = hit.index, end=at+hit[0].length;
        const part = parts.find(s=>s.at<=at && s.at+s.text.length>=end);
        if (!part || /\b(?:if|maybe|roughly|about|around|almost|under|over|at least|ago|earlier|yesterday|tomorrow|remember\w*|would|could|timer|countdown|late|jok\w*|lied|pretend\w*)\b|\?/i.test(part.text)) continue;
        if (/\b(?:hours?|days?)\s+(?:and\s+)?$/i.test(text.slice(0,at)) || /[.\d-]$/.test(text.slice(0,at))) continue;
        const after=text.slice(end,part.at+part.text.length), before=text.slice(part.at,at);
        const explicit=/^\s+(?:(?:left|remaining)\s+)?(?:until|till|before|to)\s+/i.test(after);
        const remaining=/^\s+(left|remaining)\b/i.test(after);
        const checked=/\b(?:checks?|checked|checking|looks? at|glances? at|reads?)\b[^.!?\n]{0,56}\b(?:time|phone|clock|watch|screen)\b/i.test(text.slice(Math.max(0,at-220),at));
        const standalone = (!/[a-z0-9]/i.test(before) || /"\s*$/.test(before)) && !/[a-z0-9]/i.test(after);
        if (!explicit && !remaining && !(standalone && checked)) continue;
        if (/\b(?:in|for|wait|take|give|spend|need|takes|took|spent|lasts|another)\s*$/i.test(before)) continue;
        const context = new Set(tokens(explicit ? after : text.slice(Math.max(0,at-1600),at)));
        const matches = plans.filter(p=>tokens(p.name).some(w=>context.has(w)));
        if (matches.length!==1) continue;
        const plan=matches[0]!, prior=moves.filter(m=>m.end<=at);
        const now=stamp(scene.frame.now)+(speech?.(at) ?? 0)*60000+prior.reduce((n,m)=>n+m.minutes,0)*60000;
        const minutes=(stamp(plan.at)-now)/60000;
        if (!Number.isInteger(minutes) || minutes<1 || minutes>999 || minutes===value(hit[1]!)) continue;
        const raw=hit[1]!;
        let number=/^\d/.test(raw) || minutes>=100 ? String(minutes) : words(minutes);
        if (/^[A-Z]/.test(raw)) number=number[0]!.toUpperCase()+number.slice(1);
        edits.push({start:at,end,before:reply.slice(at,end),after:number+(minutes===1?' minute':' minutes'),cite:'schedule/plan:'+plan.id,
            clock:{verdict:'contradicted',at: new Date(now).toISOString(),beat:prior.at(-1)?.beat ?? -1,
                revision:scene.branchId+'/'+scene.head,audience:scene.frame.player ?? 'story'}});
    }
    return edits;
}
