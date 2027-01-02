// Wire and state schemas shared by the server, worker and web app (docs/API-SPECIFICATION.md). Runtime-validated
// with zod; OpenAPI is generated from these in a later ticket.
import { z } from 'zod';
import { Runtime, RuntimeStatus } from './runtime.ts';
export * from './runtime.ts';
export * from './tracker-trial.ts';

/**
 * The /api/v2 protocol range this build speaks (ADR-0003 point 7). Changes inside v2 are additive. 2.1 (the ce9ebc9
 * audit remediation): heads name their branch (`s<seq>@<branch>`), which a 2.0 page cannot read, so the oldest page
 * served is 2.1 and an older one is told to reload (426).
 */
export const PROTOCOL = { major: 2, minor: 1 } as const;
export const PROTOCOL_MIN_MINOR = 1;

export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

export const ErrorCode = z.enum([
    'malformed', 'unauthenticated', 'forbidden', 'not-found', 'conflict', 'busy', 'stale', 'refused', 'rate-limited', 'unavailable',
    'upgrade-required', 'internal',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** Every error: a stable code, a safe message, the trace id and whether a retry can help. Never raw provider text. */
export const ErrorBody = z.object({
    code: ErrorCode,
    message: z.string(),
    traceId: z.string(),
    retryable: z.boolean(),
    details: z.array(z.object({ path: z.string(), problem: z.string() })).optional(),
    /** For refused module operations: each problem, its input index and, for ambiguous references, the candidates. */
    problems: z.array(z.lazy(() => Problem)).optional(),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

export const Capabilities = z.object({
    protocol: z.object({ major: z.number().int(), minor: z.number().int(), minMinor: z.number().int().optional() }),
    build: z.string(),
    providers: z.array(z.object({ id: z.string(), kind: z.enum(['mock', 'api', 'local']), available: z.boolean() })),
});
export type Capabilities = z.infer<typeof Capabilities>;

export const Health = z.object({ status: z.enum(['ok', 'not-ready']), checks: z.record(z.string(), z.object({ ok: z.boolean(), detail: z.string().optional() })) });
export type Health = z.infer<typeof Health>;

// Sessions (P03.3). A browser signs in with a name and password and gets an HttpOnly session cookie; writes also
// carry the session's CSRF token in the X-CN2-CSRF header.
export const AccountName = z.string().trim().min(2).max(40).regex(/^[\p{L}\p{N} ._-]+$/u, 'letters, numbers, spaces, dots, dashes and underscores');
export const SignIn = z.object({ name: AccountName, password: z.string().min(1).max(200) });
export type SignIn = z.infer<typeof SignIn>;
/** `admin`: what to offer. Every request is asked again whether they are. */
export const Me = z.object({ accountId: Id, name: z.string(), csrf: z.string(), admin: z.boolean() });
export type Me = z.infer<typeof Me>;

// Stories. Only members see a story; to anyone else it does not exist (404, never 403).
export const StoryRole = z.enum(['owner', 'player', 'viewer']);
export type StoryRole = z.infer<typeof StoryRole>;
/** full: every module of this build at its newest version; blank: the base modules, empty; mug: the test world; bare: only the clock, for installing modules (P05). */
export const StoryTemplate = z.enum(['full', 'blank', 'mug', 'bare', 'practice']);
export const StoryTitle = z.string().trim().min(1).max(120);
const StartName = z.string().trim().min(1).max(80);
export const CreateStory = z.object({
    title: StoryTitle, template: StoryTemplate.default('blank'),
    /** Who is played, where they are and when it begins (`full` only). */
    start: z.strictObject({ you: StartName.optional(), /** Whom they play, written from a persona of this account; its name stands unless `you` says another. */ persona: z.strictObject({ id: Id, version: z.number().int().min(1) }).optional(), place: StartName.optional(), at: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).optional() }).refine(s => !s.place || !!s.you || !!s.persona).optional(),
    /** A world other stories of this account are set in, or a new one. Without it the story is alone in its own. `readonly`: it hears of the others, they hear nothing of it. */
    world: z.union([z.strictObject({ id: Id, mode: z.enum(['shared', 'readonly']) }), z.strictObject({ name: StoryTitle, mode: z.literal('shared') })]).optional(),
}).refine(x => x.template === 'full' || (!x.start && !x.world));
export type CreateStory = z.infer<typeof CreateStory>;
/** What a story's own page needs of it. */
export const StoryRef = z.object({ id: Id, title: z.string(), role: StoryRole, createdAt: z.iso.datetime() });
export type StoryRef = z.infer<typeof StoryRef>;
const CampaignOrigin=z.object({id:Id,version:z.number(),test:z.boolean(),legacy:z.boolean()});
export const StorySummary = StoryRef.extend({
    campaign:CampaignOrigin.optional(),
    /** When this account last did something in it. */ playedAt: z.iso.datetime(),
    /** This account's own. */ pinned: z.boolean(), archived: z.boolean(), /** The current branch's name, and how many there are. */ branch: z.string().nullable(), branches: z.number().int(),
});
export type StorySummary = z.infer<typeof StorySummary>;
export const TrashedStory = z.object({ campaign:z.boolean().optional(), id: Id, title: z.string(), trashedAt: z.iso.datetime(), turns: z.number().int(), branches: z.number().int(), notes: z.number().int(), /** The shared world it is part of. */ world: z.string().nullable(), /** When it is deleted by itself; null: never. */ goes: z.iso.datetime().nullable().default(null) });
export type TrashedStory = z.infer<typeof TrashedStory>;
/** Where the story played last was left, as far as its character knows. */
export const Resume = z.object({ story: Id, branch: Id, you: z.string().nullable(), at: z.string().nullable(), place: z.string().nullable(), begun: z.boolean(), savedAt: z.iso.datetime().nullable(), writing: z.boolean(), reviews: z.number().int() });
export type Resume = z.infer<typeof Resume>;
export const StoryList = z.object({ stories: z.array(StorySummary), trash: z.array(TrashedStory), resume: Resume.nullable(), /** After how many days in the trash a story is deleted; null: never by itself. */ trashDays: z.number().int().nullable().default(null) });
/** PATCH /stories/{id}. */
export const ChangeStory = z.strictObject({ title: StoryTitle.optional(), pinned: z.boolean().optional(), archived: z.boolean().optional(), trashed: z.boolean().optional() });
export type ChangeStory = z.infer<typeof ChangeStory>;
/** DELETE /stories/{id}: its title, written out. */
export const DeleteStory = z.strictObject({ title: z.string().max(200) });
export type StoryList = z.infer<typeof StoryList>;

// Turns and the story event stream (P03.4, docs/TURN-CONTRACT.md, ADR-0003). The head names the latest committed
// event and the branch it is on (`s<seq>@<branch>`, ce9ebc9 audit A01); a write names the head it expects, and a head
// that is not the current branch's current one is stale (412, with the head to reload). Clients treat it as opaque.
// A bare `s<seq>` from an older page is still understood, and is always stale. Streamed text is provisional until
// the committed event.
export const MessageRole = z.enum(['player', 'reply']);
export const Message = z.object({ campaignLine:z.boolean().optional(), id: Id, role: MessageRole, text: z.string(), seq: z.number().int(), revision: Id.optional(), revisions: z.number().int().optional(),
    /** Other replies to the same turn: this is number `n` of `of`; the ones beside it are read on these branches (P10.2-1). */
    alternates: z.object({ n: z.number().int(), of: z.number().int(), before: Id.nullable(), after: Id.nullable() }).optional() });
export type Message = z.infer<typeof Message>;
export const Attempt = z.object({ attemptId: Id, commandId: Id, playerText: z.string(), text: z.string() });
export type Attempt = z.infer<typeof Attempt>;
export const Head = z.string().regex(/^s\d+(@[0-9a-f-]{36})?$/);
export const Entity = z.object({ id: z.string(), kind: z.enum(['actor', 'item']), name: z.string(), holder: z.string().nullable(), place: z.string().nullable() });
/** What this member may know of the world: what the player's character does, once the story says who that is. minute is null without the clock module. */
export const World = z.object({ minute: z.number().int().nullable(), entities: z.array(Entity), places: z.array(z.object({ id: z.string(), name: z.string(), kind: z.string().optional() })) });
const Named = z.object({ id: z.string(), name: z.string() });
/** Here and now as the player's character can tell (P10.1-3). `at` is null when the story never said when it begins; an exit's `to` when they have not found what is behind it. */
export const SceneView = z.object({
    at: z.string().nullable(), you: Named,
    place: Named.extend({ detail: z.string(), within: z.array(z.string()) }).nullable(),
    light: z.enum(['lit', 'dim', 'dark']).nullable(), weather: z.string().nullable(),
    exits: z.array(z.object({ name: z.string(), state: z.string(), to: z.string().nullable() })),
    people: z.array(Named.extend({ posture: z.string().nullable(), activity: z.string().nullable(), looks: z.string().nullable() })),
    /** What waits on their phone; null when the story has none. */
    phone: z.object({ unread: z.number().int(), ringing: z.string().nullable() }).nullable().default(null),
    /** Requests and sponsors waiting for an answer on the pages the character runs. */
    waiting: z.number().int().default(0),
});
export type SceneView = z.infer<typeof SceneView>;
/** One thing by its id (U04), as the player's character may know it. The page shows and offers what is here and nothing else. */
export const ThingAct = z.enum(['give', 'take', 'drop', 'wear', 'remove', 'stow', 'lend', 'return']);
/** What made something so (U06): the line it came with, or none when it was set by hand, came with time, or the line is gone. */
export const Source = z.object({ line: Id.nullable(), story: z.boolean(), time: z.boolean().default(false), at: z.string().nullable().default(null) });
export type Source = z.infer<typeof Source>;
export const Change = z.object({ at: z.string().nullable(), text: z.string(), source: Source });
const Step = Named.extend({ how: z.enum(['carried', 'worn', 'in', 'on', 'place']) });
const Loan = z.object({ to: Named, by: Named, until: z.string().nullable() });
export const ThingView = z.object({
    head: z.lazy(() => Head), id: z.string(), name: z.string(), sort: z.string(), detail: z.string(), condition: z.string(), count: z.number(), unit: z.string(),
    /** null: nobody's, or somebody's the character cannot see. */
    owner: Named.nullable(),
    where: z.array(Step),
    /** Theirs, lent or borrowed, but out of sight: `where` is where they last knew it to be. */
    away: z.boolean().default(false),
    lent: Loan.nullable().default(null),
    /** What they know to be in it or on it; and what they wear over it, the outermost first. */
    holds: z.array(Named).default([]), under: z.array(Named).default([]),
    actions: z.array(z.object({ act: ThingAct, to: Named.nullable(), ok: z.boolean(), why: z.string().nullable() })),
    /** Where the story last said where it is: the line, or no line when it was set by hand or the line is gone. */
    source: Source.nullable(),
    /** Where it went, as far as the character knows, newest first. */
    history: z.array(Change).default([]),
});
export type ThingView = z.infer<typeof ThingView>;
/** Everything the player's character can tell about (P10.2-2); `you` is null when nobody is played. */
export const HeldThing = z.object({
    id: z.string(), name: z.string(), sort: z.string(), condition: z.string(), count: z.number(), unit: z.string(), owner: Named.nullable(), where: z.array(Step), lent: Loan.nullable(),
    group: z.enum(['worn', 'carried', 'near', 'away']), area: z.string().nullable(), covered: z.boolean(),
});
export type HeldThing = z.infer<typeof HeldThing>;
export const ThingList = z.object({ head: z.lazy(() => Head), you: Named.nullable(), things: z.array(HeldThing) });
export type ThingList = z.infer<typeof ThingList>;
/** Someone as the player's character knows them (P10.2-2). `how` says how they know it (null: about themself); `private` stays folded. */
export const PersonFact = z.object({
    id: z.string(), part: z.enum(['overview', 'body', 'abilities']), group: z.string(), name: z.string(), text: z.string(), how: z.string().nullable(),
    since: z.string().nullable(), used: z.string().nullable(), private: z.boolean(), source: Source.nullable(),
    /** How the owner can put it right from here: with other words (or none), only by taking it out, or not. */
    fix: z.enum(['words', 'removal']).nullable().default(null),
});
export type PersonFact = z.infer<typeof PersonFact>;
export const PersonView = Named.extend({ head: z.lazy(() => Head), self: z.boolean(), /** In sight now; if not, when they were last together (null: not known). */ here: z.boolean().default(true), met: z.string().nullable().default(null), facts: z.array(PersonFact), wearing: z.array(Named.extend({ covered: z.boolean() })), changes: z.array(Change) });
export type PersonView = z.infer<typeof PersonView>;
/** Someone they can reach; `key` names them in a request, also when the story only knows a name. */
export const Contact = z.object({ key: z.string(), id: z.string().nullable(), name: z.string(), here: z.boolean() });
export type Contact = z.infer<typeof Contact>;
/** The character's phone (P10.2-3), as they see it: a text they sent is sent, never "read"; a call turned down is one nobody answered. */
export const PhoneView = z.object({
    head: z.lazy(() => Head), you: Named.nullable(),
    phone: z.object({
        reception: z.boolean().nullable(), on: z.boolean(), can: z.object({ text: z.boolean(), call: z.boolean() }),
        threads: z.array(z.object({ who: Contact, texts: z.array(z.object({ id: z.string(), mine: z.boolean(), text: z.string(), at: z.string(), unread: z.boolean(), source: Source.nullable() })), unread: z.number().int(), waiting: z.boolean() })),
        calls: z.array(z.object({ id: z.string(), who: Contact, mine: z.boolean(), at: z.string(), status: z.enum(['ringing', 'connected', 'missed', 'declined', 'ended']), answered: z.string().nullable(), over: z.string().nullable(), minutes: z.number().nullable(), dropped: z.boolean(), source: Source.nullable() })),
        people: z.array(Contact),
    }).nullable(),
    /** What else is on it: the pages they run (GET …/pages), and whether they have an account. */
    apps: z.object({ pages: z.array(Named.extend({ waiting: z.number().int() })), bank: z.boolean() }),
});
export type PhoneView = z.infer<typeof PhoneView>;
const Access = z.enum(['ppv', 'subscribers', 'free']), Cents = z.number().int();
/** A comment or a private message on a page. `mine`: the page wrote first. */
export const FanLine = z.object({
    id: z.string(), user: z.string(), text: z.string(), at: z.string(), unread: z.boolean(), mine: z.boolean(), badge: z.string().nullable(), tipCents: Cents.nullable(), post: z.string().nullable(),
    reply: z.object({ text: z.string(), by: z.string().nullable(), at: z.string().nullable() }).nullable(), pinned: z.boolean(),
});
export type FanLine = z.infer<typeof FanLine>;
/** A paid request. `cents` is all of it; `can`: it waits for the character's answer. */
export const AskKnown = z.object({
    id: z.string(), user: z.string(), kind: z.string(), text: z.string(), at: z.string(), status: z.enum(['new', 'offered', 'countered', 'accepted', 'declined', 'refused', 'expired', 'missed', 'cancelled', 'delivered']), offered: z.boolean(), booked: z.boolean(),
    cents: Cents, perMinuteCents: Cents.nullable(), minutes: z.number().nullable(), counterCents: Cents.nullable(), due: z.string().nullable(), paidCents: Cents.nullable(), unread: z.boolean(), can: z.boolean(),
});
export type AskKnown = z.infer<typeof AskKnown>;
export const SponsorKnown = z.object({
    id: z.string(), name: z.string(), person: z.string().nullable(), about: z.string(), pay: z.enum(['cash', 'credit']), cents: Cents, place: z.string().nullable(), leftCents: Cents.nullable(), deliver: z.string(), who: z.string(), at: z.string(),
    status: z.enum(['offered', 'accepted', 'declined', 'expired', 'lapsed', 'done']), respondBy: z.string(), due: z.string().nullable(), days: z.number(), countered: z.boolean(), post: z.string().nullable(), can: z.boolean(),
});
export type SponsorKnown = z.infer<typeof SponsorKnown>;
/** A page the character runs in the story. Its money is told apart: expected (nothing earned yet), held, ready to cash out, paid out. */
export const PageKnown = z.object({
    id: z.string(), name: z.string(), handle: z.string(), kind: z.string().nullable(), open: z.boolean(), followers: z.number().nullable(), subscribers: z.number().nullable(), views: z.number().nullable(), priceCents: Cents, subPriceCents: z.number().nullable(), feePct: z.number(),
    posts: z.array(z.object({ id: z.string(), title: z.string(), kind: z.string(), access: Access, priceCents: Cents, at: z.string(), views: z.number(), sold: z.number(), grossCents: Cents, comments: z.number(), source: Source.nullable() })),
    dated: z.array(z.object({ id: z.string(), title: z.string(), at: z.string(), access: Access, priceCents: Cents, failed: z.string().nullable(), source: Source.nullable() })),
    banked: z.array(Named), plan: z.object({ perWeek: z.number(), days: z.array(z.string()), time: z.string() }).nullable(),
    comments: z.array(FanLine), messages: z.array(FanLine), asks: z.array(AskKnown), sponsors: z.array(SponsorKnown), unread: z.object({ comments: z.number().int(), messages: z.number().int() }), waiting: z.number().int(),
    money: z.object({
        account: z.string().nullable(), minPayoutCents: Cents, settleHour: z.number().nullable(), holdHours: z.number(), expectedCents: Cents,
        held: z.array(z.object({ id: z.string(), what: z.string(), count: z.number(), at: z.string(), grossCents: Cents, feeCents: Cents, netCents: Cents, clears: z.string() })), heldCents: Cents, availableCents: Cents, can: z.boolean(), why: z.string(),
        payouts: z.array(z.object({ at: z.string(), cents: Cents, sales: z.number() })), grossCents: Cents, paidCents: Cents,
    }),
});
export type PageKnown = z.infer<typeof PageKnown>;
/** Something made and not posted. */
export const DraftKnown = z.object({ id: z.string(), title: z.string(), kind: z.string(), stage: z.string(), with: z.array(Named), agreement: z.object({ name: z.string(), status: z.string() }).nullable(), file: z.string().nullable(), can: z.boolean(), why: z.string() });
export type DraftKnown = z.infer<typeof DraftKnown>;
/** GET …/pages: the pages the character runs and their bank, all of it the story's. `canSet`: a post can be set for a time. */
export const PagesView = z.object({
    head: z.lazy(() => Head), you: Named.nullable(), pages: z.array(PageKnown), drafts: z.array(DraftKnown), canSet: z.boolean(),
    bank: z.object({
        accounts: z.array(Named.extend({ cents: Cents, lines: z.array(z.object({ at: z.string(), cents: Cents, memo: z.string(), source: Source.nullable() })) })),
        owed: z.array(Named.extend({ cents: Cents, due: z.string().nullable() })), bills: z.array(Named.extend({ cents: Cents, next: z.string().nullable(), auto: z.boolean() })),
    }).nullable(),
});
export type PagesView = z.infer<typeof PagesView>;
const SourceOf = Source.nullable(), Reply = z.enum(['pending', 'yes', 'no', 'maybe', 'withdrawn']);
/** Something agreed, or to be agreed, that the character is part of. `revised`: the terms changed and someone has yet to answer; `recheck`: a yes has to be asked again. */
export const DealKnown = z.object({
    id: z.string(), name: z.string(), by: Named, at: z.string(), status: z.enum(['pending', 'revised', 'agreed', 'recheck', 'declined', 'withdrawn', 'done', 'cancelled']), terms: z.array(z.string()),
    answers: z.array(z.object({ who: Named, answer: Reply, at: z.string().nullable() })), mine: Reply, can: z.object({ answer: z.boolean(), withdraw: z.boolean() }), history: z.array(Change),
});
export type DealKnown = z.infer<typeof DealKnown>;
/** Someone asked someone to come, or to move something; once agreed it has its date. */
export const MeetingKnown = z.object({
    id: z.string(), title: z.string(), by: Named, with: z.array(Named), place: z.string().nullable(), at: z.string(), minutes: z.number(), asked: z.string().nullable(), mine: z.boolean(),
    status: z.enum(['proposed', 'agreed', 'waiting', 'declined', 'unanswered', 'off']), suggest: z.string().nullable(), why: z.string(), can: z.boolean(), source: SourceOf, answered: SourceOf,
});
export type MeetingKnown = z.infer<typeof MeetingKnown>;
export const TieKnown = Contact.extend({
    status: z.array(z.string()), since: z.string().nullable(), from: SourceOf, last: z.object({ at: z.string(), how: z.enum(['together', 'text', 'call']) }).nullable(),
    firsts: z.array(z.object({ what: z.string(), at: z.string().nullable(), when: z.string(), before: z.boolean(), source: SourceOf })), summary: z.object({ text: z.string(), source: SourceOf }).nullable(),
    deals: z.array(DealKnown), meetings: z.array(MeetingKnown), goAheads: z.array(z.object({ id: z.string(), what: z.string(), mine: z.boolean(), at: z.string(), used: z.string().nullable(), uses: z.number(), source: SourceOf })),
    lent: z.array(Named.extend({ mine: z.boolean(), until: z.string().nullable() })), due: z.object({ title: z.string(), at: z.string() }).nullable(), waiting: z.number().int(),
});
export type TieKnown = z.infer<typeof TieKnown>;
/** What the player's character has with the people they know, and their own limits (P10.2-3). */
export const TiesView = z.object({
    head: z.lazy(() => Head), you: Named.nullable(), people: z.array(TieKnown),
    limits: z.array(z.object({ id: z.string(), text: z.string(), firm: z.boolean(), source: SourceOf })), likes: z.array(z.object({ id: z.string(), what: z.string(), stance: z.string() })),
});
export type TiesView = z.infer<typeof TiesView>;
export const ModuleRef = z.object({ id: z.string(), version: z.string() });
const PackValues = z.record(z.string(), z.union([z.string().max(1000), z.boolean()]));
export const PackChoice = z.strictObject({ id: z.string(), version: z.string(), on: z.boolean(), options: PackValues });
const LoreLimits = z.strictObject({loreTotal:z.number().int().min(1).max(20), loreChars:z.number().int().min(1000).max(20000)});
export const StoryModules = z.object({ lore:LoreLimits.optional(), packs: z.array(PackChoice).optional(), installed: z.array(ModuleRef), dormant: z.array(ModuleRef), canRollBack: z.boolean() });
export const Branch = z.object({ id: Id, parentId: Id.nullable(), forkSeq: z.number().int().nullable(), head: Head, name: z.string().nullable().default(null) });
export const StoryView = z.object({ story: StoryRef, branch: Branch, head: Head, world: World,
    /** null when the story has not said who the player's character is. */
    scene: SceneView.nullable().default(null),
    /** How many decisions wait for the owner; null for anyone else. */
    reviews: z.number().int().nullable().default(null),
    diagnostics: z.number().int().nonnegative().nullable().optional(),
    modules: StoryModules, messages: z.array(Message),
    /** How many lines of the story come before and after the ones sent. */
    earlier: z.number().int().default(0), later: z.number().int().default(0),
    /** How many branches there are to go to, this one included. */
    branches: z.number().int().default(1),
    /** The newest thing done by hand, when nothing came after it: undone, or with `redo` done again, by an undo of `seq`. */
    undo: z.object({ seq: z.number().int(), what: z.enum(['change', 'edit', 'delete']), redo: z.boolean() }).nullable().default(null),
    /** A practice story: its replies come from a script, and no AI is ever asked. `done`: the steps its guide can tell from the story. */
    practice: z.object({ done: z.array(z.enum(['time', 'key', 'umbrella', 'undo', 'turn'])) }).nullable().default(null),
    attempt: Attempt.nullable(), lastEventId: z.number().int() });
export type StoryView = z.infer<typeof StoryView>;
/** The most lines one answer carries when it is asked for in pages (P10.1-4). */
export const MAX_LINES = 1000;
const Lines = z.coerce.number().int().min(1).max(MAX_LINES);
/** Which lines a view carries: the newest `lines`, or as many from one line on, or with one line in the middle. None said: all. */
export const ViewQuery = z.object({ lines: Lines.optional(), from: Id.optional(), around: Id.optional() }).refine(q => !(q.from && q.around) && (q.lines !== undefined || !(q.from || q.around)), 'Say how many lines, and from or around, not both.');
export const LinesQuery = z.object({ lines: Lines, before: Id.optional(), after: Id.optional() }).refine(q => !!q.before !== !!q.after, 'Say before or after which line.');
/** Lines next to one the page has. */
export const LinesPage = z.object({ head: Head, messages: z.array(Message), earlier: z.number().int(), later: z.number().int() });
export type LinesPage = z.infer<typeof LinesPage>;
export const SendTurn = z.object({ commandId: Id, expectedHead: Head, text: z.string().trim().min(1).max(8000) });

// Changes to a branch's history (P04). Each names the head it expects and carries a command id: a retry returns the
// first result; the same id with a different body is a conflict (409).
const change = { commandId: Id, expectedHead: Head };
const StoryAt = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/);
/** One entry of what the character lived through (`place` to `thread`) or has in mind now (`know`, `think`, `remember`). */
export const LIVED = ['place', 'self', 'thing', 'learned', 'agreed', 'contact', 'thread', 'know', 'think', 'remember'] as const;
export const Lived = z.object({ id: z.string(), at: z.string().nullable(), kind: z.enum(LIVED), text: z.string(), how: z.string().nullable(), who: z.array(Named), thing: Named.nullable(), place: Named.nullable(), private: z.boolean(), source: Source });
export type Lived = z.infer<typeof Lived>;
/** GET …/journal/entries: a stretch of them, oldest first, with how many that fit lie before and after. `gone`: the one asked about is not there any more. */
export const LivedQuery = z.object({
    part: z.enum(['lived', 'known']).default('lived'), lines: z.coerce.number().int().min(1).max(200).default(40), before: z.string().max(200).optional(), after: z.string().max(200).optional(), around: z.string().max(200).optional(),
    kind: z.enum(LIVED).optional(), who: z.string().max(100).optional(), place: z.string().max(100).optional(), thing: z.string().max(100).optional(), by: z.enum(['story', 'hand', 'time']).optional(), from: z.iso.date().optional(), to: z.iso.date().optional(), q: z.string().trim().max(200).optional(),
}).refine(q => [q.before, q.after, q.around].filter(x => x !== undefined).length <= 1);
export type LivedQuery = z.infer<typeof LivedQuery>;
export const LivedPage = z.object({ head: z.lazy(() => Head), entries: z.array(Lived), earlier: z.number().int(), later: z.number().int(), gone: z.boolean() });
export type LivedPage = z.infer<typeof LivedPage>;
/** A private note of one account's. `told`: the words the story remembers of it on this branch; null when the narrator has never been told. */
export const Note = z.object({
    id: Id, rev: z.number().int(), text: z.string(), tags: z.array(z.string()), who: z.array(Named), line: Id.nullable(), /** How the line it marks begins; null when it is not on this branch. */ quote: z.string().nullable(), at: z.string().nullable(), remind: z.string().nullable(), pinned: z.boolean(), done: z.boolean(),
    told: z.object({ text: z.string(), always: z.boolean() }).nullable(), createdAt: z.string(), updatedAt: z.string(),
});
export type Note = z.infer<typeof Note>;
/** PUT …/notes/{note}: the note as it is to be. `rev`: the one it was written over, 0 for a new one. */
export const SaveNote = z.object({
    rev: z.number().int().min(0), text: z.string().trim().max(8000).default(''), tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]), who: z.array(z.string().max(100)).max(12).default([]), line: Id.nullable().default(null),
    remind: StoryAt.nullable().default(null), pinned: z.boolean().default(false), done: z.boolean().default(false),
}).refine(n => n.text || n.line, 'A note has words, or a line it marks.');
export type SaveNote = z.infer<typeof SaveNote>;
const ComingUp = z.object({
    id: z.string(), kind: z.enum(['plan', 'meeting', 'goal', 'request', 'sponsor', 'post', 'bill', 'debt', 'loan', 'note']), title: z.string(), at: z.string(), state: z.enum(['set', 'waiting', 'late']), who: z.array(Named), place: z.string().nullable(),
    open: z.object({ panel: z.enum(['relations', 'phone', 'inventory']), id: z.string() }).nullable(), source: Source.nullable(),
    /** What stands in the way of it, as far as the character knows. */ notes: z.array(z.string()),
});
export type ComingUp = z.infer<typeof ComingUp>;
export const GoalKnown = z.object({ id: z.string(), title: z.string(), motive: z.string(), status: z.enum(['open', 'paused', 'done', 'dropped']), deadline: z.string().nullable(), place: z.string().nullable(), with: z.array(Named), history: z.array(z.object({ at: z.string(), text: z.string() })), source: Source.nullable() });
export type GoalKnown = z.infer<typeof GoalKnown>;
export const ThreadKnown = z.object({ id: z.string(), title: z.string(), detail: z.string(), status: z.enum(['open', 'done', 'dropped']), at: z.string(), source: Source.nullable() });
export type ThreadKnown = z.infer<typeof ThreadKnown>;
/** GET …/journal: what is coming, goals, threads, the account's own notes, and what the entries can be narrowed to. */
export const JournalView = z.object({
    head: z.lazy(() => Head), you: Named.nullable(), at: z.string().nullable(), coming: z.array(ComingUp), goals: z.array(GoalKnown), threads: z.array(ThreadKnown), notes: z.array(Note),
    canPause: z.boolean(), canSet: z.boolean(), /** Whether the story has a memory to tell a note to. */ canTell: z.boolean(), people: z.array(Named), places: z.array(Named), days: z.object({ first: z.string(), last: z.string() }).nullable(),
});
export type JournalView = z.infer<typeof JournalView>;
const XY = z.tuple([z.number(), z.number()]);
export const PlaceKnown = z.object({
    id: z.string(), name: z.string(), sort: z.string(), detail: z.string(), path: z.array(Named), here: z.enum(['at', 'around']).nullable(), move: z.object({ ok: z.boolean(), why: z.string().nullable() }).nullable(),
    at: XY.nullable(), outline: z.array(XY).nullable(), hours: z.object({ open: z.boolean(), text: z.string() }).nullable(), people: z.array(Named),
});
export type PlaceKnown = z.infer<typeof PlaceKnown>;
/** The trip under way: `left` minutes to go, there at `arrives` (null while they stand still). `because`: what stopped it at this minute. */
export const TripKnown = z.object({
    from: Named.nullable(), to: Named, by: z.string(), minutes: z.number(), gone: z.number(), left: z.number(), since: z.string(), arrives: z.string().nullable(), cents: z.number().int(), held: z.boolean(), back: z.boolean(), canTurn: z.boolean(), with: z.array(Named), because: z.string().nullable(),
});
export type TripKnown = z.infer<typeof TripKnown>;
/** GET …/map: the places the character has found, in both senses a list and a drawing. `canGo`: trips can be made here (travel 1.1.0). */
export const MapView = z.object({
    head: z.lazy(() => Head), you: Named.nullable(), at: z.string().nullable(), places: z.array(PlaceKnown), streets: z.array(z.object({ name: z.string(), path: z.array(XY) })),
    plans: z.array(z.object({ of: Named, levels: z.array(z.object({ id: z.string(), name: z.string() })), rooms: z.array(z.object({ id: z.string(), name: z.string(), level: z.string(), outline: z.array(XY) })) })),
    trip: TripKnown.nullable(), canGo: z.boolean(), company: z.array(Named),
});
export type MapView = z.infer<typeof MapView>;
/** One thing said in public. `as`: how sure it is (`seen`: they were there; `talk`: said in town by nobody in particular). `learned`: when it reached them, if later than `at`. */
export const VersionKnown = z.object({
    id: z.string(), headline: z.string(), text: z.string(), as: z.enum(['announced', 'reported', 'rumour', 'seen', 'talk']), change: z.enum(['update', 'correction', 'dispute', 'retraction']).nullable(), by: z.string().nullable(), /** Another story of the world. */ from: z.string().nullable(),
    at: z.string(), learned: z.string().nullable(), starts: z.string().nullable(), ends: z.string().nullable(), source: Source.nullable(),
});
export type VersionKnown = z.infer<typeof VersionKnown>;
/** One matter, newest word first; what was said before stays. `affects`: what it does to something they planned. */
export const MatterKnown = z.object({ id: z.string(), versions: z.array(VersionKnown).min(1), place: Named.nullable(), line: Named.nullable(), shut: z.boolean(), near: z.boolean(), affects: z.array(z.object({ id: z.string(), title: z.string(), at: z.string(), text: z.string() })) });
export type MatterKnown = z.infer<typeof MatterKnown>;
export const LineKnown = z.object({ ...Named.shape, by: z.string(), a: Named, b: Named, near: z.boolean(), shut: z.object({ from: z.string(), until: z.string().nullable(), why: z.string(), now: z.boolean() }).nullable() });
export type LineKnown = z.infer<typeof LineKnown>;
export const DateKnown = z.object({ id: z.string(), event: z.string(), title: z.string(), day: z.string(), from: z.string().nullable(), to: z.string().nullable(), about: z.string(), price: z.string().nullable(), place: Named.nullable(), near: z.boolean(), off: z.boolean() });
export type DateKnown = z.infer<typeof DateKnown>;
/** GET …/around: the world as the character can know it. `follows`: keys `matter:`, `line:`, `place:` or `event:` and an id. `fresh`: versions not seen on the last look. `alerts`: matters not looked at yet that touch their plans, each once. `pages`: a skip can be asked to see to their pages. */
export const AroundView = z.object({
    head: z.lazy(() => Head), you: Named.nullable(), at: z.string().nullable(), matters: z.array(MatterKnown), lines: z.array(LineKnown), shut: z.array(z.object({ place: Named, from: z.string(), until: z.string().nullable(), why: z.string(), near: z.boolean() })),
    dates: z.array(DateKnown), coming: z.array(z.lazy(() => ComingUp)), follows: z.array(z.string()), fresh: z.array(z.string()), alerts: z.array(z.object({ matter: z.string(), headline: z.string(), title: z.string() })), pages: z.boolean(),
});
export type AroundView = z.infer<typeof AroundView>;
/** PUT …/around: follow one thing or stop, and what was seen (added to what was). */
export const SetAround = z.strictObject({ follow: z.strictObject({ key: z.string().regex(/^(matter|line|place|event):\S{1,100}$/), on: z.boolean() }).optional(), seen: z.array(z.string().max(100)).max(2000).optional() });
export type SetAround = z.infer<typeof SetAround>;
export const RouteKnown = z.object({
    by: z.string(), name: z.string(), kind: z.enum(['walk', 'bike', 'bus', 'rideshare', 'ferry', 'vehicle']), miles: z.number(), minutes: z.number().int(), cents: z.number().int(), arrives: z.string(), ok: z.boolean(), why: z.string().nullable(),
    /** What it would mean, as far as is known now: asked about before leaving. */ notes: z.array(z.string()),
});
export type RouteKnown = z.infer<typeof RouteKnown>;
/** GET …/map/routes?to=…&with=…: the ways there, the fastest that can be taken first. `unmapped`: the world's map does not say how far it is. */
export const RoutesView = z.object({ head: z.lazy(() => Head), to: Named, at: z.string().nullable(), move: PlaceKnown.shape.move, routes: z.array(RouteKnown), staying: z.array(Named), unmapped: z.boolean() });
export type RoutesView = z.infer<typeof RoutesView>;
const Others = z.array(z.string().max(100)).max(19);
export const RoutesQuery = z.object({ to: z.string().min(1).max(100), with: z.preprocess(v => (typeof v === 'string' ? v.split(',').filter(Boolean) : v ?? []), Others) });
/** Minutes to go on for; null: all the way, or until something needs an answer. */
const For = z.number().int().min(1).max(2880).nullable().default(null);
export const WorldCommand = z.discriminatedUnion('op', [
    z.object({ ...change, op: z.literal('transfer'), item: z.string(), to: z.string().nullable() }),
    /** What the player's character does with a thing they can reach (U04): checked as `GET …/things/{id}` shows it. */
    z.object({ ...change, op: z.literal('act'), thing: z.string().max(100), act: ThingAct, to: z.string().max(100).nullable().default(null) }),
    z.object({ ...change, op: z.literal('advance'), minutes: z.number().int().min(1).max(525_600) }),
    /** What they do with their phone (U07). `to`: a key from GET …/phone. */
    z.object({ ...change, op: z.literal('text'), to: z.string().max(100), text: z.string().trim().min(1).max(600) }),
    ...(['call', 'answer', 'decline', 'hangup', 'seen'] as const).map(op => z.object({ ...change, op: z.literal(op), to: z.string().max(100) })),
    /** What they answer, for themselves only: to an agreement, or to being asked to come; stepping out of an agreement; taking back a go-ahead they gave. */
    z.object({ ...change, op: z.literal('respond'), deal: z.string().max(100), say: z.enum(['yes', 'no', 'maybe']) }),
    z.object({ ...change, op: z.literal('withdraw'), deal: z.string().max(100) }),
    z.object({ ...change, op: z.literal('reply'), ask: z.string().max(100), say: z.enum(['yes', 'no', 'later']), at: z.string().max(40).nullable().default(null) }),
    z.object({ ...change, op: z.literal('revoke'), goAhead: z.string().max(100) }),
    /** On a page they run (GET …/pages). `at` null: now; else a time of the story. */
    z.object({ ...change, op: z.literal('post'), project: z.string().max(100), page: z.string().max(100), access: Access, priceCents: Cents.min(0).max(10_000_000).nullable().default(null), title: z.string().trim().max(120).nullable().default(null), at: z.string().max(40).nullable().default(null) }),
    z.object({ ...change, op: z.literal('unpost'), project: z.string().max(100) }),
    z.object({ ...change, op: z.literal('cashOut'), page: z.string().max(100) }),
    z.object({ ...change, op: z.literal('pageSeen'), page: z.string().max(100), what: z.enum(['comments', 'inbox']) }),
    z.object({ ...change, op: z.literal('answerFan'), page: z.string().max(100), item: z.string().max(100), text: z.string().trim().min(1).max(300) }),
    /** `cents`: all of it, for a counter. */
    z.object({ ...change, op: z.literal('request'), page: z.string().max(100), request: z.string().max(100), say: z.enum(['accept', 'decline', 'counter']), cents: Cents.min(1).max(10_000_000).nullable().default(null) }),
    /** The character's own goal (`goal` null: a new one), a thread the story named, and what the narrator is told of a private note. */
    z.object({ ...change, op: z.literal('goal'), goal: z.string().max(100).nullable().default(null), title: z.string().trim().min(1).max(160).nullable().default(null), motive: z.string().trim().max(200).nullable().default(null), deadline: z.union([StoryAt, z.literal('')]).nullable().default(null), state: z.enum(['open', 'paused', 'done', 'dropped']).nullable().default(null), why: z.string().trim().max(200).default('') }),
    z.object({ ...change, op: z.literal('thread'), thread: z.string().max(100), state: z.enum(['open', 'done', 'dropped']) }),
    z.object({ ...change, op: z.literal('tell'), note: Id, /** Null: the narrator forgets it. */ how: z.enum(['when', 'always']).nullable() }),
    /** Where they go (GET …/map): to a place next to where they are; on a trip, on the terms that were shown (`minutes`, `cents`); on, or back, from where a trip stands. */
    z.object({ ...change, op: z.literal('move'), to: z.string().max(100) }),
    z.object({ ...change, op: z.literal('setOut'), to: z.string().max(100), by: z.string().max(100), with: Others.default([]), minutes: z.number().int().min(1), cents: z.number().int().min(0), for: For }),
    z.object({ ...change, op: z.literal('travelOn'), for: For }),
    ...(['turnBack', 'standStill'] as const).map(op => z.object({ ...change, op: z.literal(op) })),
    z.object({ ...change, op: z.literal('sponsor'), page: z.string().max(100), deal: z.string().max(100), say: z.enum(['accept', 'decline', 'counter']), cents: Cents.min(1).max(10_000_000).nullable().default(null) }),
]);
export type WorldCommand = z.infer<typeof WorldCommand>;
export const EditLine = z.object({ ...change, text: z.string().trim().min(1).max(20_000) });
export const RestoreRevision = z.object({ ...change, revision: Id });
export const DeleteLine = z.object({ ...change });
export const UndoEvent = z.object({ ...change, seq: z.number().int().min(1) });
/** A fork is a command like any other change (ce9ebc9 audit A02): a retry returns the branch the first request made. */
export const ForkBranch = z.object({ ...change, atSeq: z.number().int().min(0), makeCurrent: z.boolean().default(true) });
/** GET /api/v2/stories/:id/lines/:occ/revisions: a line's texts on the branch being played, oldest first. */
export const LineRevisions = z.object({ revisions: z.array(z.object({ id: Id, text: z.string(), source: z.string(), createdAt: z.string() })) });
export type LineRevision = z.infer<typeof LineRevisions>['revisions'][number];
/** Another reply to the turn a reply answers. The answer is a turn's receipt; the story moves to a branch of its own for it. */
export const AnotherReply = z.object({ ...change });
export const SwitchBranch = z.object({ expectedHead: Head });
export const UpdateBranch = z.object({ name: z.string().trim().min(1).max(80).nullable().optional(), archived: z.boolean().optional() });
export const BranchInfo = z.object({
    id: Id, /** In the order they were made: what one without a name is called by. */ number: z.number().int(), name: z.string().nullable(), archived: z.boolean(), /** Made for another reply. */ alternate: z.boolean(), current: z.boolean(), parentId: Id.nullable(),
    /** Its own lines since it began; the words it begins after, and its last ones, cut short. */
    lines: z.number().int(), from: z.string().nullable(), last: z.string().nullable(), createdAt: z.string(), lastAt: z.string(),
});
export type BranchInfo = z.infer<typeof BranchInfo>;
export const BranchList = z.object({ branches: z.array(BranchInfo) });
const Side = z.object({ lines: z.number().int(), next: z.array(z.object({ role: MessageRole, text: z.string() })) });
/** What the branch being played (`here`) and another have after they part. `null`: the character cannot tell there. */
export const BranchDiff = z.object({ here: Side, there: Side, facts: z.array(z.object({ what: z.string(), kind: z.enum(['time', 'place', 'person', 'thing']), here: z.string().nullable(), there: z.string().nullable() })) });
export type BranchDiff = z.infer<typeof BranchDiff>;
export const ForkReceipt = z.object({ branchId: Id, head: Head, duplicate: z.boolean() });
export type ForkReceipt = z.infer<typeof ForkReceipt>;
export const ChangeReceipt = z.object({ head: Head, duplicate: z.boolean() });

