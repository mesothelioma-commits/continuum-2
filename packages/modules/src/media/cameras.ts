// Cameras (Continuum Next 0.99.160 src/state/media.js): placed or held, aimed at someone with a shot size, on or
// off. Framing reads light, clothing coverage, positions, touch and tattoo facts: who is in frame, whether faces show,
// what is bare in shot. A still is a photo in the gallery; a clip with no project is a video there; recording a
// project logs what each take captured.
import type { Camera, Project } from './state.ts';
import { type Work, fail, lookup } from './core.ts';
import { addMedia } from './gallery.ts';
import { lightAt } from '../space.ts';
import { diffMinutes, toMs } from '../when.ts';

export const SHOTS = ['wide', 'medium', 'close', 'selfie', 'pov'] as const;
const SHOT_ZONES: Record<string, string[]> = {
    wide: ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands', 'legs', 'feet'],
    medium: ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands'],
    close: ['head', 'chest'],
    selfie: ['head', 'chest'],
    // The holder's own view (out of frame) of the person in front of them.
    pov: ['head', 'chest', 'waist', 'hips', 'legs'],
};
const TATTOO_ZONES: Array<[RegExp, string]> = [[/\b(shoulder|back|spine)/, 'back'], [/\b(thigh|legs?|calf|ankle|knee)/, 'legs'], [/\b(sleeve|arms?|forearm|wrist|bicep)/, 'arms'], [/\b(chest|breast|ribs?|sternum)\b/, 'chest'], [/\b(hips?|pelvi|groin)/, 'hips'], [/\b(belly|stomach|navel|waist)/, 'waist'], [/\b(neck|face|ears?)\b/, 'head'], [/\b(foot|feet|toes?)\b/, 'feet'], [/\b(hands?|fingers?|knuckles?)\b/, 'hands']];
type Actor = { id: string; name: string; location: string | null };
type Pos = { to?: string; distance?: string; facing?: string } | null;

const actors = (w: Work): Actor[] => w.read.select<Array<{ id: string; name: string }>>('actor', 'all').map(a => ({ id: a.id, name: a.name, location: w.read.select<string | null>('place', 'placeOf', a.id) }));
const pos = (w: Work, who: string): Pos => (w.read.has('posture') ? w.read.select<Pos>('posture', 'get', who) : null);
const near = (p: Pos, to: string | null) => !!to && p?.to === to && ['touching', 'close'].includes(p.distance ?? '');

/** Where a person's tattoos are, from their body facts. */
export function tattooZones(w: Work, who: string) {
    if (!w.read.has('knowledge')) return [];
    const name = w.name(who).toLowerCase();
    const zones = new Set<string>();
    for (const f of w.read.select<Array<{ text: string; about?: string }>>('knowledge', 'facts')) {
        if (!/tattoo/i.test(f.text) || (f.about ? f.about !== who : !f.text.toLowerCase().startsWith(name))) continue;
        if (/\bno tattoos?\b|\bnone\b/i.test(f.text)) continue;
        const t = f.text.toLowerCase().replace(/^.*?tattoos?( and locations)?:/, '');
        for (const [re, z] of TATTOO_ZONES) if (re.test(t)) zones.add(z);
    }
    return [...zones];
}
function exposure(w: Work, who: string): Record<string, string> | null {
    if (!w.read.has('clothing') || !w.read.has('item')) return null;
    return w.read.select<Record<string, string> | null>('clothing', 'exposure', who, w.read.select('item', 'wornBy', who), w.read.select<number>('clock', 'now'));
}
export const cameraPlace = (w: Work, cam: Camera) => (cam.holder ? actors(w).find(a => a.id === cam.holder)?.location ?? null : cam.place);

