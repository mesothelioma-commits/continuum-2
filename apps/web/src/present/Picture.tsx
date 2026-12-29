// A photograph whose things can be chosen (UI-EXT-01). It is given names and ids and tells which was chosen; it does not
// know the story, cannot ask the server for anything, and changes nothing. The list under it (Things.tsx) says the same.
import { Component, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { STILL, held, inside, matrixOf, middleOf, pointAt, shows, type Look, type Size } from './geometry.ts';
import type { Shot } from './packs.ts';

const ZOOMS = [1, 1.5, 2, 3];
export function Picture({ shot, names, choose }: { shot: Shot; names: ReadonlyMap<string, string>; choose: (id: string) => void }) {
    const frame = useRef<HTMLDivElement>(null), img = useRef<HTMLImageElement>(null);
    const [box, setBox] = useState<Size>({ w: 0, h: 0 }), [look, setLook] = useState<Look>(STILL), [reveal, setReveal] = useState(false);
    const [art, setArt] = useState<'loading' | 'there' | 'none'>('loading'), [loads, setLoads] = useState(0), [which, setWhich] = useState<string[]>([]);
    const src: Size = { w: shot.image.width, h: shot.image.height }, m = matrixOf(src, box, shot.image, look);
    useLayoutEffect(() => {
        const f = () => { const r = frame.current!; setBox({ w: r.clientWidth, h: r.clientHeight }); }, o = new ResizeObserver(f);
        f(); o.observe(frame.current!);
        return () => o.disconnect();
    }, []);
    useEffect(() => { setArt('loading'); setLook(STILL); setWhich([]); }, [shot.src]);
    // Marks were measured on a picture of this size; on another they would point at the wrong things.
    useLayoutEffect(() => { if (loads) setArt(img.current && img.current.naturalWidth === shot.image.width && img.current.naturalHeight === shot.image.height ? 'there' : 'none'); }, [loads, shot]);
    const to = (l: Look) => setLook(held(src, box, shot.image, l));
    useEffect(() => { setLook(l => held(src, box, shot.image, l)); }, [box.w, box.h, shot]);

    const drag = useRef<{ x: number; y: number; from: Look; moved: boolean } | null>(null);
    const down = (e: PointerEvent) => { if (e.isPrimary && e.button === 0) drag.current = { x: e.clientX, y: e.clientY, from: look, moved: false }; };
    const move = (e: PointerEvent<HTMLDivElement>) => {
        const d = drag.current;
        if (!d || !e.isPrimary) return;
        const x = e.clientX - d.x, y = e.clientY - d.y;
        if (!d.moved && Math.abs(x) + Math.abs(y) < 8) return;
        if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
        d.moved = true;
        if (look.zoom > 1) to({ ...d.from, x: d.from.x + x, y: d.from.y + y });
    };
    const up = (e: PointerEvent<HTMLDivElement>) => {
        const d = drag.current; drag.current = null;
        if (!d || d.moved || !m) return;
        const r = e.currentTarget.getBoundingClientRect(), at = pointAt(m, src, box, e.clientX - r.left - e.currentTarget.clientLeft, e.clientY - r.top - e.currentTarget.clientTop);
        const hit = at ? [...new Set(shot.regions.filter(x => inside(x.bounds, at)).map(x => x.entity))] : [];
        if (hit.length === 1) choose(hit[0]!); else setWhich(hit);
    };
    const zoom = (by: number) => to({ ...look, zoom: ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(look.zoom) + by))]! });

    const none = !shot.src || art === 'none';
    return (
        <div className="picture">
            <div className={`frame${look.zoom > 1 ? ' moves' : ''}`} ref={frame} style={{ aspectRatio: `${src.w} / ${src.h}` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }} data-testid="frame">
                {none && <p className="muted">There is no picture to show. Everything is in the list below.</p>}
                {m && <div className="layer" style={{ width: src.w, height: src.h, transform: `matrix(${m.join(', ')})` }}>
                    {shot.src && art !== 'none' && <img ref={img} src={shot.src} alt="" width={src.w} height={src.h} draggable={false} onLoad={() => setLoads(n => n + 1)} onError={() => setArt('none')} />}
                    {!none && shot.regions.filter(r => shows(m, src, box, r.bounds)).map(r => (
                        <button key={r.id} type="button" className={reveal ? 'mark-on shown' : 'mark-on'} data-thing={r.entity} data-region={r.id} aria-label={names.get(r.entity)}
                            style={{ left: `${r.bounds[0] * 100}%`, top: `${r.bounds[1] * 100}%`, width: `${r.bounds[2] * 100}%`, height: `${r.bounds[3] * 100}%`, '--px': `${1 / Math.hypot(m[0], m[1])}px` } as React.CSSProperties}
                            onFocus={() => { if (look.zoom > 1) { const [x, y] = middleOf(m, src, r.bounds); to({ ...look, x: look.x + box.w / 2 - x, y: look.y + box.h / 2 - y }); } }}
                            onClick={() => choose(r.entity)} />
                    ))}
                </div>}
            </div>
            {!none && <div className="row">
                <button type="button" aria-pressed={reveal} onClick={() => setReveal(!reveal)}>Show what can be chosen</button>
                <button type="button" disabled={look.zoom === ZOOMS.at(-1)} onClick={() => zoom(1)}>Closer</button>
                <button type="button" disabled={look.zoom === 1} onClick={() => zoom(-1)}>Further</button>
            </div>}
            {which.length > 1 && <div className="row" role="group" aria-label="Which one?"><span>Which one?</span>{which.filter(id => names.has(id)).map(id => <button key={id} type="button" onClick={() => choose(id)}>{names.get(id)}</button>)}</div>}
        </div>
    );
}

/** What fails in here is taken off the page, and the rest of it goes on. */
export class Guard extends Component<{ failed: () => void; children: ReactNode }, { down: boolean }> {
    override state = { down: false };
    static getDerivedStateFromError() { return { down: true }; }
    override componentDidCatch() { this.props.failed(); }
    override render() { return this.state.down ? null : this.props.children; }
}
