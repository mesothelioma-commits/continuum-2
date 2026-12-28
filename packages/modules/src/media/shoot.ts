// Shoots (Continuum Next 0.99.160 src/state/shoot.js): a planned video (for a channel or just for the people in it),
// filmed beat by beat. A plan holds the idea or the beats, who is cast and who helps, and a target length; starting it
// makes it the shoot on set. Takes follow the cameras: whenever a camera for the shoot rolls, a take is open, whether a
// button or the story turned it on. Beats, marked moments, retakes and stepping out of character are the director's
// own record; the edit scores the cut and sets the project's quality. The shoot pass runs after each turn, with the
// camera pass (v1 ran it after every applied batch).
import { type Work, fail, localId, lookup } from './core.ts';
import { PRODUCTION } from './production.ts';
import { projectOf } from './sales.ts';
import { cameraPlace, cameraSet, frame } from './cameras.ts';
import { kitBonus } from './audience.ts';
import { KIT_ROLES } from './state.ts';
import { diffMinutes } from '../when.ts';
import { skillMeter } from '../shared.ts';

export const BEAT_MINUTES = 3;
export const TRIM = 0.12;
export const OPERATOR_MAX = 8;
type S = Work['s'];
type Shoot = S['shoots'][string];
type Beat = Shoot['beats'][number];
type Take = Shoot['takes'][number];
type Camera = S['cameras'][string];
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const first = (w: Work, id: string) => w.read.select<{ name: string } | null>('actor', 'get', id)?.name.split(' ')[0] ?? id;
const skillLevel = (w: Work, who: string, name: string) => (w.read.has('meter') ? w.read.select<number | null>('meter', 'value', who, skillMeter(name)) ?? 0 : 0);
const sceneAt = (w: Work) => (w.read.has('scene') ? w.read.select<string | null>('scene', 'place') : null);

/** The best camera operator among the crew: up to 8 points to a video's score. */
export function operatorBonus(w: Work, ids: readonly string[]) {
    let best: { who: string; skill: number } | null = null;
    for (const id of ids) { const skill = skillLevel(w, id, 'camerawork'); if (skill >= 20 && (!best || skill > best.skill)) best = { who: id, skill }; }
    if (!best) return { points: 0, who: null, skill: 0 };
    return { ...best, points: Math.round(OPERATOR_MAX * Math.min(1, best.skill / 90) * 10) / 10 };
}
/** The shoot on set, if any. */
export function activeShoot(s: S): Shoot | null {
    const sh = s.shootOn ? s.shoots[s.shootOn] : undefined;
    return sh && sh.status === 'active' ? sh : null;
}
export function shootOf(w: Work, ref: unknown): Shoot {
    const s = w.s;
    if (!ref) {
        const on = activeShoot(s);
        if (on) return on;
        const planned = Object.values(s.shoots).filter(x => x.status === 'planned').sort((a, b) => String(b.at).localeCompare(String(a.at)));
        return planned[0] ?? fail('No shoot is planned');
    }
    const open = Object.fromEntries(Object.entries(s.shoots).filter(([, x]) => x.status !== 'wrapped'));
    const pid = lookup(s.projects, ref);
    const id = lookup(open, ref) ?? lookup(s.shoots, ref) ?? Object.values(s.shoots).find(x => x.seed === String(ref)) ?.id ?? Object.values(s.shoots).find(x => x.project && x.project === pid)?.id;
    return (id && s.shoots[id]) || fail(`Unknown shoot "${ref}"`, 'payload.shoot', 'not_found');
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
function beatsOf(list: unknown): Beat[] {
    return ([] as unknown[]).concat(list ?? []).map(b => (typeof b === 'string' ? { text: b } : (b ?? {})) as In).map(b => ({
        text: str(b.text, 300) || fail('A beat needs text'),
        ...(b.minutes != null ? { minutes: Math.max(0.5, Math.min(120, Number(b.minutes) || BEAT_MINUTES)) } : {}),
        ...(b.angle ? { angle: str(b.angle, 60) } : {}),
    })).slice(0, 30);
}
const people = (w: Work, list: unknown) => [...new Set(([] as unknown[]).concat(list ?? []).filter(Boolean).map(x => w.charId(x, 'payload.cast')))];
const lengthOf = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.max(1, Math.min(240, Math.round(Number(v)))) : fail('length is minutes (a number)'));

