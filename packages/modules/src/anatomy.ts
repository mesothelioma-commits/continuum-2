// Anatomy (helpers, not a module): what someone's body has, as far as the story says (the physique module's anatomy
// and measurements, and body facts), which zone a body fact is about, and whether someone is erect (the meter module).
// Shared by physique and touch. Follows Continuum Next 0.99.160 (src/state/acts.js anatomyOf, lacks;
// src/state/physical.js factZone, isErect).
import type { Reader } from '@cn2/core';

type Body = { values: Record<string, number>; anatomy?: Part[] };
type Config = { erectMeter?: string; erectAt?: number };
export const PARTS = ['penis', 'vulva', 'breasts'] as const;
export type Part = (typeof PARTS)[number];
const PART_WORDS: Record<Part, RegExp> = {
    penis: /\b(penis|cock|dick|foreskin|circumcis\w*|testic\w*|scrot\w*|erect(?:ion|ed)?|flaccid)\b/i,
    vulva: /\b(vulva|vagina|labia|clit\w*|pussy|christina|vch)\b/i,
    breasts: /\b(breasts?|bust|cup size|underbust|areola\w*)\b/i,
};
/** The body zone a body fact is about, from its words (as v1). */
export function factZone(text: string): string | null {
    const t = text.toLowerCase();
    if (/genital|penis|erect|flaccid|circumcis|pubic|vulva|labia|clit|christina|groin|foreskin|testic|scrot|glans|urethr|prince albert|ampallang|apadravya|frenum|guiche|hafada|dydoe|lorum|fourchette|\bintimate\b|\bhood\b|\bvch\b|\bhch\b|\bpussy\b|\bcock\b|\bdick\b/.test(t)) return 'hips';
    if (/bust|breast|nipple|areola|underbust/.test(t)) return 'chest';
    if (/navel|belly|abdomen|stomach/.test(t)) return 'waist';
    if (/buttock|lower back|shoulder blade/.test(t)) return 'back';
    if (/thigh|\bleg|knee|calf/.test(t)) return 'legs';
    if (/sleeve|forearm|\barm\b|bicep/.test(t)) return 'arms';
    return null;
}

/** What someone's body has, as far as the story says (null: nothing says). */
export function anatomyOf(read: Reader, who: string): Set<Part> | null {
    const b = read.select<Body | null>('physique', 'of', who);
    if (b?.anatomy) return new Set(b.anatomy);
    const has = new Set<Part>();
    const v = b?.values ?? {};
    if (v['erectLength'] || v['flaccidLength'] || v['erectCirc'] || v['flaccidCirc']) has.add('penis');
    if (v['bust'] || v['underbust']) has.add('breasts');
    if (read.has('knowledge')) {
        for (const f of read.select<Array<{ name: string; about?: string; tags: string[] }>>('knowledge', 'facts')) {
            if (f.about !== who || !f.tags.includes('body')) continue;
            const t = f.name.replace(/^[^—]*—\s*/, '');
            for (const part of PARTS) if (PART_WORDS[part].test(t) && (part === 'breasts' || factZone(f.name) === 'hips')) has.add(part);
        }
    }
    return has.size ? has : null;
}
/** Does the story say this person has no such part? Only when anatomy was set by hand, or for genitals when the other kind is known. */
export function lacks(read: Reader, who: string, part: Part): boolean {
    const set = read.select<Body | null>('physique', 'of', who)?.anatomy;
    if (set) return !set.includes(part);
    const has = anatomyOf(read, who);
    if (!has || has.has(part)) return false;
    return (part === 'penis' && has.has('vulva')) || (part === 'vulva' && has.has('penis'));
}
/** Is this person aroused enough to be erect (the campaign's meter and level; arousal 50 if not set)? */
export function isErect(read: Reader, who: string): boolean {
    const cfg = read.select<Config>('physique', 'config');
    if (!read.has('meter')) return false;
    return Number(read.select<number | null>('meter', 'value', who, cfg.erectMeter ?? 'arousal') ?? 0) >= (cfg.erectAt ?? 50);
}

