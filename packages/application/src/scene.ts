// The scene a Director is given (P08.2, P08.3): a branch's state, history and talk at one moment, what the state says
// in lines that carry who may know them, the notes that still hold, and what the owner chose. Built fresh for every
// call from stored history; nothing here is kept between calls.
import { effective, type Context, type HistoryEvent, type State } from '@cn2/core';
import { headOf } from './change.ts';
import { inheritedLore } from './lore-defaults.ts';
import { packSettings, CATALOG, piercingSight, promptSections, sceneFrame } from '@cn2/modules';
import type { AiSettings, Scene, StoryLine, StoryNote, Trace } from './director.ts';
import type { Derivation, Ports } from './ports.ts';
import { settingsOf } from './settings.ts';
import { stateAt } from './state.ts';

export const aiSettings = (p: Ports, storyId: string): AiSettings => settingsOf(p, storyId).settings;
/** Which revisions of a turn's two lines something was read from. */
export const readKey = (player: string, reply: string) => `${player}|${reply}`;

/** Kinds of note background work leaves; a turn-note (P04) is not one. */
const KINDS = new Set(['summary', 'campaign', 'scene', 'fan-words']);
export type NoteBody = Readonly<{ text: string; for: StoryNote['for']; /** Every revision it was written from. */ covers: readonly string[] }>;
/** The notes that still hold on this branch at `state`: every line they were written from is there as it was. */
export function notesOf(p: Ports, branchId: string, state: State): StoryNote[] {
    const found: Derivation[] = [];
    let b = p.history.branch(branchId), limit = state.seq;
    while (b) {
        for (const d of p.jobs.derivations(b.id)) if (KINDS.has(d.kind) && d.ofSeq <= limit) found.push(d);
        if (b.parentId === null || b.forkSeq === null) break;
        limit = Math.min(limit, b.forkSeq);
        b = p.history.branch(b.parentId);
    }
    if (!found.length) return [];
    const active = new Set(state.lines.map(l => l.revision));
    const out: StoryNote[] = [];
    for (const d of found.sort((x, y) => x.ofSeq - y.ofSeq)) {
        const n = JSON.parse(d.text) as NoteBody;
        if (n.covers.every(r => active.has(r))) out.push({ ...(d.kind === 'summary' ? {covers:n.covers} : {}), kind: d.kind, text: n.text, ofSeq: d.ofSeq, for: n.for });
    }
    // Only the newest hook and picture stand, and a hook for six turns.
    const newest = (kind: string) => out.filter(n => n.kind === kind).at(-1);
    const turns = state.lines.filter(l => l.role === 'reply').map(l => l.seq);
    return out.filter(n => (n.kind === 'campaign' || n.kind === 'scene' ? n === newest(n.kind) : true) && (n.kind !== 'campaign' || turns.filter(s => s > n.ofSeq).length < 6));
}

/**
 * What one reply was written from, or (no line) what the next would be: the scene again, as it was, and the account the
 * turn left. For the owner, as a trace is; which of it they may read is decided where it is laid out (GivenView).
 */
export function sceneOf(ctx: Context, p: Ports, storyId: string, line: string | null): { scene: Scene; trace: Trace | null; head: string } | null {
    if (p.stories.role(storyId, ctx.accountId) !== 'owner') return null;
    const b = p.history.currentBranch(storyId), head = headOf(b), of = (seq: number, player: string, attemptId: string | null) => sceneAt(p, { storyId, branchId: b.id, seq, player, attemptId });
    if (line === null) return { scene: of(b.head, '', null), trace: null, head };
    const e = p.history.events(b.id).find(x => x.body.type === 'turn.committed' && x.body.reply.occurrence === line);
    if (e?.body.type !== 'turn.committed') return null;
    return { scene: of(e.seq - 1, p.history.revision(e.body.player.revision)?.text ?? '', e.body.attemptId), trace: p.direction.trace(storyId, e.body.attemptId)?.trace ?? null, head };
}

export type SceneOf = Readonly<{ storyId: string; branchId: string; seq: number; player: string; attemptId: string | null }>;
// Cache only a frozen line list, by storage connection and exact replay lines.
const talks = new WeakMap<Ports['history'], WeakMap<State['lines'][number], StoryLine>>();
export function dialogue(p: Ports, source: State['lines']): readonly StoryLine[] {
    // Incremental replay shares frozen line objects only where occurrence and revision
    // are unchanged. Replacement, deletion, undo or a new store cannot reuse stale text.
    const cache = talks.get(p.history) ?? new WeakMap<State['lines'][number], StoryLine>();
    talks.set(p.history, cache);
    const missing: string[] = [];
    const lines = source.map(l => {
        const hit = cache.get(l);
        if (!hit) missing.push(l.revision);
        return hit;
    });
    if (missing.length) {
        const texts = new Map<string, string>();
        for (const r of p.history.revisions(missing)) texts.set(r.id, r.text);
        for (let i = 0; i < lines.length; i++) {
            if (lines[i]) continue;
            const l = source[i]!;
            const line = { occurrence: l.occurrence, revision: l.revision, role: l.role, text: texts.get(l.revision) ?? '', seq: l.seq };
            if (Object.isFrozen(l) && texts.has(l.revision)) cache.set(l, Object.freeze(line));
            lines[i] = line;
        }
    }
    return lines as StoryLine[];
}

