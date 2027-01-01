# Behavior inventory and parity decisions

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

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

The native web app is the only required client ([ADR-0002](../decisions/ADR-0002-standalone-app.md)). Everything a player did inside the SillyTavern extension is either native behavior of the app or retired with that integration ([registers/host-dependencies.csv](../registers/host-dependencies.csv)); old saves are not brought in ([ADR-0007](../decisions/ADR-0007-no-old-saves.md)). Two tabs or devices on one story need the same state authority, turn revisions, corrections, narratives and permission semantics. Parity is proved against frozen legacy observations, not a running legacy host.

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
| prices | price.set, venue.offer, venue.set | 1 | 24 | Which listed things are creator gear is kept by media (media.kitOffer, family sponsors) |
| orders | order.add, order.set | 1 | 21 | An order is found by its id or its first thing's name (v1: id only) |
| businesses | business.add, business.set, business.buy | 1 | 32 | An unknown place is refused (v1 left it empty without a word); naming a business to fans is media's (media.tag, family services) |
| gear | gear.define, gear.fit, gear.set, gear.fill, gear.service, gear.use | 2 | 58 | Readings a profile does not have, and an outcome other than good or botched, are refused (v1 dropped or kept them) |
| plans | plan.set | 1 | 23 | None beyond names and ids |
| hours | place.set (hours) | 1 | 22 | Opening hours are the hours module's (hours.set), not fields of a place |
| characters | char.add, char.set, char.move, char.profile, char.remove | 3 | 46 | By hand two people may share a name (v1 refused); an unknown place is refused (v1 made one up); someone who leaves takes their positions, lendings, place, meters and clothing records with them (v1 left dangling references) |
| residents | resident.add, resident.set, resident.note, population.set, population.meet | 1 | 31 | A resident walking into the scene keeps the record's looks unless the story writes others in the same answer (v1 kept the record's) |
| personality | trait.set, trait.remove, trait.core, trait.rules, trait.evidence, drive.set, drive.shift | 1 | 34 | None beyond names and ids |
| goals | goal.set, offscreen.add, offscreen.reveal | 1 | 35 | The planner that acts on a goal off-screen is goal 1.1.0 (P09.2) |
| profiles | npc.config, npc.profile, npc.tried, person.config, person.set, person.tried, persona.config, persona.set, persona.tried, persona.suggest, persona.answer | 1 | 42 | The writers that fill profiles are model calls (P08.4) |
| stories | thread.add, thread.set, slip.add | 2 | 41 | The engine gives a thread its id (v1 took one from the operation when free) |
| world | city.event, news.add, world.claim, citylife.start | 2 | 29 | Sharing the world between stories is in the application (P09.3) |
| words | voice.set, voice.tic, narration.set, notes.set, game.hand | 1 | 31 | Dealing a hand with the table's button waits for the game screens (P10.2) |
| rules | rule.set, capacity.set, macro | 3 | 53 | A happening is all or nothing (v1 applied what it could); the rule pass is rules.run, one rule at a time; the story pack evaluator handles its own option and scene conditions. General rule conditions on a cast remain separate |
| skills | skill.set, skill.practice, task.define, task.do, habit.set, habit.done | 1 | 33 | A repair by hand practises through the meter, so it is not in the skill's log; a job does not wear gear by miles or days (both owned by P15) |
| travel | travel.map, travel | 2 | 47 | A vehicle's fuel, odometer and wear go through gear 1.1.0 (gear.drive). 1.1.0 adds trips under way and lines that can close; the old engine has neither |
| encounters | encounter.config, encounter.end | 1 | 41 | The roll after each turn is the engine's encounter.pass |
| outlets | outlet.add, outlet.set, outlet.metric, outlet.payout, project.add, project.set, project.asset, project.record, project.release, sale.record | 1 | 59 | A payout lands through money.credit, shared out by an income split as in v1; no settle hour is "" (v1: null) |
| gallery | media.add, media.set, media.copy, media.send, media.upload, media.delete | 1 | 41 | None beyond names and ids |
| cameras | camera.set | 1 | 44 | The camera pass runs as media.cameras after each turn (the turn pipeline, P08.3) |
| audience | audience.config, project.quality, kit.set | 1 | 39 | None beyond names and ids |
| marketing | marketing.config, promo.run, social.join, social.set, social.leave, ads.set, ad.run | 1 | 56 | An ad is paid by a money.post from the paying account, the balance checked first as in v1 |
| fans | fans.config, fans.read, comment.add, fan.rename, message.add, fans.focus, fan.dm, fan.block, fan.person, fans.draft, comment.set, message.reply, request.offer, request.answer, request.move, request.deliver | 1 | 74 | A fan's handle is linked to a person in media only (v1 also wrote it on the character); a thread's touched time is the moment of the change |
| platforms | platform.define, platform.channel, platform.config, platform.enable, tube.browse, tube.watch, tube.stop, live.start, live.end | 1 | 62 | None beyond names and ids |
| postplan | post.plan, post.bank | 1 | 33 | None beyond names and ids |
| autopilot | autopilot.set | 1 | 18 | A queue item's operations are kept as v2 operations; the plan runs with the engine's pass after each turn (P08.4: media/plan.ts); only answering fans in words asks a model. Differences: a queued item goes with today's price; a call moved to tomorrow is asked again when it is due; the crew member's mention counts only if they were there |
| sponsors | sponsor.add, sponsor.forgive, sponsor.offer, sponsor.accept, sponsor.decline, sponsor.counter, sponsor.deliver, kit.buy | 1 | 61 | A sponsor's own offer names its real reply-by date (v1 named a later one); which listed things are creator gear is kept by media (media.kitOffer) |
| shoot | shoot.plan, shoot.start, shoot.beat, shoot.mark, shoot.retake, shoot.ooc, shoot.offscript, shoot.wrap, shoot.edit, shoot.concept, shoot.scoring, shoot.drop | 1 | 84 | None beyond names and ids |
| services | service.list, service.use, service.reply, business.tag | 1 | 69 | Naming a business is media's (media.tag), and the business counts who came (business 1.1.0); the story a listing came from is a field; listings and answers are carried between stories as world publications (P09.3) |
| timepass | (time passing: item.add, item.move, upkeep.config, clock.advance) | 3 | 42 | Something put away stays put (v1 set down a put-away cup after 30 minutes and left it marked put away) |

