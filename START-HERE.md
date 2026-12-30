# Begin the rebuild

> **Historical instructions.** This page records the original rebuild kit. For the current app, use [local setup](docs/LOCAL-SETUP.md). For development, see [Contributing](CONTRIBUTING.md).

1. Extract the ZIP to a new directory. Open the inner Continuum-2.0 folder as the root of a fresh repository. Keep the current installation, original saves and legacy checkout outside this directory. Do not install this kit in SillyTavern.
2. Read [the project rules](CLAUDE.md) and [the phase plan](docs/DEVELOPMENT-ROADMAP.md). Run the first command below with Python 3.10 or newer. On Windows use py -3 if needed.
3. Provide a separate clean checkout or export of the reference commit identified in the [inventory guide](docs/FEATURE-PARITY-MATRIX.md). Use LF and original bytes. Run the second command with its path. A mismatch requires investigation. Use a disposable copy for legacy tests.
4. Launch Claude Code in the new root and paste the prompt. Retain the handoff between sessions. Give future sessions the most recent handoff and point them back to the ledger.

```sh
python3 tools/verify-kit.py
python3 tools/verify-kit.py --legacy ../continuum-next-reference
```

## First Claude Code session

> Read CLAUDE.md, README.md and the roadmap. Start with P00. Show the workspace and reference checks, then execute the earliest unblocked ticket and its acceptance checks. Keep going in dependency order through P02 as evidence permits. Document unresolved decisions and recommend a choice using prototype results. If the reference is missing, prepare verification and capture scripts and record the exact missing evidence. Keep gates open until proven. Update the ledger and write a session handoff. Leave production, real saves, provider accounts and remote repositories untouched.

## Subsequent sessions

> Read CLAUDE.md and the latest handoff. Validate the ledger, examine changes since the handoff, and continue the earliest unblocked phase. Build and test a complete slice. Update evidence, inventory rows and ticket statuses. Finish with the next command, remaining risks and any decision requiring the owner.

The default verifier checks planning structure. The legacy option checks the indexed file contents, ignoring additional files. Check Git cleanliness separately. The --release option also checks ticket closure. It cannot validate test truth, live approvals, registry parity or deployment readiness. Implement those gates as described in the testing plan.
