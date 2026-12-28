# Behavior inventory and parity decisions

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Immutable reference

[Continuum Next 0.99.160](https://github.com/Mesothelioma-Commits/continuum-next/tree/67383a69bcd762fcce3e435f8f2b3c081781d5ff) at `67383a69bcd762fcce3e435f8f2b3c081781d5ff`. A GitHub comparison against the verified .159 tree updated 22 paths. Verified 480 Git blob IDs locally. On Node 24.24.0, the reference suite passed 1,188 tests with zero skips. This is a baseline observation. No v2 implementation or completed parity is implied.

| Register in registers/ | Coverage | How to finish it |
| --- | --- | --- |
| source-index.csv | 480 tracked paths and Git blob identifiers | Trace every source, test, document and asset to a target or retirement decision |
| features.csv | 57 declared features with legacy status, gaps and prior tests | Assign a behavior owner and real evidence. Verify even entries marked existing |
| operations.csv | 263 registry handlers, 162 model-eligible in v1 | Assign target name, source rights, positive, refused and replay cases |
| packs.csv | 25 packaged JSON artifacts | Test dependency resolution, install, version update and rollback for each variant |
| tests.csv | 196 top-level test files | Expand into individual behaviors and port intent, including generated cases |
| historical-scenarios.csv | 95 issue-derived obligations from available audits 3–6 | Test the old trigger and adjacent cases. These are historical, not current findings |
### Legacy operation distribution

| Proposed migration family | Handlers | Eligible in v1 |
| --- | --- | --- |
| economy-property | 30 | 21 |
| geography-space | 9 | 6 |
| health-physiology | 18 | 6 |
| items-vehicles | 23 | 16 |
| knowledge-social | 34 | 23 |
| media-business | 68 | 47 |
| people-autonomy | 39 | 18 |
| rules-progression | 22 | 10 |
| time-environment | 14 | 12 |
| world | 6 | 3 |

The feature file records 34 existing, 22 partial and one missing legacy entry. These classifications are historical declarations. A missing extension-worker optimization requires evaluation, not an automatic mandate. The feature register does not exhaust the product. Add journeys from the source index, both interfaces, docs, settings, commands, real exports and user playtests. Field hints in operations.csv come from generated source analysis and are not an authoritative runtime schema. Deny new model permissions until separately reviewed.

### Comparison protocol

Pin the source and target build. Use identical inputs, fixtures, clocks, external completion envelopes and random outcomes. Map identities by origin and explicit correspondence, never by current text alone. Compare ordered effects, balances, relationships, holders, facts by audience, claims, refusals, checkpoints, review entries and visibility. Normalize only documented incidental data. Never regenerate the expected outputs after a failure without an approved behavioral explanation.

Each row needs preserved, redesigned, superseded, retired or unresolved disposition. Capture the old observation, intended v2 behavior, evidence path, reviewer, host and decision date. Redesigned flows require equivalent outcomes. Supersession and retirement require explicit owner acceptance. Known defects become negative tests. Do not reproduce a defect merely to match v1. Do not carry over Economy-specific restrictions. The old cost telemetry and provider controls remain useful.

### Clients and the legacy host

The native web app is the only required client ([ADR-0002](../decisions/ADR-0002-standalone-app.md)). Everything a player did inside the SillyTavern extension is either native behavior of the app or retired with that integration ([registers/host-dependencies.csv](../registers/host-dependencies.csv)); SillyTavern material reaches v2 only through the optional read-only importer. Two tabs or devices on one story need the same state authority, turn revisions, corrections, narratives and permission semantics. Parity is proved against frozen legacy observations, not a running legacy host.

## As built (P06)

The comparison protocol above is implemented as differential scenarios (see [MODULE-DEVELOPMENT-GUIDE](MODULE-DEVELOPMENT-GUIDE.md), "As built (P06.1)"): `parity/<family>.json` holds the steps, `fixtures/parity/<family>.json` what the pinned legacy engine did with each, and `packages/modules/test/parity.test.ts` checks v2 against it step by step, by names, with a replay of every scenario. `registers/operations.csv` records, for each legacy operation done, the v2 command, the model permission (as v1 unless reviewed), the tests and the disposition.

| Family | Legacy operations | Scenarios | Steps | Deliberate differences |
| --- | --- | --- | --- | --- |
| geography | place.add, place.set, place.remove, door.set, map.set | 4 | 56 | An unknown street kind is refused, not turned into "street". Recorded with place 1.2.0 (one name per world, as v1); place 1.3.0 also allows equal names under different parents (audit A07, G07) |
| spatial | scene.set, pos.set | 5 | 83 | An unknown scene place is refused, not made up; a model's walk through a locked door and a take from beyond a seat's reach are refused at once (v1 held them for Review in the tracker) |
| inventory | item.add, item.move, item.set, item.lend, item.return, item.split, item.merge, item.remove | 5 | 96 | A model naming a thing the story already has is refused with that thing as the candidate (v1 moved it silently) |
| clothing | wear.set, wear.off, outfit.prefer, outfit.config, outfit.pick, outfit.tried, outfit.shown | 4 | 60 | None |
| time | clock.advance, clock.set, clock.pause, event.add, event.set, timer.start, timer.stop | 4 | 69 | Advancing nought minutes, setting the clock before the story began and a 0-minute timer are refused (v1 accepted or adjusted them) |
| waiting | await.add, await.done | 2 | 32 | v1's signed shift, which put some 8 AM replies before 8, is fixed |
| calendar | calendar.add, calendar.set, climate.set | 3 | 29 | An unknown place, a model naming a new day, and a chance of rain over 1 are refused (v1 dropped, ignored or clamped them) |
| environment | weather.set, light.set | 2 | 22 | None |
| knowledge | fact.add, fact.reveal, fact.set, fact.remove, fact.change, belief.set, belief.drop, belief.confirm, privacy.set | 4 | 87 | A model's core tag is refused (v1 dropped it silently) |
| memory | memory.add, memory.set, memory.remove, memory.policy | 1 | 32 | None |
| relationships | rel.set, rel.add, rel.status, rel.keep, milestone.config, milestone.add, milestone.remove, love.config, love.set | 2 | 50 | A since or a milestone time that is not a time is refused |
| consent | deal.*, limit.set, limit.remove, stance.set, stance.shift, push.record, permit.add, permit.use, permit.end | 3 | 87 | A model can never mark a cancelled agreement done (v1 allowed it on replay) |
| texting | text.add, text.read | 1 | 19 | A text over 600 characters is refused, not cut |
| body | meter.define, meter.add, meter.set, upkeep.config, mark.add, mark.clear, cycle.set, cycle.start | 4 | 87 | Naming a cycle that does not exist is refused (v1 made a new one) |
| fluids | fluid.set, fluid.release | 1 | 27 | None |
| intimacy | body.set, anatomy.set, physical.config, contact.set, contact.end, act.set, act.end, bed.config, bed.profile, bed.reveal | 3 | 102 | A recovery past 240 minutes, and a model's touch between people apart, are refused (v1 clamped it, or moved the player) |
| substances | substance.define, substance.use, substance.stock, substance.set, substance.config, substance.profile | 2 | 67 | Levels are substance's own, not also meters |
| money | account.add, account.set, money.tx, debt.set, debt.remove, money.split, account.grow, bill.set | 5 | 99 | "" clears an owner, account, debt or due time (v2 takes no nulls); numbers must be numbers |
| work | job.add, job.set, job.take, job.leave, job.shift | 2 | 41 | Pay is posted through money, never written by work |
| prices | price.set, venue.offer, venue.set | 1 | 24 | Creator gear on a venue's list waits for the media modules (P06.4) |
| orders | order.add, order.set | 1 | 21 | An order is found by its id or its first thing's name (v1: id only) |
| businesses | business.add, business.set, business.buy | 1 | 32 | An unknown place is refused (v1 left it empty without a word); naming a business to fans waits for P06.4 |
| gear | gear.define, gear.fit, gear.set, gear.fill, gear.service, gear.use | 2 | 58 | Readings a profile does not have, and an outcome other than good or botched, are refused (v1 dropped or kept them) |

Also redesigned on purpose: a name two records share never picks one (v1 guessed by who was near), and ids are the engine's (v1 accepted an id field).
