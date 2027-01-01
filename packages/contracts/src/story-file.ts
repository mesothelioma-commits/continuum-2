// A 2.0 story as one file (docs/API-SPECIFICATION.md, "Story files"): everything its history is made of, so that it can
// be brought back as a new story, here or on another installation. Objects are loose on purpose: what this build does
// not know stays in, and the checksum is over the file as it was written.
import { z } from 'zod';
import { RestorePicture } from './assets.ts';
import { Package } from './campaign.ts';

export const STORY_FILE = 'continuum-2-story';
export const STORY_FILE_VERSION = 2;
/** The largest file a server reads. */
export const STORY_FILE_BYTES = 256 * 1024 * 1024;

const Uuid = z.uuid(), Seq = z.number().int().min(0), When = z.iso.datetime(), Role = z.enum(['player', 'reply']);
const Line = z.looseObject({ occurrence: Uuid, revision: Uuid });
const Ops = z.array(z.unknown()), ModuleEvents = z.array(z.looseObject({ type: z.string(), data: z.unknown() }));
const Body = z.discriminatedUnion('type', [
    z.looseObject({ type: z.literal('world'), ops: Ops }),
    z.looseObject({ type: z.literal('module'), ops: Ops, events: ModuleEvents }),
    z.looseObject({ type: z.literal('modules.changed'), action: z.string(), bundle: z.array(z.looseObject({ id: z.string(), version: z.string() })) }),
    z.looseObject({ type: z.literal('turn.committed'), speechCarry: z.number().int().min(0).max(149).optional(), attemptId: Uuid, player: Line, reply: Line, ops: Ops.optional(), events: ModuleEvents.optional() }),
    z.looseObject({ type: z.literal('revision.added'), occurrence: Uuid, revision: Uuid, rewriteFrom: Uuid.optional() }),
    z.looseObject({ type: z.literal('occurrence.deleted'), occurrence: Uuid }),
    z.looseObject({ type: z.literal('event.undone'), seq: Seq }),
    z.looseObject({ type: z.literal('event.corrected'), speechCarry: z.number().int().min(0).max(149).optional(), seq: Seq, ops: Ops.optional(), operations: Ops.optional(), events: ModuleEvents.optional() }),
    z.looseObject({ type: z.literal('lines.imported'), lines: z.array(Line.extend({ role: Role })) }),
]);
const Hash = z.string().regex(/^[0-9a-f]{64}$/);
export const Dependencies = z.strictObject({
    modules: z.array(z.strictObject({ id:z.string().min(1).max(120), version:z.string().min(1).max(60) })),
    worlds: z.array(z.strictObject({ id:Uuid, branch:Uuid, name:z.string().min(1).max(200), readRevision:Seq })),
    campaign: Package.nullable(),
    pictures: z.array(RestorePicture.omit({ png:true }).extend({
        linked:z.boolean(), branch:Uuid, family:Uuid, version:Seq.positive(), selected:z.boolean(), archived:z.boolean(), at:When,
        source:z.string().max(120), head:z.string().max(160), seed:Seq.optional(),
    })),
    bytes: z.record(Hash,z.string().max(5600000)),
});
export type Dependencies = z.infer<typeof Dependencies>;
export const StoryContents = z.object({
    dependencies: Dependencies.optional(),
    title: z.string().min(1).max(120),
    /** Whose it was: lines they wrote become the lines of whoever brings it back. */
    owner: Uuid,
    current: Uuid,
    /** A branch comes after the one it was forked from, and a revision after the one it replaced. */
    branches: z.array(z.object({ id: Uuid, parentId: Uuid.nullable(), forkSeq: Seq.nullable(), head: Seq, createdAt: When,
        /** Since P10.2-1; left out when there is nothing to say. */
        name: z.string().max(80).optional(), archivedAt: When.optional(), again: z.boolean().optional() })).min(1),
    occurrences: z.array(z.object({ id: Uuid, branchId: Uuid, role: Role, authorId: Uuid.nullable(), seq: Seq, createdAt: When })),
    revisions: z.array(z.object({ id: Uuid, occurrence: Uuid, parentId: Uuid.nullable(), text: z.string(), source: z.enum(['typed', 'generated', 'edited', 'restored', 'imported']), createdAt: When })),
    events: z.array(z.object({ branchId: Uuid, seq: Seq, id: Uuid, body: Body, actorId: z.string().nullable(), createdAt: When })),
    /** Notes and summaries written from the history, so that nothing has to be paid for again. */
    notes: z.array(z.object({ workKey: z.string(), kind: z.string(), branchId: Uuid, ofSeq: Seq, text: z.string(), sourceRevision: Uuid.nullable() })),
    reviews: z.array(z.looseObject({ id: Uuid, branchId: Uuid, status: z.enum(['open', 'applied', 'dismissed', 'settled']), createdAt: When, closedAt: When.nullable() })),
    identities: z.array(z.object({ namespace: z.string(), sourceId: z.string(), targetId: z.string() })),
    settings: z.record(z.string(), z.unknown()).nullable(),
    /** The owner's private notes (P10.2-4). Never anyone else's. */
    journal: z.array(z.object({ id: Uuid, text: z.string().max(8000), tags: z.array(z.string()), who: z.array(z.object({ id: z.string(), name: z.string() })), line: Uuid.nullable(), at: z.string().nullable(), remind: z.string().nullable(), pinned: z.boolean(), done: z.boolean(), told: z.array(z.string()), createdAt: When, updatedAt: When })).optional(),
    /** What the owner follows in the world, and what they had seen of it. */
    watching: z.object({ follows: z.array(z.string()), seen: z.array(z.string()).nullable() }).nullable().optional(),
});
export type StoryContents = z.infer<typeof StoryContents>;
export const StoryFile = z.object({
    format: z.literal(STORY_FILE), version: z.union([z.literal(1), z.literal(STORY_FILE_VERSION)]), exportedAt: When,
    /** `sum`: SHA-256 of the story as canonical JSON. `states`: of each branch's state, by this reducer version. */
    check: z.object({ sum: z.string(), reducer: z.number().int(), states: z.record(z.string(), z.string()) }),
    story: StoryContents,
});
export type StoryFile = z.infer<typeof StoryFile>;

export const ImportReceipt = z.object({ story: z.object({ id: Uuid, title: z.string() }), turns: z.number().int(), branches: z.number().int(), duplicate: z.boolean() });
export type ImportReceipt = z.infer<typeof ImportReceipt>;
/** What bringing a file back would do; nothing is written for it. `same`: stories here that it is a copy of, or that were made from it. `unknown`: parts this build does not know and leaves out. */
export const FileCheck = z.object({
    pictures: Seq.optional(), missing: z.array(z.string()).optional(), worlds: z.array(z.string()).optional(),
    campaign: z.string().nullable().optional(), packages: Seq.optional(),
    title: z.string(), savedAt: z.string(), turns: z.number().int(), branches: z.number().int(), notes: z.number().int(), lastTurn: z.string().nullable(),
    same: z.array(z.object({ id: Uuid, title: z.string(), how: z.enum(['original', 'restored']), trashed: z.boolean() })), unknown: z.array(z.string()),
});
export type FileCheck = z.infer<typeof FileCheck>;
export const Backup = z.object({ name: z.string(), bytes: z.number().int(), at: When });
export type Backup = z.infer<typeof Backup>;
export const BackupList = z.object({ backups: z.array(Backup) });
export type BackupList = z.infer<typeof BackupList>;
