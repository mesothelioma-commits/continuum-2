# Offline requalification after the gameplay audit

Implementation commit `baec2e15fda0a4adf219720702e60bd34cc10b7a` contains the [first fixes](remediation.md) and [follow-up](follow-up.md). The earlier reports describe the working tree at their respective dates. This record updates their reference and verification status.

## Reference and replay

The [documented source](../../docs/FEATURE-PARITY-MATRIX.md) was cloned at `67383a69bcd762fcce3e435f8f2b3c081781d5ff` with its parent into the separate sibling folder continuum-next-reference. The guard locked the tracked files read-only. The structural verifier matched all 480 blob IDs. All six Python guard tests ran against disposable clones. A sandboxed repeat failed during Git clone setup, so the recorded run used normal filesystem permissions. The checks include refusal of the protected path, workspace, writable files, wrong commit, local edits and configured protected roots.

The reference runner compared 53 families, 105 scenarios and 2,656 steps against existing fixtures without rewriting them. The register checked 263 distinct legacy operations. See the [guard and replay output](reference-checks.txt).

## Scope of verification

[Clean-checkout results](commit-ci.txt) include the passing CI marker for baec2e1, TypeScript, dependency boundaries, generated module checks, 749 passing Node tests and 195 passing Chromium tests. The three opt-in timing cases passed separately against the same application and package sources. No FSTDEP023 warning occurred. The sanitized log retains test names and totals. The seven phase checkers P03 through P09 each returned zero problems after the four tickets and seven gates were updated. The structural verifier counted 74 of 95 tickets and 10 of 19 gates verified.

|Scope|Evidence checked at the implementation commit|
|---|---|
|P03.3 and P03.5|Two-account isolation, sanitized telemetry, complete mock turns and clean checkout|
|P04.5 and P05.5|Concurrent tabs, mug transfer and restart, atomic module lifecycle|
|P06.5 and P07.5|Legacy replay, operation register and six-month callback restricted to one actor|
|P08.2 through P08.5|Context selection, revision checks, background work, 14 responsibilities with four cases each, planted defects|
|P09.5|Public closure propagation, private cause withheld and recovery across restart|

The [P08 mutation run](commit-mutants.txt) caught all 16 planted defects. Each group ran against the named test files in a disposable clone. The initial P08c run caught two of four. The partial-refusal mutation no longer matched its target and a second check prevented the single-site stale-write mutation from reaching a write. The updated [harness](../../tools/p05/mutants.py) targets the current refusal condition and removes both checks of the same source revision for the stale-write case. P08c passed on repeat with director and tracking parity tests. This proves detection of losing both checks together. It does not prove independent coverage of each check. No application changes followed the implementation commit.

The clean-checkout run uses tools/ci.sh and the repository lockfile. Git Bash initially selected Node 22 and stopped at its version check. A temporary Node 24.24.0 executable directory put Node 24 first for the tests. The system npm 11.6.0 launcher reported Node 22 during installation and printed engine warnings. Installation used the offline cache. The browser server uses separate synthetic storage and mock responses. Browser color and build warnings remain independent of AUD-15.

The phase checkers inspect their respective historical evidence files. The ledger keeps the prior records for unchanged criteria. The new evidence is shared across the reopened gates. The Docker Compose configuration validated locally. The earlier [P03.2 Compose result](../P03/P03.2-compose.txt) remains the container evidence. Docker Desktop was stopped and the script's fixed port was occupied by the user's playtest. No Compose stack was started or removed. Earlier performance measurements and mutation results outside P08 are historical.

## Running installation

Only the public liveness and capabilities endpoints on the local playtest were queried. Liveness returned ok. The build label was dev. The installation folder suffix 1165b14 matches an ancestor eight commits before the tested implementation, but a folder name does not establish the running code. No production version, gameplay incidence or live acceptance is inferred.

No SSH host was configured through CN_HOST. The approved copy script queries chats and messages, while 2.0 uses stories and messages. Do not point the legacy workflow at a 2.0 store. Real-data verification requires an identified target and an approved copy process for that schema. No remote installation, personal story, provider or live database was used.
