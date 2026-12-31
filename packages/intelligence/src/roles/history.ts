import type { Scene } from '@cn2/application';

const terms = (text:string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

// Only complete chapter ranges whose exact source revisions are still active.
// The caller has already budgeted the original conversation; uncertainty keeps it.
export function coveredHistory(scene: Pick<Scene,'lines'|'player'|'notes'>, kept: readonly number[], included: Set<string>) {
    const skip = new Set<number>(), lines = scene.lines;
    if (kept.length < 48 || /\b(?:remember|earlier|before|yesterday|last time|back then|said|recall|quote|again|promise\w*|history|used to|forgot\w*|previous\w*)\b/i.test(scene.player)) return skip;
    const chapters = scene.notes.filter(n=>n.kind==='summary' && n.for==='narrator' && n.text.trim() && n.covers?.length &&
        included.has('note/summary/'+n.ofSeq));
    if (!chapters.length) return skip;
    const byRevision = new Map(lines.map((l,i)=>[l.revision,i]));
    const query = terms(scene.player);
    if (!query.size) return skip;
    const recent = terms(lines.slice(-4).map(l=>l.text).join(' '));
    const indexes = new Set(kept);
    const freq = new Map<string,number>();
    const words = kept.map(i=>terms(lines[i]!.text));
    for (const row of words) for (const w of row) freq.set(w,(freq.get(w)??0)+1);
    const linked = new Set<number>();
    // Long replies share incidental terms with many chapters. Retain every
    // rare direct hit and rank less precise clusters by inverse frequency.
    const ranked: {index:number; score:number}[]=[];
    const preserve=(i:number)=>{
        for(let j=i-2;j<=i+2;j++) if(lines[j]) linked.add(lines[j]!.seq);
    };
    for (const [n,row] of words.entries()) {
        const i=kept[n]!;
        if(i>=lines.length-32) continue;
        let direct=0, related=0, score=0;
        for(const w of row) {
            const hits=freq.get(w)!;
            const weight=Math.log(kept.length/hits);
            if (query.has(w) && hits<=kept.length/5) {
                if(hits<=4) preserve(i);
                direct++; score+=weight*3;
            }
            if (recent.has(w) && hits<=6 && w.length>=5) {
                related++; score+=weight;
            }
        }
        if (direct>=2 || related>=3 || (direct && related>=2)) ranked.push({index:i,score});
    }
    for(const hit of ranked.sort((a,b)=>b.score-a.score || b.index-a.index).slice(0,8)) preserve(hit.index);
    for(const note of chapters){
        const ids = note.covers!.map(r=>byRevision.get(r));
        if(ids.some((i,n)=>i===undefined || !indexes.has(i) || i!==ids[0]!+n) ||
            lines[ids.at(-1)!]?.seq!==note.ofSeq) continue;
        for(const i of ids as number[]){
            if (i>=lines.length-32 || i<2 || linked.has(lines[i]!.seq)) continue;
            skip.add(i);
        }
    }
    // Never separate a player's message from its answer.
    const retained = new Set(kept.filter(i=>!skip.has(i)).map(i=>lines[i]!.seq));
    for(const i of skip) if(retained.has(lines[i]!.seq)) skip.delete(i);
    return skip;
}
