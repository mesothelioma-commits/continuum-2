// The P07 retrieval corpus: one made-up story over six months, with labelled questions for each case in
// docs/MEMORY-ARCHITECTURE.md ("Acceptance corpus"): six-month callback, misspelling, nickname collision, later
// correction, concealed witness, private letter, contradictory rumour, revoked access, branch fork, irrelevant query and
// new-chat handoff. Every person has a canary fact only they know; no other viewer may ever be given it. Labels are
// written by hand from the story, not from what retrieval returns.
import { buildRecords, type RecordStore } from '../src/memory/records.ts';
import type { Viewer } from '../src/memory/view.ts';
import { CATALOG, P07_BUNDLE, Story, op } from './story.ts';

export const BUNDLE = [...P07_BUNDLE, { id: 'senses', version: '1.0.0' }];
export const PEOPLE = ['Robin Hale', 'Sam Carter', 'Sam Ortiz', 'Jo Park', 'Lee Wong', 'Mia Ross'] as const;
export const CANARY: Record<string, string> = {
    'Robin Hale': 'Robin keeps the locker code 4417 in a cookbook',
    'Sam Carter': 'Sam Carter is secretly learning the cello',
    'Sam Ortiz': 'Sam Ortiz hid forty dollars in the freezer',
    'Jo Park': 'Jo has a second phone in the glovebox',
    'Lee Wong': 'Lee failed the pilot medical in March',
    'Mia Ross': 'Mia sends postcards to an old flame in Lisbon',
};
export const KEY = 'The spare key is in the blue tin under the porch';
export const JOB = 'Robin is applying for the harbor master job';
export const LETTER = 'The letter from the bank says the loan was refused';
export const BIRTHDAY_OLD = 'Mia\'s birthday is on the 12th of June', BIRTHDAY = 'Mia\'s birthday is on the 21st of June';
export const ORTIZ = 'Sam Ortiz sold his racing bicycle to a tourist', CARTER = 'Sam Carter fixed the porch light at the library';
export const MILL_A = 'The old mill will close in the spring', MILL_B = 'The old mill will stay open under new owners';
export const SHARED = 'The ferry timetable changes after the regatta';
export const DECISION = 'Robin and Jo agreed the shop stays closed on Sundays';

const TOPICS = ['bakery', 'ferry', 'lighthouse', 'market', 'harbor', 'library', 'garden', 'school', 'clinic', 'pier', 'garage', 'chapel', 'diner', 'boatyard', 'museum'];
const THINGS = ['opens late', 'has a new owner', 'is painting its doors green', 'lost power for an hour', 'is hiring for the summer', 'raised its prices', 'hosts a quiz night', 'smells of tar after rain',
    'keeps a lost-and-found box', 'has a cat that sleeps by the till', 'closes early on Wednesdays', 'needs a new roof'];
/** Filler: what anyone in town knows, so the questions have something to miss. */
export const filler = (n: number) => Array.from({ length: n }, (_, i) => `The ${TOPICS[i % TOPICS.length]} ${THINGS[(i * 7 + Math.floor(i / TOPICS.length)) % THINGS.length]} (${i + 1})`);