// Module operations (P05). A batch is checked as a whole by the engine, which reports every failing index with a
// stable code (docs/modules/OPERATIONS.md); the wire schema only requires a list.
export const RunCommand = z.object({ ...change, ops: z.array(z.unknown()).max(50) });
export const PreviewCommand = z.object({ expectedHead: Head, ops: z.array(z.unknown()).max(50) });
export const ApplyPreview = z.object({ commandId: Id, token: Id });
export const Problem = z.object({ code: z.string(), index: z.number().int(), field: z.string().optional(), message: z.string(), candidates: z.array(z.object({ id: z.string(), name: z.string() })).optional() });
/** One thing the character could tell the difference of. `what` is empty for a whole record that comes (`was` is null) or goes (`then` is null). `time`: both are story times. */
export const ChangeRow = z.object({ kind: z.enum(['time', 'place', 'person', 'thing', 'plan', 'mind', 'money']), name: z.string(), what: z.string(), was: z.string().nullable(), then: z.string().nullable(), time: z.boolean() });
export type ChangeRow = z.infer<typeof ChangeRow>;
/** A change in words (P10.3-1). `more`: it also changes something they could not tell; what is not said. */
export const ChangeWords = z.object({ rows: z.array(ChangeRow), more: z.boolean() });
export type ChangeWords = z.infer<typeof ChangeWords>;
/** What the owner says is so, about a thing or about one fact on someone's page (its id and name there; no words: take it out). */
export const Correction = z.strictObject({ expectedHead: Head, of: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('thing'), id: z.string().min(1).max(120), set: z.strictObject({
        where: Step.pick({ how: true, id: true }).optional(), owner: z.string().max(120).nullable().optional(), name: z.string().trim().min(1).max(120).optional(), detail: z.string().trim().max(2000).optional(), condition: z.string().trim().max(200).optional(),
        count: z.number().min(0).max(1_000_000).optional(), gone: z.literal(true).optional(),
    }) }),
    z.strictObject({ kind: z.literal('person'), id: z.string().min(1).max(120), fact: z.string().min(1).max(400), name: z.string().max(400), text: z.string().trim().max(1500) }),
]) });
export type Correction = z.infer<typeof Correction>;
export const CorrectionPreview = z.object({ token: Id, head: Head, words: ChangeWords, expiresAt: z.iso.datetime() });
export type CorrectionPreview = z.infer<typeof CorrectionPreview>;
/** Where a thing can be said to be, and whose. `can`: the rest of it can be put right; `remove`: it can be taken out of the story. */
export const CorrectionChoices = z.object({ head: Head, where: z.array(Step), owners: z.array(Named), can: z.boolean(), remove: z.boolean() });
export type CorrectionChoices = z.infer<typeof CorrectionChoices>;
// ---- Accounts and the server, for administrators (P10.4-1) --------------------------------------------------------
export const NewPassword = z.string().min(10).max(200);
export const AddAccount = z.strictObject({ name: AccountName, password: NewPassword });
export const ChangeAccount = z.strictObject({ admin: z.boolean().optional(), closed: z.boolean().optional(), password: NewPassword.optional() }).refine(x => Object.keys(x).length > 0);
export const ChangePassword = z.strictObject({ current: z.string().min(1).max(200), password: NewPassword });
/** `stories`: how many they own; which ones is theirs to know. */
export const AccountView = z.object({ id: Id, name: z.string(), admin: z.boolean(), closed: z.boolean(), createdAt: z.string(), lastSignIn: z.string().nullable(), stories: z.number().int(), you: z.boolean() });
export type AccountView = z.infer<typeof AccountView>;
export const AccountList = z.object({ accounts: z.array(AccountView) });
export type AccountList = z.infer<typeof AccountList>;
/** `work`: background work by kind and state, with when the newest of them last changed. `free`: bytes left on the disk, null when it cannot be told. */
export const AdminActivity = z.object({
    action: z.enum(['create', 'account', 'connection', 'remove', 'assign', 'limits', 'pause', 'backup']),
    at: z.iso.datetime(), you: z.boolean(),
});
export type AdminActivity = z.infer<typeof AdminActivity>;
export const ServerState = z.object({ activity: z.array(AdminActivity).max(30).optional(), build: z.string(), storage: z.object({ ok: z.boolean(), detail: z.string() }), bytes: z.number().nullable(), free: z.number().nullable(), work: z.array(z.object({ kind: z.string(), state: z.string(), count: z.number().int(), at: z.string() })) });
export type ServerState = z.infer<typeof ServerState>;