## As built (P07)

| Family | Legacy behaviour | Scenarios | Steps | Deliberate differences |
| --- | --- | --- | --- | --- |
| senses | (perception: physicalPass, canSee, contact reveal; run as senses.look, senses.feel and the touch hook, with knowledge and memory 1.1.0 and senses 1.0.0, `"bundle": "P07"`) | 2 | 38 | Who knows each fact is compared as well (the `knows` observer); a fact taken out by hand is not learned again by looking |

Retrieval is not compared step by step: v1's ranker was run in shadow at 68% precision on its corpus, and v2's is scored on its own made-up six-month corpus instead (`evidence/P07/P07.3-eval.txt`). The turn running the sight pass after each reply is P08.3 (`evidence/P06/follow-ups.md`).

## As built (P09)

| Family | Legacy behaviour | Scenarios | Steps | Deliberate differences |
| --- | --- | --- | --- | --- |
| citylife | citylife.start, clock.advance (the city's weeks, with resident, hours and city 1.1.0, `"bundle": "P09"`) | 3 | 99 | None in what happens; v2 dates a life nobody dated from where the clock first moved from |
| goalplans | (planOptions, with goal 1.1.0, `"bundle": "P09"`) | 2 | 49 | None in the options. Asking, answering, moving what was agreed and fetching things are new |

Shared worlds are not compared step by step: v1 kept a world as a file merged by writer names and story times, which its re-audits found faults in (APP-303, APP-401, ENG-310, ENG-408, ENG-409, ENG-411). v2 keeps one log with one order; those cases are `apps/server/test/worlds-history.test.ts`. Skipping ahead: v1 stopped at each commitment and handled the fan page; v2 stops daily and at the world's news, because what comes due is dealt with at its own time inside a step. Since P10.2-4 a skip can see to a fan page without autopilot: it takes on, sends and pays. v1 filmed and kept calls too; v2 leaves those to the player.

Also redesigned on purpose: a name two records share never picks one (v1 guessed by who was near), and ids are the engine's (v1 accepted an id field).

## Phase 15 local comparison

The [evidence record](../evidence/P15/P15.5.md) covers 53 frozen families, 105 scenarios and 2,656 steps. Every recorded scenario must have the same identity, order and step count. The existing differential tests still check native replay. The runner fingerprints the ordered acceptance decisions and recorded observations after documented overrides. The manifest lists those overrides separately. A matching fingerprint cannot authorize an intentional change.

The 196 test files have 1,188 individual TAP origins. The 95 scenario rows and 151 earlier audit tests have named controls in tools/p15/checks.json. Suite-level controls locate the nearest implemented behavior. They convey no automatic equivalence. Status remains open where the original trigger, neighboring cases or decision still need review. The source and host crosswalks are inventory. Required behavior is assessed by operations, permissions, packs, journeys, settings, features and test cases.

The pack index stores exact identity, edition, digest, section counts and command multiplicities. The native resolver exercises dependency pins and a synthetic update and rollback for each projection. The [original shelf](STORY-PACKS.md) now ships the 25 original definitions and their prose. Each source digest and edition has a native replay test. Original host behavior and authoring parity remain separate review items. All operations have viewer rejection tests, including text.read and tube.stop where the legacy fixture has no rejected sample. The 101 restricted operations also exercise model denial.

Record individual reviews in tools/p15/reviews.json with group, id, outcome (preserved, replaced or retired), scope, reviewer, sourceHash (normalized UTF-8 SHA-256 from the manifest) and tests (exact passing titles). For replacement, retirement or a changed command, include decision and decisionHash. The accepted ADR must name the group/id on a line, include the explicit owner approval line checked by the report and have a trusted Git signature. Review owner identity independently. No decision has been signed on the owner's behalf.

## P15.2 tracking review

The [tracking batch](../evidence/P15/tracking.md) adds named controls for the 27 LLM and ST scenarios from audits 3 through 6. Approval records for preserved behaviors are individual offline comparisons by the implementer. They authorize no redesigns. Each historical review must include every test in its mapping. An individual TAP line and a broader scenario have independent acceptance criteria. No entire legacy test file passes by association.

## Campaign starts

[Native campaign launches](START-CAMPAIGN.md) support cast versions, pairings, role fields and simulation playtests. The limited scenario adapter preserves rehearsal. Native files do not import legacy executable setup scripts or promise binary compatibility with old pack bundles.

Continuity coverage now includes inventory.transfer, space.queries, memory.records, quality.trends and memory.review. See [continuity recovery](../handoffs/2026-12-31-continuity-recovery.md).

## Travel and dialogue continuity

The tracked travel path now uses a completed player trip's recorded duration when timing is otherwise absent. Projected campaign steps preserve their own clock boundary. Direct forms of address and explicit container placements have synthetic coverage in [turn boundaries](../apps/server/test/turn-boundaries.test.ts). The travel and clock module contracts remain unchanged.

U03 offers Alternate timeline for generated campaign replies as well as free play. Rewrite reply adds an undoable text revision of the latest generated reply while preserving the simulation. Fixed script lines remain protected. See [campaign alternatives](START-CAMPAIGN.md#rewriting-or-replaying-a-reply).
