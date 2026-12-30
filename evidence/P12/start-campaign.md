# Start Campaign implementation ledger

Local work, 2026-12-29. This extension to P12 is pending release verification. It does not satisfy outstanding phase gates or change earlier commit evidence.

| Acceptance items | Evidence |
| --- | --- |
| 1-6, 26 | apps/web/test/launch.spec.ts imports and approves the synthetic fixture, starts through Studio, Home and Library, chooses an alternate configuration, checks separate URLs, uses Start Again, inspects and discards a test and builds an open-ended edition. |
| 5-12 | apps/server/test/launch.test.ts checks the initial transcript and native state, role choices, locks, persona selection, cast, starting items, accounts, schedule, rule data, operation references and scoped knowledge. |
| 13-17 | Scripted turn and tracking, persistent store reopened and clock advanced, fresh ids and clocks, template equality, edition update and old opening retained. |
| 18-20 | Missing clock, checksum failure, failure after insertion, same-key replay. |
| 21 | apps/server/test/campaign.test.ts and apps/web/test/campaign.spec.ts cover limited scenarios and rehearsal. |
| 22 | Synthetic large launch adds 128 places, 760 items and 450 facts. This checks bounded initialization, not a device latency guarantee. |
| 23-25 | Matched read-only world and unrelated join refusal, shelf and story redaction, raw export denial, author-only inspection, branch choices, restart, discard and promotion. |

[Setup at 390 CSS pixels](campaign-setup.png) and [authored opening](campaign-opening.png) use only the synthetic [example file](../../fixtures/clock-shop.campaign.json). The first browser run expected the desktop Modules link at phone width. The journey now uses More. Screenshot review also led to a sticky action bar and hiding regeneration for the authored reply.

## Verification

* npm test passed 728 tests. Playwright with trace off passed 194 and skipped the opt-in 20, 1,000 and 10,000 turn measurements. The full runs began before the final guard against joining a campaign world from ordinary story creation.
* After the guard, node --test apps/server/test/launch.test.ts apps/server/test/campaign.test.ts passed all 11. This includes a macro advancing time followed by a scripted turn that marks the conditional rule as seen.
* Local checks include typecheck, import boundaries, module generation check and kit verification. No clean-checkout CI on uncommitted changes. No real provider, physical device, assistive technology, production or nondeveloper exercise. The privacy assertions cover specific projections and do not certify every possible authored command, prompt, multiplayer or export path.