/** How narration, speech or actions look; what is missing follows the theme. `size`: percent of the text size. */
export const VoiceStyle = z.strictObject({ font: z.enum(['book', 'plain', 'clear', 'typed', 'device']).optional(), size: z.number().int().min(50).max(200).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), italic: z.boolean().optional(), bold: z.boolean().optional() });
export type VoiceStyle = z.infer<typeof VoiceStyle>;
const Word = z.string().min(1).max(40);
/** What an account chose in the app (P10.4-1). null: back to the standard. The page checks each again when it reads them. */
export const PreferencesPatch = z.strictObject({
    theme: Word.nullable().optional(), leading: z.number().min(1).max(3).nullable().optional(), strip: z.array(Word).max(10).nullable().optional(), pins: z.array(Word).max(6).nullable().optional(),
    news: z.record(Word, z.boolean()).refine(x => Object.keys(x).length <= 20).nullable().optional(), keys: z.record(Word, z.string().max(40).nullable()).refine(x => Object.keys(x).length <= 40).nullable().optional(),
    voices: z.strictObject({ narration: VoiceStyle, speech: VoiceStyle, action: VoiceStyle }).nullable().optional(), marks: z.boolean().nullable().optional(),
    /** Home: its parts in order, those left out, and whether the app opens the story played last. */
    home: z.strictObject({ order: z.array(Word).max(12), hidden: z.array(Word).max(12), last: z.boolean() }).nullable().optional(),
    /** After how many days the trash deletes a story; none: never by itself. */
    trashDays: z.number().int().min(1).max(3650).nullable().optional(),
});
export type PreferencesPatch = z.infer<typeof PreferencesPatch>;
/** `rev` 0: nothing was ever chosen. */
export const PreferencesView = z.object({ rev: z.number().int(), chosen: z.record(z.string(), z.unknown()) });
export type PreferencesView = z.infer<typeof PreferencesView>;
/** What a decision would change now. */
export const ReviewPreview = z.object({ head: Head, words: ChangeWords });
export type ReviewPreview = z.infer<typeof ReviewPreview>;
export const PreviewReceipt = z.object({ words: ChangeWords, token: Id, head: Head, events: z.array(z.object({ type: z.string(), data: z.unknown() })), affected: z.array(z.string()), expiresAt: z.iso.datetime() });
export type PreviewReceipt = z.infer<typeof PreviewReceipt>;
export const ChangeModules = z.object({ ...change, action: z.enum(['install', 'update', 'disable', 'rollback']), modules: z.array(z.object({ id: z.string().min(1).max(40), version: z.string().max(20).optional() })).max(20).default([]) });
export type ChangeModules = z.infer<typeof ChangeModules>;
export const ChangePacks = z.strictObject({ ...change, lore:LoreLimits.optional(), packs: z.array(PackChoice).max(34) });
export const PackAction = z.strictObject({ ...change, action: z.string().max(80) });
export const ModuleCatalog = z.object({
    packs: z.array(z.object({
        id:z.string(), title:z.string(), kind:z.string(), version:z.string(), describe:z.string(), adult:z.boolean(),
        options:z.array(z.object({ id:z.string(), label:z.string(), kind:z.string(), describe:z.string().optional(), group:z.string().optional(),
            choices:z.array(z.object({id:z.string(), label:z.string()})).optional() })),
        defaults:PackValues, source:z.string(),
        actions:z.array(z.object({ id:z.string(), label:z.string(), group:z.string(), draft:z.string(), if:PackValues.optional() })),
    })).default([]),
    base: z.array(ModuleRef),
    modules: z.array(z.object({ id: z.string(), version: z.string(), summary: z.string(), requires: z.record(z.string(), z.string()), conflicts: z.record(z.string(), z.string()), operations: z.array(z.string()) })),
});
export type ModuleCatalog = z.infer<typeof ModuleCatalog>;
export type ChangeReceipt = z.infer<typeof ChangeReceipt>;
export type SendTurn = z.infer<typeof SendTurn>;
/** What became of a turn: running, committed, or discarded with its reason (ce9ebc9 audit A04). */
export const TurnStatusName = z.enum(['running', 'committed', 'discarded']);
export const TurnReceipt = z.object({ attemptId: Id, duplicate: z.boolean(), status: TurnStatusName, reason: z.string().nullable() });
export type TurnReceipt = z.infer<typeof TurnReceipt>;
/** GET /api/v2/stories/:id/turns/:commandId: one of the caller's turn commands, so a fresh page can recover its text. */
export const TurnStatus = z.object({ attemptId: Id, status: TurnStatusName, reason: z.string().nullable(), playerText: z.string(),
    /** What was written before it stopped (empty when there is nothing to keep) and what to tell the player (P08.3). */
    text: z.string().optional(), message: z.string().nullable().optional() });
