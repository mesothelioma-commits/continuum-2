// Just enough semantic versioning for module bundles: x.y.z versions and ranges made of comparators joined by
// spaces (all must hold): ^1.2.0, ~1.2.0, >=1.0.0, <2.0.0, >, <=, =1.0.0, 1.0.0 and *. No pre-release tags.

export type Version = readonly [number, number, number];

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function parseVersion(v: string): Version | null {
    const m = VERSION.exec(v);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareVersions(a: string, b: string): number {
    const x = parseVersion(a), y = parseVersion(b);
    if (!x || !y) throw new Error(`not a version: ${x ? b : a}`);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
    return 0;
}

type Comparator = (v: Version) => boolean;
const cmp = (a: Version, b: Version) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

function comparator(token: string): Comparator | null {
    if (token === '*') return () => true;
    const m = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(token);
    if (!m) return null;
    const base = parseVersion(m[2]!);
    if (!base) return null;
    const [maj, min] = base;
    switch (m[1] ?? '=') {
        case '^': return v => cmp(v, base) >= 0 && (maj > 0 ? v[0] === maj : min > 0 ? v[0] === 0 && v[1] === min : cmp(v, base) === 0);
        case '~': return v => cmp(v, base) >= 0 && v[0] === maj && v[1] === min;
        case '>=': return v => cmp(v, base) >= 0;
        case '<=': return v => cmp(v, base) <= 0;
        case '>': return v => cmp(v, base) > 0;
        case '<': return v => cmp(v, base) < 0;
        default: return v => cmp(v, base) === 0;
    }
}

/** Whether `range` is well formed. */
export function validRange(range: string): boolean {
    const parts = range.trim().split(/\s+/);
    return parts.length > 0 && parts.every(p => comparator(p) !== null);
}

export function satisfies(version: string, range: string): boolean {
    const v = parseVersion(version);
    if (!v || !validRange(range)) return false;
    return range.trim().split(/\s+/).every(p => comparator(p)!(v));
}