/** Planned, footage and likely final length, in minutes. */
export function shootLength(w: Work, sh: Shoot) {
    const planned = sh.length ?? (sh.beats.length ? Math.round(sh.beats.reduce((a, b) => a + (b.minutes ?? BEAT_MINUTES), 0)) : null);
    let footage = 0, kept = 0;
    for (const t of sh.takes) {
        const m = t.end ? t.minutes ?? 0 : Math.max(0, diffMinutes(t.at, w.now));
        footage += m;
        if (!t.retake) kept += m;
    }
    return { planned, footage: Math.round(footage), final: Math.round(kept * (1 - TRIM)) };
}
/** Cameras rolling for this shoot right now. */
export function rollingFor(w: Work, sh: Shoot): Camera[] {
    const at = sceneAt(w);
    return Object.values(w.s.cameras).filter(c => c.on && (sh.project ? c.project === sh.project : !c.project && cameraPlace(w, c) === at));
}
const LIGHT_RANK: Record<string, number> = { lit: 0, dim: 1, dark: 2 };
function worstLight(w: Work, cams: Camera[]) {
    let worst = 'lit';
    for (const c of cams) { let l = 'lit'; try { l = frame(w, c).light; } catch { /* no frame */ } if ((LIGHT_RANK[l] ?? 0) > (LIGHT_RANK[worst] ?? 0)) worst = l; }
    return worst as Take['light'];
}
function openTake(w: Work, sh: Shoot) {
    const cams = rollingFor(w, sh);
    sh.takes.push({ n: sh.takes.length + 1, at: w.now, beat: sh.beat, beats: [sh.beat], cams: cams.map(c => c.name), shots: [...new Set(cams.map(c => c.shot))], retake: false, light: worstLight(w, cams) });
}
function closeTake(w: Work, t: Take) { t.end = w.now; t.minutes = Math.max(0, Math.round(diffMinutes(t.at, w.now))); }

function conceptOf(s: S, ref: unknown) {
    const id = lookup(s.shootConcepts, String(ref)) ?? Object.values(s.shootConcepts).find(c => c.name.toLowerCase() === String(ref).toLowerCase())?.id;
    return (id && s.shootConcepts[id]) || fail(`Unknown concept "${ref}"`, 'payload.concept', 'not_found');
}
/** Text with {a} and {b} filled in from the cast (first names). */
export function fillText(w: Work, text: string, cast: string[]) {
    const nm = (i: number) => (cast[i] ? first(w, cast[i]!) : i ? 'the other' : 'one of them');
    return String(text ?? '').replace(/\{a\}/g, nm(0)).replace(/\{b\}/g, nm(1));
}
export const SCORE_PARTS = [
    { key: 'light', label: 'Light', max: 20 }, { key: 'angles', label: 'Angle variety', max: 15 }, { key: 'beats', label: 'Beats covered', max: 20 },
    { key: 'moments', label: 'Natural moments', max: 10 }, { key: 'retakes', label: 'Retakes', max: 10 }, { key: 'editing', label: 'Editing', max: 15 },
    { key: 'thumb', label: 'Thumbnail', max: 5 }, { key: 'length', label: 'Length to plan', max: 5 },
] as const;
function weightsOf(v: In) {
    const raw = Object.fromEntries(SCORE_PARTS.map(p => [p.key, Math.max(0, Number(v?.[p.key] ?? 0)) || 0]));
    const sum = Object.values(raw).reduce((a, b) => a + b, 0) || fail(`weights need at least one of: ${SCORE_PARTS.map(p => p.key).join(', ')}`);
    return Object.fromEntries(Object.entries(raw).map(([k, x]) => [k, Math.round(x / sum * 1000) / 10]));
}

