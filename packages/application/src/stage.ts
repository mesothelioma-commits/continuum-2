// Proposals become changes here and nowhere else (P08.3). Each one read from a reply is planned in order on a copy of
// the state, with a model's permissions; one the story refuses is held for a person with the story's own reason, and
// whatever depended on it is refused in its turn. Then the engine's own passes run, as after every turn. The copy is
// thrown away: only the events go into the commit, with the text they came from.
import { handoff, explicitRemoval, installedReference, measuredInterval, wardrobeGap } from './continuity.ts';
import { effective, plan, runtime, type ModuleEvent, type Operation, type Role, type State, type World } from '@cn2/core';
import { CATALOG, autopilotPlan, autopilotScene, billsDue, crewNote, leastPlan, sceneFrame } from '@cn2/modules';
import type { Candidate, Finding, Scene } from './director.ts';

export type Staged = Readonly<{ ops: Operation[]; events: ModuleEvent[]; world: World }>;
type NewId = () => string;

/** Operations on a copy, all or none: what they change, or why not. */
export function tryOps(bundle: State['bundle'], world: World, ops: readonly Operation[], role: Role, newId: NewId): Staged | { why: string; code: string } {
    const r = plan(CATALOG, bundle, world, { ops: [...ops], role, actorId: null, newId });
    return r.ok ? { ops: [...r.ops], events: [...r.events], world: r.world } : { code: r.errors[0]?.code ?? 'invalid', why: r.errors.map(e => e.message).join('; ') };
}

export function stage(state: Pick<State, 'bundle' | 'world'>, candidates: readonly Candidate[], newId: NewId, pair?: ReturnType<typeof jointMove>): Staged & { refused: Finding[] } {
    const ops: Operation[] = [], events: ModuleEvent[] = [], refused: Finding[] = [];
    let world = state.world;
    const marks=new Set<string>();
    const markKey=(c:Candidate,what:unknown)=>{
        const p=c.op.payload as Record<string,unknown>;
        return JSON.stringify([c.quote,p['on'],p['where']??'',what]);
    };
    for (const c of candidates) {
        if(c.op.kind==='mark.add'){
            const p=c.op.payload as Record<string,unknown>;
            if(!p['hours'] && !p['clearedBy'] && marks.has(markKey(c,p['what'])))continue;
        }
        const batch = pair?.move === c ? pair.ops : [installedReference(world,c.op)];
        const r = tryOps(state.bundle, world, batch, 'model', newId);
        if ('why' in r) {
            // An unknown seat need not invalidate a separately stated pose. Revalidate every
            // other field, including the actor, and clear any previous seat. Never bypass capacity.
            if (c.op.kind === 'posture.set' && r.code === 'not_found') {
                const p = c.op.payload as Record<string, unknown>;
                if (p['seat'] && p['pose']) {
                    const pose = tryOps(state.bundle, world, [{ ...c.op, payload: { ...p, seat: '' } }], 'model', newId);
                    if (!('why' in pose)) {
                        ops.push(...pose.ops); events.push(...pose.events); world = pose.world;
                        refused.push({ kind: 'held', validationCode: r.code, why: `The pose is recorded. Check the seat. ${r.why}`,
                            quote: c.quote, ops: [{ ...c.op, payload: { who: p['who'], seat: p['seat'] } }], cites: [] });
                        continue;
                    }
                }
            }
            refused.push({ kind: 'held', validationCode: r.code, why: `The story refused this: ${r.why}`, quote: c.quote, ops: batch, cites: [] });
            continue;
        }
        if(c.op.kind==='fluid.release'){
            for(const e of r.events)if(e.type==='mark.set')marks.add(markKey(c,(e.data as {what:string}).what));
        }
        ops.push(...r.ops); events.push(...r.events); world = r.world;
    }
    return { ops, events, world, refused };
}

