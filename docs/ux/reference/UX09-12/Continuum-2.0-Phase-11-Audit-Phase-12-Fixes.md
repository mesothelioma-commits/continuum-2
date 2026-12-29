# Continuum 2.0 · Harbor Lights
## Phase 11 validation audit and Phase 12 remediation

**December 28, 2026** · [Private interactive prototype](https://continuum-harbor-lights-ux8.steelyflamingo9.chatgpt.site)

**Recommendation.** Continue prototype playtesting with the published revision. Hold physical-device sign-off and production readiness open. The audit found no remaining failure in the repeated automated model checks. Other work remains unverified.

| Result | Scenarios | Interpretation |
|---|---:|---|
| Pass | 29 | Expected result observed at the scope listed in the CSV. Some checks exercise model and rendering functions only. |
| Blocked | 5 | T03, T05, T11, T13 and T15 have partial evidence or require additional environments. |
| Untested | 1 | T14 needs a full hour of active play and memory observations. |

The companion CSV lists all 35 approved scenarios. The 18 rows with a severity refer to affected scenarios. Some share one underlying cause. Ten carry P1 and eight P2. These counts are not independent defect counts.

### Builds and methods

- Baseline source 410fdcb, retrieved from the existing private Site. Published revision 17d8d51d5d2bbabc578ac24584a5c1145bbc0985. Deployment succeeded with the prior owner-only audience.
- Compared model callbacks and generated screen markup on the two builds. Eight of 22 checks failed on the baseline. All 22 passed on the revised source, including two additional checks for time skips and inaccessible layers. Five separate storage and import checks passed. The Site source includes tests/check.cjs, tests/cases.js, tests/storage.cjs, tests/storage-cases.js and tests/measure.cjs.
- Used managed Chrome on Linux for interface checks, with test storage keys separate from the normal campaign. The initial layout measurement used the existing Phase 10 preview. The later QA fixture used synthetic content. The published build uses the original storage keys. No live payments, AI calls or real messages were involved.
- Browser results include targeted activation of named controls and simulated widths. The browser version was not captured. No volunteer sessions were conducted. No claim of formal accessibility conformance is made.

### What changed

| Area | Original behavior | Published change |
|---|---|---|
| Save ownership | Two tabs could replace the same browser save. | One active editor per origin using Web Locks. A second tab pauses. Without locks, changed storage is detected before saving. That fallback cannot guarantee atomicity. |
| Failed saves | A failed write could still leave the composer empty. | Preserve an unsaved action, show a persistent failure notice, offer recovery export and retry. Muting optional alerts does not suppress save failures. |
| Reading and writing | The passage toolbar competed with prose. Some reflows moved the reader away from the latest passage. | Move secondary actions into Actions during compact typing, bound editor height, preserve the reading position and restore selection. |
| Input and accessibility | The expanded editor had incomplete composition handling. Some controls lost focus or had mismatched labels. | Guard both editors, restore matching control focus, align the scene name, announce completion, report prose contrast and reset colors separately. |
| Profiles and inventory | The current layer lacked a direct link. A valid loan prompted a review. | Link the precise clothing item, show the evidence for Robin’s observation and keep holder separate from owner. Reject unavailable container destinations. |
| Plans and travel | Jo’s agreement lacked a conversation link. Pier warnings did not reach a saved route or plan. | Link the proposal, save a pier route and carry closure corrections through Map and Calendar. |
| Time | A large time skip stamped scheduled events with the end of the skip. | Process events in chronological order. A 45-minute skip from 9:40 PM records publication at 10 PM and settlement at 10:15 PM. |
| Journal and Story | Only the first 30 timeline rows were searchable. The entire story was rebuilt for each reply fragment. | Filter before paging, retain a return action, show 60 turns per page and update the streaming turn separately. |
| Assets and import | Missing imagery removed scene shortcuts. Duplicate imports did not identify collisions. | Provide labeled text routes to the mug, key and ferry. Identify collisions and missing media before import, with separate copy IDs. |

### Short-cover evidence

390 × 560 CSS pixel preview, one-line editor, 18 px default prose and visible bottom navigation. The revised example ended with a three-line reply. Counts change with sentence length, paragraph spacing, font and scroll position.

| Simulated keyboard | Story viewport | Baseline space above passage controls | Revised full lines of latest reply |
|---|---:|---:|---:|
| Closed | 399 px | 351 px | Full reply, toolbar retained |
| 220 px | 179 px | 131 px | 3 plus earlier text |
| 260 px | 139 px | 91 px | 3 plus earlier text |
| 300 px | 99 px | 51 px | 3 |
| 340 px | 59 px | 11 px | 2 |

The change recovers **48 px inside the reading area** during compact typing. It keeps the original viewport size. With a tall keyboard the draft itself scrolls. The expanded editor remains available. At 340 px with a longer draft there is still little room to read.

The first five-cycle test retained text but drifted up to 450 px from the latest passage. After the fix, ten closed → open → closed cycles retained a two-paragraph selection including punctuation and emoji, with zero measured gap from latest. The last five cycles included an open source panel. A stopped reply survived refresh and resumed once. A secondary Chrome tab showed the editing lock.

### Long-story evidence

The synthetic fixture held 10,000 short turns at 14-minute intervals over approximately 97 days. Chrome found the lighthouse passage at turn 15 from a full-history search, restored it after refresh and retained the query on return. A draft at turn 10,000 survived reload from Short cover into Fold open. The fixture was removed before publication.

The following times are the 95th percentile of 30 Node 24 samples per workload, in milliseconds. One warm-up preceded each sample group. The measurements exclude paint, interaction latency, local disk writes, image decoding and network time.

| Turns | Story markup before → after | Inventory markup before → after | Timeline markup before → after | Save serialization before → after |
|---:|---:|---:|---:|---:|
| 5 | 0.078 → 0.042 | 0.085 → 0.061 | 11.241 → 0.427 | 0.046 → 0.030 |
| 1,000 | 4.264 → 0.182 | 0.074 → 0.065 | 3.991 → 0.445 | 0.475 → 0.727 |
| 10,000 | 33.989 → 0.435 | 0.067 → 0.088 | 4.190 → 0.576 | 6.318 → 10.495 |

Story work fell because the new renderer builds a bounded page. **Full-save serialization remains a scaling risk.** It was slower in this 10,000-turn run. The changes reduce scroll and streaming writes but still store a full local snapshot. Long prose and private media can exceed local storage. Keep exports and consider incremental storage before production.

All six default palettes were checked numerically for plain prose, dialogue and action text against their Story surface. Minimum ratios were Graphite 11.20, AMOLED 13.23, Light 6.50, Contrast 12.45, WarmPaper 7.21 and Monochrome 13.66. Custom photographs, overlays and every native widget were not measured.

### State coverage and limits

| State | Evidence collected | Remaining gap |
|---|---|---|
| Normal | Character, custody, phone, maps, clock, ledger and journal scenarios | Additional campaign rules |
| Loading | Turn acknowledgement, writing and queued media | Real provider wait and cancellation |
| Empty | Empty composer and isolated fresh state | Every empty list and all missing metadata |
| Offline | Separate drafts, simulated disconnect, reload and single delivery | Real browser network loss and server acknowledgement |
| Unavailable | Inaccessible clothing and missing image routes | Full unavailable-action inventory |
| Refused | Robin declined a mug request and custody stayed unchanged | Server permission refusals |
| Conflict | Second editor blocked, stale write rejected | Concurrent remote edits and every review component |
| Partial | Interrupted reply resumed; uncertain job reconciled | Partial multi-record server commit |
| Error | Forced storage failure, invalid preset, warning, retry and recovery JSON | Native disk exhaustion and malformed-file corpus |

### Open verification work

1. **T03 and T05** · Test the Galaxy Z Fold 8 Wide with Samsung Keyboard, enlarged keys, IME and voice input. Include one-handed and two-handed play. Run keyboard traversal and announcements with NVDA, TalkBack and VoiceOver. Include 200% zoom, reduced motion and enlarged text.
2. **T11** · Restore a real browser download in an independent clean profile. The automated test used JSON and an isolated in-memory destination. Compare private assets, notes, draft, branch, ledger and item paths.
3. **T13** · Collect 30 end-to-end samples per workload and device. Compare typing against 100 ms, common panels against 250 ms and warm resume against two seconds. Repeat with realistic long prose, attachments and 100 contacts.
4. **T14** · Run 60 minutes of active reading, composing, folding, navigating and opening media. Capture responsiveness and retained memory at the beginning, midpoint, end and after cleanup. No hour-long run is claimed.
5. **T15** · Complete the component-by-state matrix using the missing service fixtures. Keep synthetic outcomes separate from live integrations. Recruit the owner and four volunteers for the planned usability study.

**Recovery.** If the second-tab notice appears, close the previous editor and choose Check again. If the tab contains unsaved work, export it before reloading. Keep the recovery file private. It can contain player notes and media. Existing saves remain browser-local.
