// What makes prose go stale, measured without a model (P08.3): openings and phrases used again, a needless question at
// the end, words the story's narration avoids. The Narrative Editor is asked only when this finds something, and only
// about what it found. Style never outranks what happened: an edit that touches a name, a number or speech is refused.
import { contentWords, outsideSpeech, placesOf, plain, sentences } from './text.ts';
import type { Scene } from '@cn2/application';

/** Advisory only. A script change can be a name or an intentional quotation. */
export function isolatedWord(text: string, scene: Scene): string | null {
    const words = text.match(/\p{L}[\p{L}\p{M}]*/gu) ?? [];
    const other = words.filter(w => /[^\p{Script=Latin}\p{M}]/u.test(w));
    if (!other.length) return null;
    // A token containing both scripts is still suspect inside dialogue, in either order.
    const fused = other.find(w => /\p{Script=Latin}\p{M}*\p{Script=Latin}/u.test(w));
    const word = fused ?? other[0]!;
    // A standalone sign, label or quoted glyph is intentional until shown otherwise.
    if(!fused && /^\p{Script=Han}$/u.test(word)){
        const [before='',after='']=text.split(word);
        if(!/^\s+[a-z]/.test(after)||/\b(?:reads?|says?|written|symbol|character|glyph|label)\s*$/i.test(before))return null;
    }
    if (!fused && (other.length !== 1 || words.length < 3 || (!/^\p{Script=Han}$/u.test(word) && !/^[\p{Ll}\p{Lo}]\p{M}*\p{L}/u.test(word)))) return null;
    if (['"' + word + '"', '“' + word + '”', '‘' + word + '’', "'" + word + "'"].some(q => text.includes(q))) return null;
    const scripts = [
        [/\p{Script=Cyrillic}/u, /\b(?:cyrillic|russian|ukrainian|bulgarian|serbian)\b/i],
        [/\p{Script=Greek}/u, /\bgreek\b/i], [/\p{Script=Han}/u, /\b(?:chinese|mandarin|japanese)\b/i],
        [/\p{Script=Hangul}/u, /\bkorean\b/i], [/\p{Script=Arabic}/u, /\b(?:arabic|persian|urdu)\b/i],
        [/\p{Script=Hebrew}/u, /\bhebrew\b/i], [/\p{Script=Devanagari}/u, /\b(?:hindi|nepali|marathi)\b/i],
    ] as const;
    const script = scripts.find(([re]) => re.test(word));
    if (!script || !/\p{Script=Latin}/u.test(scene.player)) return null;
    const authored = [scene.player, scene.settings.style, scene.campaignGuidance ?? '',
        ...scene.lines.slice(-6).filter(l => l.role === 'player').map(l => l.text)];
    if (authored.some(s => script.some(re => re.test(s))) || Object.values(scene.frame.names).some(name => name.includes(word))) return null;
    return word;
}