/** Score a wrapped shoot as cut by `by` with thumbnail `thumb` (a mark, 1-based). */
export function shootScore(w: Work, sh: Shoot, by: string | null, thumb: number | null) {
    const kept = sh.takes.filter(t => !t.retake && (t.minutes ?? 0) > 0);
    const footage = kept.reduce((a, t) => a + (t.minutes ?? 0), 0);
    const final = Math.round(footage * (1 - TRIM));
    const pts: Record<string, number> = {}, tip: Record<string, string> = {};
    const lightShare = footage ? kept.reduce((a, t) => a + (t.minutes ?? 0) * ({ lit: 1, dim: 0.5, dark: 0 }[t.light ?? 'lit'] ?? 1), 0) / footage : 0;
    pts['light'] = 20 * lightShare;
    if (lightShare < 1) tip['light'] = kept.some(t => t.light === 'dark') ? 'Some of it was too dark to see: turn on a light or open the curtains.' : 'Dim light makes grainy footage: a lamp or the ring light helps.';
    const shots = new Set(kept.flatMap(t => t.shots));
    pts['angles'] = [0, 6, 11, 15][Math.min(3, shots.size)]!;
    if (shots.size < 3) tip['angles'] = shots.size <= 1 ? 'One framing all the way through: mix in a wide shot and a close-up.' : 'Two framings: a third (POV, close-up or wide) keeps it lively.';
    const covered = new Set(kept.flatMap(t => t.beats));
    if (sh.beats.length) {
        pts['beats'] = 20 * covered.size / sh.beats.length;
        const missed = sh.beats.map((_, i) => (covered.has(i) ? null : i + 1)).filter(Boolean);
        if (missed.length) tip['beats'] = `Beat${missed.length > 1 ? 's' : ''} ${missed.join(', ')} never made it on camera.`;
    } else { pts['beats'] = 13; tip['beats'] = 'No beats planned: a few beats give the video a shape.'; }
    const keptBeats = sh.beats.filter(b => /^\(kept\)/.test(b.text)).length;
    const moments = sh.marks.length + keptBeats;
    const want = Math.max(1, Math.round(final / 5));
    pts['moments'] = 10 * Math.min(1, moments / want);
    if (moments < want) tip['moments'] = moments ? 'Mark more of the best moments (about one every 5 minutes).' : 'Nothing was marked: press Mark when something real happens on camera.';
    const retakes = sh.takes.filter(t => t.retake).length;
    const per = retakes / Math.max(1, sh.beats.length);
    pts['retakes'] = retakes === 0 ? 7 : per <= 1 ? 10 : Math.max(3, 10 - (per - 1) * 4);
    if (retakes === 0) tip['retakes'] = 'No retakes: going again on a weak bit tightens the cut.';
    else if (per > 1) tip['retakes'] = 'Lots of retakes: the energy drops when a bit is done over and over.';
    const skill = by ? skillLevel(w, by, 'editing') : 0;
    pts['editing'] = by ? 15 * Math.min(1, 0.25 + 0.75 * skill / 75) : 0;
    if (!by) tip['editing'] = 'Nobody has edited it yet.';
    else if (skill < 60) tip['editing'] = `${first(w, by)}'s editing is ${skill < 30 ? 'new' : 'still developing'}; practice, or someone more skilled, gives a cleaner cut.`;
    const markThumb = thumb ?? (sh.marks.findIndex(m => m.thumb) + 1 || null);
    pts['thumb'] = markThumb ? 5 : 2;
    if (!markThumb) tip['thumb'] = 'No thumbnail moment: pick a marked moment for it.';
    const planned = shootLength(w, sh).planned;
    if (planned) {
        const off = Math.abs(final - planned) / planned;
        pts['length'] = off <= 0.25 ? 5 : Math.max(0, 5 - (off - 0.25) * 10);
        if (off > 0.25) tip['length'] = final < planned ? `The cut runs ~${final} min, short of the ~${planned} planned.` : `The cut runs ~${final} min, long for the ~${planned} planned.`;
    } else pts['length'] = 4;
    const wts = (sh.concept && w.s.shootConcepts[sh.concept]?.weights) || w.s.shootScoring?.weights || null;
    const parts: Array<{ key: string; label: string; max: number; points: number; tip: string | null }> = SCORE_PARTS.map(p => {
        const max = wts ? wts[p.key] ?? 0 : p.max;
        return { key: p.key, label: p.label, max, points: Math.round(pts[p.key]! / p.max * max * 10) / 10, tip: max ? tip[p.key] ?? null : null };
    }).filter(p => p.max > 0);
    const kb = kitBonus(w);
    if (kb.points > 0) parts.push({ key: 'gear', label: 'Gear', max: 12, points: kb.points, tip: kb.parts.filter(p => p.points < KIT_ROLES[p.role as keyof typeof KIT_ROLES].max).map(p => `better ${KIT_ROLES[p.role as keyof typeof KIT_ROLES].label}`).join(', ').replace(/^./, c => c.toUpperCase()) + (kb.points < 12 ? ' would lift it further.' : '') || null });
    const opb = operatorBonus(w, sh.crew);
    if (opb.points > 0) parts.push({ key: 'operator', label: 'Camera work', max: OPERATOR_MAX, points: opb.points, tip: opb.points < OPERATOR_MAX ? `${first(w, opb.who!)}'s camerawork is still growing; practice lifts it.` : null });
    const score = Math.min(100, Math.round(parts.reduce((a, p) => a + p.points, 0)));
    return { score, quality: Math.round(score) / 10, final, editMinutes: Math.round(final * (20 - 12 * Math.min(100, skill) / 100)), parts };
}

