# Original pack integration

Local development after the archived P15 and P17 runs. [User guide](../../docs/STORY-PACKS.md). The historical dashboard stays tied to its original commit. New reports require the original source tests as well as the earlier synthetic lifecycle controls.

- [Module tests](../../packages/modules/test/packs.test.ts) verify 25 original file hashes, versions, independent activation, option alternatives, withdrawal and combined replay with all four platforms.
- [Server tests](../../apps/server/test/packs.test.ts) exercise authorization, retries, stale heads, native actions, registered channel protection, character limits, lore and scripted model input before and after disabling packs.
- [Workspace test](../../apps/web/test/packs.spec.ts) enables Vices, reloads, adds a draft and disables the pack.

Run `node --test packages/modules/test/packs.test.ts apps/server/test/packs.test.ts` and, from apps/web, `npx playwright test packs.spec.ts --project workspace --trace off`. These passed locally with synthetic data. A first digest test incorrectly removed the final newline from each embedded source before hashing. The test now preserves that byte. No expected digest changed.

Behavior review remains open for scene inference, character decisions, multi-turn interactions and host-specific behavior. This does not close P15.5, requalify P16 or replace the P17 release decision. No live model, campaign, device, screen reader or remote installation was used.
