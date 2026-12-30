# Module implementation and migration order

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Contract

Register a unique module ID, semantic version, compatible engine range, required and optional dependencies, conflicts, state schema, settings, commands, projections, migrations, hooks, permissions, model-visible field subset and test fixtures. Resolve the full graph before activation. Content packs are data. Only reviewed engine packages can execute code. Keep the op compatibility map separate from canonical v2 commands.

| Wave and module | Responsibilities | Minimum positive and negative proof |
| --- | --- | --- |
| A · Time | Calendar, time advancement, appointments and deadlines | Due at boundary, unrelated return remains pending |
| A · Geography | Cities, districts, buildings, interiors and routes | Connected walk, no passage through blocked door |
| A · Characters | Identity, names, attributes and roles | Rename preserves references, ambiguity refused |
| A · Spatial | Position, visibility, occupancy, reach and contact | Nearby handoff, no pickup through wall |
| A · Inventory | Instances, stacks, lending, nesting and clothing | Transfer keeps owner, reject cycle and impossible layer |
| B · Personality | Disposition, traits, motivation and emotion | Mood changes without rewriting base identity |
| B · Relationships | Agreements, boundaries and interpersonal history | Explicit agreement and withdrawal, no inferred permission |
| B · Physiology | Physical conditions, needs and bodily continuity | Consequences persist, planned activity changes nothing |
| B · Health | Injuries, treatment records and recovery | Due fictional recovery, no unsupported diagnosis |
| B · Environment | Climate, weather, season and lighting | Local variation, hidden observer remains unseen |
| B · Knowledge | Beliefs, memories and evidence | Overhearing in range, no private leakage |
| C · Economy | Accounts, debts, taxonomies and transactions | Exact balances, reject duplicate settlement |
| C · Property | Ownership, tenancy, customization and access | Tenant access, unavailable space refused |
| C · Vehicles | Fuel, location, travel, ownership and parts | Travel consumes fuel once, unavailable vehicle refused |
| C · Communication | Calls, messages, contacts and platforms | Correct recipient and timing, no repeated delivery |
| C · Society | Factions, organizations, reputation and networks | Public consequence, private cause withheld |
| D · Autonomy | Goals, plans, routines and off-screen decisions | Independent initiative, no double booking |
| D · Narrative | Context, perspectives, extraction and corrections | Facts retained after edit, stale proposal refused |
| D · Objectives | Missions, choice, failure and progression | Alternative resolution, no duplicate reward |
| D · Multiplayer | Seats, submissions, conflict resolution and delivery | One round result, private projection isolated |
| D · Media | Assets, visual references, creator platforms and publications | Exact asset match, missing association explicit |
Migrate skills, gear, substances, hobbies, games, services, creator analytics, production, sponsorship, fan activity, plans and domain-specific rules using the operations and pack registers. Do not collapse detailed existing mechanics into generic prose without a parity decision.

**Recipe** — Start with a fixture and failing test. Define named operations and units. Implement pure validation and reduction. Add safe projection, authorization and generated reference. Add migration and rollback. Prove refusal immutability, replay, branch isolation, duplicate handling, old export compatibility and UI discoverability. Publish compatibility metadata.

**Example transaction** — A returns B's borrowed key. Inventory validates current holder and proximity. Relationships resolves only the linked agreement. Access recalculates and knowledge records only witnesses. If the key has already moved, refuse the complete operation and leave the agreement open.

## As built (P05)

A module is a `ModuleDef` in `packages/modules/src` (see `clock.ts`, `actor.ts`, `place.ts`, `item.ts`): id, semantic version, engine range, required, optional and conflicting modules with version ranges, a strict state schema and initial state, optional settings, commands (payload schema with a schema number, permissions, a pure `plan`), events (data schema, pure `reduce`), selectors, hooks, invariants, the model-visible view and its field list, a migration from the previous version, and worked examples. The catalog (`packages/modules/src/index.ts`) checks every definition when the server starts and refuses a bad one.