/** What a page cannot do without while time is skipped (`leastPlan`), each by itself, so one that is refused stops no other. */
export function keepPages(bundle: State['bundle'], from: World, newId: NewId): Staged {
    const ops: Operation[] = [], events: ModuleEvent[] = [];
    let world = from;
    if (!runtime(CATALOG, bundle).active.has('media')) return { ops, events, world };
    // Twice: what was accepted long enough ago is sent in the same step.
    for (let pass = 0; pass < 2; pass++) for (const x of leastPlan(autopilotScene(world, sceneFrame(CATALOG, bundle, world)))) {
        const r = tryOps(bundle, world, x.ops, 'system', newId);
        if (!('why' in r)) { ops.push(...r.ops); events.push(...r.events); world = r.world; }
    }
    return { ops, events, world };
}

/**
 * What the engine does after every turn: the campaign's rules, what is now seen and known, cameras, chance meetings,
 * and the fan page's autopilot. `before`: the state the reply was written from, for what the reply was told.
 */
export function afterTurn(bundle: State['bundle'], from: World, newId: NewId, before: World = from): Staged {
    const ops: Operation[] = [], events: ModuleEvent[] = [], active = runtime(CATALOG, bundle).active;
    let world = from;
    const run = (kind: string, payload: unknown) => runAll([{ kind, schema: 1, payload }]);
    const runAll = (list: readonly Operation[]): ModuleEvent[] | string => {
        const r = tryOps(bundle, world, list, 'system', newId);
        if ('why' in r) return r.why;
        // A pass that found nothing to do is not worth a line in the history.
        if (r.events.length) { ops.push(...r.ops); events.push(...r.events); world = r.world; }
        return r.events;
    };
    if (active.has('rules')) {
        const rules = () => (world['rules'] as { rules: Array<{ id: string; enabled?: boolean }> }).rules.filter(r => r.enabled !== false);
        const failed = new Set<string>();
        for (let pass = 0, fired = true; fired && pass < 4; pass++) {
            fired = false;
            for (const r of rules()) {
                if (failed.has(r.id)) continue;
                const out = run('rules.run', { rule: r.id });
                if (typeof out === 'string') { failed.add(r.id); run('rules.failed', { rule: r.id, errors: [out.slice(0, 300)] }); }
                else if (out.some(e => e.type === 'rules.checked' && (e.data as { fired: unknown[] }).fired.length)) fired = true;
            }
        }
    }
    for (const [module, kind] of [['senses', 'senses.look'], ['media', 'media.cameras'], ['encounter', 'encounter.pass']] as const) if (active.has(module)) run(kind, {});
    if (active.has('media')) {
        const at = (w: World) => autopilotScene(w, sceneFrame(CATALOG, bundle, w)), then = sceneFrame(CATALOG, bundle, before), set = (payload: object) => run('media.autopilot', payload);
        // The reply was told today's news of the page: once a day.
        if (crewNote(before['media'], then.now, then.names, then.present)) set({ mentioned: true });
        const { go, add, drop } = autopilotPlan(at(world));
        if (drop.length) set({ drop });
        // Each item by itself, so one that no longer fits does not stop the rest; it is off the list either way.
        for (const x of go) { const ok = typeof runAll(x.ops) !== 'string'; set({ drop: x.id, ...(ok ? { log: x.did ?? x.text, ...(x.tally ? { tally: x.tally } : {}) } : {}) }); }
        if (add.length) set({ queue: add });
        for (const b of billsDue(at(world))) if (typeof runAll(b.ops) !== 'string') set({ log: b.did, tally: b.tally });
    }
    return { ops, events, world };
}