export type TurnStatus = z.infer<typeof TurnStatus>;

/**
 * Why a turn was not saved. clarify: a question to the player before anything is written; limit: the owner's spending
 * limit or pause; too-long: the scene does not fit the model; incomplete: the reply broke off; withheld: it told what
 * it may not.
 */
export type DiscardReason = 'interrupted' | 'failed' | 'stale' | 'incomplete' | 'limit' | 'too-long' | 'clarify' | 'withheld';
export type StoryEvent =
    | { type: 'started'; data: { attemptId: string; commandId: string; playerText: string; head: string } }
    | { type: 'token'; data: { attemptId: string; text: string } }
    | { type: 'committed'; data: { attemptId: string; head: string; messages: Message[] } }
    | { type: 'discarded'; data: { attemptId: string; commandId: string; playerText: string; reason: DiscardReason; message?: string; /** Another reply that did not come: the story is back here. */ head?: string } }
    | { type: 'changed'; data: { branchId: string; head: string; /** The head is the same, something else on the page is not (what waits for the owner). */ refresh?: true } };

// ---- AI connections (P08.1). Administrators only; a key is written, never read back. ----------------------------

/** An extra field sent to the provider with every request: plain settings only. */
// Options can nest inside lists and provider-specific objects. Credentials belong in the key field.
export function privateOption(value: unknown): boolean {
    if (!value || typeof value !== 'object') return false;
    return Object.entries(value).some(([name, child]) =>
        (/key|token|secret|password|authorization|cookie|credential/i.test(name) && !/^(max_(completion_)?tokens|max_new_tokens|max_output_tokens)$/.test(name)) ||
        privateOption(child));
}
const Setting: z.ZodType<unknown> = z.lazy(() => z.union([z.string().max(2000), z.number(), z.boolean(), z.null(), z.array(Setting).max(50), z.record(z.string().max(80), Setting)]));
export const ModelConnection = z.strictObject({
    runtime: Runtime.optional(),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
    name: z.string().trim().min(1).max(80),
    adapter: z.enum(['openai', 'anthropic', 'ollama']),
    kind: z.enum(['api', 'local']),
    baseUrl: z.string().min(1).max(500),
    model: z.string().trim().min(1).max(200),
    contextTokens: z.number().int().min(1000).max(10_000_000),
    maxOutput: z.number().int().min(100).max(1_000_000),
    trackerOutput: z.number().int().min(100).max(1_000_000).optional(),
    trackerRetryOutput: z.number().int().min(100).max(1_000_000).optional(),
    /** Millionths of a dollar per million tokens; null when not known. */
    prices: z.strictObject({ input: z.number().int().min(0).max(1e12), output: z.number().int().min(0).max(1e12) }).nullable(),
    extra: z.record(z.string().max(80), Setting).default({}),
    enabled: z.boolean().default(true),
});
export type ModelConnection = z.infer<typeof ModelConnection>;
export const SaveConnection = z.strictObject({ connection: ModelConnection, key: z.string().max(4000).optional() });
export const ModelPurpose = z.string().regex(/^(\*|[a-z][a-z-]{0,39})$/);
export const ModelRouting = z.strictObject({
    mode: z.enum(['legacy','external','hybrid','local']),
    local: z.array(ModelConnection.shape.id).max(256),
});
export type ModelRouting = z.infer<typeof ModelRouting>;

