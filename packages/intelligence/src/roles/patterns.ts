// Locate echoes in assistant messages already selected for the narrator.
// Only fixed instructions and relative positions can cross into the system layer.
import { contentWords, plain, sentences } from './text.ts';

type Pattern = 'word' | 'phrase' | 'frame';
type Hit = { kind: Pattern; size: number; turn: number; sentence: number; speech: boolean };
const words = (s: string) => plain(s).toLowerCase().match(/[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*/gu) ?? [];

function scan(text: string, turn: number, visit: (key: string, hit: Hit) => void) {
    const source = plain(text.slice(0,8000));
    let left = 600, speech = false;
    for (const [i,s] of sentences(source).entries()) {
        for (const [j,part] of s.text.split('"').entries()) {
            if (j) speech = !speech;
            const w = words(part).slice(0,left);
            left -= w.length;
            const meaningful = w.map(x=>contentWords(x).length > 0);
            const emit = (kind: Pattern, key: string, size: number) =>
                visit(kind+' '+key,{kind,size,turn,sentence:i+1,speech});
            for (let start=0; start<w.length; start++) {
                const first = w[start]!;
                if (meaningful[start] && first.length>=6) emit('word',first,1);
                let count = meaningful[start] ? 1 : 0;
                for (let end=start+1; end<w.length && end<=start+5; end++) {
                    const size = end-start+1;
                    if (meaningful[end]) count++;
                    if (count>=2 || (count===1 && size>=3 && (meaningful[start] || meaningful[end])))
                        emit('phrase',w.slice(start,end+1).join(' '),size);
                    // Two stable edges around a changing slot, e.g. "turns
                    // every [small mishap] into music". Ignore slot width.
                    if (size>=5 && (meaningful[start] || meaningful[start+1]) && (meaningful[end-1] || meaningful[end]))
                        emit('frame',first+' '+w[start+1]+' * '+w[end-1]+' '+w[end],4);
                }
            }
            if (!left) return;
        }
    }
}

export function contextPatterns(history: readonly string[], player: string, protectedText: readonly string[] = []): string {
    const recent = history.slice(-16);
    if (recent.length<3) return '';
    const ignore = new Set<string>();
    for (const text of [player,...protectedText.slice(0,128)]) {
        scan(text,-1,k=>ignore.add(k));
        for (const w of words(text.slice(0,8000))) ignore.add('word '+w);
    }
    const counts = new Map<string,{last: Hit; count: number; near: number}>();
    recent.forEach((reply,i)=>scan(reply,recent.length-i,(key,hit)=>{
        if (ignore.has(key)) return;
        const prior=counts.get(key);
        if (prior?.last.turn===hit.turn) return;
        counts.set(key,{last:hit,count:(prior?.count ?? 0)+1,near:(prior?.near ?? 0)+Number(hit.turn<=8)});
    }));
    const ranked = [...counts.values()].filter(({last,near,count})=>{
        if (last.turn>4) return false;
        if (last.kind==='word') return near>=4 || count>=7;
        return near>=3 || count>=4 || (last.size>=5 && near>=2);
    }).sort((a,b)=> (b.last.size-a.last.size) || (b.near-a.near) || (a.last.turn-b.last.turn));
    const examples:string[] = [], used=new Set<string>();
    for (const {last:h,count} of ranked) {
        const at = h.turn+'/'+h.sentence;
        if (used.has(at)) continue;
        used.add(at);
        examples.push((h.speech?'dialogue':'narration')+' '+h.kind+' in sentence '+h.sentence+' of reply '+h.turn+' back ('+count+' replies)');
        if (examples.length===2) break;
    }
    return '\nCompare your last replies for recurring metaphors, joke setups, reactions and sentence shapes, even with different words. Let the present scene motivate a fresh response. Preserve deliberate callbacks, player cues, names, established facts and signature speech. Never mention this check.' +
        (examples.length ? ' Check these possible echoes, counting only assistant replies from newest: '+examples.join('; ')+'.' : '');
}
