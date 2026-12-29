// The picture's geometry and what a look may contain (P10.1-5, UI-EXT-01), without a browser.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STILL, held, inside, matrixOf, middleOf, pointAt, shows, type Framing } from '../src/present/geometry.ts';
import { check, packStore, shotFor } from '../src/present/packs.ts';

const SRC = { w: 1600, h: 1000 }, MID: Framing = { fit: 'contain', focal: [0.5, 0.5] };
const near = (a: readonly number[], b: readonly number[]) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]!) < 1e-6, `${a} ~ ${b}`));

test('contain and cover: where the picture lies, and the bars beside it are not part of it', () => {
    const box = { w: 400, h: 400 }, m = matrixOf(SRC, box, MID)!;
    near(m, [0.25, 0, 0, 0.25, 0, 75]);
    near(pointAt(m, SRC, box, 200, 200)!, [0.5, 0.5]);
    assert.equal(pointAt(m, SRC, box, 200, 40), null); assert.equal(pointAt(m, SRC, box, 200, 330), null); assert.equal(pointAt(m, SRC, box, 401, 200), null);
    const c = matrixOf(SRC, box, { fit: 'cover', focal: [1, 0] })!;
    near(c, [0.4, 0, 0, 0.4, -240, 0]);
    near(pointAt(c, SRC, box, 400, 400)!, [1, 1]);
    assert.ok(!shows(c, SRC, box, [0.1, 0.4, 0.2, 0.2]), 'cut away on the left'); assert.ok(shows(c, SRC, box, [0.3, 0.4, 0.2, 0.2]), 'partly cut');
});

test('whatever the box, crop, zoom, move and turn: a mark drawn at a point is found at that point', () => {
    let n = 0;
    for (const box of [{ w: 320, h: 200 }, { w: 390, h: 640 }, { w: 824, h: 300 }]) for (const fit of ['contain', 'cover'] as const) for (const focal of [[0.5, 0.5], [0, 1], [0.8, 0.2]] as const)
        for (const look of [STILL, { zoom: 2, x: 31, y: -17, turn: 0 }, { zoom: 1.5, x: 0, y: 12, turn: 90 }, { zoom: 3, x: -80, y: 40, turn: 33 }]) for (const at of [[0.35, 0.42, 0.16, 0.18], [0, 0, 0.1, 0.1], [0.9, 0.9, 0.1, 0.1]] as const) {
            const m = matrixOf(SRC, box, { fit, focal }, look)!, [x, y] = middleOf(m, SRC, at), p = pointAt(m, SRC, box, x, y);
            if (x < 0 || y < 0 || x > box.w || y > box.h) { assert.equal(p, null); continue; }
            near(p!, [at[0] + at[2] / 2, at[1] + at[3] / 2]); assert.ok(inside(at, p!)); n++;
        }
    assert.ok(n > 80, `${n} in view`);
});

test('nothing to lay out gives nothing; moving stops at the edge of the picture', () => {
    for (const [s, b] of [[SRC, { w: 0, h: 10 }], [{ w: 0, h: 5 }, SRC], [SRC, { w: NaN, h: 1 }]] as const) assert.equal(matrixOf(s, b, MID), null);
    const box = { w: 400, h: 250 }, l = held(SRC, box, MID, { zoom: 2, x: 9999, y: -9999, turn: 0 }), m = matrixOf(SRC, box, MID, l)!;
    near([m[4], m[5] + m[3] * SRC.h], [0, 250]);
    assert.deepEqual(held(SRC, box, MID, STILL), STILL);
});

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
/** The design's own example (reference/UX01-05/contracts/Kitchen.example.json). */
const kitchen = () => JSON.parse(readFileSync(new URL('../../../docs/ux/reference/UX01-05/contracts/Kitchen.example.json', import.meta.url), 'utf8'));
const with_ = (f: (p: any) => void, files: object = {}) => { const pack: any = kitchen(); f(pack); return { pack, files }; };