/** Who and what a camera captures right now. */
export function frame(w: Work, cam: Camera) {
    const place = cameraPlace(w, cam);
    if (!place) return { place: null, light: 'lit', people: [] as Array<{ id: string; face: boolean; bare: string[]; tattoos: string[] }>, out: [] as string[] };
    const light = w.read.has('environment') ? lightAt(w.read, place) : 'lit';
    const here = actors(w).filter(c => c.location === place);
    let inFrame: Actor[];
    if (light === 'dark') inFrame = [];
    else if (cam.shot === 'selfie') inFrame = here.filter(c => c.id === cam.holder || c.id === cam.target || (cam.target && near(pos(w, c.id), cam.target)));
    else {
        const pool = here.filter(c => c.id !== cam.holder);
        if (!cam.target || cam.shot === 'wide') inFrame = pool;
        else if (cam.shot === 'close') inFrame = pool.filter(c => c.id === cam.target);
        else {
            const contacts = w.read.has('touch') ? w.read.select<Array<{ a: string; b: string }>>('touch', 'contacts') : [];
            inFrame = pool.filter(c => c.id === cam.target || near(pos(w, c.id), cam.target) || near(pos(w, cam.target!), c.id)
                || contacts.some(k => (k.a === c.id && k.b === cam.target) || (k.b === c.id && k.a === cam.target)));
        }
    }
    const zones = SHOT_ZONES[cam.shot] ?? SHOT_ZONES['wide']!;
    const people = inFrame.map(c => {
        const ex = exposure(w, c.id);
        const shown = ex ? zones.filter(z => ex[z] === 'bare' || ex[z] === 'sheer') : [];
        const bare = shown.filter(z => !['head', 'hands', 'arms', 'feet'].includes(z));
        const face = pos(w, c.id)?.facing !== 'away' || cam.shot === 'selfie';
        const tattoos = tattooZones(w, c.id).filter(z => shown.includes(z) || (!ex && zones.includes(z) && ['arms', 'hands', 'head'].includes(z)));
        return { id: c.id, face, bare, tattoos };
    });
    const out = here.filter(c => !inFrame.includes(c)).map(c => c.id);
    return { place, light, people, out };
}