export const SHOOT = {
    'shoot.plan': (w: Work, op: In) => {
        const s = w.s;
        const title = str(op.title, 120) || fail('A shoot needs a title');
        const beats = op.beats !== undefined ? beatsOf(op.beats) : undefined;
        const cast = op.cast !== undefined ? people(w, op.cast) : undefined;
        const crew = op.crew !== undefined ? people(w, op.crew) : undefined;
        const length = op.length != null ? lengthOf(op.length) : undefined;
        let room: string | undefined;
        if (op.room) { const f = w.read.select<{ id: string } | { refuse: unknown }>('place', 'find', String(op.room), 'payload.room'); room = 'id' in f ? f.id : fail(`Unknown place "${op.room}"`, 'payload.room', 'not_found'); }
        const concept = op.concept ? conceptOf(s, op.concept) : null;
        let sh: Shoot | undefined = op.shoot ? shootOf(w, op.shoot) : Object.values(s.shoots).find(x => x.status !== 'wrapped' && x.title.toLowerCase() === title.toLowerCase());
        if (sh?.status === 'wrapped') fail(`"${sh.title}" is wrapped: plan a new shoot`);
        if (sh && op.shoot && sh.title !== title) {
            if (Object.values(s.shoots).some(x => x !== sh && x.status !== 'wrapped' && x.title.toLowerCase() === title.toLowerCase())) fail(`Another shoot is already called "${title}"`);
            sh.title = title;
        }
        if (!sh) {
            const id = w.newId();
            const seed = localId(Object.fromEntries(Object.values(s.shoots).map(x => [x.seed ?? x.id, 1])), title);
            sh = s.shoots[id] = { id, seed, title, private: !!op.private, status: 'planned', idea: '', room: null, wardrobe: '', props: '', cast: [], crew: [], beats: [], length: null, beat: 0, takes: [], marks: [], ooc: false, offScript: null, project: null, at: w.now };
        }
        const it = sh;
        if (op.private !== undefined) it.private = !!op.private;
        if (op.idea !== undefined) it.idea = str(op.idea, 400);
        if (room !== undefined) it.room = room;
        if (op.wardrobe !== undefined) it.wardrobe = str(op.wardrobe, 300);
        if (op.props !== undefined) it.props = str(op.props, 300);
        if (cast !== undefined) it.cast = cast;
        if (crew !== undefined) it.crew = crew.filter(c => !it.cast.includes(c));
        if (beats !== undefined) { it.beats = beats; it.beat = Math.min(it.beat, Math.max(0, beats.length - 1)); }
        if (length !== undefined) it.length = length;
        if (!it.cast.length) it.cast = [w.player()].filter((x): x is string => !!x);
        if (concept) {
            it.concept = concept.id;
            if (beats === undefined && !it.beats.length && concept.beats.length) it.beats = beatsOf(concept.beats.map(b => ({ ...b, text: fillText(w, b.text, it.cast) })));
            if (length === undefined && it.length == null && concept.length) it.length = concept.length;
            if (op.idea === undefined && !it.idea) it.idea = fillText(w, concept.describe, it.cast);
            if (op.wardrobe === undefined && !it.wardrobe && concept.wardrobe) it.wardrobe = concept.wardrobe;
            if (op.props === undefined && !it.props && concept.props) it.props = concept.props;
        }
        // For a channel: the video is a project, so it can be edited, priced and released.
        if (!it.private) {
            if (op.project) it.project = projectOf(w, op.project).id;
            if (!it.project) {
                const existing = Object.values(s.projects).find(p => !['released', 'archived'].includes(p.stage) && p.title.toLowerCase() === title.toLowerCase());
                it.project = existing?.id ?? PRODUCTION['project.add'](w, { title, kind: 'video', participants: it.cast });
            }
            const p = s.projects[it.project]!;
            p.participants = [...new Set([...p.participants, ...it.cast])];
            if (it.beats.length) p.script = it.beats.map((b, i) => `${i + 1}. ${b.text}`).join('\n').slice(0, 1500);
            else if (it.idea && !p.script) p.script = it.idea;
        } else it.project = null;
    },
    'shoot.start': (w: Work, op: In) => {
        const on = activeShoot(w.s);
        if (on) fail(`"${on.title}" is still on set: wrap it first`);
        const sh = shootOf(w, op.shoot);
        if (sh.status === 'wrapped') fail(`"${sh.title}" is already wrapped`);
        sh.status = 'active';
        sh.started = w.now;
        w.s.shootOn = sh.id;
    },
    'shoot.beat': (w: Work, op: In) => {
        const sh = activeShoot(w.s) ?? fail('No shoot is on set');
        if (!sh.beats.length) fail('This shoot has no beats');
        const to = op.to === 'back' ? sh.beat - 1 : op.to === undefined || op.to === 'next' ? sh.beat + 1 : Math.round(Number(op.to)) - 1;
        if (!(to >= 0 && to < sh.beats.length)) fail(to >= sh.beats.length ? 'That was the last beat' : 'No such beat');
        sh.beat = to;
        sh.offScript = null;
    },
    'shoot.mark': (w: Work, op: In) => {
        if (w.model) fail('Moments are marked by the director');
        const sh = activeShoot(w.s) ?? fail('No shoot is on set');
        const open = sh.takes.find(t => !t.end);
        sh.marks.push({ at: w.now, beat: sh.beat, take: open?.n ?? null, note: str(op.note, 200), thumb: !!op.thumb });
        if (sh.marks.length > 40) sh.marks.shift();
    },
    'shoot.retake': (w: Work) => {
        const sh = activeShoot(w.s) ?? fail('No shoot is on set');
        const open = sh.takes.find(t => !t.end) ?? [...sh.takes].reverse().find(t => !t.retake) ?? fail('Nothing filmed yet to go again on');
        open.retake = true;
        if (!open.end) { closeTake(w, open); if (rollingFor(w, sh).length) openTake(w, sh); }
    },
    'shoot.ooc': (w: Work, op: In) => {
        if (w.model) fail('Stepping out of the scene is the director\'s');
        const sh = activeShoot(w.s) ?? fail('No shoot is on set');
        sh.ooc = op.on === undefined ? !sh.ooc : !!op.on;
    },
    'shoot.offscript': (w: Work, op: In) => {
        const sh = activeShoot(w.s) ?? fail('No shoot is on set');
        if (op.resolve === 'keep') {
            if (sh.offScript && sh.beats.length) { sh.beats.splice(sh.beat + 1, 0, { text: `(kept) ${sh.offScript}` }); sh.beat += 1; }
            sh.offScript = null;
            return;
        }
        if (op.resolve === 'back') { sh.offScript = null; return; }
        sh.offScript = str(op.note, 240) || fail('Say what went off the plan (note)');
    },
    'shoot.wrap': (w: Work) => {
        const sh = activeShoot(w.s) ?? fail('No shoot is on set');
        for (const c of rollingFor(w, sh)) cameraSet(w, { camera: c.id, on: false }, PRODUCTION['project.record']);
        const open = sh.takes.find(t => !t.end);
        if (open) closeTake(w, open);
        sh.status = 'wrapped';
        sh.wrapped = w.now;
        sh.ooc = false;
        w.s.shootOn = null;
    },
    'shoot.edit': (w: Work, op: In) => {
        const s = w.s;
        const sh = op.shoot ? shootOf(w, op.shoot) : Object.values(s.shoots).filter(x => x.status === 'wrapped' && !(x.project && s.projects[x.project]?.release)).sort((a, b) => String(b.wrapped).localeCompare(String(a.wrapped)))[0] ?? fail('No wrapped shoot to edit');
        if (sh.status !== 'wrapped') fail('Wrap the shoot before editing it');
        if (!sh.takes.some(t => !t.retake && (t.minutes ?? 0) > 0)) fail('Nothing usable was filmed');
        const p = sh.project ? s.projects[sh.project] : undefined;
        if (p?.release) fail('Already posted: the cut is final');
        const by = w.charId(op.by ?? w.player(), 'payload.by');
        const thumb = op.thumb != null ? Math.round(Number(op.thumb)) : null;
        if (thumb != null && !(thumb >= 1 && thumb <= sh.marks.length)) fail(`No marked moment ${thumb}`);
        const sc = shootScore(w, sh, by, thumb);
        sh.edit = { by, at: w.now, thumb, score: sc.score, parts: sc.parts.map(x => ({ key: x.key, points: x.points })), final: sc.final, minutes: sc.editMinutes };
        if (p) {
            p.quality = sc.quality;
            const g = sc.parts.find(x => x.key === 'gear')?.points ?? 0;
            if (g) p.gear = g; else delete p.gear;
            if (!['ready', 'released', 'archived'].includes(p.stage)) p.stage = 'ready';
            p.assets.push({ kind: 'edit', label: `Final cut (${sc.final} min)`, at: w.now, detail: `edited by ${first(w, by)}; score ${sc.score}/100` });
        }
    },
    'shoot.concept': (w: Work, op: In) => {
        if (w.model) fail('Concepts come from the campaign or a pack');
        const id = str(op.id, 60).toLowerCase().replace(/[^a-z0-9-]+/g, '-') || fail('A concept needs an id');
        if (op.off) { w.s.shootConcepts = Object.fromEntries(Object.entries(w.s.shootConcepts).filter(([k]) => k !== id)); return; }
        w.s.shootConcepts[id] = {
            id, name: str(op.name, 80) || fail('A concept needs a name'), describe: str(op.describe, 300), direction: str(op.direction, 400),
            beats: beatsOf(op.beats ?? []), length: op.length ? lengthOf(op.length) : null, wardrobe: str(op.wardrobe, 300), props: str(op.props, 300),
            cast: Math.max(1, Math.min(6, Math.round(Number(op.cast ?? 2)) || 2)), weights: op.weights ? weightsOf(op.weights) : null,
            tags: ([] as unknown[]).concat(op.tags ?? []).map(t => str(t, 30).toLowerCase()).filter(Boolean).slice(0, 8), group: str(op.group, 40) || null,
        };
    },
    'shoot.scoring': (w: Work, op: In) => {
        if (w.model) fail('Scoring comes from the campaign or a pack');
        w.s.shootScoring = op.weights ? { weights: weightsOf(op.weights) } : null;
    },
    'shoot.drop': (w: Work, op: In) => {
        if (w.model) fail('A plan is dropped by hand');
        const sh = shootOf(w, op.shoot);
        if (sh.status === 'active') fail('Wrap it first');
        w.s.shoots = Object.fromEntries(Object.entries(w.s.shoots).filter(([k]) => k !== sh.id));
    },
};