export type Tic = Readonly<{ kind: 'opening' | 'phrase' | 'ending' | 'avoid' | 'recap'; quote: string; why: string }>;
const grams = (t: string, n: number) => { const w = plain(t).toLowerCase().match(/[\p{L}']+/gu) ?? []; return w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(' ')); };
const FILLER_END = /(?:what (?:do|would|will) you (?:do|say|think|want)|what(?:'s| is) (?:next|your (?:move|answer|plan))|so\b.{0,40}|(?:ready|shall we|sound good|deal|okay|your (?:call|move)))\s*\?["*_)]*$/i;

/** What in `reply` repeats the replies before it (newest last), or ends on a question nobody needed. */
export function ticsIn(reply: string, before: readonly string[], opts: { avoid?: readonly string[]; allowed?: readonly string[] } = {}): Tic[] {
    const out: Tic[] = [], recent = before.slice(-6), all = sentences(reply);
    const open = (t: string) => (sentences(t)[0]?.text ?? '').split(/\s+/).slice(0, 3).join(' ').toLowerCase();
    if (all[0] && recent.filter(t => open(t) === open(reply)).length >= 2) out.push({ kind: 'opening', quote: all[0].text, why: 'the last replies opened with the same words' });
    const seen = new Map<string, number>();
    for (const t of recent) for (const g of new Set(grams(t, 5))) seen.set(g, (seen.get(g) ?? 0) + 1);
    for (const s of all) {
        const again = grams(s.text, 5).find(g => (seen.get(g) ?? 0) >= 2 && contentWords(g).length >= 2 && !(opts.allowed ?? []).some(a => plain(a).toLowerCase().includes(g)));
        if (again && !out.some(t => t.quote === s.text)) out.push({ kind: 'phrase', quote: s.text, why: `"${again}" was used in earlier replies` });
    }
    const last = all.at(-1), asked = recent.slice(-4).filter(t => /\?["”*_)\s]*$/.test(t)).length;
    if (last && FILLER_END.test(plain(last.text)) && asked >= 2) out.push({ kind: 'ending', quote: last.text, why: 'reply after reply ends by asking the player what to do' });
    for (const a of opts.avoid ?? []) { const at = placesOf(reply, a)[0]; if (at && !out.some(t => t.kind === 'avoid' && t.quote === a)) out.push({ kind: 'avoid', quote: all.filter(s => s.at <= at.start).at(-1)?.text ?? a, why: `this story's narration avoids "${a}"` }); }
    return out.slice(0, 4);
}

/** How a reply measures up, for the quality record: plain counts, never a judgement. */
export function measure(reply: string): { words: number; paragraphs: number; speech: number; question: boolean } {
    const n = reply.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0, told = outsideSpeech(reply).match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
    return { words: n, paragraphs: reply.split(/\n\s*\n/).filter(p => p.trim()).length, speech: n ? Math.round((100 * (n - told)) / n) : 0, question: /\?["”*_)\s]*$/.test(reply) };
}

export type Trend = Readonly<{ replies: number; words: number; within: number; speech: number; questions: number; openings: number }>;
/**
 * The newest ten replies beside the newest thirty (quality.trends), so a drift shows as a trend and not as one bad
 * reply. Shares are per cent; `within`: the length the owner chose. Null while there are fewer than ten.
 */
export function qualityTrend(replies: readonly string[], words: readonly [number, number]): { recent: Trend; wider: Trend; worse: string[] } | null {
    if (replies.length < 10) return null;
    const of = (list: readonly string[]): Trend => {
        const m = list.map(measure), n = list.length, avg = (f: (x: (typeof m)[number]) => number) => Math.round(m.reduce((a, x) => a + f(x), 0) / n);
        const opens = new Map<string, number>();
        for (const t of list) { const o = (sentences(t)[0]?.text ?? '').split(/\s+/).slice(0, 3).join(' ').toLowerCase(); opens.set(o, (opens.get(o) ?? 0) + 1); }
        return { replies: n, words: avg(x => x.words), within: avg(x => (x.words >= words[0] && x.words <= words[1] ? 100 : 0)), speech: avg(x => x.speech), questions: avg(x => (x.question ? 100 : 0)), openings: [...opens.values()].filter(k => k >= Math.max(3, Math.ceil(0.3 * n))).length };
    };
    const recent = of(replies.slice(-10)), wider = of(replies.slice(-30)), worse: string[] = [];
    if (wider.within - recent.within >= 15) worse.push('length');
    if (recent.questions - wider.questions >= 20) worse.push('questions at the end');
    if (recent.openings - wider.openings >= 1) worse.push('repeated openings');
    return { recent, wider, worse };
}

// No story text leaves the detector. Only fixed instructions enter the system prompt.
export function rhythm(history: readonly string[], player: string): string {
    const recent = history.slice(-8);
    if (recent.length < 3) return '';
    const notes: string[] = [], frequent = (re: RegExp, n=3) => recent.filter(x=>re.test(x)).length >= n;
    // Count replies rather than hits. One literal scene can use many terms.
    // Allow a player to keep a bit going without turning it into a default voice.
    const recurring = (pattern: RegExp) => !pattern.test(player) &&
        (frequent(pattern,2) || history.slice(-16).filter(x=>pattern.test(x)).length >= 4);
    const legal = /\b(?:for the record|on the record|objection|overruled|counsel|testimony|verdict|courtroom|jury|lawsuit|binding agreement|legally binding|contractually|affidavit|deposition|statute|precedent|jurisdiction|litigation|plaintiff|defendant|file[sd]? (?:a|an) (?:motion|appeal|complaint)|exhibit [a-z])\b/i;
    const military = /\b(?:soldiers?|sergeant|batt(?:lefield|alion)|platoon|warfare|chain of command|combat|salut(?:e[sd]?|ing)|tactical(?:ly)?|debrief(?:ing)?|briefing|doctrine|flanking|reconnaissance|mission accomplished|marching orders|rules of engagement|commanding officer|at ease|copy that|roger that)\b/i;
    if (recurring(legal)) notes.push('Give courtroom banter and mock legal declarations a rest, including in dialogue. Let the character say what they mean. Keep real legal matters and established facts accurate.');
    if (recurring(military)) notes.push('Rest military metaphors and mock orders in dialogue and narration. Show the immediate action or feeling in everyday language. Preserve literal service history and genuine military situations.');
    // Count recurring forms across replies without feeding player text back as instructions.
    // Count shared sentence frames once per reply, even if the nouns vary.
    const frames=new Map<string,number>();
    for(const line of recent){
        const used=new Set<string>();
        for(const sentence of sentences(line)){
            const words=plain(sentence.text).toLowerCase().match(/\p{L}+/gu)??[];
            if(words.length<6)continue;
            const form=words.slice(0,7).map(w=>/^(?:i|it|we|you|they|the|a|an|he|she|his|her|is|are|was|to|of|and|with|that|for|as|like|if|but|not)$/.test(w)?w:'_');
            if(form.filter(w=>w!=='_').length>=3)used.add(form.join(' '));
        }
        for(const f of used)frames.set(f,(frames.get(f)??0)+1);
    }
    if([...frames.values()].some(n=>n>=3))notes.push('Vary recurring sentence frames, not just the nouns in them.');
    const institutional=/\b(?:committee|motion carried|executive|approval|paperwork|invoic\w*|union rules|official|resolution|quorum|department|all stations|for the record|protocol|polic(?:y|ies)|regulation\w*)\b/i;
    if(recurring(institutional))notes.push('Vary the joke structure. Skip mock rulings, workplace analogies and procedural punchlines in personal moments.');
    if(frequent(/\b(?:laugh(?:s|ing|ed)?|grin(?:s|ning|ned)?|chuckl\w*)\b/i,4))
        notes.push('Let dialogue carry warmth without a repeated laugh or smile reaction.');
    const addresses = new Map<string,number>();
    for(const text of recent){
        const names=new Set([...text.matchAll(/,\s+(\p{Lu}[\p{L}'-]+)(?=[.!?,"\u201d])/gu)].map(m=>m[1]!));
        for(const name of names)addresses.set(name,(addresses.get(name)??0)+1);
    }
    if([...addresses.values()].some(n=>n>=3))notes.push('Ease off repeated direct address. Reserve names and nicknames for moments that need them.');
    if(frequent(/\b(?:okay|right|wow|yeah|oh)\b[,.!?]/i,4))notes.push('Skip automatic acknowledgements and repeated interjections.');
    if(recurring(/\b(?:company policy|compliance|certifi\w+|infrastructure|requisition|management|contract\w*|department|officially|mandate|employee|approved|perks|merger|clause\w*)\b/i))
        notes.push('Let a personal moment stay personal. Avoid turning ordinary exchanges into business metaphors, rules or mock announcements. Keep real work factual.');
    const openings = recent.map(x=>x.trim().match(/^[*_]*([\p{L}]+)\b/u)?.[1]?.toLowerCase());
    if (openings.some(w=>w && openings.filter(v=>v===w).length >= Math.max(3,recent.length*.6)))
        notes.push('Vary the name-first reaction opening. Try direct dialogue or a consequence.');
    if (frequent(/["\u201d]\s*$/,Math.ceil(recent.length*.75))) notes.push('Let an action or silence close this beat instead of another quip.');
    if (frequent(/(?:\u2014[^\u2014]*){3}/)) notes.push('Use fewer dashes and asides.');
    if (frequent(/\blike (?:an?|the|someone|he|she|it)\b/i)) notes.push('Prefer a concrete detail over a simile.');
    if (frequent(/\b(?:negotiat\w*|agenda|protocol|audit|professional|logistics|spreadsheet|committee|hypothesis|report)\b/i))
        notes.push('Rest the business and procedural jokes unless the work itself matters.');
    if (frequent(/\b(?:grin|snort|chok|giggl|smirk|bites? (?:her|his) lip|eyebrow)\w*/i)) notes.push('Avoid reflex grins, eyebrow and lip gestures. Let feelings stand without deflection.');
    if (frequent(/\b(?:rain|drizzle|thunder|wind|sunlight)\b/i)) notes.push('Skip unchanged weather.');
    if (player.trim().split(/\s+/).length <= 18) notes.push('For a small exchange aim at the low end of the requested length. Leave room to respond.');
    return notes.length ? '\nRecent patterns to vary where natural: '+notes.join(' ') : '';
}

// Distinguish hearing a claim from witnessing an event. Never turn a joke into a possession.
// Evaluate the cited sentence, not an unrelated remark elsewhere in the reply.
// Unquoted action evidence wins over a second occurrence inside a quotation.
export function depictedOnly(quote:string, source:string) {
    const q=quote.trim();
    if(!q)return false;
    const parts=source.split(/(?<=[.!?])\s+|\n/).filter(x=>x.includes(q));
    return parts.length>0 && parts.every(part=>{
        const at=part.indexOf(q);
        const prefix=part.slice(0,at+q.length);
        return /\b(?:on[- ]screen|in (?:the|that|a) (?:clip|recording|movie|video|film|flashback|dream|photo)|(?:screen|video|footage|clip|photo) (?:shows?|depicts?|plays?)|imagines?|pictures? (?:herself|himself|themself))\b/i.test(prefix)
            && !/\b(?:back in the room|meanwhile|off[- ]screen|in reality)\b/i.test(prefix);
    });
}

export function retrospective(quote:string, source:string) {
    const q=quote.trim();
    if(!q)return false;
    const matches=source.split('\n').filter(line=>line.includes(q));
    return matches.length>0 && matches.every(line=>{
        const dialogue=[...line.matchAll(/["\u201c]([^"\u201d\n]+)["\u201d]/g)];
        return !outsideSpeech(line).includes(q) && dialogue.some(([full,s])=>full.includes(q) &&
            /\b(?:remember|earlier|yesterday|last (?:night|week)|this morning|ago|we (?:already |just )?(?:had|did|drank|bought|made|got|lost|filmed|ignored|dodged|used|finished|were|went)|i (?:already |just )?(?:drank|bought|lost|used|finished|went)|you (?:said|did|had|told))\b/i.test(s!));
    });
}

export function reportedOnly(quote:string, source:string): boolean {
    const q = quote.trim();
    if (!q) return false;
    if(retrospective(q,source)||depictedOnly(q,source))return true;
    const lines = source.split('\n').filter(x=>x.includes(q));
    if (!lines.length) return false;
    // Check the surrounding sentence too. Extractors often quote just the noun.
    return lines.every(line => {
        if (line.replace(/["\u201c][^"\u201d\n]*["\u201d]/g,' ').includes(q)) return false;
        return /\b(?:own|owned|equipment|gear|we have|we['\u2019]ve got|i have|remember when|you (?:confessed|told|promised|always|never)|used to|we once|jok\w*|kidding)\b/i.test(line);
    });
}

// Surface errors are advisory. Match within an utterance, never across
// punctuation, a speaker boundary, or a line break. Preserve original offsets.
export function echoes(text:string):string[] {
    const words=[...text.matchAll(/\p{L}[\p{L}\p{M}]*(?:['\u2019-][\p{L}\p{M}]+)*/gu)];
    const hits:string[]=[];
    const norm=(s:string)=>plain(s).toLowerCase();
    const adjacent=(i:number)=>/^[ \t]+$/.test(text.slice(words[i-1]!.index+words[i-1]![0].length,words[i]!.index));
    for(let i=1;i<words.length && hits.length<3;i++){
        if(!adjacent(i))continue;
        const left=norm(words[i-1]![0]), right=norm(words[i]![0]);
        const stem=right.split('-')[0]!;
        const compound=stem!==right && left.length>=3 && (left===stem || left+'s'===stem || stem+'s'===left);
        // A doubled short word can be a hesitation. Longer exact repeats
        // and repeated groups are worth a look, never automatic deletion.
        let width=compound || (left===right && left.length>=3 && /\p{Ll}/u.test(words[i]![0])) ? 1 : 0;
        for(let n=2;n<=4 && n<=i && i+n<=words.length;n++){
            const a=words[i-n]!.index, b=words[i]!.index;
            const end=words[i+n-1]!;
            if(!/^[\p{L}\p{M}'\u2019 \t-]+$/u.test(text.slice(a,end.index+end[0].length)))continue;
            if(norm(text.slice(a,b).trim())===norm(text.slice(b,end.index+end[0].length)))width=n;
        }
        if(width){
            const end=words[i+width-1]!, quote=text.slice(words[i-width]!.index,end.index+end[0].length);
            if(quote.length<=140 && !hits.includes(quote))hits.push(quote);
            i+=width-1;
        }
    }
    return hits;
}

// Compare the shape of spoken endings, including a comma or dash introducing
// a punchline. Mask content words. Never turn dialogue into instructions.
export function repeatedCadence(history:readonly string[],player:string) {
    function forms(text:string){
        const found=new Set<string>();
        for(const m of plain(text).matchAll(/"([^"\n]+)"/g)){
            const ending=m[1]!.trim().split(/[.!?]+/).filter(x=>x.trim()).at(-1);
            if(!ending)continue;
            const tokens=ending.toLowerCase().match(/\p{L}+(?:'\p{L}+)?|[,;:\-]/gu)?.slice(-10)??[];
            if(tokens.length<5)continue;
            const frame=tokens.map(w=>contentWords(w).length?'_':w);
            if(frame.filter(w=>w==='_').length>=2 && frame.filter(w=>w!=='_').length>=3)
                found.add(frame.join(' '));
        }
        return found;
    }
    const counts=new Map<string,number>(),requested=forms('"'+player.replace(/"/g,'')+'"');
    for(const text of history.slice(-8))for(const key of forms(text)){
        const n=(counts.get(key)??0)+1;
        if(n>=3&&!requested.has(key))return true;
        counts.set(key,n);
    }
    return false;
}

export function copyWarnings(text:string) {
    const hits = text.match(/\b[a-z]{3,}[*_]+,[A-Za-z]+|\b[a-z]{3,},[a-z]{2,}\b|\b[A-Za-z]{3,}[.!?][A-Z][a-z]+\b|\b[A-Za-z]+,[A-Z][a-z]+|\b[a-z]+[.!?] (?:she|he|they|it|that|we|you)\b|\byou (?:wanders|says|goes|thinks|walks)\b|\b(?:a|the)(?:fraction|instant|moment|second|minute)\b/gu) ?? [];
    return [...new Set(hits)].slice(0,3);
}

/** Advisory only. Never rewrite a character's intended future or recollection. */
export function periodMismatch(reply:string,now:string) {
    const hour=Number(now.slice(11,13));
    if (!Number.isInteger(hour) || hour<5 || hour>23) return;
    const period=hour<12?'morning':hour<17?'afternoon':'evening';
    const line=outsideSpeech(reply).match(/\b(?:it(?:'s| is)|the time is|right now it is)\s+(?:still |already |now )?(morning|afternoon|evening|night)\b/i);
    if (line && line[1]!.toLowerCase()!==period && !(hour>=17 && line[1]!.toLowerCase()==='night')) return line[0];
}