test('the design\'s example is accepted, without its picture too; what is not a plain description is refused with a reason', () => {
    assert.ok(check(with_(() => {})).ok); assert.ok(check(with_(() => {}, { 'images/kitchen.webp': PNG })).ok);
    const bad: Array<[string, unknown]> = [
        ['a script', with_(p => { p.script = 'alert(1)'; })], ['a script on a mark', with_(p => { p.regions[0].onClick = 'x'; })], ['a style', with_(p => { p.image.css = 'x'; })],
        ['a command', with_(p => { p.regions[0].action = 'move'; })], ['a permission it cannot have', with_(p => { p.permissions.push('story.write'); })], ['not asking', with_(p => { p.permissions = []; })],
        ['another version of the framework', with_(p => { p.interfaceApi = '2.0'; })], ['another slot', with_(p => { p.slot = 'shell.status'; })], ['a shape not built yet', with_(p => { p.regions[0].shape = 'polygon'; })],
        ['a mark outside', with_(p => { p.regions[0].bounds = [0.9, 0, 0.2, 0.1]; })], ['pixels', with_(p => { p.regions[0].bounds = [350, 420, 160, 180]; })], ['two marks of one id', with_(p => { p.regions.push(p.regions[0]); })],
        ...['../up.png', '/root.png', 'https://x.test/a.png', 'C:\\a.png', 'images/../../a.png', 'a.svg', 'a.html'].map((path): [string, unknown] => [path, with_(p => { p.assets[0].path = path; })]),
        ['a picture not listed', with_(p => { p.image.asset = 'hall'; })], ['a file not listed', with_(() => {}, { 'other.png': PNG })], ['an address for a file', with_(() => {}, { 'images/kitchen.webp': 'https://x.test/a.png' })], ['an svg file', with_(() => {}, { 'images/kitchen.webp': 'data:image/svg+xml;base64,AAAA' })],
        ['a needed file missing', with_(p => { p.assets[0].optional = false; })], ['too many marks', with_(p => { p.regions = Array.from({ length: 61 }, (_, i) => ({ ...p.regions[0], id: `m${i}` })); })], ['nothing', null],
    ];
    for (const [why, x] of bad) { const r = check(x); assert.ok(!r.ok, why); assert.ok(r.problems[0], why); }
});

test('a picture is shown only while everything in it may be known of; else another one, else none, and no mark of what is hidden', () => {
    const b = check(with_(p => {
        p.assets.push({ id: 'bare', path: 'bare.png', rights: 'own', optional: true }); p.shows = ['key'];
        p.alternates = [{ image: { ...p.image, asset: 'bare', width: 800 }, shows: [], regions: [{ ...p.regions[0], bounds: [0.1, 0.1, 0.2, 0.2] }] }];
    }, { 'images/kitchen.webp': PNG, 'bare.png': `${PNG.slice(0, -4)}AAAA` }));
    assert.ok(b.ok);
    const at = (...k: string[]) => { const s = shotFor(b.bundle, new Set(k)); return [s.image.asset, s.src !== null, s.regions.map(r => r.bounds[0])]; };
    assert.deepEqual(at('mug-01', 'key'), ['kitchen', true, [0.35]]);
    assert.deepEqual(at('mug-01'), ['bare', true, [0.1]], 'the key is in the first one, marked or not');
    assert.deepEqual(at('key'), ['kitchen', false, []]);
});

class Store { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } removeItem(k: string) { this.m.delete(k); } }
beforeEach(() => { Object.assign(globalThis, { localStorage: new Store(), sessionStorage: new Store() }); });

test('a refused update changes nothing; an accepted one keeps the version before; one that stops is off until asked for', () => {
    const s = packStore('a', 'one'), v = (version: string) => with_(p => { p.version = version; });
    assert.ok(s.put(v('1.0.0')).ok); s.show(true);
    assert.ok(!s.put(with_(p => { p.interfaceApi = '9'; })).ok);
    assert.equal(s.read(false).bundle!.pack.version, '1.0.0'); assert.equal(s.read(false).before, false);
    assert.ok(s.put(v('1.1.0')).ok);
    s.stop('It stopped working.');
    assert.deepEqual({ ...s.read(false) }, { bundle: null, before: true, off: 'It stopped working.', shown: true });
    s.back();
    assert.equal(s.read(false).bundle!.pack.version, '1.0.0'); assert.equal(s.read(false).off, null);
    assert.equal(packStore('b', 'one').read(false).bundle, null, 'another account has none'); assert.equal(packStore('a', 'two').read(false).bundle, null);
    s.remove(); assert.equal(s.read(false).bundle, null);
});

test('a page that went down while drawing starts without it; a safe start reads none; one changed on the device is refused', () => {
    const s = packStore('a', 'one'); s.put(with_(() => {})); s.show(true);
    s.drawing(true);
    assert.match(s.read(false).off!, /stopped while/); assert.match(s.read(false).off!, /stopped while/, 'and stays off');
    s.again(); assert.ok(s.read(false).bundle);
    const key = [...(localStorage as unknown as Store).m.keys()][0]!, k = JSON.parse(localStorage.getItem(key)!); k.now.pack.html = '<b>'; localStorage.setItem(key, JSON.stringify(k));
    assert.equal(s.read(true).off, null); assert.equal(s.read(true).bundle, null);
    assert.match(s.read(false).off!, /cannot be used/);
    localStorage.setItem(key, '{'); assert.equal(s.read(false).bundle, null);
});