// A room can stay the same through several different activities. Inspect
// effective effects, including replacement reads, without altering the save.
export function supersededScene(events: readonly HistoryEvent[],present:readonly string[]) {
    const {undone,corrected}=effective(events);
    for(let i=events.length-1;i>=0;i--){
        const {seq,body}=events[i]!;
        if(undone.has(seq)||(body.type!=='module'&&body.type!=='turn.committed'))continue;
        const changes=corrected.get(seq)?.events ?? body.events ?? [];
        if(changes.some(e=>e.type==='scene.changed'))return false;
        if(changes.some(e=>{
            const d=e.data as {who?:string;actor?:string;a?:string;b?:string};
            if(e.type==='posture.changed')return !!d.who && present.includes(d.who);
            if(e.type==='person.changed')return !!d.who && present.includes(d.who) &&
                (corrected.get(seq)?.operations ?? body.ops ?? []).some(o=>o.kind==='person.set' &&
                    ('activity' in (o.payload as object) || 'posture' in (o.payload as object)));
            if(e.type.startsWith('touch.'))return [d.a,d.b].some(id=>id && present.includes(id)) || e.type==='touch.ended';
            return /^media\.(watch|play)/.test(e.type);
        }))return true;
        if(body.type==='turn.committed' && body.tracked===false && !corrected.has(seq))return true;
    }
    return false;
}

/** `talk`: lines to give instead of the state's own (a turn read again sees the talk before it). */
export function sceneAt(p: Ports, o: SceneOf, given: { state?: State; talk?: readonly StoryLine[]; events?: readonly HistoryEvent[] } = {}): Scene {
    const state = given.state ?? stateAt(p, o.branchId, o.seq);
    const lines = given.talk ?? dialogue(p, state.lines);
    const recent = `${lines.slice(-4).map(l => l.text).join('\n')}\n${o.player}`;
    const run=p.library.instance(o.storyId);
    // Public reference only. Match complete terms, never execute package expressions.
    const words=(s:string)=>' '+s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
    const context=words(recent), latest=words(o.player);
    const {loreTotal,loreChars}=packSettings(state.bundle);
    const matches=(term:string,normalized:string,raw:string)=>{
        const t=words(term);
        if(t.length<=2 || !normalized.includes(t)) return false;
        // Short all-capital initialisms must not match ordinary words such as "can".
        return !/^[A-Z]{2,3}$/.test(term) || raw.split(/[^\p{L}\p{N}]+/u).includes(term) ||
            (term==='CAN' && normalized.includes(' can bus '));
    };
    const scored=(run?.script.lore??[]).flatMap(e=>{
        const n=e.terms.filter(t=>matches(t,context,recent)).length;
        const fresh=e.terms.some(t=>matches(t,latest,o.player));
        return n ? [{text:e.text,n,fresh}] : [];
    }).sort((a,b)=>Number(b.fresh)-Number(a.fresh)||b.n-a.n);
    const lore:string[]=[];
    let used=0;
    for(const e of scored){
        if(lore.length>=Math.min(6,loreTotal)) break;
        if(!lore.includes(e.text) && used+e.text.length+1<=loreChars){
            lore.push(e.text);
            used+=e.text.length+1;
        }
    }
    const frame = sceneFrame(CATALOG, state.bundle, state.world);
    const events=given.events ?? p.history.events(o.branchId,o.seq);
    const scene=state.world['scene'] as {summary?:string}|undefined;
    const superseded=!!scene?.summary && supersededScene(events,frame.present);
    const promptWorld=superseded ? {...state.world,scene:{...scene,summary:''}} : state.world;
    return {
        piercingSight:piercingSight(CATALOG,state.bundle,state.world,frame.player),
        inheritedLore:inheritedLore(p,o.storyId,state.bundle,run),references:lore,
        campaignGuidance: [run?.guidance,...lore].filter(Boolean).join('\n'),
        storyId: o.storyId, attemptId: o.attemptId, branchId: o.branchId, head: o.seq, state, events, lines, supersededScene:superseded,
        frame, sections: promptSections(CATALOG, state.bundle, promptWorld, { recent }),
        notes: notesOf(p, o.branchId, state), settings: aiSettings(p, o.storyId), player: o.player,
    };
}
