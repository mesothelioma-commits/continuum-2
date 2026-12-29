// Story dates and times, shared by the time modules. Not a module: pure functions on naive local timestamps
// "YYYY-MM-DDTHH:MM:SS", computed through UTC so the player's own time zone never leaks in. Follows Continuum Next
// 0.99.160 (src/clock.js, src/state/calendar.js, src/state/hash.js) so that times, recurring dates and the engine's
// stable choices (when a reply comes) are the same in both engines.

const RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
/** The stored form: "2026-10-05T09:15:00". */
export const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

/** A real time: February 30, 25:00 and year 0099 are not; 24:00 is midnight, as people write it. */
export function isTime(t: unknown): t is string {
    if (typeof t !== 'string') return false;
    const m = RE.exec(t);
    if (!m) return false;
    const [y, mo, d, h, mi, se] = [+m[1]!, +m[2]!, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0)];
    if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return false;
    return !(mi > 59 || se > 59 || h > 24 || (h === 24 && (mi || se)));
}
export function toMs(t: string): number {
    const m = RE.exec(t);
    return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0)) : NaN;
}
export function fromMs(ms: number): string {
    const d = new Date(ms), p = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}
/** The stored form of a time written "2026-10-05T09:15", "2026-10-05 09:15" or with seconds; null if it is not one. */
export function stamp(v: string): string | null {
    const t = /^\d{4}-\d{2}-\d{2} \d/.test(v) ? v.replace(' ', 'T') : v;
    return isTime(t) ? fromMs(toMs(t)) : null;
}
export const addMinutes = (t: string, minutes: number) => fromMs(toMs(t) + Math.round(minutes * 60) * 1000);
/** Minutes from a to b (positive when b is later). */
export const diffMinutes = (a: string, b: string) => (toMs(b) - toMs(a)) / 60000;

/**
 * A clock target: a full time, or a time of day ("15:00", "3 PM", "8:30 pm") meaning the next time the clock reaches
 * it (later today, else tomorrow). Null when it is neither.
 */
export function clockTarget(now: string, v: string): string | null {
    const m = v.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?$/i);
    if (!m || (!m[2] && !m[3])) return stamp(v);
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0); }
    if (h > 23 || min > 59) return null;
    let t = stamp(`${now.slice(0, 10)}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
    if (!t) return null;
    if (diffMinutes(now, t) < 0) t = addMinutes(t, 24 * 60);
    return t;
}

/** Stable 53-bit string hash (cyrb53), base 36: the same input gives the same choice in both engines. */
export function hash(str: string, seed = 0): string {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// ---- recurring dates (public events) ----
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NTH: Record<string, number> = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1 };
const MD = /^(\d\d)-(\d\d)$/, DATE = /^\d{4}-\d\d-\d\d$/;
export const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isDate = (v: string) => DATE.test(v);
export type When =
    | { every: 'week'; days: number[] }
    | { every: 'month'; nth: number; day: number }
    | { every: 'year'; nth: number; day: number; month: number }
    | { every: 'year' | 'once'; from: string; to: string };

function dayList(text: string): number[] | null {
    const t = text.toLowerCase().replace(/\s+/g, '');
    if (t === 'daily' || t === 'every') return [0, 1, 2, 3, 4, 5, 6];
    const out = new Set<number>();
    for (const part of t.split(',')) {
        const [a, b] = part.split('-').map(x => DAYS.indexOf(x.slice(0, 3)));
        if (a === undefined || a < 0 || (b !== undefined && b < 0)) return null;
        if (b === undefined) out.add(a);
        else for (let d = a; ; d = (d + 1) % 7) { out.add(d); if (d === b) break; }
    }
    return [...out].sort();
}
/**
 * When an event happens, from text: "sat", "tue,thu", "daily" (weekly); "first fri", "last sun" (monthly);
 * "fourth thu of nov" (yearly, by weekday); "10-31", "07-18..07-20" (yearly, by date); "2026-10-24",
 * "2026-11-05..2026-11-08" (once).
 */
export function parseWhen(v: string): When | null {
    const t = v.trim().toLowerCase();
    if (!t) return null;
    let m: RegExpExecArray | null;
    if ((m = /^(\S+)\s+([a-z]{3})[a-z]*(?:\s+of\s+([a-z]{3})[a-z]*)?$/.exec(t)) && NTH[m[1]!] && DAYS.includes(m[2]!)) {
        const month = m[3] ? MONTHS.indexOf(m[3]) : null;
        if (m[3] && month! < 0) return null;
        return month == null ? { every: 'month', nth: NTH[m[1]!]!, day: DAYS.indexOf(m[2]!) } : { every: 'year', nth: NTH[m[1]!]!, day: DAYS.indexOf(m[2]!), month };
    }
    const [a, b] = t.split('..').map(x => x.trim()) as [string, string | undefined];
    if (MD.test(a) && (!b || MD.test(b))) return { every: 'year', from: a, to: b ?? a };
    if (DATE.test(a) && (!b || DATE.test(b))) return { every: 'once', from: a, to: b ?? a };
    const days = dayList(t);
    return days ? { every: 'week', days } : null;
}

/** Does it happen on this date ("2026-10-24")? */
export function happensOn(w: When, date: string): boolean {
    const d = new Date(`${date}T00:00:00Z`), dom = d.getUTCDate(), md = date.slice(5);
    if (w.every === 'week') return w.days.includes(d.getUTCDay());
    if ('nth' in w) {
        const last = new Date(d.getTime() + 7 * 864e5).getUTCMonth() !== d.getUTCMonth();
        return w.day === d.getUTCDay() && (w.nth === Math.ceil(dom / 7) || (w.nth === -1 && last)) && (!('month' in w) || w.month === d.getUTCMonth());
    }
    if (w.every === 'once') return date >= w.from && date <= w.to;
    return w.from <= w.to ? md >= w.from && md <= w.to : md >= w.from || md <= w.to;
}

/** When a reply someone waits for comes, from stable inputs: a person's 40 minutes to 4 hours on, in waking hours (8 AM to 11 PM); a business's 1 to 6 hours on, in office hours (weekdays 9 to 5). */
export function replyTime(since: string, key: string, kind: 'person' | 'business'): string {
    const r = parseInt(hash(key).slice(-6), 36);
    let t = addMinutes(since, kind === 'business' ? 60 + (r % 300) : 40 + (r % 200));
    const d = new Date(toMs(t));
    const h = d.getUTCHours() + d.getUTCMinutes() / 60, day = d.getUTCDay();
    // v1 shifted with sign (r >> 3): for half of all keys the minute was negative and a reply due at 8 came before it.
    const at = (addDays: number, hour: number) => fromMs(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + addDays, hour, (r >>> 3) % 50));
    if (kind === 'business') {
        const open = day >= 1 && day <= 5 && h >= 9 && h < 17;
        if (!open) {
            let add = h >= 17 ? 1 : 0;
            while (((day + add) % 7) === 0 || ((day + add) % 7) === 6) add++;
            t = at(add, 9);
        }
    } else if (h >= 23 || h < 8) t = at(h >= 23 ? 1 : 0, 8);
    return t;
}