/** A private inference destination must have no DNS dependency. Use the resulting URL for transport too. */
export function privateModelUrl(address: string): string | null {
    let u: URL;
    try { u = new URL(address); } catch { return null; }
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) return null;
    if (u.hostname === 'localhost') u.hostname = '127.0.0.1';
    const host = u.hostname;
    if (host === '[::1]' || /^\[f[cd][0-9a-f]{2}:/.test(host)) return u.href;
    // Only numeric hosts, after WHATWG normalization. Reject public, link-local, multicast and mapped addresses.
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
    const [a,b] = host.split('.').map(Number);
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b! >= 16 && b! <= 31) ? u.href : null;
}
export const AssignModels = z.strictObject({
    routing: ModelRouting.optional(),
    routingRevision: z.number().int().nonnegative().optional(),
    assignments: z.array(z.strictObject({ purpose: ModelPurpose, connectionId: z.string().max(40), model: z.string().trim().min(1).max(200).nullable().default(null) })).max(60),
});
export const SpendingLimit = z.strictObject({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
    /** 'all' stories together, or one story's id. */
    scope: z.union([z.literal('all'), Id]),
    lane: z.enum(['all', 'background']),
    calls: z.number().int().min(0).max(1_000_000).nullable(),
    costMicros: z.number().int().min(0).max(1e12).nullable(),
});
export const SetLimits = z.strictObject({ limits: z.array(SpendingLimit).max(100) });
export const PauseModels = z.strictObject({ paused: z.enum(['off', 'background', 'all']) });
const Spent = z.object({ calls: z.number(), costMicros: z.number(), unknownCost: z.number(), reservedMicros: z.number() });
/** What an administrator sees of it all: whether there is a key, never the key. */
export const ModelSettingsView = z.object({
    runtimeStatus: z.array(RuntimeStatus).optional(),
    routing: ModelRouting.default({mode:'legacy',local:[]}),
    routingRevision: z.number().int().nonnegative().default(0),
    connections: z.array(ModelConnection.extend({ hasKey: z.boolean() }).strip()), assignments: AssignModels.shape.assignments, limits: SetLimits.shape.limits, paused: PauseModels.shape.paused, today: z.object({ all: Spent, background: Spent }),
});
export type ModelSettingsView = z.infer<typeof ModelSettingsView>;