/** A planned shoot whose video got filmed some other way (a take logged, the video posted) is done. */
function filmedPlans(w: Work) {
    for (const sh of Object.values(w.s.shoots)) {
        if (sh.status !== 'planned') continue;
        const p = sh.project ? w.s.projects[sh.project] : undefined;
        const takes = (p?.assets ?? []).filter(a => a.kind === 'take' && a.at).map(a => a.at).sort();
        const when = takes[0] ?? p?.release?.at;
        if (!when || !p) continue;
        sh.status = 'wrapped';
        sh.wrapped = when;
        sh.project = p.id;
        sh.filmedOutside = true;
    }
}
/** After each turn: cameras the story turned on join the shoot on set; takes open and close with the cameras. */
export function shootPass(w: Work) {
    filmedPlans(w);
    const sh = activeShoot(w.s);
    if (!sh) return;
    const at = sceneAt(w);
    if (sh.project && w.s.projects[sh.project]) {
        for (const c of Object.values(w.s.cameras)) {
            if (!c.on || c.project || cameraPlace(w, c) !== at) continue;
            c.project = sh.project;
            const p = w.s.projects[sh.project]!;
            if (!p.recording) try { PRODUCTION['project.record'](w, { project: p.id, on: true }); } catch { /* already */ }
        }
    }
    const rolling = rollingFor(w, sh);
    const open = sh.takes.find(t => !t.end);
    if (rolling.length && !open) openTake(w, sh);
    else if (!rolling.length && open) closeTake(w, open);
    const now = sh.takes.find(t => !t.end);
    if (now) {
        if (!now.beats.includes(sh.beat)) now.beats.push(sh.beat);
        for (const c of rolling) { if (!now.shots.includes(c.shot)) now.shots.push(c.shot); if (!now.cams.includes(c.name)) now.cams.push(c.name); }
        const l = worstLight(w, rolling);
        if ((LIGHT_RANK[l] ?? 0) > (LIGHT_RANK[now.light ?? 'lit'] ?? 0)) now.light = l;
    }
}
