# Continuum 2.0 independent development audit

27 December 2026 • [Reviewed commit ce9ebc9](https://github.com/Mesothelioma-Commits/continuum-2/tree/ce9ebc9ad2166c9d2b5f292788f75a337bda694c) • [Roadmap](https://github.com/Mesothelioma-Commits/continuum-2/blob/ce9ebc9ad2166c9d2b5f292788f75a337bda694c/docs/DEVELOPMENT-ROADMAP.md)

**Recommendation — retain the architecture, reopen the affected history and gameplay checks, then continue P06.2.** Claude has built a functioning standalone foundation with substantial tests. The highest risks concern whether a command lands on the intended branch, whether a committed turn can later look discarded, and whether gameplay commands agree with the engine's own observations. These are cheaper to fix before scheduled consequences and money depend on them.

## What the evidence supports

I reconstructed a pinned source snapshot through GitHub from the root commit and changes since then. The single comparison and a split comparison agreed on paths. All 320 downloaded files matched their returned Git blob identifiers, including after running tests. The ledger has 17 distinct verification commits for 31 tickets. All are ancestors of the reviewed revision. GitHub reported a successful push workflow at that revision. This establishes provenance and test status, not independent sign-off on every claim.

| Phase | Audit disposition |
| --- | --- |
| P00 | Retain. P00.5 records the owner's second run after an earlier blocker. Its dated handoff still says blocked. Reconcile the handoff. I did not repeat the physical restore. |
| P01 | Retain. Register checks passed, including 480 legacy files, 12 later file deltas, 177 journeys, 44 settings, 263 operations, 25 packs and 95 historical scenarios. Classification is complete within this inventory. The feature and journey registers still label all 57 and 177 rows unverified. |
| P02 | Retain decisions. The native app, SQLite with one writer, React and an independent protocol client are recorded decisions. The checker remains experimental. A15–16 limit what its passing tests prove. The risk register identifies 18 release-blocking classifications among 24 records, including already decided entries. |
| P03 | Keep the working build. Reopen interrupted-turn recovery under A04. Fresh native boot and multi-tab flows passed. Tests use a mock. The server config wires a mock or no provider. Real AI belongs to P08. |
| P04 | Reopen affected criteria and repeat the gate. Happy-path history, checkpoints, leases, restarts and tab synchronization pass. A01–05 and A08–11 expose omissions in branch addressing, receipts, delivery, import identity and derived data. |
| P05 | Retain the module architecture and passing lifecycle tests. Recheck P05.2 after A01. Require G07 in the current place module before expanding content. |
| P06 | Only P06.1 is marked verified. Owner review is pending in the evidence note. Keep the four passing parity families. Reopen P06.1 for A06, A07 and A12. The register marks 22/263 legacy operations parity-verified and 241 mapped. This is early coverage. |
| P07–18 | All 60 tickets planned. Memory, real narration, simulation, full UI, multiplayer, authoring, integration, migration, parity and release qualification remain future work. No release recommendation. |

The original repository kit at 8203353 already included ADR-0001. Versus that baseline, ticket wording changed for P02.3, P10.2, P13.1, P13.2, P13.5, P14.1, P14.3, P15.1, P15.3 and P16.5. These changes implement the standalone direction and retain optional one-way conversion. I found no reason to reinstate a live SillyTavern dependency. ADR-0001 records broader provider support and optional owner-set spending limits disabled by default. This supersedes the earlier VeniceAI-only proposal. No economy preset is required. This review accepts recorded decisions as project direction without independently confirming the conversations behind them.

## Findings and repair sequence

See findings.csv for all 16 findings, source locations and individual acceptance criteria. The failing probes cover seven high-priority cases, seven medium and two prototype prerequisites. Priority reflects urgency to the next work, not incident severity. These are deliberately selected counterexamples, not a failure-rate estimate. A10 and A14 in particular concern intended behavior that needs an explicit policy. Import probes call an internal helper. No live migration was attempted.

1. **Branch and command identity — A01, A02, A08, A09, A10.** The staged turn document requires a branch ID. Ordinary wire requests carry a sequence like s0, while application code resolves the current branch. A change prepared on a parent committed to the newly selected child at the same sequence. The browser ignores same-sequence branch notices. Issue an opaque version or require the branch ID with the sequence everywhere, including drafts, previews and retries. Freeze it at submission. Resolve a prior receipt for its original authorized branch before consulting mutable content. Give forks command IDs and one transaction for creation, selection and notification. Verify a retry and a deliberately separate fork are distinguishable. The parent revision count probe uses the store to reselect the parent. Its selected text stayed intact.
2. **Turn finality — A03, A04, A11.** The test injected a thrown publication callback after the transaction. The result was both committed and discarded, with two saved lines. Narrow the discard path to uncommitted attempts. Replay durable notifications on reconnect. A separate interruption test got a duplicate acceptance with no running job. The client clears text on acceptance. Test restart with an offline tab whose stream missed the discard. A queued note also used the original reply after an edit. Require an explicit source revision and validity rules before memory consumes notes. These tests show possible inconsistencies, not observed production data loss.
3. **Current gameplay — A06, A07, A12.** Reuse the existing locked-door fixture. A model moved a mug to a character in a different building despite a definite negative reach answer. The validator requires the optional suggested solution as well as a negative answer. Separate the decision from the explanatory hint. A second Kitchen conflicts globally even under a different parent. Introduce versioned, parent-scoped naming and stable IDs with ambiguity handling. Fix count-neutral splits inside full containers. Keep legacy recordings and document intentional improvements. Never overwrite a golden file solely to make the test green.
4. **Import isolation — A05, A13, A14.** The database primary key includes story ID but lookup omits it. Scope it before further importing. Classify repeated IDs inside one batch, identical reimports, changed source content and ambiguous branches separately. Preserve original provenance. Complete the full G08 converter test in P14.
5. **Narrative validation — A15, A16.** The prototype's inverse diff turned ABC into BAC after adjacent deletions. Reverse application order when offsets tie. An empty audience still allowed an edit. Before P08, bind each citation to a resolvable, visible fact at its effective time. Repeat G01–04 through the actual application and SQLite path. Four G cases have prototype status only. G05–10 remain planned, including G06 and G07 assigned to already closed phases. Treat them as named acceptance obligations.

## Independent checks and limitations

- Node 24.24.0 and npm 11.21.3. Installed lockfile dependencies with lifecycle scripts disabled. The repository check passed both TypeScript builds, boundary checks, generated reference checks and 99 tests with no skips. Eight additional staged-turn tests passed.
- All nine browser tests passed on the real local test server with simulated replies. The system Chromium launcher lacked its binary. I used a temporary Playwright config with a separate Chromium executable from @sparticuz/chromium. No tracked file was edited.
- The structural verifier, P01–05 gate scripts and P06 register check passed. Gate scripts inspect recorded evidence. They do not re-execute every historical drill. The parity suite used committed recordings, not a newly launched legacy engine. I did not rerun the database bake-off, planted mutations, Docker deployment, production backup, paid model calls or personal data workflows. This is a code and functional review, not a production security certification.
- Long-story screening used a synthetic in-memory SQLite store, imported in 500-message batches, alternating 120 and 1,600 characters. One warm-up and 20 measured calls to viewStory per size. Nearest-rank p95 excludes rendering, network and provider time.

| Messages | Median | p95 | Candidate warm budget |
| ---: | ---: | ---: | ---: |
| 5,000 | 192 ms | 344 ms | 250 ms |
| 10,000 | 393.5 ms | 423 ms | 600 ms |
| 25,000 | 958.5 ms | 1,096 ms | 1,000 ms |

These samples are exploratory. They fall short of the roadmap's 30-run target-machine protocol. The view reads individual revisions and revision lists for every message, roughly 50,000 lookups at 25k, and inspects history multiple times. Try bulk fetching selected revisions and counts and paging history. Compare against unchanged output and cold replay. Measure event-loop delay and concurrent unrelated stories on Matrix. Do not use this result alone to replace SQLite.

## Reproduction and Claude Code instructions

Copy the two audit scripts into a disposable checkout root at the reviewed SHA. Use Node 24.24.0. No campaign files or credentials are required.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
node --test spikes/turn/test/*.ts
python3 -I tools/verify-kit.py
python3 -I tools/p06/register.py
node audit-bench.mjs
node audit-probes.mjs
```

The probe script intentionally exits 1 on this revision. It is a reproduction harness tied to the present API. Port each case to a permanent test with setup assertions before changing contracts. Match labels to IDs in probe-map.csv. Keep positive controls for authorized transfers, original-branch retries, unchanged imports and valid repairs. Update affected evidence and the live ledger in place, preserve older evidence and rerun dependent gates. Keep the historical P00/P01 work. Do not deploy or import personal saves as part of this repair pass.