// ---- A story's AI (P08.3) ---------------------------------------------------------------------------------------

export const KeepDraft = z.strictObject({ ...change });
export const Decide = z.strictObject({ ...change });
export const PreviewReview = z.strictObject({ expectedHead: Head });
/** Something that waits for the owner: a change held back, a contradiction, a reply not read, a suggestion. */
export const ReviewItem = z.object({
    level: z.enum(['important','diagnostic','routine']).optional(), reason: z.string().optional(),
    id: Id, source: z.string(), kind: z.enum(['held', 'conflict', 'untracked', 'suggestion']), why: z.string(), quote: z.string(),
    ops: z.array(z.unknown()), cites: z.array(z.string()), line: Id.nullable(), createdAt: z.iso.datetime(),
});
export type ReviewItem = z.infer<typeof ReviewItem>;
export const AiSettingsBody = z.strictObject({
    track: z.boolean(), review: z.boolean(), edit: z.boolean(), background: z.boolean(),
    /** The reply's length, in words: from, to. */
    words: z.tuple([z.number().int().min(20).max(5000), z.number().int().min(20).max(5000)]).refine(([a, b]) => a <= b),
    maxAdvanceMinutes: z.number().int().min(1).max(525_600),
    /** How the owner wants it told, in their words; it does not outrank what is true in the story. */
    style: z.string().trim().max(2000).default(''),
});
/** What a preset says; what it leaves out stays as it is without it. */
export const PresetValues = z.strictObject({ track: z.boolean(), review: z.boolean(), edit: z.boolean(), background: z.boolean(), words: AiSettingsBody.shape.words, maxAdvanceMinutes: AiSettingsBody.shape.maxAdvanceMinutes, style: z.string().trim().max(2000) }).partial();
export type PresetValues = z.infer<typeof PresetValues>;
/**
 * `unread`: replies whose changes are still to be read. `inherited`: what holds where the story says nothing itself;
 * `from`: where each value comes from. `preset`: the one in use, with its newest version if this account has it still.
 * `models`: what does each kind of work now (the owner only).
 */
export const AiView = z.object({
    settings: AiSettingsBody, unread: z.number().int(), head: Head, inherited: AiSettingsBody, from: z.record(z.string(), z.enum(['standard', 'preset', 'story'])),
    preset: z.object({ id: z.string(), version: z.number().int(), title: z.string(), newest: z.number().int().nullable() }).nullable(),
    models: z.array(z.object({ does: z.enum(['write', 'read', 'check', 'edit', 'background']), model: z.string().nullable(), local: z.boolean() })).nullable(),
});
export const UsePreset = z.strictObject({ preset: z.strictObject({ id: Id, version: z.number().int().min(1) }).nullable() });

// ---- cards, personas and presets (P10.2-6, gap U11) -------------------------------------------------------------
const Few = (n: number, len: number) => z.array(z.string().trim().min(1).max(len)).max(n).default([]);
/** `title`: what it is called in the library. `note`: its owner's own; it never goes into a story. */
const Kept = { title: z.string().trim().min(1).max(120), note: z.string().trim().max(4000).default('') };
/** Someone as they are when a story takes them in. An empty part says nothing. */
export const PersonaBody = z.strictObject({
    ...Kept, name: z.string().trim().min(1).max(80), age: z.number().int().min(18).max(120).nullable().default(null), gender: z.enum(['woman', 'man', 'nonbinary']).nullable().default(null), pronouns: z.string().trim().max(30).default(''),
    looks: z.string().trim().max(2000).default(''), about: z.string().trim().max(4000).default(''),
});
export type PersonaBody = z.infer<typeof PersonaBody>;
export const CardBody = PersonaBody.extend({
    manner: z.string().trim().max(1000).default(''), phrases: Few(10, 80), never: Few(16, 80), examples: Few(4, 200),
    traits: z.string().trim().max(360).default(''), values: z.string().trim().max(360).default(''), belief: z.string().trim().max(360).default(''),
});
export type CardBody = z.infer<typeof CardBody>;
export const PresetBody = z.strictObject({ ...Kept, values: PresetValues });
export type PresetBody = z.infer<typeof PresetBody>;
export type LibraryKind = 'card' | 'persona' | 'preset';
/** PUT …/library/{id}: the next version. `base`: the version it was written over, 0 for a new one. */
export const SaveItem = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('card'), base: z.number().int().min(0), body: CardBody }),
    z.strictObject({ kind: z.literal('persona'), base: z.number().int().min(0), body: PersonaBody }),
    z.strictObject({ kind: z.literal('preset'), base: z.number().int().min(0), body: PresetBody }),
]);
export type SaveItem = z.infer<typeof SaveItem>;
export type LibraryBody = SaveItem['body'];
/** `standard`: the preset new stories start with. */
export type LibraryItem = { id: string; kind: LibraryKind; version: number; archived: boolean; standard: boolean; body: LibraryBody; createdAt: string; updatedAt: string };
export type LibraryList = { items: LibraryItem[] };
export type LibraryVersions = { versions: Array<{ version: number; body: LibraryBody; createdAt: string }> };
export const ChangeItem = z.strictObject({ archived: z.boolean().optional(), standard: z.boolean().optional() });
export type ChangeItem = z.infer<typeof ChangeItem>;

/** `text`: what the story has now, where it may be said: the player's own character, or words the card itself wrote. */
export type CardPartView = { part: string; to: string; now: string | null; how: 'new' | 'same' | 'card' | 'story'; can: boolean };
export type CastView = {
    head: string; you: { id: string; name: string } | null; /** The player's own character as the story has them, for a persona of them. */ own: PersonaBody | null; place: string | null;
    /** People the player's character knows of. */ people: Array<{ id: string; name: string }>;
    used: Array<{ who: { id: string; name: string }; card: string; version: number; title: string; kind: 'card' | 'persona'; /** Null: it is not in this account's library any more. */ newest: number | null; at: string | null; /** Parts the story has changed since. */ since: string[] }>;
    /** Modules the story lacks for some of it. */ missing: string[];
};
const CardAt = { card: Id, version: z.number().int().min(1), /** Null: someone new. */ who: z.string().max(100).nullable() };
export const PreviewCard = z.strictObject({ ...CardAt, expectedHead: Head });
export type CardPreview = { head: string; name: string; parts: CardPartView[] };
export const UseCard = z.strictObject({ commandId: Id, expectedHead: Head, ...CardAt, parts: z.array(z.string().max(20)).min(1).max(20), /** Someone new is where the player's character is. */ here: z.boolean().default(false) });
export type UseCard = z.infer<typeof UseCard>;

/**
 * What a turn was given to write from, or what the next one would be. `lines`: only what the player's character may
 * know; the rest is counted. `sent` false: built again now, for no account of that turn is kept.
 */
export type GivenView = {
    delivery?: 'composed' | 'rejected' | 'unknown' | 'attempted' | 'acknowledged';
    head: string; line: string | null; at: string | null; sent: boolean;
    model: string | null; room: { holds: number; used: number; reply: number } | null; fits: boolean;
    rules: string[]; groups: Array<{ title: string; lines: Array<{ text: string; given: boolean; tokens: number; why: string }> }>;
    /** Things the player's character does not know: how many lines, given or kept back. */ unseen: number;
    left: number; talk: { given: number; of: number; tokens: number };
    steps: Array<{ does: string; ok: boolean; why: string | null; model: string | null; ms: number | null; input: number | null; output: number | null; costMicros: number | null }>;
    corrected: number;
};
export type AiView = z.infer<typeof AiView>;
export type WorkView = { key: string; what: string; state: 'waiting' | 'running' | 'done' | 'failed' | 'unknown' | 'cancelled'; why: string | null; tries: number; due: string | null; updatedAt: string; account: boolean };
/** A turn's account of itself: what the model was given and what was left out or kept back, each step, each edit. */
export type TurnTrace = { key: string; createdAt: string; trace: unknown };

// ---- Shared worlds (P09.3) ---------------------------------------------------------------------------------------