A story runs a bundle of module versions. New stories and every history recorded before P05 run the base bundle (actor, clock, item and place 1.0.0). The owner installs, updates, disables or rolls back modules; each change resolves the whole new bundle first and is one history event, so it can be undone like any other. Disabling keeps the module's records; enabling it again restores them, migrated to the version installed. Each event is replayed with the versions in force at its position, so a released version never changes behaviour: a change is a new version with a migration up and down.

To add or change a module: write the definition with examples (each command needs at least one), add it to the catalog, run `npm run gen:modules -- --write` to regenerate `docs/modules/OPERATIONS.md` and `fixtures/modules/`, review the diff, and commit both. `npm run check` and CI fail when the definitions and those files disagree, and probe every operation with an unknown field, an explicit null, a wrong schema version and an extra top-level field. Modules never import each other's files (`tools/check-boundaries.mjs`); they are pure like `packages/core`.

## As built (P06.1)

Gameplay modules rebuilt from the legacy engine so far:

| Module | Version | Does | Legacy operations |
| --- | --- | --- | --- |
| place | 1.2.0 | Places inside places, with a sort (room, apartment, city), a description, seats, arm's reach and places the player has not found; doors (open, shut, locked; see-through; sound); the city map | place.add, place.set, place.remove, door.set, map.set |
| scene | 1.0.0 | Where the story is, what is happening, who the player is; moving on brings along whoever was there with the player (staff stay at work) | scene.set |
| posture | 1.0.0 | Pose, legs, facing and distance relative to someone, and the seat someone is on | pos.set |
| item | 2.0.0 | Things carried, worn, in a place, or in or on another thing; counts, units, capacity; hands; lending; tentative outfit picks | item.add, item.move, item.set, item.lend, item.return, item.split, item.merge, item.remove |
| clothing | 1.0.0 | What worn things cover and how, layer by layer; who is known to be naked; home-wear choices; outfit picks | wear.set, wear.off, outfit.prefer, outfit.config, outfit.pick, outfit.tried, outfit.shown |

`packages/modules/src/space.ts` answers questions about space (can someone reach, see, hear or get to something; free hands and seats) from any module's selectors. It is not a module: plans ask it through their own reader, and the app through a reader over the whole world. Released versions keep their behaviour: place 1.0.0 and 1.1.0 and item 1.0.0 are still in the catalog, and each newer version migrates both ways. A module's examples run with the newest versions its dependencies allow (`exampleBundle` in `reference.ts`).

Each rebuilt operation is proved against the frozen legacy engine, not only by its examples:

