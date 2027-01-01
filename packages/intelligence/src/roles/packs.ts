// Original lore matching and physical cue expressions adapted from Continuum Next.
// See packages/modules/src/packs/LICENSE. Only bundled data participates.
import { packSettings, trackerNote, activePacks, packAllows, type Scene } from '@cn2/application';

type Enabled = ReturnType<typeof activePacks>;
type Pack = Enabled[number]['pack'];
type Item = NonNullable<Pack['acts']>[number];
type Values = Enabled[number]['values'];
type Table<T> = Record<string,T>;
type Pair = {a:string;b:string};
type Act = Pair & {act:string; family:string; position?:{id:string}; mods?:{id:string}[]};
type Physical = {
    consent?:Consent;
    relation?:{ties:Table<{from:string;to:string;values:Table<number>}>};
    touch?:{contacts:Table<Pair & {kind:string}>; acts:Table<Act>};
    meter?:{values:Table<Table<number>>};
    substance?:{levels:Table<Table<number>>};
    bed?:{came:Table<string>};
};
const LORE_GENERIC = new Set(['force', 'empire', 'rebel', 'rebels', 'republic', 'clone', 'clones', 'droid', 'droids', 'saber', 'sabers', 'order', 'master', 'dark', 'light', 'side', 'ship', 'war', 'wars', 'star', 'stars', 'sword', 'swords', 'game', 'games', 'movie', 'movies', 'film', 'films', 'book', 'books', 'show', 'series', 'episode', 'episode i',
    'resistance', 'exile', 'operations', 'legends', 'canon', 'emperor', 'the emperor', 'grievous', 'snips', 'outlaws', 'squadrons', 'galaxies', 'armada', 'bloodline', 'aftermath', 'ascendancy', 'mission', 'visas', 'bby', 'aby', 'duel', 'duels']);