export const WorldName = z.string().trim().min(1).max(120);
export const NewWorld = z.strictObject({ name: WorldName });
export const PauseWorld = z.strictObject({ paused: z.boolean() });
const Revision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
/** `writer`: the name other stories see for this one (none: they are told only that it was another story). */
export const JoinWorld = z.strictObject({
    worldId: Id, mode: z.enum(['shared', 'readonly', 'alternate']), writer: WorldName.nullable().default(null),
    /** What it publishes: from now on, or everything public since it began. */
    from: z.enum(['now', 'start']).default('now'), atRev: Revision.optional(),
});
export const LeaveWorld = z.strictObject({ takeBack: z.boolean().default(false) });
export const MergeWorld = z.strictObject({ expectedHead: Head, revision: Revision, settle: z.record(z.string().max(400), z.enum(['mine', 'theirs'])).default({}) });
/** Skip ahead (P09.4): by so many minutes, or to a time in the story. A year at most. */
export const SkipAhead = z.strictObject({ commandId: Id, expectedHead: Head, minutes: z.number().int().min(1).max(525_600).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(), /** See to the character's pages on the way: the least they need while nobody runs them. */ pages: z.boolean().default(false) })
    .refine(x => (x.minutes === undefined) !== (x.to === undefined), 'Say either how many minutes, or until when.');
/** `did`: what was seen to on the character's pages on the way. */
export const SkipView = z.object({
    did: z.object({ accepted: z.number().int(), sent: z.number().int(), paid: z.number().int() }), id: z.string(), state: z.enum(['waiting', 'running', 'done', 'stopped']), from: z.string(), to: z.string(), now: z.string(), why: z.string().nullable(),
    /** The head it started from: a fork made there goes back to before it. */ before: z.string(),
});
export type SkipView = z.infer<typeof SkipView>;
export const SkipState = z.object({ skip: SkipView.nullable() });
export type SkipState = z.infer<typeof SkipState>;
const WorldLine = z.object({ at: z.string(), text: z.string(), /** The name the other story goes by; null: it gave none. */ from: z.string().nullable() });
/** GET …/world: how a story stands to the world it shares; `own` is the owner's alone, for it holds what is still to come. */
export const StoryWorldView = z.object({ world: z.object({
    world: z.object({ id: Id, name: z.string(), revision: Revision, paused: z.boolean() }), mode: z.enum(['shared', 'readonly', 'alternate']), atRev: Revision.nullable(), writer: z.string().nullable(),
    own: z.object({ taken: z.array(WorldLine), waiting: z.array(WorldLine.extend({ why: z.string() })), ahead: z.array(WorldLine), published: z.array(WorldLine), conflicts: z.array(WorldLine) }).optional(),
}).nullable() });
export type StoryWorldView = z.infer<typeof StoryWorldView>;
/** GET …/world/merge: what bringing a timeline of its own back would do; nothing is written. */
export const MergeView = z.object({ head: Head, revision: Revision, publishes: z.array(WorldLine), arrives: z.array(WorldLine), withdraws: z.array(WorldLine), conflicts: z.array(z.object({ about: z.string(), mine: z.array(z.string()), theirs: z.array(z.string()), ways: z.array(z.enum(['mine', 'theirs'])) })) });
export type MergeView = z.infer<typeof MergeView>;
export type WorldSummary = { id: string; name: string; revision: number; paused: boolean; createdAt: string };
export * from './story-file.ts';

// P11.1: a party is addressed by its story id. A seat grants no other story capability.
const Counter = z.int().nonnegative();
const PartyName = z.string().trim().min(1).max(60);
const PartyText = z.string().trim().max(4000);
export const OpenParty = z.strictObject({ commandId: Id, expectedHead: Head, name: PartyName });
export type OpenParty = z.infer<typeof OpenParty>;
export const PartyRules = z.strictObject({
    mode: z.enum(['simultaneous', 'ordered']), missing: z.enum(['wait', 'abstain', 'standing']),
    deadline: z.iso.datetime().nullable(), joining: z.boolean(),
});
export type PartyRules = z.infer<typeof PartyRules>;
export const PartyDecision = z.strictObject({
    seatId: Id, initiative: z.int().min(-10000).max(10000), allow: z.boolean(),
    claim: z.string().trim().max(120), after: Id.nullable(), item: z.string().min(1).max(128).nullable(),
});
export type PartyDecision = z.infer<typeof PartyDecision>;
export const PartyFinding = z.strictObject({
    seatId: Id, outcome: z.enum(['accepted', 'pass', 'absent', 'denied', 'blocked', 'contested', 'invalid']),
});
export type PartyFinding = z.infer<typeof PartyFinding>;
const Audience = Id.nullable(); // null is the shared account of the round, never a fallback recipient
export const PartyVersion = z.strictObject({
    id: Id, target: Audience, text: z.string().max(32000), finish: z.enum(['stop', 'length', 'filter', 'incomplete', 'cancelled', 'error']),
    source: z.enum(['record', 'gm', 'model']), callId: z.string().optional(), selected: z.boolean(),
});
export type PartyVersion = z.infer<typeof PartyVersion>;
export const PartyDelivery = z.strictObject({
    id: Id, roundId: Id, cursor: Counter, at: z.iso.datetime(), shared: z.string(), personal: z.string().nullable(),
    approval: Id, publicVersion: Id, privateVersion: Audience, seatId: Audience, epoch: Counter,
});
export type PartyDelivery = z.infer<typeof PartyDelivery>;
export const PartyFeed = z.strictObject({ deliveries: z.array(PartyDelivery), more: z.boolean() });
export type PartyFeed = z.infer<typeof PartyFeed>;
export const PartyJoin = z.strictObject({ commandId: Id, label: PartyName });
export const PartyLeave = z.strictObject({ commandId: Id, seatId: Id });
export const PartyStanding = z.strictObject({ commandId: Id, seatId: Id, epoch: Counter, revision: Counter, text: PartyText });
const Control = z.strictObject({ commandId: Id, revision: Counter });
export const PartyControl = z.discriminatedUnion('action', [
    Control.extend({ action: z.literal('seat'), account: AccountName, label: PartyName }),
    Control.extend({ action: z.literal('revoke'), seatId: Id }),
    Control.extend({ action: z.literal('pause'), paused: z.boolean() }),
    Control.extend({ action: z.literal('lock'), expectedHead: Head }),
    Control.extend({ action: z.literal('brief'), text: PartyText }),
    Control.extend({ action: z.literal('rules'), rules: PartyRules }),
    Control.extend({ action: z.literal('bind'), seatId: Id, actor: z.string().min(1).max(128).nullable() }),
    Control.extend({ action: z.literal('resolve'), decisions: z.array(PartyDecision).max(5) }),
    Control.extend({ action: z.literal('write'), target: Audience, text: z.string().trim().min(1).max(32000) }),
    Control.extend({ action: z.literal('generate'), target: Audience }),
    Control.extend({ action: z.literal('interrupt') }),
    Control.extend({ action: z.literal('choose'), version: Id }),
    Control.extend({ action: z.literal('approve'), versions: z.array(Id).min(1).max(6) }),
    Control.extend({ action: z.literal('publish'), approval: Id }),
    Control.extend({ action: z.literal('cancel') }),
    Control.extend({ action: z.literal('next') }),
    Control.extend({ action: z.literal('reopen'), expectedHead: Head }),
]);
export type PartyControl = z.infer<typeof PartyControl>;
export const PartyWords = z.strictObject({ publicText: PartyText, gmNote: PartyText, pass: z.boolean() })
    .refine(x => x.pass ? !x.publicText : !!(x.publicText || x.gmNote), 'Write an action or pass.');
export type PartyWords = z.infer<typeof PartyWords>;
export const PartySubmission = z.strictObject({ commandId: Id, roundId: Id, seatId: Id, epoch: Counter, revision: Counter, words: PartyWords });
export type PartySubmission = z.infer<typeof PartySubmission>;
export const PartySummary = z.strictObject({ id: Id, name: PartyName, gm: z.boolean() });
export const PartyList = z.strictObject({ parties: z.array(PartySummary) });
export type PartyList = z.infer<typeof PartyList>;
export const PartyView = PartySummary.extend({
    roundId: Id, revision: Counter, paused: z.boolean(), state: z.enum(['collecting', 'locked', 'review', 'recovery', 'published', 'cancelled']),
    briefing: PartyText.optional(), rules: PartyRules, turn: Id.nullable(), standing: PartyText.optional(), number: Counter,
    review: z.strictObject({ findings: z.array(PartyFinding), versions: z.array(PartyVersion),
        approval: Id.nullable(), generating: z.boolean() }).optional(),
    options: z.strictObject({ actors: z.array(Named), items: z.array(Named) }).optional(),
    currentHead: Head.optional(), stale: z.boolean(), lock: Counter,
    seats: z.array(z.strictObject({ id: Id, label: PartyName, mine: z.boolean(), epoch: Counter, revision: Counter,
        actor: z.string().nullable().optional(), status: z.enum(['waiting', 'ready', 'next', 'inactive']), words: PartyWords.optional() })).max(5),
});
export type PartyView = z.infer<typeof PartyView>;
export const PartyReceipt = z.strictObject({ revision: Counter, roundId: Id, duplicate: z.boolean() });
export type PartyReceipt = z.infer<typeof PartyReceipt>;

export * from './studio.ts';

export * from './campaign.ts';

export * from './assets.ts';

