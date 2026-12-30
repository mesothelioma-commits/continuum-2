"""P05 planted bugs: apply each to a source file, run the whole node test suite, record which tests failed, restore.

A mutant that no test catches is a hole in the tests. Usage (Node 24 first on PATH):
    python -I tools/p05/mutants.py > evidence/P05/mutants.txt
    python -I tools/p05/mutants.py ledger gear      # only the mutants whose name contains one of these words
The working tree must be clean; every file is restored after each run, even on failure.
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CORE = 'packages/core/src/modules.ts'
APP = 'packages/application/src/index.ts'
STORE = 'packages/persistence/src/index.ts'
ITEM = 'packages/modules/src/item.ts'
SHARED = 'packages/modules/src/shared.ts'
MODS = 'packages/modules/src/index.ts'
MONEY = 'packages/modules/src/money.ts'
GEAR = 'packages/modules/src/gear.ts'
BUSINESS = 'packages/modules/src/business.ts'
ITEM2 = 'packages/modules/src/item200.ts'
STORY = 'packages/modules/src/story.ts'
REFS = 'packages/modules/src/media/referrals.ts'
FORGOT = 'packages/modules/src/forgotten.ts'
SIGHT = 'packages/modules/src/sight.ts'
SENSES = 'packages/modules/src/senses.ts'
RECORDS = 'packages/intelligence/src/memory/records.ts'
VIEW = 'packages/intelligence/src/memory/view.ts'
RETR = 'packages/intelligence/src/memory/retrieve.ts'
CONS = 'packages/intelligence/src/memory/consolidate.ts'
SIGNALS = 'packages/intelligence/src/gateway/signals.ts'
GATEWAY = 'packages/intelligence/src/gateway/gateway.ts'
RCTX = 'packages/intelligence/src/roles/context.ts'
RCORE = 'packages/intelligence/src/roles/core.ts'
TRACK = 'packages/application/src/tracking.ts'
STAGE = 'packages/application/src/stage.ts'
WORK = 'packages/application/src/work.ts'
SCENE = 'packages/application/src/scene.ts'
HISTORY = 'packages/core/src/history.ts'
QUEUE = 'packages/modules/src/queue.ts'
TIER = 'packages/modules/src/tier.ts'
CITY = 'packages/modules/src/city.ts'
PLANNING = 'packages/modules/src/planning.ts'
GOAL = 'packages/modules/src/goal.ts'
PUBLIC = 'packages/modules/src/public.ts'
WORLDS = 'packages/application/src/worlds.ts'
SKIP = 'packages/application/src/skip.ts'
CHANGE = 'packages/application/src/change.ts'

MUTANTS = [
    ('a module may write another module\'s state', CORE, "if (moduleOf(ev.type) !== id || !a.def.events[ev.type])", "if (!rt.active.get(moduleOf(ev.type))?.def.events[ev.type])"),
    ('reads of undeclared modules allowed', CORE, "if (!allowed.has(m)) throw new ModuleFault('undeclared_read'", "if (false) throw new ModuleFault('undeclared_read'"),
    ('proposals to undeclared modules allowed', CORE, "if (target !== from && !(target in (d.requires ?? {})) && !(target in (d.optional ?? {})))", "if (false)"),
    ('no cycle or depth limit for proposals', CORE, "if (depth > MAX_DEPTH || chain.includes(key))", "if (depth > 10_000)"),
    ('extra top-level operation fields accepted', CORE, "const OpShape = z.strictObject(", "const OpShape = z.object("),
    ('explicit nulls not singled out', CORE, "if (nulls.length) return", "if (false) return"),
    ('only the first failing index reported', CORE, "else problems.push(...n.problems); });", "else if (!problems.length) problems.push(...n.problems); });"),
    ('invariants not checked when planning', CORE, "const broken = invariants(rt, w);", "const broken: string[] = [];"),
    ('dependency cycles not detected', CORE, "if (left.size) problems.push(", "if (false) problems.push("),
    ('conflicts ignored', CORE, "if (t && satisfies(t.version, range)) problems.push({ code: 'conflict'", "if (false) problems.push({ code: 'conflict'"),
    ('dependency versions not checked', CORE, "else if (!satisfies(t.version, range)) problems.push({ code: 'version_mismatch'", "else if (false) problems.push({ code: 'version_mismatch'"),
    ('disabling deletes records', CORE, "for (const e of from) if (!next.has(e.id)) d[e.id] = { version: e.version, slice: world[e.id] };", ""),
    # The two below were moved to the code as it stands after the ce9ebc9 audit remediation (dc8fe3c); the bug planted is the same.
    ('rollback skips down-migrations', CORE, ".reverse()) step(v, 'down');", ".reverse()) void v;"),
    ('a stale preview is stored', APP, "    if (!fresh) return staleOf(b);\n    const r = planAtHead(p, b.id, c.ops, role);", "    const r = planAtHead(p, b.id, c.ops, role);"),
    ('a used preview can be applied again', APP, "gate: () => pr.consumedAt !== null ? 'That preview was already applied. Preview again.'", "gate: () => false ? ''"),
    ('the in-transaction preview guard is missing', STORE, "if (c.preview !== undefined && Number(", "if (false && Number("),
    ('anyone can apply a preview', APP, "if (!pr || pr.storyId !== storyId || pr.principal !== ctx.accountId)", "if (!pr || pr.storyId !== storyId)"),
    ('a duplicate label picks the first match', SHARED, "if (hits.length === 1) return { id: hits[0]!.id };", "if (hits.length >= 1) return { id: hits[0]!.id };"),
    ('a handoff passes through a wall', ITEM, "if (a !== null && b !== null && a !== b) {", "if (false) {"),
    ('a handoff changes the owner (reducer drift)', ITEM, "reduce: (s, d: { item: string; to: Holder | null }) => ({ items: { ...s.items, [d.item]: { ...s.items[d.item]!, holder: d.to } } }),", "reduce: (s, d: { item: string; to: Holder | null }) => ({ items: { ...s.items, [d.item]: { ...s.items[d.item]!, holder: d.to, owner: d.to?.kind === 'actor' ? d.to.id : null } } }),"),
    ('an operation is documented differently (doc drift)', ITEM, "summary: 'The actor holding an item hands it to another actor in the same place. The owner does not change.',", "summary: 'Hand an item to someone.',"),
    ('the legacy adapter drops the receiver', MODS, "case 'item.transfer': return { type: 'item.moved', data: { item: o.item, to: o.to === null ? null : { kind: 'actor', id: o.to } } };", "case 'item.transfer': return { type: 'item.moved', data: { item: o.item, to: null } };"),
    # P06.3: the economy gate (packages/modules/test/economy.test.ts).
    ('pay day moves money without a ledger line', MONEY, "this.account(id).cents += cents; this.lines.push({ at, account: id, cents, memo }); }", "this.account(id).cents += cents; if (!memo.startsWith('Payday')) this.lines.push({ at, account: id, cents, memo }); }"),
    ('gear outlives its item', GEAR, "react: (c, d: { id: string }) => (c.read.select<Fit | null>('gear', 'of', d.id) ? [op('gear.drop', { item: d.id })] : []) }", "react: () => [] }"),
    ('a referral perk unlocks without the text to its client', BUSINESS, "if (client && c.read.has('text')) proposals.push(", "if (false) proposals.push("),
    ('a put-away cup is set down', ITEM2, "|| it.holder?.kind !== 'carried' || it.pocketed || !PUT_DOWN.test(it.name)", "|| it.holder?.kind !== 'carried' || !PUT_DOWN.test(it.name)"),
    ('a mission is dropped for age', STORY, "t.status === 'open' && !['mission', 'goal'].includes(t.kind) &&", "t.status === 'open' &&"),
    ('a release tag counts views from before it', REFS, "views0: item ? 0 : (project!.views ?? 0)", "views0: 0"),
    # P07: memory and knowledge
    ('p07 a forgotten fact leaves no fingerprint', FORGOT, "if (ch.before !== null && (ch.after === null || correctsByHand)) extra.push(", "if (false) extra.push("),
    ('p07 the model may bring forgotten words back', FORGOT, "if (!MAY_RESTORE.includes(c.role)) return goneRefusal(field, g);", "if (false) return goneRefusal(field, g);"),
    # Moved with asItStands to core (P08.3); the bug planted is the same.
    ('p07 an undone event leaves its record', HISTORY, "if (undone.has(e.seq) || e.body.type === 'event.undone'", "if (e.body.type === 'event.undone'"),
    ('p07 a changed citation still holds', RECORDS, "return cited.filter(c => store.records.get(c.id)?.fingerprint !== c.fingerprint);", "return cited.filter(c => !store.records.has(c.id));"),
    ('p07 anyone may be shown a belief', VIEW, "if (r.kind === 'belief') return r.knower === viewer.id;", "if (r.kind === 'belief') return true;"),
    ('p07 the story memories in a character view', VIEW, "if (r.audience === 'story') return false;", "if (r.audience === 'story') return true;"),
    ('p07 retrieval ranks every record, not the viewer', RETR, "let pool = visibleTo(store, q.viewer);", "let pool = visibleTo(store, { kind: 'story' });"),
    ('p07 a misspelt word matches nothing', RETR, "const slack = (w: string) => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0);", "const slack = (_w: string) => 0;"),
    ('p07 a summary sentence may cite nothing', CONS, "!Array.isArray(s.cites) || !s.cites.length", "!Array.isArray(s.cites)"),
    ('p07 a summary may say more than its records', CONS, "if (supported(s.text, sources) < (opts.support ?? 0.6))", "if (false)"),
    ('p07 what rests on a revoked summary stays', CONS, "if (!on || on.fingerprint !== c.fingerprint) out.push(", "if (false) out.push("),
    ('p07 sight ignores the dark', SIGHT, "    if (light === 'dark') return false;\n    if (zone === 'any') return true;", "    if (zone === 'any') return true;"),
    ('p07 an overhearer is recorded as seeing', SENSES, "if (hears) learners.push({ who: x.id, how: 'overheard' });", "if (hears) learners.push({ who: x.id, how: 'saw' });"),
    ('p07 a hand feels a tattoo', SENSES, "|| !showsNow(c.read, f) || VISUAL_ONLY.test(f.name)) continue;", "|| !showsNow(c.read, f)) continue;"),
    # P08: the AI gateway, context, tracking and background work.
    ('p08a a claim of stop beats evidence of a cut', SIGNALS, "for (const want of ['filter', 'length', 'incomplete'] as const) {", "for (const want of [] as Finish[]) {"),
    ('p08a a stream without its end marker is whole', SIGNALS, "finish: stop && ended && !damaged ? 'stop'", "finish: stop && !damaged ? 'stop'"),
    ('p08a a request that may have been billed is retried', GATEWAY, "if (taken || !NEVER_REACHED.has(code)) {", "if (taken) {"),
    ('p08a a call past the limit is sent', GATEWAY, "        if (!r.ok) {\n", "        if (!r.ok && r.why === 'unpriced') {\n"),
    ('p08b the newest message is not counted in the room', RCTX, "estimateTokens(rules) + estimateTokens(scene.player) + 40", "estimateTokens(rules) + 40"),
    ('p08b what must be given can be trimmed', RCTX, "for (const it of items) if (it.must) take(it, true);", "for (const it of items) if (it.must) take(it);"),
    ('p08b a secret left out once is no longer a secret', RCTX, "secrets.push({ id, text: l.text });\n        if (opts.without", "if (!opts.without?.has(id)) secrets.push({ id, text: l.text });\n        if (opts.without"),
    ('p08b a correction may only delete', RCORE, "if (!after.trim()) return 'it only deletes';", ""),
    ('p08c a refused change is not told to anyone', STAGE, "refused.push({ kind: 'held', why: `The story refused this: ${r.why}`, quote: c.quote, ops: [c.op], cites: [] }); continue;", "continue;"),
    ('p08c a partly refused second reading replaces the first', TRACK, "if (had && (got.partial || staged.refused.length || got.findings.length || disputed.length)) {", "if (false) {"),
    ('p08c a later reply is read before an earlier one', TRACK, "        if (first) return { defer: { until: later(p, 5),", "        if (false && first) return { defer: { until: later(p, 5),"),
    # Extraction and the subsequent idle wait each recheck the same source revision.
    ('p08c a changed reply is written over by an old reading', TRACK,
     ("if (!current || current.from !== turn.from) return {", "if (!then.turn || then.turn.from !== turn.from) return {"),
     ("if (!current) return {", "if (!then.turn) return {")),
    ('p08d work may change what it is not allowed to', WORK, "if (!may.kinds.includes(o.kind)) {", "if (false) {"),
    ('p08d work for an undone reply is written', WORK, "        const then = look(), turn = then.turn;\n", "        const then = look(), turn = then.turn ?? source;\n"),
    ('p08d work is written while a reply runs', TRACK, "    while (p.turns.running(storyId)) {", "    while (false as boolean) {"),
    ('p08d a note outlives the lines it was written from', SCENE, "if (n.covers.every(r => active.has(r))) out.push(", "out.push("),
    # P09: the world's queue, tiers and city; people's own plans; worlds several stories share; moving time.
    ('p09a something done can come up again', QUEUE, "if (c.state.waiting[key] || endOf(c.state, key)) return {};", "if (c.state.waiting[key]) return {};"),
    ('p09a a tier is dated from when it was looked at', TIER, "why: want.why, since: end,", "why: want.why, since: now,"),
    ('p09a the city begins by how far the first jump goes', CITY, "from = addMinutes(to, -(d.minutes ?? 0));", "from = to;"),
    ('p09a walking on as the player is not noticed until time moves', TIER, "'scene.changed', 'scene.player_set', 'actor.created'", "'scene.changed', 'actor.created'"),
    ('p09b people do things in a shut place', PLANNING, "if (place && !openThen(r, place, at)) {", "if (place && false) {"),
    ('p09b people act on what they do not know', PLANNING, "return 'does not know what it takes';", "continue;"),
    ('p09b money is spent twice in one stretch', PLANNING, "x.cents - (spent[x.id] ?? 0) >= n.cents!", "x.cents >= n.cents!"),
    ('p09b someone who said no is asked again at once', GOAL, "(last && diffMinutes(last, to) < 1440)) continue;", "false) continue;"),
    ('p09c why a place shut is published', PUBLIC, "{ op: op('hours.close', { place: x.name, from: shut.from,", "{ op: op('hours.close', { place: x.name, why: p['why'], from: shut.from,"),
    ('p09c what happens at home is told without the place', PUBLIC, "return !said || (x && !place) ? null", "return !said ? null"),
    ('p09c news arrives before it happens', WORLDS, "if (e.at > now! || refused.has(e.id)", "if (refused.has(e.id)"),
    ('p09c a fork from before knows what came after', STORE, "m.readRev : ackAt(src.id, atSeq)", "m.readRev : m.readRev"),
    ('p09e who joined a world first is heard first', STORE, "ORDER BY e.seq LIMIT 1) END NULLS LAST,", "ORDER BY e.seq LIMIT 1) * 0 END NULLS LAST,"),
    ('p09d a skip runs over what a person did', SKIP, "if (changedSince(events, x.after)) return", "if (false as boolean) return"),
    ('p09d a page from before a skip can still send', CHANGE, " && !(e.body.type === 'module' && e.body.work === SKIP)", ""),
    ('p09d a skip passes the world\'s news by', SKIP, "nextArrival(p, branchId, events, now)]", "null]"),
    ('p09d a skip goes on after it was stopped', SKIP, "            beat();\n", ""),
    # P10: recovery, privacy, revision binding and account lifecycle.
    ('p10a a refusal overwrites a newer draft', 'apps/web/src/protocol/story.ts', "if (!state.draft.trim()) {\n            const kept = keepDraft(rec.text);", "if (true) {\n            const kept = keepDraft(rec.text);"),
    ('p10b expose another person mood', 'packages/modules/src/known.ts', "if (self) {\n        const field =", "if (self || seen) {\n        const field ="),
    ('p10c inspect changed facts before rejecting an old head', 'packages/application/src/corrections.ts', "if (!fresh) return { kind: 'stale'", "if (false) return { kind: 'stale'"),
    ('p10d sweep closed accounts', 'packages/application/src/home.ts', "if (!k || !a || a.disabled) continue;", "if (!k || !a) continue;"),
    # P11: audience, frozen order, approval invalidation and incomplete delivery.
    ('p11a disclose a private submission to the roster', 'packages/application/src/party.ts', 'enabled && (gm || s === mine) && s.words', 'enabled && s.words'),
    ('p11b reverse initiative in simultaneous play', 'packages/application/src/round.ts', 'b.initiative - a.initiative', 'a.initiative - b.initiative'),
    ('p11c keep an approval across version changes', 'packages/application/src/round.ts', 'r.approval = null;\n    r.selected =', 'r.selected ='),
    ('p11d accept a length stop as complete', 'packages/application/src/party.ts', 'finish = signal.aborted ? \'cancelled\' : answer.receipt.error ? \'error\' : answer.receipt.finish;', "finish = answer.receipt.finish === 'length' ? 'stop' : answer.receipt.finish;"),
    ('p12a disclose a hidden route', 'packages/application/src/campaign.ts', 'routes: w.routes.filter(x => visible.has(x.from) && visible.has(x.to))', 'routes: w.routes'),
    ('p12b grant the optional objective on both paths', 'packages/contracts/src/campaign.ts', 'side ||= c.completesSide', 'side = true'),
    ('p12c accept changes after approval', 'packages/application/src/campaign.ts', 'if (approve !== receipt)', 'if (false)'),
    ('p12d ignore a package checksum mismatch', 'packages/application/src/campaign.ts', 'if (packageChecksum(p,source.bundle.payload) !== source.bundle.checksum)', 'if (false)'),
    ('p13a replay a duplicate token', 'apps/web/src/protocol/story.ts', 'if (id && id <= lastId) return;', 'if (id && id < lastId) return;'),
    ('p13b relink unrelated bytes', 'apps/server/src/asset-routes.ts', 'if (job.hash !== data.hash) return null;', 'if (false) return null;'),
    ('p13c ignore permission loss after image submission', 'apps/server/src/asset-routes.ts', 'if (!scope || scope.head !== x.head || scope.branch !== x.branch || x.epoch !== ctx.authEpoch)', 'if (false)'),
    ('p13d redeliver a group message after a lost receipt', 'apps/server/src/asset-routes.ts', 'if (prior) accepted = await route.check(msg.id,signal);', 'if (false) accepted = true;'),
    ('p14a expire daily files early', 'apps/server/src/backups.ts', '>= 14*86400000', '>= 13*86400000'),
    ('p14b trust mismatched picture content', 'packages/application/src/story-dependencies.ts', 'if (clean.hash !== key || clean.png !== png)', 'if (false)'),
    ('p14c preserve the wrong snapshot', 'tools/p14/recover.ts', "if (later) { copy(later,'preserved.sqlite');", "if (later) { copy(source,'preserved.sqlite');"),
    ('p14d reinstall dependencies on retry', 'packages/application/src/story-file.ts', "if (r.kind === 'created' && s.dependencies)", "if (s.dependencies)"),
    ('p15a discard effect order', 'packages/modules/test/compare.ts', 'x.map(encode).join', 'x.map(encode).sort().join'),
    ('p15b ignore a changed review head', 'packages/application/src/reviews.ts', "if (!fresh) return staleOf(b);\n        if (!standing", "if (false) return staleOf(b);\n        if (!standing"),
    ('p15c accept different observations', 'tools/p15/report.py', 'steps == count and expected == actual', 'steps == count'),
    ('p15d accept one pass for the whole register', 'tools/p15/report.py', "all(r['status'] == 'pass' for r in results)", "any(r['status'] == 'pass' for r in results)"),
    ('track15a process a dependent reply early', 'packages/application/src/tracking.ts', 'if (first) return { defer:', 'if (first && x.again) return { defer:'),
    ('track15b review a stale failure', 'packages/application/src/tracking.ts', 'if (!current || current.from !== turn.from)', 'if (false)'),
    ('track15c accept a partly unreadable replacement', 'packages/application/src/tracking.ts', 'got.partial || staged.refused.length', 'staged.refused.length'),
    ('track15d retry a fourth time', 'packages/application/src/tracking.ts', 'x.n >= TRIES', 'x.n > TRIES'),
    ('p16a ignore privacy', 'tools/p16/review.py', "or w['privacy'] or", "or False or"),
    ('p16b count repeated people', 'tools/p16/review.py', "len({s['tester'] for s in seats})==5", "len(seats)==5"),
    ('p16c allow missing review', 'tools/p16/review.py', "w['reviewed']==ids", "True"),
    ('p16d skip the long interruption', 'tools/p16/gate_check.py', "final['pauseMs']>=300000", "True"),
]

TESTS = ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'tools/test/*.test.ts']


def run_tests():
    p = subprocess.run(['node', '--test', '--test-timeout=120000', '--test-reporter=tap', *TESTS], cwd=ROOT, capture_output=True, text=True, encoding='utf-8', errors='replace', shell=False)
    failed = sorted({m.group(1).strip() for m in re.finditer(r'^\s*not ok \d+ - (.+)$', p.stdout, re.M)})
    return p.returncode, failed


def main():
    dirty = subprocess.run(['git', 'status', '--porcelain', '--', 'packages', 'apps'], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    if dirty:
        sys.exit(f'mutants: commit or stash first:\n{dirty}')
    head = subprocess.run(['git', 'rev-parse', 'HEAD'], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    node = subprocess.run(['node', '-v'], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    print(f'commit {head}, node {node}\n')
    words = [w.lower() for w in sys.argv[1:]]
    chosen = [m for m in MUTANTS if not words or any(w in m[0].lower() for w in words)]
    caught = 0
    for name, rel, old, new in chosen:
        path = ROOT / rel
        text = path.read_text(encoding='utf-8', newline='')
        edits = [(old, new)] if isinstance(old, str) else list(zip(old, new, strict=True))
        if any(text.count(before) != 1 for before, _ in edits):
            print(f'BROKEN  {name}: the planted text is not found exactly once in {rel}')
            continue
        try:
            changed = text
            for before, after in edits:
                changed = changed.replace(before, after)
            path.write_text(changed, encoding='utf-8', newline='')
            code, failed = run_tests()
        finally:
            path.write_text(text, encoding='utf-8', newline='')
        if code != 0:
            caught += 1
            print(f'CAUGHT  {name}')
            for t in failed:
                print(f'    by: {t}')
        else:
            print(f'MISSED  {name}')
        sys.stdout.flush()
    print(f'\n{caught}/{len(chosen)} caught' + (f' (of {len(MUTANTS)}, chosen by: {" ".join(words)})' if words else ''))


if __name__ == '__main__':
    main()