// Count only closed quotations. Apostrophes and hyphens within a word do not split it.
function spoken(text: string): number {
    let count = 0;
    for (const m of text.replace(/[\u201c\u201d\u00ab\u00bb]/g,'"').matchAll(/"([^"\n]+)"/g))
        count += m[1]!.match(/[\p{L}\p{N}]+(?:['\u2019-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
    return count;
}

export function priorSpeech(scene: Scene): number {
    const { undone, corrected } = effective(scene.events);
    for (let i = scene.events.length - 1; i >= 0; i--) {
        const { seq, body } = scene.events[i]!;
        if (undone.has(seq) || (body.type !== 'turn.committed' && body.type !== 'module')) continue;
        const fix = corrected.get(seq);
        if ((fix?.events ?? body.events)?.some(e => e.type === 'clock.set' || e.type === 'clock.began')) return 0;
        const carry = fix?.speechCarry ?? (body.type === 'turn.committed' ? body.speechCarry : undefined);
        if (carry !== undefined && Number.isInteger(carry) && carry >= 0 && carry < 150) return carry;
    }
    return 0;
}

/** A separate "minutes later" transition starts after the preceding dialogue.
 * A timed activity may already include the conversation, so never add both there. */
export function dialoguePlan(scene: Scene, reply: string, candidates: readonly Candidate[]) {
    const clock = scene.state.world['clock'] as {paused?:boolean} | undefined;
    if (!scene.settings.track || !clock || clock.paused || !scene.state.bundle.some(m => m.id === 'clock' && m.version === '2.0.0')) return;
    const moves = candidates.filter(c => c.op.kind.startsWith('clock.'));
    let explicit = 0;
    const activity = moves.length === 1 ? moves[0]!.activity : undefined;
    if (activity?.length) {
        // The exchange shares elapsed time with the activity. Only speech beyond
        // that interval adds time. Keep any unused fraction from earlier turns.
        const prior = priorSpeech(scene), player = spoken(scene.player);
        const duration = activity[activity.length-1]!.minutes;
        const extra = prior + Math.max(0,player + spoken(reply) - duration*150);
        const minutes = Math.floor(extra/150);
        if (duration+minutes > scene.settings.maxAdvanceMinutes) return;
        return {minutes,carry:extra%150,before:(at:number)=>{
            const elapsed=activity.filter(step=>step.end<=at).at(-1)?.minutes ?? 0;
            return Math.max(elapsed,Math.floor((prior+player+spoken(reply.slice(0,at)))/150));
        }};
    }
    const prior = priorSpeech(scene), player = spoken(scene.player), base = prior + player;
    if (moves.length) {
        // Standalone transitions are sequential. Dialogue continues on the other side
        // of the transition. Waiting while speaking may overlap, so leave other
        // durations to the explicit action unless speech alone exceeds the interval.
        let sequential = true;
        for (const move of moves) {
            if (move.op.kind !== 'clock.advance') return;
            const amount = Number((move.op.payload as {minutes?:number} | null)?.minutes);
            if (!Number.isSafeInteger(amount) || amount<1) return;
            explicit += amount;
            const at = reply.indexOf(move.quote);
            if (at<0 || reply.lastIndexOf(move.quote)!==at ||
                !/^[*_\s]*(?:\d+|[a-z-]+(?: [a-z]+)?) minutes? later\b/i.test(move.quote)) sequential=false;
        }
        if (!sequential) {
            const extra = prior+Math.max(0,player+spoken(reply)-150*explicit);
            if (extra===prior) return;
            const minutes = Math.floor(extra/150);
            if (minutes+explicit>scene.settings.maxAdvanceMinutes) return;
            return {minutes,carry:extra%150,before:(at:number)=>Math.floor((prior+
                Math.max(0,player+spoken(reply.slice(0,at))-150*explicit))/150)};
        }
    }
    const dialogue = spoken(reply);
    if (!player && !dialogue) return;
    const total = base + dialogue, minutes = Math.floor(total / 150);
    if (minutes + explicit > scene.settings.maxAdvanceMinutes) return;
    return { minutes, carry:total % 150, before:(at:number) => Math.floor((base + spoken(reply.slice(0,at))) / 150) };
}

// A tracker can return just one half of an explicit two-person move. Resolve the
// destination from the player's complete action, never from a pronoun in generated text.
function jointMove(scene: Scene, candidates: readonly Candidate[], findings: readonly Finding[]) {
    const { player, present, names, place } = scene.frame;
    if (!player || !place || present.length !== 2 || !present.includes(player)) return;
    const other = present.find(id => id !== player)!;
    const moves = candidates.filter(c => c.op.kind.startsWith('place.') || c.op.kind === 'scene.set');
    if (moves.length !== 1 || moves[0]!.op.kind !== 'place.move' ||
        findings.some(f => f.ops.some(o => /^(place|scene)\./.test(o.kind)))) return;
    const move = moves[0]!, action = scene.player.trim().replace(/^\*+|[.*!]+$/g, '').trim();
    if (!scene.player.includes(move.quote) || !move.quote.trim()) return;
    const p = move.op.payload as {actor?:string; to?:string} | null;
    const places = (scene.state.world['place'] as {places:Record<string,{id:string;name:string}>}).places;
    const targets = Object.values(places).filter(x => x.id === p?.to || x.name === p?.to);
    const dest = targets[0];
    if (!dest || targets.length !== 1 || ![player,other].some(id => id === p?.actor || names[id] === p?.actor)) return;
    const pair = /^(?:(we(?: both)?|.+? and i|i and .+?) (?:walk|go|move|step|head)(?: together)?|i carry (.+?)) (?:into|to) (?:the )?(.+?)(?: together)?$/i.exec(action);
    if (!pair || pair[3]!.toLowerCase() !== dest.name.toLowerCase()) return;
    const name = names[other]?.toLowerCase();
    if (!name || (pair[2] ? pair[2].toLowerCase() !== name :
        !['we','we both',name+' and i','i and '+name].includes(pair[1]!.toLowerCase()))) return;
    const actor = p?.actor === player || p?.actor === names[player] ? other : player;
    return { move, ops: [move.op, {...move.op,payload:{actor,to:dest.id}}] };
}

// Tracker estimates are totals, often appended after an interruption. Place each
// earned increment before the next unambiguous citation, preserving command order.
export function timeline(scene:Scene, reply:string, input:readonly Candidate[]):readonly Candidate[]{
    const clocks=input.filter(c=>c.op.kind==='clock.advance');
    if(clocks.length!==1 || input.length===1 || input.some(c=>c.op.kind.startsWith('travel.')))return input;
    const clock=clocks[0]!;
    const offsetOf=(q:string)=>{
        if(!q)return;
        const i=reply.indexOf(q);
        if(i>=0 && reply.lastIndexOf(q)===i && !scene.player.includes(q))return i;
        if(i<0 && scene.player.includes(q))return -1;
        return;
    };
    const start=offsetOf(clock.quote);
    const total=(clock.op.payload as {minutes?:number}|null)?.minutes;
    if(!total || !Number.isSafeInteger(total)||total<1||total>scene.settings.maxAdvanceMinutes)return input;
    const steps=clock.activity?.length ? clock.activity : start===undefined ? [] :
        [{end:start<0?0:start+clock.quote.length,minutes:total}];
    if(steps.at(-1)?.minutes!==total)return input;
    const rest=input.filter(c=>c!==clock), offsets=rest.map(c=>offsetOf(c.quote));
    // An indeterminate or overlapping citation cannot justify reordering
    // a validated payment, move or phone operation across a clock boundary.
    if(offsets.some(t=>t===undefined))return input;
    if(!clock.activity && start!==undefined && start>=0 &&
        offsets.some((t,i)=>t!==undefined && t>=0 && t<start+clock.quote.length && t+rest[i]!.quote.length>start))return input;
    const result:Candidate[]=[];
    let spent=0, j=0;
    for(const step of steps){
        if(step.minutes<spent || step.end<0 || step.end>reply.length)return input;
        while(j<rest.length && offsets[j]!<step.end)result.push(rest[j++]!);
        if(step.minutes>spent)result.push({...clock,op:{...clock.op,payload:{minutes:step.minutes-spent}}});
        spent=step.minutes;
    }
    return result.concat(rest.slice(j));
}

type Pose = {pose?:string;to?:string;distance?:string;facing?:string;seat?:string};
const positions=(world:World)=>(world['posture'] as {pos:Record<string,Pose>}|undefined)?.pos ?? {};

// Only invalidate a former dependent position. Never choose a new movement
// for the player or infer orientation from a glance. Route through the planner.
function reconcile(scene:Scene, staged:Staged & {refused:Finding[]}, newId:NewId) {
    if(!staged.events.some(e=>e.type==='posture.changed'))return staged;
    const old=positions(scene.state.world), now=positions(staged.world);
    const ops:Operation[]=[];
    const contacts=Object.values((staged.world['touch'] as {contacts?:Record<string,{a:string;b:string;kind:string}>}|undefined)?.contacts??{});
    for(const c of contacts){
        if(c.kind==='lap' && old[c.b]?.pose!=='standing' && now[c.b]?.pose==='standing')
            ops.push({kind:'touch.end',schema:1,payload:{a:c.a,b:c.b,kind:'lap'}});
    }
    for(const [id,p] of Object.entries(now)){
        if(!p.to)continue;
        const prior=old[id], other=now[p.to], before=old[p.to];
        const separated=other?.to===id && ['apart','across the room'].includes(other.distance??'') && before?.distance!==other.distance;
        const standing=other?.pose==='standing' && before?.pose!=='standing';
        const lostSupport=prior?.pose==='straddling' && p.pose==='straddling' && prior.to===p.to && !p.seat && (standing||separated);
        const turned=other?.to===id && other.pose==='straddling' && before?.pose!=='straddling' &&
            prior?.to===p.to && p.facing==='side-on' && prior.facing===p.facing &&
            !staged.ops.some(o=>o.kind==='posture.set' && [id,scene.frame.names[id]].includes((o.payload as {who:string}).who) && 'facing' in (o.payload as object));
        if(lostSupport || turned || (separated && p.distance==='touching')){
            ops.push({kind:'posture.set',schema:1,payload:{who:id,...(lostSupport?{pose:'',legs:'',to:''}:turned?{facing:''}:{}),...(separated?{distance:''}:{})}});
        }
        if(['apart','across the room'].includes(p.distance??'') && old[id]?.distance!==p.distance && staged.world['touch'])
            ops.push({kind:'touch.end',schema:1,payload:{a:id,b:p.to}});
    }
    if(!ops.length)return staged;
    const r=tryOps(scene.state.bundle,staged.world,ops,'model',newId);
    if('why' in r)return {...staged,refused:[...staged.refused,{kind:'held' as const,why:r.why,quote:'',ops,cites:[]}]};
    return {...staged,world:r.world,ops:[...staged.ops,...r.ops],events:[...staged.events,...r.events]};
}

/** Apply dialogue once, before due work. */
function planTurn(scene: Scene, reply: string, candidates: readonly Candidate[], findings: readonly Finding[], newId: NewId): Staged & { refused: Finding[]; speechCarry?: number } {
    candidates=[...handoff(scene,reply,candidates,findings),...candidates,...explicitRemoval(scene,reply,candidates,findings)];
    const measured=measuredInterval(scene,reply,candidates,findings);
    if(measured)candidates=[...candidates,measured];
    const timed=candidates;
    candidates=timeline(scene,reply,candidates);
    // A phone interrupt after a completed stretch of dialogue must not time
    // out before the player sees it. Only spend speech already spoken.
    // A held estimate is not elapsed time. Keep the independent spoken
    // fraction unless a real movement or a clock correction is in dispute.
    const blockedTime=findings.some(f=>f.ops.some(o=>o.kind.startsWith('clock.') &&
        (o.kind!=='clock.advance'||f.kind!=='held'||/\b\d{1,2}:\d{2}\b/.test(f.quote)||timed.some(c=>/^(clock|travel|schedule)\./.test(c.op.kind)))));
    const ring=candidates.find(c=>c.op.kind==='phone.call');
    let speechSpent=0;
    if(ring && ring.quote && !scene.player.includes(ring.quote) && reply.indexOf(ring.quote)>=0 &&
        reply.indexOf(ring.quote)===reply.lastIndexOf(ring.quote) && !candidates.some(c=>/^(clock|travel|schedule)\./.test(c.op.kind)) &&
        !blockedTime){
        const plan=dialoguePlan(scene,reply,candidates);
        if(plan) speechSpent=Math.min(plan.minutes,plan.before(reply.indexOf(ring.quote)));
        if(speechSpent>0){
            const i=candidates.indexOf(ring);
            candidates=[...candidates.slice(0,i),{op:{kind:'clock.advance',schema:1,payload:{minutes:speechSpent}},beat:ring.beat,quote:ring.quote},...candidates.slice(i)];
        }
    }
    const pair = jointMove(scene,candidates,findings);
    const staged = reconcile(scene,stage(scene.state, candidates, newId, pair),newId);
    if(!scene.deferTracking)staged.refused.push(...wardrobeGap(scene,staged.world));
    if (blockedTime || staged.refused.some(f => f.ops.some(o => o.kind.startsWith('clock.'))) ||
        (staged.events.some(e => e.type.startsWith('clock.')) && !candidates.some(c => c.op.kind === 'clock.advance'))) return staged;
    // A completed one-step trip records its duration, but travel.go does
    // not spend it. Count one validated player trip only, never a journey
    // in progress, a disputed interval or a second charge beside a clock op.
    const trips=staged.events.filter(e=>e.type==='travel.went');
    const trip=trips[0]?.data as {who:string[];minutes:number|null}|undefined;
    const journey=trips.length===1 && scene.frame.player && trip?.who.includes(scene.frame.player) &&
        !(scene.state.world['travel'] as {way?:unknown}|undefined)?.way &&
        timed.filter(c=>c.op.kind.startsWith('travel.')).length===1 &&
        timed.some(c=>c.op.kind==='travel.go') && !timed.some(c=>c.op.kind.startsWith('clock.')) &&
        ![...findings,...staged.refused].some(f=>f.ops.some(o=>/^(travel|clock)\./.test(o.kind))) &&
        trip.minutes && Number.isSafeInteger(trip.minutes) && trip.minutes>0 ? trip.minutes : 0;
    const pace = dialoguePlan(scene,reply,journey ? [{
        op:{kind:'clock.advance',schema:1,payload:{minutes:journey}},quote:reply,beat:0,
        activity:[{end:reply.length,minutes:journey}]
    }] : timed);
    if (!pace) return staged;
    const {carry} = pace, minutes=journey+pace.minutes-speechSpent;
    if (!minutes) return { ...staged, speechCarry:carry };
    const tick = tryOps(scene.state.bundle, staged.world, [{ kind:'clock.advance', schema:1, payload:{ minutes } }], 'model', newId);
    if ('why' in tick) return staged;
    return { ops:[...staged.ops,...tick.ops], events:[...staged.events,...tick.events], world:tick.world, refused:staged.refused, speechCarry:carry };
}

/** Include automatic schedule catch-up and speech in the same turn allowance. */
export function stageTurn(scene: Scene, reply: string, candidates: readonly Candidate[], findings: readonly Finding[], newId: NewId): Staged & { refused: Finding[]; speechCarry?: number } {
    const result=planTurn(scene,reply,candidates,findings,newId);
    const minute=(w:Scene['state']['world'])=>(w['clock'] as {minute?:number}|undefined)?.minute;
    const start=minute(scene.state.world), end=minute(result.world);
    if(start===undefined || end===undefined || end-start<=scene.settings.maxAdvanceMinutes) return result;
    // A dependent command may have been planned against the later clock.
    return {world:scene.state.world,events:[],ops:[],refused:[...result.refused,{
        kind:'held',quote:reply,why:'The combined changes move the clock more than the limit. Check their order before applying them.',
        ops:candidates.map(c=>c.op),cites:['now/time']
    }]};
}