// An edition describes intent. It cannot supply reduced events or a database snapshot.
const campaignKey = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const campaignLabel = z.string().trim().min(1).max(120);
const campaignImage = z.string().max(1400000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
export const CastField = z.enum(['name','age','gender','pronouns','looks','about']);
const campaignOp = z.strictObject({kind:z.string().max(100),schema:z.int().positive().optional(),payload:z.record(z.string(),z.unknown())});
const answer=z.union([z.string().max(4000),z.number(),z.boolean()]);
const additions=z.array(campaignOp).max(2000).optional();
const customField=z.strictObject({
    id:campaignKey,label:campaignLabel,kind:z.enum(['text','long','toggle','number','choice']),
    initial:answer,min:z.number().optional(),max:z.number().optional(),choices:z.array(campaignLabel).max(50).optional(),
});
const campaignRole = z.strictObject({
    worldKey:Id.optional(),
    id:campaignKey, label:campaignLabel, playable:z.boolean(), editable:z.array(CastField).max(6).default([]),
    persona:z.boolean().default(false), portrait:campaignImage.optional(),
    playerOps:additions,otherOps:additions,fields:z.array(customField).max(250).optional(),
    variants:z.array(z.strictObject({id:campaignKey, card:CardBody,operations:additions,defaults:z.record(campaignKey,answer).optional(),
        opening:z.string().max(50000).optional(),portrait:campaignImage.optional()})).min(1).max(20),
});
const campaignPin = z.strictObject({id:campaignKey,version:z.string().max(40),settings:z.unknown().optional()});
// Owner-only pre-play data. None of this shape is part of a shared world or story export.
const topicKey=z.string().regex(/^[a-z][a-z0-9-]{0,40}(?:\.[a-z][a-z0-9-]{0,40})?$/);
const scalar=z.union([z.number().finite(),z.string().max(1600)]);
const topic=z.strictObject({
    key:topicKey,label:campaignLabel,question:z.string().max(400),initial:scalar,
    kind:z.enum(['text','number','date','difficulty','choice']),min:z.number().optional(),max:z.number().optional(),
    options:z.array(campaignLabel).min(1).max(30).optional(),group:campaignLabel.optional(),
});
export type InterviewTopic=z.infer<typeof topic>;
export const StanceLevels=['hard limit','strongly dislikes','dislikes','neutral','enjoys','loves','favorite'] as const;
export const BodyMeasures=['flaccidLength','erectLength','flaccidCirc','erectCirc'] as const;
export const BodyParts=['penis','vulva','breasts'] as const;
export const BodyZones=['head','chest','waist','hips','back','arms','hands','legs','feet'] as const;
const personal=z.strictObject({
    anatomy:z.array(z.enum(BodyParts)).max(3).optional(),
    measurements:z.partialRecord(z.enum(BodyMeasures),z.strictObject({value:z.number().positive().max(1000),unit:z.enum(['mm','cm','in'])}).nullable()).optional(),
    piercings:z.array(z.strictObject({site:z.string().trim().min(1).max(80),zone:z.enum(BodyZones),jewelry:z.string().max(400),known:z.boolean()})).max(30).optional(),
    preferences:z.array(z.strictObject({activity:z.string().trim().min(1).max(80),level:z.enum(StanceLevels)})).max(128).optional(),
    limits:z.array(z.string().trim().min(1).max(300)).max(40).optional(),
});
export type PersonalProfile=z.infer<typeof personal>;
export const SetupDraft=z.strictObject({
    values:z.record(topicKey,scalar),sources:z.record(topicKey,z.enum(['player','suggestion'])),
    profiles:z.record(campaignKey,personal),
});
export type SetupDraft=z.infer<typeof SetupDraft>;
export const SetupRef=z.strictObject({id:Id,revision:z.int().positive()});
export type SetupRef=z.infer<typeof SetupRef>;
export type SavedSetup=SetupRef & {name:string;draft:SetupDraft;prologue:string;stories:{id:string;title:string;revision:number}[]};
const interview=z.strictObject({
    premise:z.string().min(1).max(1500),prologue:z.string().min(1).max(3000),
    topics:z.array(topic).max(80),
    roles:z.record(campaignKey,z.strictObject({
        opening:z.string().min(1).max(5000),profile:personal.optional(),
        preferenceFacts:z.array(z.strictObject({activity:z.string().min(1).max(80),fact:z.int().nonnegative()})).max(128).optional(),
        piercingFacts:z.array(z.int().nonnegative()).max(50).optional(),
        replaceFacts:z.record(topicKey,z.array(z.int().nonnegative()).max(150)).optional(),
    })),
    bindings:z.array(z.strictObject({key:topicKey,operation:z.int().nonnegative(),field:z.string().regex(/^[a-z][a-zA-Z0-9]{0,60}$/)})).max(500).optional(),
    effects:z.array(z.strictObject({key:topicKey,value:scalar,
        tokens:z.record(campaignKey,scalar).optional(),guidance:z.string().max(500).optional(),
        operations:z.array(campaignOp).max(100).optional(),
        rules:z.array(z.record(z.string(),z.unknown())).max(20).optional(),
    })).max(300).default([]),
    budget:z.strictObject({debt:campaignLabel,platform:campaignLabel,sales:z.union([topicKey,z.int().positive()]),
        firstSale:z.string().max(30),days:z.int().min(1).max(366),
        funds:z.array(z.strictObject({label:campaignLabel,cents:topicKey,at:topicKey,account:campaignLabel})).max(32),
    }).optional(),
});
export type Workshop={topics:InterviewTopic[];premise:string;profiles:Record<string,PersonalProfile>;setups:SavedSetup[]};
export type InterviewResult={workshop?:Workshop;prologue?:string;review?:string;saved?:SetupRef;
    suggestion?:{question:string;changes:Record<string,string|number>};error?:string};
export const CampaignBody = z.strictObject({
    interview:interview.optional(),
    format:z.literal('continuum-2/campaign@2'),id:Id, version:z.int().positive(), title:campaignLabel,
    description:z.string().max(4000), author:campaignLabel, rights:campaignLabel,
    publication:z.enum(['author','distribution']), authorNotes:z.string().max(20000).optional(), cover:campaignImage.optional(),
    world:z.strictObject({id:Id,version:z.int().positive(),title:campaignLabel,timezone:z.string().max(80),
        shared:z.boolean().default(false),operations:z.array(campaignOp).max(15000)}),
    at:z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),location:campaignLabel,
    cast:z.array(campaignRole).min(1).max(200),
    pairings:z.array(z.strictObject({name:campaignLabel,operations:additions,versions:z.record(campaignKey,campaignKey)})).max(100).default([]),
    modules:z.array(campaignPin).min(1).max(200), optional:z.array(campaignPin).max(100).default([]),
    operations:z.array(campaignOp).max(15000), opening:z.string().max(50000).default(''),
    guidance:z.string().max(12000).default(''), preset:PresetValues.default({}),
    overrides:z.array(z.enum(['style','words','track','review','edit','background','maxAdvanceMinutes'])).max(7).default([]),
    actions:z.array(z.strictObject({label:campaignLabel,id:campaignKey,params:z.record(campaignKey,z.union([z.string().max(200),z.number()]))})).max(100).optional(),
    lore:z.array(z.strictObject({terms:z.array(campaignLabel).min(1).max(30),text:z.string().min(1).max(1500)})).max(200).optional(),
    substitutes:z.record(campaignKey,campaignLabel).optional(),
    narrative:z.array(z.strictObject({title:campaignLabel,text:z.string().min(1).max(5000),
        grants:z.array(campaignKey).max(30).optional(),
        choices:z.array(z.strictObject({label:campaignLabel,target:z.int().nonnegative(),
            operations:z.array(campaignOp).max(50).optional(),
            pendingOrder:campaignLabel.optional(),
            callState:z.enum(['waiting','ringing','ended']).optional(),
            race:z.strictObject({
                vehicle:campaignLabel,driver:campaignLabel,course:campaignLabel,surface:campaignLabel,
                tires:campaignLabel,condition:campaignLabel,opponent:campaignLabel,seed:z.int().nonnegative(),
                decisions:z.array(campaignLabel).min(1).max(20),chance:z.int().min(0).max(100),
                loss:z.int().nonnegative(),
            }).optional(),
            unless:z.array(campaignKey).max(50).optional(),
            requires:z.array(z.strictObject({of:z.array(campaignKey).min(1).max(50),count:z.int().positive().max(50)})).max(20).optional(),
        })).max(50)})).max(200).default([]),
});
export type CampaignBody=z.infer<typeof CampaignBody>;
export const CampaignFile=z.strictObject({payload:CampaignBody,checksum:z.string().regex(/^[a-f0-9]{64}$/)});
export const CampaignSetup=z.strictObject({
    savedSetup:SetupRef.optional(),
    id:Id,version:z.int().positive(),legacy:z.boolean().default(false),title:campaignLabel,
    restart:Id.optional(),answers:z.record(campaignKey,z.record(campaignKey,answer)).optional(),
    player:campaignKey,variants:z.record(campaignKey,campaignKey).default({}),
    edits:z.record(campaignKey,z.partialRecord(CastField,z.union([z.string().max(4000),z.number()]))).default({}),
    persona:z.strictObject({id:Id,version:z.int().positive()}).optional(),
    optional:z.array(campaignKey).max(100).default([]),settings:PresetValues.default({}),
    share:z.strictObject({id:Id.optional(),mode:z.enum(['shared','readonly'])}).optional(),
    test:z.boolean().default(false),key:Id,
});
export type CampaignSetup=z.infer<typeof CampaignSetup>;
export type CampaignListing=Pick<CampaignBody,'id'|'version'|'title'|'description'|'author'|'rights'|'cover'|'at'|'location'|'preset'|'overrides'> & {
    pairings:Array<{name:string;versions:Record<string,string>}>;
    customizable?:boolean; legacy:boolean; world:Omit<CampaignBody['world'],'operations'>; cast:Array<Omit<CampaignBody['cast'][number],'variants'|'playerOps'|'otherOps'> & {
        variants:Array<{id:string;defaults?:Record<string,string|number|boolean>|undefined;portrait?:string|undefined;card:PersonaBody}>}>;
    modules:Array<{id:string;version:string}>; optional:Array<{id:string;version:string}>;
    worlds:Array<{id:string;name:string}>; problem:string; authoring:boolean;
};
export type CampaignResponse={error?:string;approval?:string;story?:string;summary?:string;campaign?:CampaignListing;file?:unknown;inspection?:Record<string,unknown>};
export type CampaignInstance={id:string; version:number;legacy:boolean;test:boolean;authoring:boolean;timezone:string};

export const CampaignMove=z.strictObject({...change,mode:z.enum(['choice','action']),index:z.int().min(0).max(100)});
export type CampaignScript=Pick<CampaignBody,'actions'|'narrative'|'lore'> & {identities?:Record<string,string>; controlled?:string};

export * from './diagnostics.ts';

// Channel secrets are write-only. Readbacks contain only this viewer's bindings.
export const ChatPlatform = z.enum(['slack','discord']);
export type ChatPlatform = z.infer<typeof ChatPlatform>;
const ExternalId = z.string().trim().regex(/^[A-Za-z0-9]{2,40}$/);
export const ChatSetup = z.strictObject({
    platform: ChatPlatform, app:ExternalId, space:ExternalId, channel:ExternalId,
    verify:z.string().trim().min(16).max(256), token:z.string().trim().min(16).max(512),
    sheets:z.boolean(), gm:z.enum(['manual','assisted','automatic']),
});
export type ChatSetup = z.infer<typeof ChatSetup>;
export const ChatCommand = z.discriminatedUnion('action',[
    ChatSetup.extend({action:z.literal('connect')}),
    z.strictObject({action:z.enum(['disconnect','register','unlink']),platform:ChatPlatform}),
    z.strictObject({action:z.literal('pair'),platform:ChatPlatform, direct:z.boolean(),
        portrait:z.string().max(512).refine(s=>!s || /^https:\/\/[a-z0-9.-]+\/[a-z0-9_./%-]+$/i.test(s))}),
]);
export const ChatStatus = z.strictObject({
    manage:z.boolean(), code:z.string().optional(),
    channels:z.array(z.strictObject({platform:ChatPlatform, channel:ExternalId, space:ExternalId, active:z.boolean(), linked:z.boolean(),
        direct:z.boolean(), sheets:z.boolean(), gm:ChatSetup.shape.gm, problem:z.string().optional()})),
});
export type ChatStatus = z.infer<typeof ChatStatus>;
