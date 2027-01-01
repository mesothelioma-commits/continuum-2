// Schema migrations. Each runs once, in order, inside the startup transaction (openStore().migrate). A migration is
// SQL, or a function when existing rows must be carried over. Never edit a released migration: add a new one.
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';

export type Migration = Readonly<{ id: number; name: string; sql?: string; run?: (db: DatabaseSync, now: string) => void }>;

export const MIGRATIONS: readonly Migration[] = [
    { id: 1, name: 'installation', sql: 'CREATE TABLE installation (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;' },
    {
        id: 2, name: 'accounts, sessions and stories', sql: `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
  auth_epoch INTEGER NOT NULL DEFAULT 1, disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)), created_at TEXT NOT NULL) STRICT;
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, csrf TEXT NOT NULL,
  auth_epoch INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL) STRICT;
CREATE INDEX sessions_account ON sessions(account_id);
CREATE TABLE stories (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id), title TEXT NOT NULL, created_at TEXT NOT NULL,
  create_key TEXT, UNIQUE (owner_id, create_key)) STRICT;
CREATE TABLE story_members (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'player', 'viewer')), PRIMARY KEY (story_id, account_id)) STRICT;
CREATE INDEX story_members_account ON story_members(account_id);` },
    {
        id: 3, name: 'messages, attempts and story events', sql: `
CREATE TABLE messages (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, seq INTEGER NOT NULL, id TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('player', 'reply')), text TEXT NOT NULL, attempt_id TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (story_id, seq)) STRICT;
CREATE TABLE attempts (
  id TEXT PRIMARY KEY, story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, command_id TEXT NOT NULL,
  base_head TEXT NOT NULL, player_text TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('planned', 'committed', 'discarded')), reason TEXT, created_at TEXT NOT NULL,
  UNIQUE (story_id, command_id)) STRICT;
CREATE UNIQUE INDEX attempts_one_running ON attempts(story_id) WHERE status = 'planned';
CREATE TABLE story_events (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, id INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL,
  attempt_id TEXT, PRIMARY KEY (story_id, id)) STRICT;
CREATE TABLE story_heads (story_id TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, seq INTEGER NOT NULL, last_event INTEGER NOT NULL) STRICT;` },
    {
        id: 4, name: 'durable history: branches, events, occurrences, revisions, receipts, jobs, checkpoints', run: (db, now) => {
            db.exec(`
CREATE TABLE branches (
  id TEXT PRIMARY KEY, story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES branches(id), fork_seq INTEGER, head INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
  UNIQUE (story_id, id), CHECK ((parent_id IS NULL) = (fork_seq IS NULL)), CHECK (fork_seq IS NULL OR fork_seq <= head)) STRICT;
CREATE TABLE story_current (story_id TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, branch_id TEXT NOT NULL,
  FOREIGN KEY (story_id, branch_id) REFERENCES branches(story_id, id)) STRICT;
CREATE TABLE events (
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE, seq INTEGER NOT NULL CHECK (seq > 0), id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL, actor_id TEXT, created_at TEXT NOT NULL,
  PRIMARY KEY (branch_id, seq)) STRICT;
CREATE TABLE occurrences (
  id TEXT PRIMARY KEY, story_id TEXT NOT NULL, branch_id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('player', 'reply')),
  author_id TEXT REFERENCES accounts(id), created_seq INTEGER NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (story_id, id), FOREIGN KEY (story_id, branch_id) REFERENCES branches(story_id, id)) STRICT;
CREATE TABLE revisions (
  id TEXT PRIMARY KEY, story_id TEXT NOT NULL, occurrence_id TEXT NOT NULL, parent_id TEXT REFERENCES revisions(id),
  text TEXT NOT NULL, text_hash TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('typed', 'generated', 'edited', 'restored', 'imported')), created_at TEXT NOT NULL,
  FOREIGN KEY (story_id, occurrence_id) REFERENCES occurrences(story_id, id)) STRICT;
CREATE INDEX revisions_occurrence ON revisions(occurrence_id);
CREATE TABLE commands (
  principal_id TEXT NOT NULL, branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE, key TEXT NOT NULL,
  digest TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (principal_id, branch_id, key)) STRICT;
CREATE TABLE jobs (
  id TEXT PRIMARY KEY, work_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, branch_id TEXT REFERENCES branches(id) ON DELETE CASCADE,
  payload TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'completed', 'cancelled', 'failed', 'unknown')),
  fence INTEGER NOT NULL DEFAULT 0, lease_owner TEXT, lease_until TEXT, attempts INTEGER NOT NULL DEFAULT 0, due TEXT NOT NULL,
  reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE INDEX jobs_due ON jobs(state, due);
CREATE TABLE derivations (
  work_key TEXT PRIMARY KEY, kind TEXT NOT NULL, branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE, of_seq INTEGER NOT NULL,
  text TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
CREATE TABLE snapshots (
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE, seq INTEGER NOT NULL, reducer_version INTEGER NOT NULL,
  digest TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (branch_id, seq, reducer_version)) STRICT;
CREATE TABLE identity_map (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, namespace TEXT NOT NULL, source_id TEXT NOT NULL, target_id TEXT NOT NULL,
  PRIMARY KEY (story_id, namespace, source_id), UNIQUE (story_id, target_id)) STRICT;
ALTER TABLE attempts ADD COLUMN branch_id TEXT REFERENCES branches(id);
ALTER TABLE attempts ADD COLUMN base_seq INTEGER;
CREATE TRIGGER events_immutable BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are immutable'); END;
CREATE TRIGGER events_undeletable BEFORE DELETE ON events WHEN (SELECT COUNT(*) FROM branches WHERE id = OLD.branch_id) > 0
  BEGIN SELECT RAISE(ABORT, 'events are never deleted'); END;
CREATE TRIGGER revisions_immutable BEFORE UPDATE OF text, occurrence_id, parent_id, source ON revisions BEGIN SELECT RAISE(ABORT, 'revisions are immutable'); END;`);
            // Carry existing stories over: a main branch each; each saved turn becomes one turn.committed event whose
            // occurrences keep the old message ids; receipts for old turn commands are kept.
            const sha = (t: string) => createHash('sha256').update(t).digest('hex');
            const stories = db.prepare('SELECT id, owner_id, created_at FROM stories ORDER BY created_at, id').all() as Array<{ id: string; owner_id: string; created_at: string }>;
            for (const s of stories) {
                const branch = randomUUID();
                db.prepare('INSERT INTO branches (id, story_id, head, created_at) VALUES (?, ?, 0, ?)').run(branch, s.id, s.created_at);
                db.prepare('INSERT INTO story_current (story_id, branch_id) VALUES (?, ?)').run(s.id, branch);
                const msgs = db.prepare('SELECT * FROM messages WHERE story_id = ? ORDER BY seq').all(s.id) as Array<{ id: string; role: 'player' | 'reply'; text: string; attempt_id: string; created_at: string }>;
                let seq = 0;
                for (let i = 0; i + 1 < msgs.length; i += 2) {
                    const [p, r] = [msgs[i]!, msgs[i + 1]!];
                    seq++;
                    const revs = [randomUUID(), randomUUID()];
                    for (const [m, rev, source] of [[p, revs[0]!, 'typed'], [r, revs[1]!, 'generated']] as const) {
                        db.prepare('INSERT INTO occurrences (id, story_id, branch_id, role, author_id, created_seq, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(m.id, s.id, branch, m.role, m.role === 'player' ? s.owner_id : null, seq, m.created_at);
                        db.prepare('INSERT INTO revisions (id, story_id, occurrence_id, text, text_hash, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(rev, s.id, m.id, m.text, sha(m.text), source, m.created_at);
                    }
                    const body = { type: 'turn.committed', attemptId: p.attempt_id, player: { occurrence: p.id, revision: revs[0] }, reply: { occurrence: r.id, revision: revs[1] } };
                    db.prepare('INSERT INTO events (branch_id, seq, id, type, version, body, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)').run(branch, seq, randomUUID(), 'turn.committed', JSON.stringify(body), r.created_at);
                }
                db.prepare('UPDATE branches SET head = ? WHERE id = ?').run(seq, branch);
                db.prepare('UPDATE attempts SET branch_id = ? WHERE story_id = ?').run(branch, s.id);
                for (const a of db.prepare('SELECT id, command_id, player_text FROM attempts WHERE story_id = ?').all(s.id) as Array<{ id: string; command_id: string; player_text: string }>) {
                    db.prepare('INSERT INTO commands (principal_id, branch_id, key, digest, result, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(s.owner_id, branch, a.command_id, 'legacy', JSON.stringify({ attemptId: a.id }), now);
                }
            }
            db.exec(`UPDATE attempts SET status = 'discarded', reason = 'interrupted' WHERE status = 'planned';
CREATE TABLE story_delivery (story_id TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, last_event INTEGER NOT NULL) STRICT;
INSERT INTO story_delivery (story_id, last_event) SELECT story_id, last_event FROM story_heads;
DROP TABLE story_heads;
DROP TABLE messages;
DROP INDEX attempts_one_running;
CREATE UNIQUE INDEX attempts_one_running ON attempts(branch_id) WHERE status = 'planned';`);
        },
    },
    {
        // P05.2: a preview is planned once, stored, and applied at most once, only while the branch is still at the
        // head it was planned against.
        id: 5, name: 'command previews', sql: `
CREATE TABLE previews (
  token TEXT PRIMARY KEY, story_id TEXT NOT NULL REFERENCES stories(id), branch_id TEXT NOT NULL REFERENCES branches(id),
  principal_id TEXT NOT NULL, head INTEGER NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  consumed_at TEXT) STRICT;
CREATE INDEX previews_story ON previews(story_id);
` },
    {
        // The ce9ebc9 audit remediation. A08: a story's creation key is bound to a digest of its request (title and
        // template); stories made before this keep a null digest and answer a repeated key as they always did. A11: a
        // derived note records the revision it was written from; notes already written were written from the turn's
        // reply as generated, which the turn event names.
        id: 6, name: 'creation digests and note sources', sql: `
ALTER TABLE stories ADD COLUMN create_digest TEXT;
ALTER TABLE derivations ADD COLUMN source_revision TEXT;
UPDATE derivations SET source_revision = (
  SELECT json_extract(e.body, '$.reply.revision') FROM events e
  WHERE e.branch_id = derivations.branch_id AND e.seq = derivations.of_seq AND e.type = 'turn.committed')
WHERE kind = 'turn-note';
CREATE INDEX attempts_command ON attempts(story_id, command_id);
` },
    {
        // P08.1: model connections (never their keys), what each purpose uses, the owner's limits and pause, and one row
        // per model call, from its reservation to its receipt. The account made first runs the installation.
        id: 7, name: 'model connections, limits and calls', sql: `
ALTER TABLE accounts ADD COLUMN admin INTEGER NOT NULL DEFAULT 0 CHECK (admin IN (0, 1));
UPDATE accounts SET admin = 1 WHERE id = (SELECT id FROM accounts ORDER BY created_at, rowid LIMIT 1);
CREATE TABLE model_connections (id TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT;
CREATE TABLE model_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE model_calls (
  id TEXT PRIMARY KEY, day TEXT NOT NULL, story_id TEXT, attempt_id TEXT, purpose TEXT NOT NULL, lane TEXT NOT NULL CHECK (lane IN ('core', 'background')),
  connection TEXT NOT NULL, model TEXT NOT NULL, started_at TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('reserved', 'settled', 'lost')),
  estimate_micros INTEGER, cost_micros INTEGER, receipt TEXT) STRICT;
CREATE INDEX model_calls_day ON model_calls(day, story_id);
CREATE INDEX model_calls_story ON model_calls(story_id, started_at);
` },
    {
        // P08.3: what a person should look at (proposals held back, contradictions, replies not read), each turn's account of
        // itself (kept 30 days), what the owner chose for a story's AI, and why a turn stopped.
        id: 8, name: 'reviews, traces and story AI settings', sql: `
ALTER TABLE attempts ADD COLUMN message TEXT;
CREATE TABLE reviews (
  id TEXT PRIMARY KEY, story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  occurrence TEXT, revision TEXT, kind TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('open', 'applied', 'dismissed', 'settled')),
  body TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT) STRICT;
CREATE INDEX reviews_story ON reviews(story_id, status, created_at);
CREATE TABLE traces (
  key TEXT NOT NULL, story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, body TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (story_id, key)) STRICT;
CREATE INDEX traces_created ON traces(created_at);
CREATE TABLE story_settings (story_id TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, body TEXT NOT NULL) STRICT;
` },
    {
        // P09.3: worlds several stories are set in. What stories publish is an append-only log, one revision a row: a
        // withdrawal is a row that names the row it takes back, so the world as it was at any revision can always be read.
        // A story's branch joins a world with a mode; world_acks says what a branch had read at each point of its own
        // history, so a fork sees the world as its story knew it there.
        id: 9, name: 'shared worlds', sql: `
CREATE TABLE worlds (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES accounts(id), revision INTEGER NOT NULL DEFAULT 0,
  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)), created_at TEXT NOT NULL) STRICT;
CREATE TABLE world_members (
  branch_id TEXT PRIMARY KEY REFERENCES branches(id) ON DELETE CASCADE, story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  world_id TEXT NOT NULL REFERENCES worlds(id), mode TEXT NOT NULL CHECK (mode IN ('shared', 'readonly', 'alternate')),
  at_rev INTEGER, writer TEXT, since_seq INTEGER NOT NULL, published_seq INTEGER NOT NULL, synced_seq INTEGER NOT NULL, read_rev INTEGER NOT NULL,
  choices TEXT NOT NULL DEFAULT '{}', joined_at TEXT NOT NULL, CHECK (mode <> 'alternate' OR at_rev IS NOT NULL)) STRICT;
CREATE INDEX world_members_world ON world_members(world_id);
CREATE TABLE world_acks (
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE, seq INTEGER NOT NULL, rev INTEGER NOT NULL, PRIMARY KEY (branch_id, seq)) STRICT;
CREATE TABLE world_log (
  world_id TEXT NOT NULL REFERENCES worlds(id), rev INTEGER NOT NULL, id TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('fact', 'withdrawal')),
  story_id TEXT NOT NULL, branch_id TEXT NOT NULL, writer TEXT, event_id TEXT NOT NULL, slot TEXT NOT NULL, at TEXT NOT NULL,
  body TEXT, text TEXT NOT NULL, entity TEXT, audience TEXT, deps TEXT NOT NULL DEFAULT '[]', previous INTEGER, conflict INTEGER, recorded_at TEXT NOT NULL,
  PRIMARY KEY (world_id, rev), CHECK (kind = 'fact' OR previous IS NOT NULL)) STRICT;
CREATE INDEX world_log_origin ON world_log(world_id, event_id);
CREATE TRIGGER world_log_immutable BEFORE UPDATE ON world_log BEGIN SELECT RAISE(ABORT, 'what was published is never rewritten'); END;
CREATE TRIGGER world_log_undeletable BEFORE DELETE ON world_log WHEN (SELECT COUNT(*) FROM worlds WHERE id = OLD.world_id) > 0
  BEGIN SELECT RAISE(ABORT, 'what was published is never deleted'); END;
` },
    {
        // P10.2-1: a branch can be named and put away; `again` marks one made for another reply to the same turn.
        id: 10, name: 'branch names', sql: `
ALTER TABLE branches ADD COLUMN name TEXT;
ALTER TABLE branches ADD COLUMN archived_at TEXT;
ALTER TABLE branches ADD COLUMN again INTEGER NOT NULL DEFAULT 0 CHECK (again IN (0, 1));
` },
    {
        // P10.2-4: what one account wrote for itself in a story. Beside the history, never in it.
        id: 11, name: 'private notes', sql: `
CREATE TABLE player_notes (
  id TEXT PRIMARY KEY, story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES accounts(id),
  rev INTEGER NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE INDEX player_notes_story ON player_notes(story_id, account_id);
` },
    {
        // P10.2-4: what one account follows in a story's world and what it had seen there. Beside the history, never in it.
        id: 12, name: 'what is followed', sql: `
CREATE TABLE player_watching (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES accounts(id), body TEXT NOT NULL,
  PRIMARY KEY (story_id, account_id)) STRICT;
` },
    {
        // P10.2-5: what Home shows of a story. The trash is the story's; pinned, put away and last played each member's.
        id: 13, name: 'home', sql: `
ALTER TABLE stories ADD COLUMN trashed_at TEXT;
ALTER TABLE story_members ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1));
ALTER TABLE story_members ADD COLUMN archived_at TEXT;
ALTER TABLE story_members ADD COLUMN played_at TEXT;
UPDATE story_members SET played_at = (
  SELECT MAX(at) FROM (
    SELECT e.created_at AS at FROM events e JOIN branches b ON b.id = e.branch_id WHERE b.story_id = story_members.story_id AND e.actor_id = story_members.account_id
    UNION ALL SELECT o.created_at FROM occurrences o WHERE o.story_id = story_members.story_id AND o.author_id = story_members.account_id));
-- A turn is committed when its reply is there: whoever wrote it played. What the engine does on its own is nobody's.
CREATE TRIGGER story_played AFTER UPDATE OF head ON branches WHEN NEW.head > OLD.head BEGIN
  UPDATE story_members SET played_at = (SELECT created_at FROM events WHERE branch_id = NEW.id AND seq = NEW.head)
  WHERE story_id = NEW.story_id AND account_id = COALESCE(
    (SELECT actor_id FROM events WHERE branch_id = NEW.id AND seq = NEW.head),
    (SELECT author_id FROM occurrences WHERE branch_id = NEW.id AND created_seq = NEW.head AND author_id IS NOT NULL LIMIT 1));
END;
` },
    {
        // P10.2-6: an account's cards, personas and presets. A version is never rewritten: a story names the one it used.
        id: 14, name: 'library', sql: `
CREATE TABLE library (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('card', 'persona', 'preset')),
  version INTEGER NOT NULL CHECK (version >= 1), archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)), standard INTEGER NOT NULL DEFAULT 0 CHECK (standard = 0 OR (standard = 1 AND kind = 'preset' AND archived = 0)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE INDEX library_account ON library(account_id, kind);
CREATE UNIQUE INDEX library_standard ON library(account_id) WHERE standard = 1;
CREATE TABLE library_versions (item_id TEXT NOT NULL REFERENCES library(id) ON DELETE CASCADE, version INTEGER NOT NULL CHECK (version >= 1), body TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (item_id, version)) STRICT;
CREATE TRIGGER library_versions_immutable BEFORE UPDATE ON library_versions BEGIN SELECT RAISE(ABORT, 'a version is never rewritten'); END;
` },
    {
        // P10.4-1: what an account chose in the app. Only what was chosen; anything missing is the standard.
        id: 15, name: 'preferences', sql: `
CREATE TABLE preferences (account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, rev INTEGER NOT NULL CHECK (rev >= 1), body TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
` },
    {
        // P11.1: separate from story membership and from the exported story transcript.
        id: 16, name: 'party collection', sql: `
CREATE TABLE parties (
  story_id TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, round_id TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL CHECK(json_valid(body))) STRICT;
CREATE TABLE party_commands (
  story_id TEXT NOT NULL REFERENCES parties(story_id) ON DELETE CASCADE, principal TEXT NOT NULL, command_id TEXT NOT NULL,
  digest TEXT NOT NULL, action TEXT NOT NULL, revision INTEGER NOT NULL, round_id TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(story_id, principal, command_id), UNIQUE(story_id, revision)) STRICT;
CREATE TABLE party_locks (
  story_id TEXT NOT NULL REFERENCES parties(story_id) ON DELETE CASCADE, generation INTEGER NOT NULL,
  body TEXT NOT NULL CHECK(json_valid(body)), PRIMARY KEY(story_id, generation)) STRICT;
CREATE TRIGGER party_locks_immutable BEFORE UPDATE ON party_locks BEGIN SELECT RAISE(ABORT, 'a lock is immutable'); END;
` },
    {
        id: 17, name: 'party resolutions and recipient delivery', sql: `
CREATE INDEX party_command_round ON party_commands(round_id);
CREATE TABLE party_resolutions (
  story_id TEXT NOT NULL, generation INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)),
  PRIMARY KEY(story_id, generation), FOREIGN KEY(story_id, generation) REFERENCES party_locks ON DELETE CASCADE) STRICT;
CREATE TABLE party_versions (
  id TEXT PRIMARY KEY, story_id TEXT NOT NULL, generation INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)),
  FOREIGN KEY(story_id, generation) REFERENCES party_resolutions ON DELETE CASCADE) STRICT;
CREATE INDEX party_versions_lock ON party_versions(story_id, generation);
CREATE TABLE party_delivery (
  story_id TEXT NOT NULL, generation INTEGER NOT NULL, account_id TEXT NOT NULL, seat_id TEXT NOT NULL,
  body TEXT NOT NULL CHECK(json_valid(body)), PRIMARY KEY(story_id, generation, account_id, seat_id),
  FOREIGN KEY(story_id, generation) REFERENCES party_resolutions ON DELETE CASCADE) STRICT;
CREATE INDEX party_cursor ON party_delivery(story_id, account_id, seat_id, generation);
CREATE TRIGGER party_resolutions_fixed BEFORE UPDATE ON party_resolutions BEGIN SELECT RAISE(ABORT, 'a resolution is immutable'); END;
CREATE TRIGGER party_versions_fixed BEFORE UPDATE ON party_versions BEGIN SELECT RAISE(ABORT, 'a version is immutable'); END;
CREATE TRIGGER party_delivery_fixed BEFORE UPDATE ON party_delivery BEGIN SELECT RAISE(ABORT, 'a delivery is immutable'); END;
` },
    {
        id: 18, name: 'private world template editions', sql: `
CREATE TABLE world_templates (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0), body TEXT NOT NULL CHECK(json_valid(body)),
  PRIMARY KEY(account_id, id, version)) STRICT;
CREATE TRIGGER world_templates_fixed BEFORE UPDATE ON world_templates BEGIN SELECT RAISE(ABORT, 'a world edition is immutable'); END;
` },
    {
        id: 19, name: 'campaign editions pinned to a world', sql: `
CREATE TABLE campaign_editions (
  account_id TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version > 0),
  world_id TEXT NOT NULL, world_version INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)), receipt TEXT NOT NULL,
  PRIMARY KEY(account_id,id,version),
  FOREIGN KEY(account_id,world_id,world_version) REFERENCES world_templates(account_id,id,version) ON DELETE CASCADE) STRICT;
CREATE TRIGGER campaign_editions_fixed BEFORE UPDATE ON campaign_editions BEGIN SELECT RAISE(ABORT, 'a campaign edition is immutable'); END;
` },
    {
        id: 20, name: 'branch pictures and scoped dispatch receipts', sql: `
CREATE TABLE picture_jobs (
 id TEXT PRIMARY KEY, story TEXT NOT NULL, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 branch TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)),
 FOREIGN KEY(story,branch) REFERENCES branches(story_id,id) ON DELETE CASCADE) STRICT;
CREATE INDEX picture_scope ON picture_jobs(story,owner,branch);
CREATE TABLE picture_data (
 story TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, hash TEXT NOT NULL, png TEXT NOT NULL,
 PRIMARY KEY(story,hash)) STRICT;
CREATE TABLE group_dispatch (
 id TEXT PRIMARY KEY, story TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, body TEXT NOT NULL CHECK(json_valid(body))) STRICT;
` },
    {
        id: 21, name: 'pinned native scenario for private story archives', sql: `
CREATE TABLE story_packages (
 story_id TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
 account_id TEXT NOT NULL, campaign_id TEXT NOT NULL, edition INTEGER NOT NULL,
 FOREIGN KEY(account_id,campaign_id,edition) REFERENCES campaign_editions(account_id,id,version)) STRICT;
CREATE TRIGGER story_packages_fixed BEFORE UPDATE ON story_packages BEGIN SELECT RAISE(ABORT, 'a package pin is immutable'); END;
` },
    {
        id: 22, name: 'lossless context manifest runs for long stories', sql: `
ALTER TABLE traces ADD COLUMN entry_runs TEXT CHECK(entry_runs IS NULL OR json_valid(entry_runs));
` },
    {
        id: 23, name: 'approved simulation campaigns and independent launch pins', sql: `
CREATE TABLE simulation_editions(
 owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 id TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)), checksum TEXT NOT NULL,
 PRIMARY KEY(owner,id,version)) STRICT;
CREATE TRIGGER simulation_fixed BEFORE UPDATE ON simulation_editions BEGIN SELECT RAISE(ABORT,'immutable campaign'); END;
CREATE TABLE simulation_runs(
 story TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, pin TEXT NOT NULL CHECK(json_valid(pin)),
 guidance TEXT NOT NULL, boundary INTEGER NOT NULL, testing INTEGER NOT NULL, script TEXT NOT NULL CHECK(json_valid(script))) STRICT;
CREATE TABLE simulation_worlds(
 world TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, fingerprint TEXT NOT NULL) STRICT;
` },
    {
        id: 24, name: 'private campaign setup revisions and launches', sql: `
CREATE TABLE campaign_setups(
 owner TEXT NOT NULL, campaign TEXT NOT NULL, version INTEGER NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
 name TEXT NOT NULL, draft TEXT NOT NULL CHECK(json_valid(draft)), prologue TEXT NOT NULL,
 PRIMARY KEY(owner,id,revision), FOREIGN KEY(owner,campaign,version) REFERENCES simulation_editions(owner,id,version) ON DELETE CASCADE
) STRICT;
CREATE TRIGGER setup_fixed BEFORE UPDATE ON campaign_setups BEGIN SELECT RAISE(ABORT,'immutable setup'); END;
CREATE TABLE setup_plays(
 story TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, owner TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
 FOREIGN KEY(owner,id,revision) REFERENCES campaign_setups(owner,id,revision) ON DELETE CASCADE
) STRICT;
` },
];