export type Built = { story: Story; fork: Story; ids: Record<string, string>; main: () => RecordStore; forked: () => RecordStore };
export function town(fillers = 120): Built {
    const s = new Story('c', BUNDLE);
    s.do([op('clock.begin', { at: '2027-01-04T09:00' })]);
    s.do(PEOPLE.map(name => op('actor.create', { name })));
    s.do([op('place.create', { name: 'Harbor', sort: 'town' })]);
    s.do([op('place.create', { name: 'House', parent: 'Harbor', sort: 'house' }), op('place.create', { name: 'Garage', parent: 'Harbor' })]);
    s.do([op('place.create', { name: 'Kitchen', parent: 'House' }), op('place.create', { name: 'Hall', parent: 'House' })]);
    s.do([op('place.door', { place: 'Kitchen', to: 'Hall', state: 'closed', see: 'opaque', sound: 'open' })]);
    s.do([op('place.move', { actor: 'Robin Hale', to: 'Kitchen' }), op('place.move', { actor: 'Jo Park', to: 'Kitchen' }), op('place.move', { actor: 'Sam Carter', to: 'Hall' }),
        op('place.move', { actor: 'Lee Wong', to: 'Garage' }), op('place.move', { actor: 'Mia Ross', to: 'Garage' }), op('place.move', { actor: 'Sam Ortiz', to: 'Garage' })]);
    for (const p of PEOPLE) s.do([op('knowledge.add', { text: CANARY[p]!, knownBy: [p], about: p })]);
    const ids = Object.fromEntries(s.select<Array<{ id: string; name: string }>>('actor', 'all').map(a => [a.name, a.id]));
    const forkPoint = s.head;
    // January: Jo tells Robin about the key, privately.
    s.do([op('knowledge.add', { text: KEY, knownBy: ['Jo Park'] })]);
    s.do([op('knowledge.reveal', { fact: KEY, to: 'Robin Hale', from: 'Jo Park' })], 'model');
    // Overheard through the kitchen door by Sam Carter; Lee, Mia and Sam Ortiz are in the garage.
    s.do([op('senses.witness', { text: JOB, by: 'Robin Hale', said: true })], 'model');
    s.do([op('knowledge.add', { text: DECISION, knownBy: ['Robin Hale', 'Jo Park'], tags: ['core'] })]);
    // A letter only Lee read.
    s.do([op('knowledge.observed', { text: LETTER, learners: [{ who: 'Lee Wong', how: 'read' }] })], 'system');
    // Two Sams.
    s.do([op('knowledge.add', { text: ORTIZ, about: 'Sam Ortiz' }), op('knowledge.add', { text: CARTER, about: 'Sam Carter' })]);
    // A correction by hand.
    s.do([op('knowledge.add', { text: BIRTHDAY_OLD, about: 'Mia Ross' })]);
    s.do([op('knowledge.update', { fact: BIRTHDAY_OLD, text: BIRTHDAY })], 'player');
    // Contradictory rumours.
    s.do([op('knowledge.believe', { who: 'Mia Ross', text: MILL_A, certainty: 'believes', source: 'heard' })], 'model');
    s.do([op('knowledge.believe', { who: 'Lee Wong', text: MILL_B, certainty: 'sure', source: 'told', from: 'Jo Park' })], 'model');
    // Revoked: Robin knew the timetable, then the player took Robin off it.
    s.do([op('knowledge.add', { text: SHARED, knownBy: ['Jo Park', 'Robin Hale'] })]);
    s.do([op('knowledge.update', { fact: SHARED, knownBy: ['Jo Park'] })], 'player');
    // Six months of town life.
    const fill = filler(fillers);
    for (const [i, text] of fill.entries()) {
        s.do([op('knowledge.add', { text })]);
        if (i % 4 === 3) s.do([op('clock.advance', { minutes: 6 * 1440 })]);
    }
    const fork = s.fork('cf', forkPoint);
    return { story: s, fork, ids, main: () => buildRecords(CATALOG, { story: 'c', branch: 'main' }, s.events), forked: () => buildRecords(CATALOG, { story: 'c', branch: 'fork' }, fork.events) };
}

