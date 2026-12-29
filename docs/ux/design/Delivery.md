# Implementation sequence and exit criteria

At the inspected revision P09.5 had passed and the UI work was planned. Read CLAUDE.md, docs/DEVELOPMENT-ROADMAP.md, docs/ARCHITECTURE.md, docs/PRODUCT-REQUIREMENTS.md, the current phase specs, decisions and registers/backlog.json again. Check git status and HEAD, including P04 and P08 dependencies and any subsequent changes. Preserve existing tests and repository boundaries. Record substeps below under their parent in evidence or issues.

## P10.1   /   Ship a thin working Story path first

1. Baseline login → list → open the mug story → write → submit → receive → reload. Capture current browser assertions and selectors. Keep the current client available as a temporary fallback during integration.
2. Add semantic tokens, focus management, responsive shell and an identity-bound story session around the existing client. Keep a single transcript and composer instance through layout changes. Move navigation and inspector outside that subtree. Wire status and real connection indicators. Resolve a missing snapshot with explicit loading, unavailable or access-denied UI.
3. Exercise a second identity with disjoint records before adding caches. Preserve the first writer’s private draft in its own context where authorized. Test switching during an in-flight stream. Verify zero leaked text, labels or stale callbacks.
4. Demo typing, scrolling back, opening the mug, folding, returning, submitting once and reloading. Include mobile, keyboard only, denied storage, dropped acknowledgement, expired session and stale head. Require one committed consequence and intact subsequent text. Prototype geometry remains an early comparison. Track hardware gaps.

## P10.2   /   Complete the playable workspace

Build in small reviewable slices. First edit, revision history, restore, delete, alternative, fork, continue and stop. Then add Character and Inventory together and prove the same mug record through list and photo views. Add Phone and Relationships, then Journal, Map and World, then Assets and Home management. In parallel with relevant screens define character card, persona, preset and redacted prompt views. Follow Screens.md and all 20 gameplay journeys. Use the P10.3 preview and recovery primitives before enabling consequential controls.

Every mutation needs a real validated path, pending state, receipt, cancellation semantics and undo or explicit recovery policy. If the operation cannot be reversed, explain before commitment and record a gap against the undo criterion. Never create client-only success. Keep unsupported capabilities unavailable with a reason, an issue and an affected acceptance ID.

## P10.3   /   Correct a discrepancy without JSON

Prove a wrong holder can be traced from the story, compared with dated evidence, corrected by an authorized actor, previewed and committed once. Ownership stays intact. Reopen the source, inspect the prior revision and undo through the engine. Repeat with a competing edit and a restricted player. Test retry after expired preview, inaccessible source and lost receipt. Complete the equivalent review flow for held narrator changes.

## P10.4   /   Onboard and personalize

Offer an isolated synthetic tutorial without credentials or model calls. Teach reading the time, custody, private information, corrections, recovery and resume. Label mock and live modes continuously. Exit tutorial without copying fixture state. Show account, device and campaign inheritance, preview, reset and undo. Test all themes, three prose colors, layout import and master mute. Test owner-only administration with route and API denials. Maintain provider independence and separate fictional money from real provider cost.

## P10.5   /   Decide the gate

Account for all thirteen destinations, linking actual P12 dependencies for deferred studios. Verify the four parent tickets and ledger dependencies. Resolve blockers or leave the gate open. Follow qa/Validation.md. Update affected parity rows and write a dated handoff in handoffs/. Store readable evidence under evidence/ and accepted decisions under decisions/. Use planned, active, blocked, verified-offline or verified-live with tested commit and relative evidence paths in a follow-up ledger change. Reopen affected gates on drift.

## Reversible rollout

Use a development-only shell switch until parity is demonstrated. Keep one session owner and one command pipeline across both renderers. Disable an offending extension first, then an affected surface, then the new shell. Stop new writes during transition, settle or preserve pending IDs, flush scoped drafts and reload an authorized snapshot. Restore the prior compatible reader without replaying requests. Never revert committed fiction by rolling back UI code. Test downgrade against a disposable copy. If the older reader cannot understand a newer draft or command record, preserve it, offer private recovery and block unsafe downgrade. Record trigger, affected version, restore steps, verification and remaining loss risk for each slice.