1. Write the scenario: `tools/p06/scenarios/p06_1.py` writes `parity/<family>.json`. Each step names the legacy operation and the v2 operations that mean the same thing, who sends it, and what to observe (places, doors, people, things, clothing) or ask (reach, sight, hearing, the way through, hands, seats). A deliberate difference is written into the step (`differs`, with the reason and v2's outcome).
2. Record the legacy side: `node tools/p06/legacy-record.mjs <reference checkout> --write` runs each step through Continuum Next 0.99.160 (the checkout must pass `tools/reference_guard.py`) and writes `fixtures/parity/<family>.json`. Without `--write` it checks the recordings are still what the legacy engine does.
3. `packages/modules/test/parity.test.ts` (part of `npm test` and CI) runs each step through the v2 modules: accepted or refused as v1 did, the same observations by names, and every scenario's events replayed by the reducers alone give the same world. A scenario changed without recording it again fails.
4. `python -I tools/p06/register.py --write` marks the operations parity-verified in `registers/operations.csv` (target command, model permission, tests, preserved or redesigned and why); it refuses an operation without both an accepted and a refused step.

Never record again to make a failing v2 step pass: change v2, or write the difference into the scenario with the reason.

## As built (audit ce9ebc9)

- **place 1.3.0.** Names are unique among a place's children, not in the whole world: a Kitchen in North and a Kitchen in South are two places. A place can be named by its path (`South/Kitchen`); a bare name that fits more than one place is refused with the candidates by path. Renaming, moving and removing a place are refused if they would put two places with one name side by side. Up from 1.2.0 the state is unchanged; down to 1.2.0 is refused while two places share a name. place 1.2.0 (one name per world, as the legacy engine) is unchanged, and the parity scenarios stay on it.
- **Migrations may refuse.** A migration that cannot carry a slice (a rule the other version does not allow) throws; the module change is then refused like any invalid event, with that reason.
- **Example bundles.** Each module's generated fixture is run with the oldest version of each dependency its range allows, so a new release adds its own fixture and moves no other module's.
- **item 2.0.0** answers that were already part of it are now enforced as the contract says: a definite "cannot reach" refuses a model's move even when no plan suggestion exists, and a split inside a full box counts what leaves it.

## As built (P06.2)

Time, health, relationships, privacy and communication, rebuilt from the legacy engine:

| Module | Version | Does | Legacy operations |
| --- | --- | --- | --- |
| clock | 2.0.0 | The story's date and time; a model moves it at most a day at once, and not while it is paused; `clock.set` records where it came from | clock.advance, clock.set, clock.pause |
| schedule | 1.0.0 | Things planned for a time; each becomes due once, when the clock reaches it | event.add, event.set |
| calendar | 1.0.0 | The city's public events, recurring and one-off | calendar.add, calendar.set |
| timer | 1.0.0 | Kitchen timers: running, done, left too long | timer.start, timer.stop |
| await | 1.0.0 | Replies people are waiting for and when each comes (waking or office hours); a wait ends with the reply or a meeting | await.add, await.done |
| environment | 1.0.0 | Weather, the world's climate, and light by place (switched for a visit until the scene moves on) | climate.set, weather.set, light.set |
| knowledge | 1.0.0 | Facts and who knows them (told, overheard through an open door, or not), facts for one scene, beliefs (wrong or confirmed) | fact.add, fact.reveal, fact.set, fact.remove, fact.change, belief.set, belief.drop, belief.confirm |
| privacy | 1.0.0 | What of someone may be shown or recorded | privacy.set |
| memory | 1.0.0 | Memories by weight; pinned and archived, by hand and by age | memory.add, memory.set, memory.remove, memory.policy |
| relation | 1.0.0 | How one person stands towards another; statuses on the campaign's track; kept statuses; firsts | rel.set, rel.add, rel.status, rel.keep, milestone.config, milestone.add, milestone.remove |
| love | 1.0.0 | Love languages | love.config, love.set |
| consent | 1.0.0 | Agreements and answers, limits, stances, pushing after a no, standing go-aheads, how willing someone is | deal.propose, deal.respond, deal.withdraw, deal.terms, deal.close, deal.reopen, limit.set, limit.remove, stance.set, stance.shift, push.record, permit.add, permit.use, permit.end |
| text | 1.0.0 | Phone texts, arriving later, read; a reply ends a wait | text.add, text.read |
| meter | 1.0.0 | Numbers the campaign defines (hunger, arousal), drifting back over time, and upkeep in skipped time | meter.define, meter.add, meter.set, upkeep.config |
| mark | 1.0.0 | Marks on people, things and rooms until cleaned off or faded | mark.add, mark.clear |
| cycle | 1.0.0 | Repeating calendars on a person, with phases | cycle.set, cycle.start |
| fluid | 1.0.0 | Body fluid profiles and releases that land as marks | fluid.set, fluid.release |
| physique | 1.0.0 | Measurements in any unit, anatomy, physical settings | body.set, anatomy.set, physical.config |
| touch | 1.0.0 | Contact and its usual lengths, sex acts checked against bodies and limits, with positions; bares a zone through clothing | contact.set, contact.end, act.set, act.end |
| bed | 1.0.0 | Arousal over a scene after each turn, orgasms and recovery, profiles, discovery | bed.config, bed.profile, bed.reveal |
| substance | 1.0.0 | Substances coming on and clearing, bands after tolerance, after-effects, supply drawn from the nearest stash | substance.define, substance.use, substance.stock, substance.set, substance.config, substance.profile |

clothing 1.0.0 gained `clothing.bare` (engine only), which touch proposes. Helper files that modules share without importing each other: `when.ts` (times), `words.ts` (names), `willing.ts` (willingness, from consent and relation selectors), `anatomy.ts` (bodies, from physique, knowledge and meter selectors).

Consequences of time happen once. A module that reacts to time has a hook on `clock.advanced` or `clock.set` that proposes a system operation (`schedule.tick`, `meter.pass`, `mark.expire`, `touch.expire`, `substance.pass`; timers are read against the clock and need none); the proposal is planned with the clock change and recorded in the same batch, so a replay reduces the recorded events and never runs the hook again. After-turn passes (`touch.settle`, `bed.pass`) are system operations too; the parity scenarios run them as an `@turn` step, against v1's `physicalPass` and `bedPass`. Private knowledge is per person: a fact is known by the people it was told to, overheard by, or revealed to, and never leaks to the others.

Legacy behaviour not yet owned by a v2 module (sight and touch revealing facts, the prompt's lines, the tracker's guides) is listed in `evidence/P06/follow-ups.md`, each with the phase that owns it; P06.5 checks none is left unowned.

## As built (P06.3)

Economies, business, property, equipment and vehicles, rebuilt from the legacy engine:

| Module | Version | Does | Legacy operations |
| --- | --- | --- | --- |
| money | 1.0.0 | Accounts and their owners, a ledger of every line (the last 300), debts with minimum payments, bills paid on their day, income split into other accounts, savings interest and market growth by month; `money.post` (rules and the engine only) for lines other modules post | account.add, account.set, money.tx, debt.set, debt.remove, money.split, account.grow, bill.set |
| work | 1.0.0 | Jobs at places, who works them, shifts paid at once or on Friday at 5 PM for weekly jobs, pay kept when there is no account to pay into and paid once there is | job.add, job.set, job.take, job.leave, job.shift |
| prices | 1.0.0 | Typical prices around town, prices a story establishes at a venue, a venue's price level | price.set, venue.offer, venue.set |
| order | 1.0.0 | Things ordered from a shop, charged from an account, arriving at their time and place once, through the item module | order.add, order.set |
| business | 1.0.0 | Businesses in the world, who runs and knows them, perk tiers (the campaign's), purchases that use the best unused perk | business.add, business.set, business.buy |
| gear | 1.0.0 | Profiles of stats and wearing parts; fitted readings on items; seeded failures; fuel at the price list's price; repairs at a shop or by hand (skill against the job; the work is practice); ageing with the clock | gear.define, gear.fit, gear.set, gear.fill, gear.service, gear.use |

Money moves only through money's own events, and every balance change is a ledger line, except opening an account and setting a balance by hand. Other modules never write a balance: work, order, business and gear propose `money.pay` or `money.post`, planned and recorded in the same batch as their own change, so a charge is paid exactly once and a refused payment refuses the whole operation. Draws that legacy seeded by its ids (an account's market month, a part's failure, a repair by hand) are keyed on a key each module keeps, made once from the name as legacy made its ids, so both engines draw alike. A thing that leaves the world takes what other modules hang on it: gear listens for `item.removed` and drops the item's readings, and an invariant holds it. `packages/modules/test/economy.test.ts` is the P06.3 gate: a seeded run of 1000 operations of every kind above, by hand and by the story, checked event by event against the books and the ownership rules.

Naming a business to fans and the referrals and perks it brings, services used across stories, sales and creator gear wait for the media modules (P06.4); travel, skills and skilled jobs for P06.4 too. Each is listed in `evidence/P06/follow-ups.md` with its owner.

## As built (P06.4)

Creator systems, media references, objectives, habits, skills, games and the remaining packs, rebuilt from the legacy engine:

| Module | Version | Does | Legacy operations |
| --- | --- | --- | --- |
| person | 1.0.0 | What the story knows about someone besides who and where they are (posture in words, looks, mood, activity, notes, a description, the picture look, a written profile); a model writing that someone is naked or washing takes off what covers them; someone leaving the story takes their records with them | char.add, char.set, char.move, char.profile, char.remove |
| resident | 1.0.0 | The people who live in the world, in the scene or not, and the population they are met from; a resident walking into the scene keeps their record | resident.add, resident.set, resident.note, population.set, population.meet |
| trait | 1.0.0 | Traits in groups, core and learned personality, drives | trait.set, trait.remove, trait.core, trait.rules, trait.evidence, drive.set, drive.shift |
| goal | 1.0.0 | What people want, and what they did off-screen | goal.set, offscreen.add, offscreen.reveal |
| profile | 1.0.0 | What the profile writers fill in for made-up people, and their packs' switches | npc.*, person.config, person.set, person.tried, persona.* |
| story | 1.0.0 | Open threads and continuity slips; threads nobody touched in 30 days are dropped (missions and goals stay) | thread.add, thread.set, slip.add |
| city (1.2.0 since P10.2-4) | 1.0.0 | Public happenings, local news, reports with their corrections (`city.report`), scarce things one story holds at a time, when the city's own life begins | city.event, news.add, world.claim, citylife.start |
| voice, notes, game | 1.0.0 | Voice sheets and narration; the player's notes; hands dealt with the table's button | voice.set, voice.tic, narration.set, notes.set, game.hand |
| rules | 1.0.0 | A campaign's rules (do once when a condition holds; tell the story while it holds), capacity for a sober yes, happenings; conditions on meters, time, money, threads, projects, outlets, shoots, marks, deals, facts, people, bonds and relationships | rule.set, capacity.set, macro |
| skill, habit | 1.0.0 | Skills as hidden 0–100 meters, practice and rust; skilled jobs settled before the story tells them; habits, with a time skip counted as ordinary life | skill.set, skill.practice, task.define, task.do, habit.set, habit.done |
| hours, floorplan, travel (1.1.0 since P10.2-4), encounter | 1.0.0 | Opening hours; building plans; the map, fares and trips (a vehicle's fuel and wear through gear 1.1.0's `gear.drive`); chance encounters at venues | place.set hours, plan.set, travel.map, travel, encounter.config, encounter.end |
| media | 1.0.0 | The creator's business: platforms with fees, holds and payouts; projects from idea to release; sales; the gallery; cameras and takes; the audience wave and account growth; marketing and ads; fans, comments, messages and custom requests; tube and live; posting schedules and the bank; the autopilot's queue; sponsors and deals; creator gear; shoots; services across stories and businesses named to fans | outlet.*, project.*, sale.record, media.*, camera.set, audience.config, kit.*, marketing.config, promo.run, social.*, ads.set, ad.run, fans.*, comment.*, message.*, fan.*, request.*, platform.*, tube.*, live.*, post.*, autopilot.set, sponsor.*, shoot.*, service.*, business.tag |

New versions of earlier modules, each with migrations up and down (the released versions are unchanged): actor 1.1.0 and clothing 1.1.0 and meter 1.1.0 (someone leaving the story), place 1.2.1 and 1.3.1, order 1.1.0, money 1.1.0 (`money.credit`: money landing at a moment, shared out by an income split), gear 1.1.0 (`gear.drive`), business 1.1.0 (`business.referred`: people a client sent came in; perks unlock and the client gets a text).

Media is one module in `packages/modules/src/media/`, ported closely from the legacy engine so seeded draws replay exactly: its ids keep v1's (a seed per record), and its time passes run in v1's order (`media.pass`: outlets settle, the bank posts, the audience moves, social accounts grow, referrals come due, deals run, tube and live). Effects on other modules are proposals: `money.credit` and `money.post`, `text.add`, `item.create`, `story.update`, `schedule.update`, `business.referred`. The camera pass and the shoot pass run as `media.cameras` after each turn (the turn pipeline, P08.3).

## As built (P06.5)

Time passing, finished in the domains that own it:

- item 2.1.0 stamps every move with story time. Something carried (not put away) for 12 hours is set down where its holder is; cups, food and the like within 30 minutes (phones, bags and keys stay). After a night or most of a day, yesterday's clothes go back to the person's bedroom (glasses and jewelry stay on): meter 1.1.0's upkeep decides when and proposes `item.changeClothes`.
- posture 1.1.0: whoever was positioned relative to someone who left is no longer.
- rules: conditions on threads, projects, outlets and shoots.

Every legacy operation family has a differential fixture (50 families, 263 of 263 operations parity-verified). Behaviour found while rebuilding that belongs to a later ticket is listed in `evidence/P06/follow-ups.md` with that ticket; `tools/p06/register.py` refuses a row that names no ticket, or one still open that no later phase owns.

## As built (P07)

- knowledge 1.1.0 and memory 1.1.0: a fact or memory taken out by hand, or reworded by hand, leaves fingerprints of its words (`forgotten.ts`, never the words); the same words from the story model or the engine are refused with the reason, and only a person brings them back. A change in the story (`knowledge.change`) is not a correction. knowledge 1.1.0 also records a fact exactly as it was perceived (`knowledge.observed`, system), lets people learn a known fact with how (`knowledge.learn`, system; "felt" added), and gives one person's view (`viewOf`: what they know with how they learned it, what they believe, what they remember that is no longer so).
- senses 1.0.0: seeing is knowing (`senses.look`: body facts someone can plainly see; the turn runs it after each turn, P08.3), feeling is knowing (`senses.feel`, from touch: what a hand touches, except what can only be seen, and what the two bodies make felt), and `senses.witness` (who can see the one doing it saw it; who can only hear them overheard it, if it was said; the absent learn nothing). Its own module because knowledge cannot depend on touch or the body modules without a cycle. Checked against the legacy engine as parity family `senses`, which runs the P07 bundle (`"bundle": "P07"` in its scenario file).

## As built (P09.1)

- queue 1.0.0: what is due in the world. A module asks for something to come up at a story time (`queue.add`) and acts on it when the queue says so (a hook on `queue.due`); it then says how it ended if it was not simply done (`queue.settle`). The queue writes nothing but its own notes, so any module may use it without a dependency cycle: depend on `queue`, never the other way round. Give a key when the same thing must never come up twice; pass `cause` when one thing leads to another, so something that only causes itself is stopped.
- tier 1.0.0: how closely each person is followed (active, important, recurring, background, population, dormant). It writes only its own notes. Ask `tier.of(id)` with either record of a person; `tier.subject(id)` is the one id they are kept under.
- hours 1.1.0: closures (`hours.close`, `hours.reopen`; `hours.closures` for the city). `hours.status` already honours them, so a module that reads the status needs no change. `hours.openAt` answers only open or not.
- resident 1.1.0: `resident.homes` moves many people at once; `resident.many` brings a town in one operation (P09.4; a module that follows `resident.set` also needs a hook on `resident.joined`); `crowd` counts nobody twice; `routineAt`.
- city 1.1.0: the city's weekly life (`city.week`, by the engine). Checked against the legacy engine as parity family `citylife`, which runs the P09 bundle (`"bundle": "P09"`).

## As built (P09.2)

- goal 1.1.0: people act on goals marked `auto` (`goal.decide`, by the engine at midnight, 6, noon and 6 PM of the story day), ask others (`goal.ask`), answer (`goal.answer`; `goal.consider` for people the engine plays) and untangle appointments that clash (`goal.move`). A goal's needs also take `takes` (things to fetch at the place) and `knows` (facts they must know).
- `planning.ts` is a helper (not a module): `options` is the legacy planner exactly (parity family `goalplans`); `freeTime`, `takenAt`, `lacks` and `conflicts` answer for one person from their own calendar. Another module that wants to know whether someone is busy reads goal's `asks` and `goals`, or asks the application to use the helper with a reader.
- When you act on something the queue brought up, use the time it was due (`d.at`), never the clock: in one long move the clock already shows the end. Money as it stood then is the balance less the ledger lines after it. Do not choose by id: ids differ between runs of the same story; sort by names.

## As built (P10.2-3)

- phone 1.0.0: calls (`phone.call`, `answer`, `decline`, `hangup`), places without reception (`phone.signal`) and phones switched off (`phone.power`). A call rings for a minute of story time, then it is missed; it drops when either side goes where there is no reception. A call moves no clock. A story model may still say within 30 minutes that a missed call was taken, because a reply often moves the clock before it says so. `reached` is false when it never rang at the other end: for the engine, never for a page.
- text 1.1.0: a text needs reception and a phone that is on, when the story has `phone`; a player sends only as their own character; a person may send the same words twice, a model may not, and the engine not at the same moment. await 1.1.0: a call that is answered ends the wait for a reply, both ways.
- media 1.1.0 (`media/v110.ts`, made from 1.0.0 by `media110`): `media.post` sets a finished project to go up at a story time, or cancels it. It is tried on a copy when it is set. `media.pass` works through time in order and stops at each such post, so what it sells comes after it; and it pays what a page does not hold in the same pass (1.0.0 waited for the next sale when a page holds nothing). A post by hand clears the date, and a project with a date cannot also be banked for the weekly schedule. A post that fails at its time keeps the reason and is not tried again by itself.
- `contacts.ts`, `ties.ts` and `pages.ts` are helpers (not modules), like `pov.ts` and `known.ts`: whom a character knows and what they can tell of their phone, what the two have with each other, and the pages they run with their money. Of the source files only these, `prompt.ts` and `index.ts` may import modules, and no module may import them (`tools/check-boundaries.mjs`).

## As built (P10.2-4)

- goal 1.2.0: `goal.set` with status `open` takes up a goal that was put off, and its history says so. In 1.1.0 it stayed put off.
- cast 1.0.0 (P10.2-6): which card or persona, at which version, someone was written from, with a fingerprint of each part as it was written (`cast.use`, `cast.drop`; by hand only, never a model). The parts themselves are written by the modules they belong to: actor, person, profile, voice. A persona is for the player's character only, a card for anyone else.
- `journal.ts` is a helper like `ties.ts`: what the character lived through, knows, wants and has coming. Its entries are the `moments` of `known.ts`, which reads the history once; each says who was with them at that moment, also when one change covers several days. `told` there names the threads and plans a reply said in so many words (`Entry.ops`).
- travel 1.1.0: a trip can be under way (`travel.start`, `travel.hold`, `travel.turn`), only the player's character's. The fare and the fuel are paid on leaving. The travellers are in one place of the sort `on the way` (`ON_THE_WAY`), made at the first trip and used again for each, so that presence, sight and touch work as anywhere; whatever lists places leaves that sort out, and `wayText` says what to call it. The hook on `clock.advanced` runs the minutes off, so one long move of the clock and many short ones end the trip at the same minute. Whoever is put elsewhere has left the trip. `travel.go` is as before, at once. The world's lines (`travel.line`) are ways between two places with their own minutes and price, used before the map's estimate; `travel.closure` closes one for a time, and closing it again corrects the time.
- A place that someone enters is no longer hidden (the scene module sees to that), so `hidden` cannot mark a place as the engine's own. Use its sort.
- `map.ts` is a helper like `journal.ts`: the places the character has found, the trip, and the ways to a place.
- city 1.2.0: `city.report`. It proposes `travel.closure`, `hours.close` or `hours.reopen` itself, so what is said and what is shut cannot differ. `public.ts` decides whether it may leave the story.
- `world.ts` is a helper like `map.ts`: matters, lines, closures and dates as the character can know them, and what they do to their plans (`troubles`, which the journal uses too).
- `happensOn(when, date)` in `when.ts` says whether a calendar date falls on a day. Use it. The prompt had its own reading: one-off events never showed under "Today in town", and a yearly "fourth Thursday of November" showed in every month.
- A loan's `until` is a minute of the story, not a date; `prompt.ts` had read it as a date, and every turn failed once a loan with a time was in the scene. Whatever reads a module's state must know in which of the two a time is kept.

## Campaign Studio locks

The default plan takes the latest base module versions plus gear and its required dependencies. Change pins in Module versions. The server resolves exact versions through the engine catalog including version ranges, conflicts and cycles, then rehearses the change on fresh state before accepting it. A vehicle requires gear. The preview lists changes from the previous edition. Restoring an edition appends a new revision. Installation never loads executable code from the package.

## Pinned packs

See [Story packs](STORY-PACKS.md). Keep each shipped catalog and mapping available for replay. Add a version for changed definitions or semantics. Run the digest and replay tests and regenerate the module reference. Never evaluate imported code.
