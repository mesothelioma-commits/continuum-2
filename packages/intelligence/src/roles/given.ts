// What a reply was written from, laid out for whoever plays it (P10.2-6, UX02-48). The owner of a story plays in it too:
// a line is shown only where the player's character may know it, and everything else is one number. A line is shown when
// it is told to them by name, is about where they are, or is about themselves; what is merely "for all" can speak of
// other rooms and other people, so it counts as not theirs. Nothing is asked of a model here.
import type { ContextEntry, GivenLines, PromptSection, Scene, Trace } from '@cn2/application';
import type { Catalog } from '@cn2/core';
import { visibleTo } from '../memory/view.ts';
import { composeNarration, type Room } from './context.ts';
import { narratorRules } from './core.ts';
import { storeOf, thingsOf } from './director.ts';
import { readMessage } from './intent.ts';

type Line = PromptSection['lines'][number];
const HERE: Readonly<Record<string, readonly string[]>> = { now: ['time', 'place', 'weather', 'light', 'way', 'scene'], phones: ['reception'], rules: ['notes'] };
const THEMSELVES = new Set(['present', 'voices', 'traits', 'bodies']);
/** Scores stand in these lines, and what others feel. */
const NEVER = new Set(['ties']);
function theirs(s: PromptSection, l: Line, you: string | null): boolean {
    if (HERE[s.id]?.includes(l.id)) return true;
    if (!you || NEVER.has(s.id)) return false;
    return Array.isArray(l.for) ? l.for.includes(you) : THEMSELVES.has(s.id) && l.id.split(':')[1] === you && l.id.split(':').length === 2;
}
const DOES: Readonly<Record<string, string>> = { narrate: 'write', extract: 'read', review: 'check', edit: 'edit', intent: 'understand', character: 'think' };

export function given(cat: Catalog, scene: Scene, trace: Trace | null, model: (Room & Readonly<{ model: string }>) | null): GivenLines {
    const you = scene.frame.player, store = storeOf(cat, scene), receipt = trace?.steps.filter(s => s.role === 'narrate').at(-1)?.receipt;
    const sent = !!receipt && (receipt.attempts ?? 0) > 0;
    const delivery = !trace?.manifest ? 'composed' : sent ? receipt?.finish === 'stop' ? 'acknowledged' : 'attempted'
        : trace.manifest.fits === false || receipt?.attempts === 0 ? 'rejected' : 'unknown';
    const names = Object.entries(scene.frame.names).map(([id, name]) => ({ id, name }));
    const made = trace?.manifest ? null : composeNarration(scene, store, readMessage(scene.player, thingsOf(scene), names), model ?? { contextTokens: 200_000, maxOutput: 8000 });
    const manifest = trace?.manifest ?? made!.manifest, by = new Map(manifest.entries.map(e => [e.id, e])), shown = new Set<string>();
    const lineOf = (id: string, text: string) => { const e = by.get(id); if (!e || e.status === 'withheld' || shown.has(id)) return []; shown.add(id); return [{ text, given: e.status === 'included', tokens: e.tokens, why: e.why }]; };
    const groups = scene.sections.map(s => ({ title: s.title, lines: s.lines.filter(l => theirs(s, l, you)).flatMap(l => lineOf(`${s.id}/${l.id}`, l.text)) }));
    // What they know, as they know it: a false belief is not marked as one.
    const minds = you ? visibleTo(store, { kind: 'actor', id: you }).flatMap(r => lineOf(r.id, r.text)) : [];
    const before = scene.notes.filter(n => n.kind === 'summary' && you && (n.for === 'all' || (Array.isArray(n.for) && n.for.includes(you)))).flatMap(n => lineOf(`note/${n.kind}/${n.ofSeq}`, n.text));
    const story = (e: ContextEntry) => e.section !== 'talk' && !e.id.startsWith('intent/') && !e.id.startsWith('put-right/'), talk = manifest.entries.filter(e => e.id.startsWith('line/'));
    const wrote = trace?.steps.filter(s => s.role === 'narrate').at(-1)?.receipt?.model;
    return {
        at: scene.frame.now, sent, delivery, model: sent ? wrote ?? null : model?.model ?? null, fits: made ? made.ok : manifest.fits ?? (manifest.used + manifest.reply <= manifest.contextTokens),
        room: sent || model ? { holds: manifest.contextTokens, used: manifest.used, reply: manifest.reply } : null,
        rules: narratorRules(scene.settings, you ? scene.frame.names[you] ?? null : null, scene.frame.now).split('\n'),
        groups: [...groups, { title: 'What your character knows', lines: minds }, { title: 'Earlier in the story', lines: before }].filter(g => g.lines.length),
        unseen: manifest.entries.filter(e => story(e) && e.status !== 'omitted' && !shown.has(e.id)).length, left: manifest.entries.filter(e => story(e) && e.status === 'omitted').length,
        talk: { given: talk.filter(e => e.status === 'included').length, of: talk.length, tokens: talk.filter(e => e.status === 'included').reduce((n, e) => n + e.tokens, 0) },
        steps: (trace?.steps ?? []).map(s => ({ does: DOES[s.role] ?? 'background', ok: s.ok, why: s.ok ? null : s.why, model: s.receipt?.model ?? null, ms: s.receipt?.totalMs ?? null, input: s.receipt?.usage.input ?? null, output: s.receipt?.usage.output ?? null, costMicros: s.receipt?.costMicros ?? null })),
        corrected: trace?.edits.length ?? 0,
    };
}
