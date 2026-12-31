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
    // Retrieve the full exchange and its neighbours for distinctive references.
    for (const [n,row] of words.entries()) {
        const i=kept[n]!;
        if ([...row].some(w=> (query.has(w) && freq.get(w)!<=kept.length/5) ||
            (recent.has(w) && freq.get(w)!<=4 && w.length>=6))) {
            for(let j=i-2;j<=i+2;j++) if(lines[j]) linked.add(lines[j]!.seq);
        }
    }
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
