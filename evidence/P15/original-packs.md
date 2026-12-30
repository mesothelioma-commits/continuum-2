# Original pack integration

Local development after the archived P15 and P17 runs. [User guide](../../docs/STORY-PACKS.md). The historical dashboard stays tied to its original commit. New reports require the original source tests as well as the earlier synthetic lifecycle controls.

- [Module tests](../../packages/modules/test/packs.test.ts) verify 25 original file hashes, versions, independent activation, option alternatives, withdrawal and combined replay with all four platforms.
- [Server tests](../../apps/server/test/packs.test.ts) exercise authorization, retries, stale heads, native actions, registered channel protection, character limits, lore and scripted model input before and after disabling packs.
- [Workspace test](../../apps/web/test/packs.spec.ts) enables Vices, reloads, adds a draft and disables the pack.

Run `node --test packages/modules/test/packs.test.ts apps/server/test/packs.test.ts` and, from apps/web, `npx playwright test packs.spec.ts --project workspace --trace off`. These passed locally with synthetic data. A first digest test incorrectly removed the final newline from each embedded source before hashing. The test now preserves that byte. No expected digest changed.

Behavior review remains open for scene inference, character decisions, multi-turn interactions and host-specific behavior. This does not close P15.5, requalify P16 or replace the P17 release decision. No live model, campaign, device, screen reader or remote installation was used.

## Verification ledger

Verified offline at 37542dd5fe9b5c446d85885fafecb08397b554a9. [Selected clean CI lines](original-packs-ci.txt) cover the source, replay and lifecycle controls for all 25 editions, server behavior and the workspace journey. Node passed 721 tests. Chromium passed 192 cases and skipped three optional long-story timing measurements. Type checking, import boundaries, generated references and kit structure passed.

The default clean CI did not request P15_TRACE. Collecting a dashboard from that log stopped on the missing audience comparison. A separate run with P15_TRACE=1 passed all 89 tests across the four parity suites and emitted 105 comparisons. The source verifier checked 1,188 cases in 196 files and 25 pack projections. The separate runs are not a combined traced CI artifact. The P15 dashboard remains historical. No planted fault batch or phase gate was rerun for this addition.
