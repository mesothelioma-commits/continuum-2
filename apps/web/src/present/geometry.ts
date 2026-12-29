// Where a photograph and what is marked on it lie in a box (UI-EXT-01, P10.1-5). Marks are kept as fractions of the
// original picture. Picture, marks and pointer all go through the one matrix made here, so they cannot drift apart.
export type Size = Readonly<{ w: number; h: number }>;
export type Bounds = readonly [left: number, top: number, width: number, height: number];
export type Framing = Readonly<{ fit: 'contain' | 'cover'; focal: readonly [number, number] }>;
/** How far in, how far moved (box pixels), and turned (degrees), all about the middle of the box. */
export type Look = Readonly<{ zoom: number; x: number; y: number; turn: number }>;
export const STILL: Look = { zoom: 1, x: 0, y: 0, turn: 0 };
/** As CSS matrix(a, b, c, d, e, f): picture pixels to box pixels. */
export type Matrix = readonly [number, number, number, number, number, number];

/** Null when there is nothing to lay out: no box, no picture, or numbers that are not numbers. */
export function matrixOf(src: Size, box: Size, f: Framing, look: Look = STILL): Matrix | null {
    if (![src.w, src.h, box.w, box.h, look.zoom].every(n => Number.isFinite(n) && n > 0) || ![look.x, look.y, look.turn, ...f.focal].every(Number.isFinite)) return null;
    const s = Math[f.fit === 'contain' ? 'min' : 'max'](box.w / src.w, box.h / src.h);
    const ox = (box.w - s * src.w) * f.focal[0], oy = (box.h - s * src.h) * f.focal[1], cx = box.w / 2, cy = box.h / 2;
    const t = look.turn * Math.PI / 180, c = look.zoom * Math.cos(t), n = look.zoom * Math.sin(t);
    return [c * s, n * s, -n * s, c * s, c * (ox - cx) - n * (oy - cy) + cx + look.x, n * (ox - cx) + c * (oy - cy) + cy + look.y];
}
/** The point of the picture, in fractions, under a point of the box; null beside the picture (the bars of a fit) or outside the box. */
export function pointAt(m: Matrix, src: Size, box: Size, x: number, y: number): readonly [number, number] | null {
    const [a, b, c, d, e, f] = m, det = a * d - b * c;
    if (!det || x < 0 || y < 0 || x > box.w || y > box.h) return null;
    const u = (d * (x - e) - c * (y - f)) / det / src.w, v = (a * (y - f) - b * (x - e)) / det / src.h;
    return u < 0 || v < 0 || u > 1 || v > 1 ? null : [u, v];
}
export const inside = ([l, t, w, h]: Bounds, [u, v]: readonly [number, number]) => u >= l && u <= l + w && v >= t && v <= t + h;
/** The middle of a mark, in box pixels. */
export const middleOf = ([a, b, c, d, e, f]: Matrix, src: Size, [l, t, w, h]: Bounds) => { const x = (l + w / 2) * src.w, y = (t + h / 2) * src.h; return [a * x + c * y + e, b * x + d * y + f] as const; };
/** Is any of the mark in the box? By its corners' extent, so a turned mark may count a little early. */
export function shows(m: Matrix, src: Size, box: Size, [l, t, w, h]: Bounds): boolean {
    const p = [[l, t], [l + w, t], [l, t + h], [l + w, t + h]].map(([u, v]) => middleOf(m, src, [u!, v!, 0, 0])), xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    return Math.max(...xs) > 0 && Math.min(...xs) < box.w && Math.max(...ys) > 0 && Math.min(...ys) < box.h;
}
/** Moved no further than leaves the picture covering the box, or in the middle where it is smaller. */
export function held(src: Size, box: Size, f: Framing, look: Look): Look {
    const m = matrixOf(src, box, f, { ...look, x: 0, y: 0, turn: 0 });
    if (!m) return STILL;
    const axis = (from: number, size: number, room: number, by: number) => size <= room ? (room - size) / 2 - from : Math.min(-from, Math.max(room - size - from, by));
    return look.zoom === 1 && look.x === 0 && look.y === 0 ? look : { ...look, x: axis(m[4], m[0] * src.w, box.w, look.x), y: axis(m[5], m[3] * src.h, box.h, look.y) };
}