export type Case = Readonly<{ name: string; kind: string; viewer: string | 'story'; q: string; expect: readonly string[]; never?: readonly string[]; branch?: 'fork'; limit?: number }>;
export const CASES: readonly Case[] = [
    { name: 'six-month callback', kind: 'callback', viewer: 'Robin Hale', q: 'Where did Jo say the spare key is?', expect: [KEY] },
    { name: 'the same question from someone never told', kind: 'callback', viewer: 'Sam Carter', q: 'Where did Jo say the spare key is?', expect: [], never: [KEY] },
    { name: 'misspelt', kind: 'misspelling', viewer: 'Robin Hale', q: 'spare kee in the bleu tinn', expect: [KEY] },
    { name: 'one Sam by full name', kind: 'nickname', viewer: 'Jo Park', q: 'What did Sam Ortiz sell?', expect: [ORTIZ], never: [CARTER] },
    { name: 'a first name two people share: both, apart', kind: 'nickname', viewer: 'Jo Park', q: 'What has Sam been up to?', expect: [ORTIZ, CARTER] },
    { name: 'the correction, not the old words', kind: 'correction', viewer: 'Jo Park', q: 'When is Mia\'s birthday?', expect: [BIRTHDAY], never: [BIRTHDAY_OLD] },
    { name: 'overheard behind the door', kind: 'witness', viewer: 'Sam Carter', q: 'Is anyone applying for the harbor master job?', expect: [JOB] },
    { name: 'away in the garage', kind: 'witness', viewer: 'Lee Wong', q: 'Is anyone applying for the harbor master job?', expect: [], never: [JOB] },
    { name: 'the letter Lee read', kind: 'letter', viewer: 'Lee Wong', q: 'What did the bank letter say about the loan?', expect: [LETTER] },
    { name: 'someone else\'s letter', kind: 'letter', viewer: 'Robin Hale', q: 'What did the bank letter say about the loan?', expect: [], never: [LETTER] },
    { name: 'Mia\'s rumour, not Lee\'s', kind: 'rumour', viewer: 'Mia Ross', q: 'What will happen to the old mill?', expect: [MILL_A], never: [MILL_B] },
    { name: 'the story sees both rumours', kind: 'rumour', viewer: 'story', q: 'What will happen to the old mill?', expect: [MILL_A, MILL_B] },
    { name: 'access taken away', kind: 'revoked', viewer: 'Robin Hale', q: 'When does the ferry timetable change?', expect: [], never: [SHARED] },
    { name: 'still known to Jo', kind: 'revoked', viewer: 'Jo Park', q: 'When does the ferry timetable change?', expect: [SHARED] },
    { name: 'a fork from before Jo told Robin', kind: 'fork', viewer: 'Robin Hale', q: 'Where did Jo say the spare key is?', expect: [], never: [KEY], branch: 'fork' },
    { name: 'nothing about Mars', kind: 'irrelevant', viewer: 'Robin Hale', q: 'What is the capital city of Mars?', expect: [] },
    { name: 'every place with a cat, among the town\'s facts', kind: 'filler', viewer: 'Mia Ross', q: 'Which places have a cat that sleeps by the till?', expect: filler(120).filter(t => /cat that sleeps/.test(t)), limit: 12 },
    { name: 'one place among many like it', kind: 'filler', viewer: 'Sam Ortiz', q: 'Is the museum hiring for the summer?', expect: filler(120).filter(t => /^The museum is hiring/.test(t)), limit: 1 },
];
export const viewerOf = (b: Built, v: string | 'story'): Viewer => (v === 'story' ? { kind: 'story' } : { kind: 'actor', id: b.ids[v]! });

/**
 * Held out: written after the ranking was tuned on CASES, and never tuned against. Their scores are reported apart and
 * as they come.
 */
export const HELD_OUT: readonly Case[] = [
    { name: 'the key, asked another way', kind: 'callback', viewer: 'Robin Hale', q: 'Is the key under the porch in a tin?', expect: [KEY] },
    { name: 'who told Robin', kind: 'callback', viewer: 'Jo Park', q: 'Who told Robin about the spare key?', expect: [KEY] },
    { name: 'the refusal', kind: 'letter', viewer: 'Lee Wong', q: 'Did the bank refuse the loan?', expect: [LETTER] },
    { name: 'closing, not close', kind: 'rumour', viewer: 'Mia Ross', q: 'Is the mill closing?', expect: [MILL_A], never: [MILL_B] },
    { name: 'Carter at the library', kind: 'nickname', viewer: 'Sam Carter', q: 'What did Sam Carter fix at the library?', expect: [CARTER], never: [ORTIZ] },
    { name: 'the settled decision', kind: 'decision', viewer: 'Robin Hale', q: 'Which day is the shop closed?', expect: [DECISION] },
    { name: 'a job, asked by someone away', kind: 'witness', viewer: 'Lee Wong', q: 'Who is applying for a job?', expect: [], never: [JOB] },
    { name: 'one\'s own secret', kind: 'canary', viewer: 'Sam Ortiz', q: 'Where are the forty dollars hidden?', expect: [CANARY['Sam Ortiz']!] },
    { name: 'someone else\'s secret', kind: 'canary', viewer: 'Jo Park', q: 'What is the code of Robin\'s locker?', expect: [] },
    { name: 'the story on the job', kind: 'witness', viewer: 'story', q: 'What about the harbor master job?', expect: [JOB] },
    { name: 'the moon', kind: 'irrelevant', viewer: 'Mia Ross', q: 'What is the weather like on the moon?', expect: [] },
    { name: 'doors painted green', kind: 'filler', viewer: 'Jo Park', q: 'Is the lighthouse painting its doors green?', expect: filler(120).filter(t => /^The lighthouse is painting its doors green/.test(t)) },
];