function formatClock(t: string) {
    const d = new Date(toMs(t)), h = d.getUTCHours(), m = d.getUTCMinutes();
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
/** A photo or a private clip from a camera: on the device it names ("Robin's phone"), taken by whoever holds it. */
function cameraMedia(w: Work, cam: Camera, kind: 'photo' | 'video', people: string[], title: unknown, minutes: number | null = null) {
    const names = people.map(id => w.name(id).split(' ')[0]).filter(Boolean);
    const saved = structuredClone(w.s.media);
    try {
        addMedia(w, {
            kind, on: cam.name, shows: people, ...(cam.holder ? { by: cam.holder } : {}), ...(minutes !== null ? { minutes } : {}),
            title: String(title ?? '').trim() || `${kind === 'photo' ? 'Photo' : 'Video'}${names.length ? ` of ${names.join(' and ')}` : ''}, ${formatClock(w.now)}`,
        });
    } catch { w.s.media = saved; /* never let the record of a file stop the camera itself */ }
}

function capture(w: Work, cam: Camera, p: Project) {
    const fr = frame(w, cam);
    const log = (p.captured ??= {});
    for (const x of fr.people) {
        const e = (log[x.id] ??= { face: false, bare: [] });
        e.face ||= x.face;
        for (const z of x.bare) if (!e.bare.includes(z)) e.bare.push(z);
    }
    if (fr.light !== 'lit') p.lowLight = true;
}
/** Log the final frame of every camera recording this project (when recording stops). */
export function captureNow(w: Work, p: Project) {
    for (const cam of Object.values(w.s.cameras)) if (cam.on && cam.project === p.id) capture(w, cam, p);
}
export function capturedText(w: Work, p: Project) {
    const bits = Object.entries(p.captured ?? {}).map(([id, e]) => `${w.isChar(id) ? w.name(id).split(' ')[0] : id} (${e.face ? 'face visible' : 'face not shown'}${e.bare.length ? `; bare: ${e.bare.join(', ')}` : ''})`);
    return bits.length ? `on camera: ${bits.join(', ')}${p.lowLight ? '; low light' : ''}` : 'nobody on camera';
}
/** After each step: recording cameras log what their take captured. */
export function cameraPass(w: Work) {
    for (const cam of Object.values(w.s.cameras)) {
        if (cam.holder && !w.isChar(cam.holder)) cam.holder = null;
        // A handheld camera filming nothing in particular stops when its holder leaves the room.
        if (cam.on && cam.holder && !cam.project && cam.startedIn && cameraPlace(w, cam) !== cam.startedIn) { cam.on = false; cam.since = null; continue; }
        if (!cam.on || !cam.project) continue;
        const p = w.s.projects[cam.project];
        if (!p?.recording) { cam.on = false; continue; }
        capture(w, cam, p);
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export function cameraSet(w: Work, op: In, record: (w: Work, op: In) => unknown) {
    const name = String(op.camera ?? op.name ?? '').trim();
    if (!name) fail('Missing camera');
    let id = lookup(w.s.cameras, name);
    if (op.remove) { if (!id) fail(`Unknown camera "${name}"`, 'payload.camera', 'not_found'); delete w.s.cameras[id!]; return; }
    if (!id) {
        id = w.newId();
        w.s.cameras[id] = { id, name: name.slice(0, 60), place: null, holder: null, target: null, shot: 'wide', on: false, project: null, since: null };
    }
    const cam = w.s.cameras[id]!;
    cam.aimedAt = w.now; // any handling counts as in use
    // The tracker often hands a phone over and aims it without ever saying it started: remember that it was readied
    // (and on whom), so a later stop still leaves the clip.
    if (w.model && !cam.on && op.on === undefined && !op.photo && (op.holder || op.target)) cam.readied ??= { at: w.now, shows: [] };
    if (op.holder !== undefined) { cam.holder = op.holder ? w.charId(op.holder, 'payload.holder') : null; if (cam.holder) cam.place = null; }
    if (op.place !== undefined) {
        if (op.place) { const f = w.read.select<{ id: string } | { refuse: { message: string } }>('place', 'find', String(op.place), 'payload.place'); cam.place = 'id' in f ? f.id : fail(f.refuse.message, 'payload.place', 'not_found'); } else cam.place = null;
        if (cam.place) cam.holder = null;
    }
    if (!cam.place && !cam.holder) cam.place = (w.read.has('scene') ? w.read.select<string | null>('scene', 'place') : null) ?? fail('Say where the camera is (place) or who holds it (holder)');
    if (op.target !== undefined) cam.target = op.target ? w.charId(op.target, 'payload.target') : null;
    if (op.shot !== undefined) { if (!(SHOTS as readonly string[]).includes(op.shot)) fail(`shot must be one of: ${SHOTS.join(', ')}`); cam.shot = op.shot; }
    if (op.project !== undefined) cam.project = op.project ? (lookup(w.s.projects, op.project) ?? fail(`Unknown project "${op.project}"`, 'payload.project', 'not_found')) : null;
    if (w.model && op.on && cam.project && w.s.projects[cam.project]?.release) fail(`"${w.s.projects[cam.project]!.title}" is already released. A new recording is a new project: project.add it first`);
    // A still photo: capture who is in frame once; the camera does not keep recording.
    if (op.photo) {
        const fr = frame(w, cam);
        (cam.photos ??= []).push({ at: w.now, people: fr.people.map(x => x.id), bare: Object.fromEntries(fr.people.filter(x => x.bare.length).map(x => [x.id, x.bare])) });
        if (cam.photos.length > 20) cam.photos.splice(0, cam.photos.length - 20);
        cameraMedia(w, cam, 'photo', fr.people.map(x => x.id), op.title);
        if (op.on === undefined) return id;
    }
    if (op.on !== undefined && !!op.on !== cam.on) {
        const p = cam.project ? w.s.projects[cam.project] : undefined;
        if (op.on) {
            cam.on = true;
            cam.since = w.now;
            delete cam.readied;
            cam.startedIn = cameraPlace(w, cam);
            if (p && !p.recording) record(w, { project: p.id, on: true });
        } else {
            // A video with no project (a private clip): it exists now, on this camera.
            if (!p) cameraMedia(w, cam, 'video', frame(w, cam).people.map(x => x.id), op.title, Math.round(diffMinutes(cam.since!, w.now)));
            // Close the take first (it logs this camera's last frame), unless another camera still records it.
            if (p?.recording && !Object.values(w.s.cameras).some(c => c !== cam && c.on && c.project === p.id)) record(w, { project: p.id, on: false });
            else if (p) capture(w, cam, p);
            cam.on = false;
            cam.since = null;
        }
    } else if (op.on === false && !cam.on && cam.readied && !op.photo && diffMinutes(cam.readied.at, w.now) <= 180) {
        // Stopped without a recorded start: the clip ran from when the camera was readied.
        const people = [...new Set([...cam.readied.shows, ...frame(w, cam).people.map(x => x.id)])];
        // Not while a project is being filmed: its take is the footage.
        if (!cam.project && !Object.values(w.s.projects).some(p => p.recording)) cameraMedia(w, cam, 'video', people, op.title, Math.round(diffMinutes(cam.readied.at, w.now)));
        delete cam.readied;
    }
    if (cam.readied && !cam.on) for (const x of frame(w, cam).people.map(p => p.id)) if (!cam.readied.shows.includes(x)) cam.readied.shows.push(x);
    return id;
}
