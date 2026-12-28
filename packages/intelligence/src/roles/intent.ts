// The Intent Interpreter (P08.2): what the newest message does, asks, plans, remembers, imagines or refuses, sentence by
// sentence. Read here without a model first; a model is asked only when a message holds several acts or something this
// reading cannot place, and its reading is used only where it quotes the message and names what exists. An act that
// cannot be taken back, on a thing that could be two things, is asked about before anything is written.
import { outsideSpeech, placesOf, plain, sentences } from './text.ts';

export const MODES = ['does', 'says', 'asks', 'plans', 'remembers', 'imagines', 'refuses', 'tries', 'directs'] as const;
export type Mode = (typeof MODES)[number];
export type IntentPart = Readonly<{ quote: string; mode: Mode; act: string | null; object: string | null; to: string | null }>;
export type Unclear = Readonly<{ quote: string; word: string; candidates: readonly string[]; final: boolean }>;
export type Reading = Readonly<{ parts: readonly IntentPart[]; unclear: readonly Unclear[]; by: 'rules' | 'model' }>;
export type Known = Readonly<{ id: string; name: string }>;

const ACTS: ReadonlyArray<readonly [string, RegExp]> = [
    ['give', /\b(?:give|gives|gave|hand|hands|handed|pass|passes|passed|toss|tosses|tossed|lend|lends|lent|return|returns|returned|slide|slides|slid)\b/i],
    ['take', /\b(?:take|takes|took|grab|grabs|grabbed|pick(?:s|ed)? up|steal|steals|stole|pocket|pockets|pocketed)\b/i],
    ['buy', /\b(?:buy|buys|bought|pay|pays|paid|order|orders|ordered)\b/i],
    ['go', /\b(?:go|goes|went|walk|walks|walked|head|heads|headed|leave|leaves|left|drive|drives|drove|enter|enters|entered|follow|follows|followed)\b/i],
    ['get rid of', /\b(?:sell|sells|sold|throw|throws|threw|toss|tosses|tossed)\b(?=.*\b(?:away|out)\b)|\b(?:sell|sells|sold|destroy|destroys|destroyed|burn|burns|burned|burnt|smash|smashes|smashed|shred|shreds|shredded|delete|deletes|deleted|discard|discards|discarded|flush|flushes|flushed|donate|donates|donated)\b/i],
    ['wait', /\b(?:wait|waits|waited|sleep|sleeps|slept|rest|rests|rested)\b/i],
];
const FINAL = 'get rid of';
const CUES: ReadonlyArray<readonly [Mode, RegExp]> = [
    ['refuses', /\b(?:refuse[sd]?|won't|wouldn't|don't|doesn't|didn't|do not|does not|did not|never|decline[sd]?|rather not)\b/i],
    ['tries', /\b(?:try|tries|tried|attempts?|attempted|start(?:s|ed)? to|beg[ai]ns? to|about to|almost|nearly)\b/i],
    ['remembers', /\b(?:yesterday|last (?:night|week|month|year|time)|the other day|remember(?:s|ed)?|recall(?:s|ed)?|used to|had (?:\w+ )?(?:given|told|been|gone|bought|promised|asked|said))\b/i],
    ['imagines', /\b(?:if|imagine[sd]?|wonder(?:s|ed)?|might|could have|would have|what if|maybe|perhaps|wish(?:es|ed)?|dream(?:s|t|ed)?)\b/i],
    ['plans', /\b(?:will|going to|gonna|plan(?:s|ned)? to|intend(?:s|ed)? to|promise[sd]? to|tomorrow|tonight|later|next (?:week|month|time)|soon)\b|'ll\b/i],
    ['asks', /\b(?:ask(?:s|ed)?|can you|could you|would you|will you|please|want(?:s|ed)? (?:you|him|her|them) to)\b/i],
];
const OOC = /^\s*(?:\(\(|\[\s*(?:ooc|out of character)|ooc\s*:|\/ooc)/i;

const near = (word: string, things: readonly Known[]) => things.filter(t => new RegExp(`(?:^|\\s)${word.replace(/[^\p{L}\p{N}]/gu, '')}s?$`, 'iu').test(t.name));

/** The message as rules read it. `things`: what is here or carried; `people`: whom the story knows. */
export function readMessage(text: string, things: readonly Known[], people: readonly Known[]): Reading {
    const parts: IntentPart[] = [], unclear: Unclear[] = [];
    if (OOC.test(text)) return { parts: [{ quote: text.trim().slice(0, 400), mode: 'directs', act: null, object: null, to: null }], unclear: [], by: 'rules' };
    const told = outsideSpeech(text);
    for (const s of sentences(text)) {
        const bare = told.slice(s.at, s.at + s.text.length), speech = plain(s.text).match(/"[^"]*"?/g)?.join(' ') ?? '';
        const acts = bare.trim() && /\p{L}{2}/u.test(bare.replace(/\b(?:I|he|she|they|you|we|\p{Lu}\p{L}+)\s+(?:say|says|said|reply|replies|replied|ask|asks|asked|whisper\w*|murmur\w*|tell|tells|told)\b/giu, ''));
        if (!acts) { parts.push({ quote: s.text, mode: /\?\s*"?$/.test(s.text) || CUES[5]![1].test(speech) ? 'asks' : 'says', act: null, object: null, to: null }); continue; }
        const mode = CUES.find(([, re]) => re.test(bare))?.[0] ?? (/\?\s*$/.test(bare) ? 'asks' : 'does');
        const act = [...ACTS].sort((a, b) => Number(b[0] === FINAL) - Number(a[0] === FINAL)).find(([, re]) => re.test(bare))?.[0] ?? null;
        const exact = [...things].sort((a, b) => b.name.length - a.name.length).find(t => placesOf(bare, t.name).length);
        const to = people.find(p => placesOf(bare, p.name).length || placesOf(bare, p.name.split(' ')[0]!).some(x => bare[x.start] !== bare[x.start]!.toLowerCase()));
        let object = exact?.name ?? null;
        if (act && !exact) for (const m of bare.matchAll(/\b(?:the|my|your|his|her|their|that|this|a|an)\s+((?:[\p{L}'-]+\s+){0,2}?[\p{L}'-]+)/giu)) {
            const word = m[1]!.split(/\s+/).at(-1)!, hits = near(word, things);
            const told = hits.filter(h => h.name.split(/\s+/).slice(0, -1).some(w => new RegExp(`\\b${w}\\b`, 'i').test(bare)));
            if (hits.length === 1 || told.length === 1) { object = (told[0] ?? hits[0]!).name; break; }
            if (hits.length > 1) { unclear.push({ quote: s.text, word, candidates: hits.map(h => h.name), final: act === FINAL && (mode === 'does' || mode === 'tries') }); break; }
        }
        parts.push({ quote: s.text, mode, act, object, to: to?.name ?? null });
    }
    return { parts, unclear, by: 'rules' };
}

/** Worth asking a model: several acts at once, or an act on something the rules could not place. */
export const needsModel = (r: Reading) => r.unclear.length > 0 || r.parts.filter(p => p.act !== null && p.mode !== 'says').length > 1;

/** The question to put to the player when an act that cannot be undone could mean two things, or null. */
export function mustAsk(r: Reading): string | null {
    const u = r.unclear.find(x => x.final);
    return u ? `Which ${u.word} do you mean: ${u.candidates.slice(0, 5).join(', ')}? This cannot be undone in the story, so nothing has happened yet.` : null;
}

const SAY: Readonly<Record<Mode, string>> = {
    does: 'does this now', says: 'says this', asks: 'asks for this; it has not happened', plans: 'means to do this; it has not happened', remembers: 'speaks of the past; it is not happening now',
    imagines: 'only imagines this', refuses: 'refuses or does not do this', tries: 'attempts this; whether it works is open', directs: 'speaks to you, the writer, out of the story; do not answer inside the story as if it were said there',
};
/** The reading as the narrator is told it. */
export function readingLines(r: Reading): string[] {
    const lines = r.parts.filter(p => p.mode !== 'says').map(p => `"${p.quote.slice(0, 200)}": ${SAY[p.mode]}.`);
    for (const u of r.unclear) lines.push(`"${u.word}" could be ${u.candidates.join(' or ')}: do not pick one silently.`);
    return lines;
}