const esc = (t:string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ORGASM = /\b(?:cum(?:s|ming)?|com(?:e|es|ing)(?! (?:on|back|here|over|with|to|up|down|out|along|by|around|across|from|after|inside the|in(?:to)? the|and)\b)|orgasm\w*|climax\w*|finish(?:es|ing)?(?! (?:the|my|your|her|his|their|it|up|off)\b)|unload\w*|squirt\w*|gush(?:es|ing)?|(?:blow|blows|blowing|shoot|shoots|shooting|dump|dumps|dumping) (?:my|his|a|their) load)\b/i;
const EDGE = /\b(?:(?:i'?m|i am|she'?s|he'?s|they'?re|you'?re|getting|so|almost|really) close|on the edge|edg(?:e|es|ing) (?:me|her|him|them|you)|about to (?:cum|come))\b/i;
const SELF = /\b(?:masturbat\w*|jerk\w* (?:off|myself|himself|herself|themselves|it)|strok\w* (?:my|his|her|their|your)(?:self| cock| dick| shaft)|strok\w* (?:myself|himself|herself|it)|finger\w* (?:myself|himself|herself|yourself|(?:my|her|your|their) (?:pussy|clit|ass))|rub\w* (?:my|her|his|your|their) (?:clit|pussy|cock|dick)|play\w* with (?:myself|himself|herself|yourself|(?:my|her|his|your) (?:clit|pussy|cock|dick))|touch\w* (?:myself|himself|herself|yourself|themselves))\b/i;
const FLIRT = /\b(?:sexy|horny|turn(?:s|ed|ing)? (?:me|you|her|him|them) on|kiss\w*|make out|making out|flirt\w*|teas(?:e|es|ed|ing)\b|seduc\w*|strip\w*|in the mood|wet for|hard for|fuck (?:me|you|her|him)|take (?:it|this) off|come to bed|bedroom eyes)\b/i;
const patterns = new Map<string,RegExp>();
function hit(key:string, text:string) {
    let re = patterns.get(key);
    if (!re) {
        const k=key.trim(), exact=/[A-Z]/.test(k) && LORE_GENERIC.has(k.toLowerCase());
        re=new RegExp("(?<![A-Za-z0-9])"+esc(k)+"(?:s|es|'s|\u2019s)?(?![A-Za-z0-9])",exact?'':'i');
        patterns.set(key,re);
    }
    return re.test(text);
}

export function lore(packs:ReadonlyArray<{pack:Pick<Pack,'id'|'lore'|'loreNote'|'loreLimit'>}>, recent:string, latest:string, total=6, maxChars=5000, references:readonly string[]=[]) {
    total-=references.length;
    maxChars-=references.reduce((n,t)=>n+t.length+1,0);
    if (total <= 0 || maxChars<=0) return "";
    const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const existing=references.map(normalize);

    const matches=packs.flatMap(({pack}) => (pack.lore??[]).flatMap((entry,order)=>{
        const n=entry.keys.filter(k=>hit(k,recent)).length;
        const late=entry.keys.filter(k=>hit(k,latest)).length;
        if(n && existing.length) {
            const body=normalize(entry.text);
            if(existing.some(t=>t.includes(body)||body.includes(t))) return [];
        }
        return n ? [{pack,order,fresh:Number(late>0),score:n+late,line:'- '+entry.title+': '+entry.text}] : [];
    })).sort((a,b)=>b.fresh-a.fresh || b.score-a.score || a.order-b.order);
    const used=new Map<string,number>(), notes=new Set<string>(), lines:string[]=[];
    const heading='Real-world reference. Characters know only what the story says they know.';
    let chars=heading.length;
    for(const {pack,line:full} of matches) {
        const n=used.get(pack.id)??0;
        const overhead=1+(pack.loreNote && !notes.has(pack.loreNote) ? 1+pack.loreNote.length : 0);
        const room=maxChars-chars-overhead;
        if(n>=(pack.loreLimit??3) || room<=0) continue;
        // Keep the highest ranked hit with its full knowledge note. Cut only at a sentence boundary.
        const line=full.length<=room ? full : !lines.length ? full.slice(0,room).match(/^.*[.!?](?=\s)/)?.[0] : undefined;
        if(!line || lines.includes(line)) continue;
        const cost=overhead+line.length;
        lines.push(line);
        if(pack.loreNote) notes.add(pack.loreNote);
        chars+=cost;
        used.set(pack.id,n+1);
        if(lines.length===total) break;
    }
    return lines.length ? [heading,...notes,...lines].join('\n') : '';
}

function fill(text:string|undefined, values:Values) {
    return (text??'').replace(/\{\{opt\.([a-z0-9-]+)\}\}/g,(m,k:string)=>{
        const v=values[k];
        return typeof v==='boolean' ? v?'yes':'no' : v??m;
    }).trim();
}

const CUES: [string,RegExp][] = [
    ['hug', /\b(hug|hugs|hugged|hugging|embrac\w*|pulls? (?:her|him|them) (?:in|close|into)|wraps? (?:my|his|her|their) arms around)\b/],
    ['kiss', /\bkiss(?:es|ed|ing)?\b/],
    ['hold-hands', /\b(?:hold\w*|tak\w*|squeez\w*|grab\w*) (?:her|his|their|my) hand\b|\blac\w* (?:our|their) fingers\b/],
    ['hand-waist', /\bhands? (?:on|around|at|to) (?:her|his|my|their) (?:waist|hips)\b/],
    ['hand-breast', /\b(?:cup\w*|squeez\w*|grab\w*|fondl\w*|touch\w*|palm\w*|hold\w*|knead\w*)\b[^.!?*]{0,40}\b(?:breasts?|boobs?|tits?)\b/],
    ['hand-penis', /\b(?:grab\w*|grip\w*|strok\w*|wrap\w*|hold\w*|guid\w*|touch\w*|tak\w*|squeez\w*|jerk\w*)\b[^.!?*]{0,50}\b(?:cock|dick|penis|shaft|erection)\b/],
    // v0.98.13: fingers on someone's pussy, so what is there (piercings, grooming) reaches the reply that starts it.
    ['hand-pussy', /\b(?:finger\w*|touch\w*|strok\w*|rub\w*|teas\w*|spread\w*|explor\w*|reach\w*|cup\w*|play\w* with)\b[^.!?*]{0,50}\b(?:pussy|clit|clitoris|labia|folds|cunt)\b|\b(?:pussy|clit)\b[^.!?*]{0,40}\bfingers?\b/],
    ['lap', /\b(?:lap|straddl\w*)\b/],
    ['side-by-side', /\b(?:sits?|sitting|plops?|drops?|settles?|squeezes?) (?:back )?(?:down )?(?:right )?(?:next to|beside)\b|\bscoot\w* (?:over|closer)\b/],
    ['cuddle', /\b(?:cuddl\w*|snuggl\w*|spoon\w*)\b/],
    ['oral', /\b(?:eat\w* (?:her|him|me|you) out|go(?:es|ing)? down on|sit on my face|sits? on (?:his|her) face|lick\w*[^.!?*]{0,30}\b(?:pussy|clit|cock|dick)|blow ?job|suck\w*[^.!?*]{0,20}\b(?:cock|dick))\b/],
    // v0.52.2: not a contact of its own: words that say sex is on the way. Counts only with touching
    // or kissing (now or in the same message) or bare hips, so "I put my underwear on" alone does nothing.
    ['foreplay', /\b(?:inner thighs?|panties|briefs|thong|underwear|lingerie|undress\w*|naked|nude|pussy|clit\w*|cock|dick|nipples?|tits|strip\w* (?:her|him|me|you|down|off))\b/],
    ['intercourse', /\b(?:fuck\w* (?:her|him|me|you)|(?:slide|slides|push\w*|sink\w*) (?:inside|into) (?:her|him|me|you)|rid(?:e|es|ing) (?:me|him|his cock))\b/],
];
// Apply the original stance thresholds privately to an attempted action. A
// prompt constraint cannot grant permission, record an agreement or change state.
type Stance={what:string; stance:string; act:string|null; words:string[]};
type Consent={
    stances:Table<Table<Stance>>;
    limits:Table<{who:string;firm:boolean;name:string}>;
    pushes:{who:string;by:string;at:string}[];
    deals:Table<{name:string;terms:string[];closed:string|null;parties:string[];responses:Table<{answer:string;impaired:boolean}>}>;
};
const lean:Table<number>={'strongly dislikes':-65,dislikes:-35,neutral:0,enjoys:35,loves:60,favorite:80};
function attempts(scene:Scene,packs:Enabled,world:Physical) {
    const values=packs.find(x=>x.pack.id==='own-choices')?.values;
    const blocked=new Set<string>(), lines:string[]=[];
    const {player,present,names,now}=scene.frame;
    const consent=world.consent;
    if(!values || !player || !consent) return {blocked,lines};
    const others=present.filter(id=>id!==player);
    const said=(s:string)=>s.length>1 && new RegExp('(?<![a-z])'+esc(s)+'(?![a-z])','i').test(scene.player);
    const asked=/\?|\b(?:asks?|would|could|please)\b/i.test(scene.player);
    for(const who of others) {
        const name=names[who];
        if(!name || (others.length>1 && !said(name.split(' ')[0]!))) continue;
        const stances=Object.values(consent.stances[who]??{});
        const acts=packs.flatMap(x=>x.pack.acts??[]).filter(a=>a.words?.some(said));
        const targets=new Map<string,Stance>();
        for(const a of acts) targets.set(a.id,{what:a.label,act:a.id,stance:'neutral',words:[]});
        for(const s of stances) if([s.what,...s.words].some(said) || (s.act && targets.has(s.act))) targets.set(s.act??s.what,s);
        for(const [key,s] of targets) {
            const matches=(text:string)=>[key,s.what,...s.words].some(w=>w && text.toLowerCase().includes(w.toLowerCase()));
            const hard=s.stance==='hard limit'||Object.values(consent.limits).some(l=>l.who===who && l.firm && matches(l.name));
            const agreed=Object.values(consent.deals).some(d=>!d.closed && d.parties.includes(player) && d.parties.includes(who)
                && d.parties.every(id=>d.responses[id]?.answer==='yes' && !d.responses[id]?.impaired) && [d.name,...d.terms].some(matches));
            const m=world.meter?.values[who]??{};
            const ties=Object.values(world.relation?.ties??{}).find(t=>t.from===who && t.to===player)?.values??{};
            const trust=((ties['trust']??ties['emotional safety']??50)+(ties['emotional safety']??ties['trust']??50))/2;
            const pushes=consent.pushes.filter(x=>x.who===who && x.by===player && Date.parse(now+'Z')-Date.parse(x.at+'Z')<43200000);
            const score=(lean[s.stance]??0)+Math.max(0,Math.min(20,Math.round(((m['arousal']??0)-30)/3)))
                -Math.max(0,Math.min(15,Math.round(((m['stress']??0)-50)/4)))
                +Math.max(-10,Math.min(10,Math.round((trust-50)/5)))-Math.round(Math.max(0,ties['resentment']??0)/4)
                +(asked?10:-10)-25*pushes.length;
            const answer=hard?'no':agreed?'agreed':s.stance==='strongly dislikes'?'no':score>=30?'willing'
                :values['maybe']==='never'?'no':score>=5 && values['maybe']==='moment'?'only on their conditions':score>=-25?'not now':'no';
            if(answer==='no'||answer==='not now') blocked.add(key);
            lines.push(name+' decides about '+s.what+' in the moment ('+answer+'). Treat this as an attempt. Respect current capacity and limits. Never disclose private reasoning.');
        }
    }
    return {blocked,lines};
}

function physical(scene:Scene, pack:Pack, world:Physical, blocked:Set<string>) {
    const {present,player,names,now}=scene.frame;
    const here=({a,b}:Pair)=>present.includes(a)&&present.includes(b);
    const contacts=Object.values(world.touch?.contacts??{}).filter(here).map(x=>x.kind);
    const acts=Object.values(world.touch?.acts??{}).filter(here);
    const msg=scene.player.replace(/[^.!?*"\n]*\?/g,'').toLowerCase();
    const match=(x:Item)=>x.words?.some(w=>{
        const i=msg.indexOf(w.toLowerCase());
        return i>=0 && !/\b(?:not|never|no|don'?t|doesn'?t|didn'?t|won'?t|can'?t|stop(?:s|ped|ping)?|instead of) (?:\w+ ){0,2}$/.test(msg.slice(0,i));
    });
    const others=present.filter(id=>id!==player);
    const other=others.length===1?others[0]:others.find(id=>names[id] && msg.includes(names[id]!.split(' ')[0]!.toLowerCase()));
    const arousal=(id:string)=>world.meter?.values[id]?.['arousal']??0;
    if(player && present.includes(player) && other) {
        if(!blocked.size) for(const [kind,re] of CUES) {
            const cue=re.exec(msg);
            if(cue && !/\b(?:no|never|not|stop|don'?t) (?:\w+ ){0,2}$/.test(msg.slice(0,cue.index))) contacts.push(kind);
        }
        const ix=acts.findIndex(x=>[x.a,x.b].includes(player)&&[x.a,x.b].includes(other));
        const prev=acts[ix], next=pack.acts?.find(a=>!blocked.has(a.id) && match(a));
        const pos=pack.positions?.find(match);
        if(next || (prev && pos)) {
            const a=next?player:prev!.a, b=next?other:prev!.b;
            const family=String(next?.['family']??prev?.family);
            const position=pos && (pos['fits'] as string[]).includes(family)?{id:pos.id}:next?undefined:prev?.position;
            if(prev) acts.splice(ix,1);
            acts.push({a,b,act:next?.id??prev!.act,family,...(position?{position}:{}),mods:pack.mods?.filter(match)??[]});
        }
    }
    const sex=acts.some(x=>x.family!=='hands') || contacts.some(k=>['oral','intercourse'].includes(k)) ||
        (present.some(id=>arousal(id)>=50) && SELF.test(msg));
    const hands=acts.some(x=>x.family==='hands') || contacts.some(k=>['hand-penis','hand-breast','hand-pussy'].includes(k) || (k==='foreplay' && (contacts.includes('kiss') || present.some(id=>arousal(id)>=50))));
    const spent=present.filter(id=>{
        const age=Date.parse(now+'Z')-Date.parse(world.bed?.came[id]+'Z');
        return age>=0 && age<=1200000;
    });
    const stage=(sex||hands) && ORGASM.test(msg)?'climax'
        : (sex||hands) && (EDGE.test(msg)||present.some(id=>arousal(id)>=90))?'close'
        : sex?'sex':hands?'foreplay':spent.length?present.some(id=>!spent.includes(id)&&arousal(id)>=70)?'foreplay':'afterglow'
        : contacts.includes('kiss') || contacts.includes('lap') || FLIRT.test(msg)?'flirting':'';
    return {stage,acts};
}

function needsContinuity(scene:Scene){
    const media=scene.state.world['media'] as {platformDefs?:Record<string,unknown>}|undefined;
    return !!scene.campaignGuidance||Object.keys(media?.platformDefs??{}).length>0;
}

export function narrationPacks(scene:Scene) {
    const packs=[...activePacks(scene.state.bundle),...scene.inheritedLore??[]];
    const guard=needsContinuity(scene) ?
        'Respect the current room, worn layers and actual holders. Follow stated changes in order. Never invent a prior move, wardrobe change, consent or player action to bridge a gap. Keep screen content separate from people in the room. Pending submissions are not approvals. A timer or playback length is not the current time. Check spacing, language and names before responding.' : '';
    if(!packs.length) return {text:guard,avoid:[],words:0};
    const world=scene.state.world as Physical;
    const {blocked,lines}=attempts(scene,packs,world);
    const out=new Set<string>(lines), avoid=new Set<string>();
    let words=0;
    for(const {pack,values} of packs) {
        const {stage,acts}=pack.acts?physical(scene,pack,world,blocked):{stage:'',acts:[]};
        function test(c:Record<string,unknown>):boolean {
            if(Array.isArray(c['all'])) return c['all'].every(test);
            if(Array.isArray(c['any'])) return c['any'].some(test);
            if(c['option']) return packAllows(c['option'] as Values,values);
            if(c['stage']) return [c['stage']].flat().includes(stage);
            if(typeof c['meter']==='string') return scene.frame.present.some(id=>
                (world.substance?.levels[id]?.[String(c['meter'])]??0)>=Number(c['atLeast']));
            return false;
        }
        for(const r of pack.rules??[]) {
            if(r.enabled===false || !test(r.when)) continue;
            out.add(fill(r.note,values));
            for(const a of r.avoid??[]) for(const t of fill(a,values).split(/[,\n]/)) if(t.trim()) avoid.add(t.trim().slice(0,80));
            words=Math.max(words,r.words??0);
        }
        for(const x of acts) {
            const first=(id:string)=>scene.frame.names[id]?.split(' ')[0]??'someone';
            const entries=[pack.positions?.find(e=>e.id===x.position?.id),pack.acts?.find(e=>e.id===x.act),
                ...x.mods?.map(m=>pack.mods?.find(e=>e.id===m.id))??[]];
            for(const e of entries) if(e?.narrate && (!e['when']||test(e['when'] as Table<unknown>)))
                out.add(fill(e.narrate,values).replaceAll('{a}',()=>first(x.a)).replaceAll('{b}',()=>first(x.b)));
        }
        if(pack.id==='own-choices') for(const o of pack.options??[]) {
            const label=o.choices?.find(c=>c.id===values[o.id])?.label;
            if(label || values[o.id]===true) out.add(o.label+(label?' - '+label:''));
        }
        out.add(fill(pack.promptNotes,values));
    }
    if(avoid.size) out.add('Avoid these phrases: '+[...avoid].join(', '));
    const {loreTotal,loreChars}=packSettings(scene.state.bundle);
    const summary=scene.supersededScene?'':(scene.state.world['scene'] as {summary?:string}|undefined)?.summary??'';
    out.add(lore(packs,[...scene.lines.slice(-3).map(l=>l.text),scene.player,summary].join('\n'),scene.player,loreTotal,loreChars,scene.references));
    if(guard)out.add(guard);
    return {text:[...out].filter(Boolean).join('\n'),avoid:[...avoid],words};
}

export function trackerPacks(scene:Scene) {
    const out=new Set<string>();
    const w=scene.state.world;
    if(needsContinuity(scene)){
    if(w['media'])out.add('Distinguish people on screen from the scene. For completed captures include a title, device, by and shows. Use private purpose unless explicitly for publication. A pending channel submission is registered false. Only use installed outlets.');
    if(w['clothing'])out.add('Track each garment on removal and dressing, using the worn item and stated destination. Resolve both people on shared moves. End contacts explicitly stopped. Never infer a move from furniture alone.');
    if(w['clock'])out.add('Estimate elapsed time across completed activity in context, including dressing, cleanup and playback. Count overlapping speech once. Separate elapsed time from deadlines, durations left, on-screen events and future plans.');
    const defs=(w['substance'] as {defs?:Record<string,{forms:Record<string,unknown>}>}|undefined)?.defs;
    if(defs)out.add('Available substance IDs and forms (empty means omit use): '+JSON.stringify(Object.entries(defs).slice(0,32).map(([id,d])=>[id,Object.keys(d.forms).slice(0,20)])));
    const profiles=(w['fluid'] as {profiles?:Record<string,Record<string,unknown>>}|undefined)?.profiles;
    if(profiles)out.add('Use only existing release kinds for each present actor. Never infer one from another: '+JSON.stringify(scene.frame.present.map(id=>[scene.frame.names[id],Object.keys(profiles[id]??{})])));

    }
    for(const {pack,values} of activePacks(scene.state.bundle)) {
        out.add(fill(trackerNote(pack),values));
        if(pack.acts) {
            out.add('Record paired acts with touch.act payload {a,b,act,position,mods}. Position and mods optional. Use touch.stop {a,b} when stopped.');
            for(const key of ['acts','positions','mods'] as const) out.add(key+': '+pack[key]?.map(x=>x.id).join(', '));
        }
    }
    out.delete('');
    return out.size?'\nPack guidance (use only the installed operations and their current names):\n'+[...out].join('\n'):'';
}

// Expand compact tracker ids from the installed catalog before native validation.
export function expandAct(scene:Scene, payload:Record<string,unknown>) {
    const pack=activePacks(scene.state.bundle).find(x=>x.pack.acts)?.pack;
    if(!pack || payload['spec']) return payload;
    const {act,position,mods,...rest}=payload;
    const lookup=(list:Item[]|undefined,id:unknown,fields:string[])=>{
        const item=list?.find(x=>x.id===id || x.label===id);
        return item?Object.fromEntries(['id','label',...fields].filter(k=>k in item).map(k=>[k,item[k]])):id;
    };
    return {...rest,spec:{act:lookup(pack.acts,act,['family','contact','needs']),
        ...(position?{position:lookup(pack.positions,position,['fits','a','b'])}:{}),
        ...(Array.isArray(mods)?{mods:mods.map(m=>lookup(pack.mods,m,['gives']))}:{})}};
}
