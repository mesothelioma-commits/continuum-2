# Behavior changes awaiting review

The operation register describes 74 redesigns. Of these, 19 have explicit overrides on 23 recorded steps. The remaining 55 concern a contract or behavior difference without a step override. This list records no approval. A reviewer must check replacement behavior and add missing controls before accepting an exception. Scenario and step numbers below start at one.

## clock.advance

advancing nought minutes is refused (time cannot stand still)

Native command `clock@2.0.0:clock.advance`. [Inputs](../../parity/time.json) and [frozen outcomes](../../fixtures/parity/time.json) with the [clean test](P15.5-ci.txt#L712).

- sponsors 1.61 changed from accepted to accepted. an offer a sponsor makes on its own says the real reply-by date (five days after it arrives at 11:00); v1 wrote the message before moving the offer to 11:00, so it named a later date than the real one
- time 1.17 changed from accepted to refused. v1 accepted a zero-minute advance that changed nothing; v2 refuses it (time cannot stand still)
- timepass 2.5 changed from accepted to accepted. v1 sets down a cup, lighter or book even once it is put away, and leaves it marked put away; v2 keeps what is put away, as v1 does for 12 hours

## clock.set

the clock never goes before the story began

Native command `clock@2.0.0:clock.set`. [Inputs](../../parity/time.json) and [frozen outcomes](../../fixtures/parity/time.json) with the [clean test](P15.5-ci.txt#L712).

- time 1.18 changed from accepted to refused. v1 let a person set the clock before the story began; v2 refuses it (the clock never goes before the beginning)

## place.add

v2 ids are the engine's (no id field); opening hours are the hours module's (hours.set, parity family hours)

Native command `place@1.2.0:place.create`. [Inputs](../../parity/geography.json) and [frozen outcomes](../../fixtures/parity/geography.json) with the [clean test](P15.5-ci.txt#L625).

## place.set

opening hours are the hours module's (hours.set, parity family hours)

Native command `place@1.2.0:place.update`. [Inputs](../../parity/geography.json) and [frozen outcomes](../../fixtures/parity/geography.json) with the [clean test](P15.5-ci.txt#L625).

## scene.set

an unknown place is refused, not guessed from similar names or made up; a summary is never read for clothing; a campaign setting the stage says carry: false

Native command `scene@1.0.0:scene.set`. [Inputs](../../parity/spatial.json) and [frozen outcomes](../../fixtures/parity/spatial.json) with the [clean test](P15.5-ci.txt#L696).

- spatial 1.19 changed from accepted to refused. v1 made up a place for an unknown name (and moved everyone into it); v2 refuses it: create the place first, in the same batch

## char.add

with person.set for the details, scene.player for the player and place.move for the place; by hand two people may share a name (v1 refused); an unknown place is refused (v1 made one up)

Native command `actor@1.1.0:actor.create`. [Inputs](../../parity/characters.json) and [frozen outcomes](../../fixtures/parity/characters.json) with the [clean test](P15.5-ci.txt#L594).

- characters 2.3 changed from refused to accepted. v1 refuses a second Jo even by hand; v2 allows people to share a name (a bare name then asks which), and refuses it only from the story
- residents 1.31 changed from accepted to accepted. v1 keeps the record's looks over what the story writes on arrival; v2 takes the story's words

## char.set

with actor.rename, place.move or place.leave; an unknown place is refused (v1 made one up)

Native command `person@1.0.0:person.set`. [Inputs](../../parity/characters.json) and [frozen outcomes](../../fixtures/parity/characters.json) with the [clean test](P15.5-ci.txt#L594).

## char.move

with person.set for what they do and how; an unknown place is refused (v1 made one up)

Native command `place@1.2.1:place.move`. [Inputs](../../parity/characters.json) and [frozen outcomes](../../fixtures/parity/characters.json) with the [clean test](P15.5-ci.txt#L594).

- characters 3.3 changed from accepted to refused. v1 makes up a place the story does not have; v2 refuses it, as for the scene
- spatial 4.17 changed from accepted to refused. v1 held this for Review in the tracker (src/extract.js spaceBlock: a locked door), not in the engine; v2 refuses it with the same reason

## char.remove

positions relative to them end, lendings end (a borrowed thing goes back to its lender), and their place, meters and clothing records go (v1 left dangling references)

Native command `person@1.0.0:person.remove`. [Inputs](../../parity/characters.json) and [frozen outcomes](../../fixtures/parity/characters.json) with the [clean test](P15.5-ci.txt#L594).

- characters 1.39 changed from accepted to accepted. v1 leaves Samuel facing the Robin who left (a dangling reference); v2 ends positions relative to someone who leaves

## item.add

a name two things share never picks one; a model naming a thing the story has is told to move it (v1 moved it silently); ids are the engine's

Native command `item@2.0.0:item.create`. [Inputs](../../parity/inventory.json) and [frozen outcomes](../../fixtures/parity/inventory.json) with the [clean test](P15.5-ci.txt#L641).

- inventory 5.4 changed from accepted to refused. v1 moved the towel the story has instead of adding a copy; v2 refuses with that towel as the candidate, so the tracker moves it

## item.move

a name two things share never picks one (v1 guessed by who was near); a model's take from beyond the seat's reach is refused at once (v1 held it for Review)

Native command `item@2.0.0:item.move`. [Inputs](../../parity/inventory.json) and [frozen outcomes](../../fixtures/parity/inventory.json) with the [clean test](P15.5-ci.txt#L641).

- spatial 5.11 changed from accepted to refused. v1 held this for Review in the tracker (src/extract.js spaceBlock: beyond the seat's reach), not in the engine; v2 refuses it with the same reason and plan

## meter.define

numbers must be numbers (v1 also read "12" as 12)

Native command `meter@1.0.0:meter.define`. [Inputs](../../parity/body.json) and [frozen outcomes](../../fixtures/parity/body.json) with the [clean test](P15.5-ci.txt#L581).

## account.add

ids are the engine's; a name two accounts share is refused wherever it is used (v1 guessed); numbers must be numbers

Native command `money@1.0.0:money.account`. [Inputs](../../parity/money.json) and [frozen outcomes](../../fixtures/parity/money.json) with the [clean test](P15.5-ci.txt#L656).

## account.set

"" clears the owner (v2 takes no nulls)

Native command `money@1.0.0:money.update`. [Inputs](../../parity/money.json) and [frozen outcomes](../../fixtures/parity/money.json) with the [clean test](P15.5-ci.txt#L656).

## debt.set

"" clears the due time or owner and 0 the minimum (v2 takes no nulls); ids are the engine's

Native command `money@1.0.0:money.debt`. [Inputs](../../parity/money.json) and [frozen outcomes](../../fixtures/parity/money.json) with the [clean test](P15.5-ci.txt#L656).

## fact.add

a model's core tag is refused (v1 dropped it without saying so); ids are the engine's

Native command `knowledge@1.0.0:knowledge.add`. [Inputs](../../parity/knowledge.json) and [frozen outcomes](../../fixtures/parity/knowledge.json) with the [clean test](P15.5-ci.txt#L647).

- knowledge 1.36 changed from accepted to refused. v1 dropped a model's core tag without saying so; v2 refuses it (the core tag is the campaign's or a person's)

## fact.reveal

a fact is found by its id or its words (v1: by id only)

Native command `knowledge@1.0.0:knowledge.reveal`. [Inputs](../../parity/knowledge.json) and [frozen outcomes](../../fixtures/parity/knowledge.json) with the [clean test](P15.5-ci.txt#L647).

## thread.add

the engine gives the id (v1 took one from the op when free)

Native command `story@1.0.0:story.thread`. [Inputs](../../parity/stories.json) and [frozen outcomes](../../fixtures/parity/stories.json) with the [clean test](P15.5-ci.txt#L704).

## event.add

ids are the engine's

Native command `schedule@1.0.0:schedule.add`. [Inputs](../../parity/time.json) and [frozen outcomes](../../fixtures/parity/time.json) with the [clean test](P15.5-ci.txt#L712).

## memory.add

ids are the engine's; a memory is found by its id or its words

Native command `memory@1.0.0:memory.add`. [Inputs](../../parity/memory.json) and [frozen outcomes](../../fixtures/parity/memory.json) with the [clean test](P15.5-ci.txt#L654).

## deal.propose

ids are the engine's; an agreement is found by its title or "Title [id]"

Native command `consent@1.0.0:consent.propose`. [Inputs](../../parity/consent.json) and [frozen outcomes](../../fixtures/parity/consent.json) with the [clean test](P15.5-ci.txt#L607).

## deal.close

a model can never mark a cancelled agreement done (v1 allowed it when the story was replayed); no yes is yet checked against a capacity rule (rules come in P06.4)

Native command `consent@1.0.0:consent.close`. [Inputs](../../parity/consent.json) and [frozen outcomes](../../fixtures/parity/consent.json) with the [clean test](P15.5-ci.txt#L607).

- consent 1.36 changed from accepted to refused. v1 let a model mark a cancelled agreement done when the story was replayed from the start; v2 always refuses it (reopen it first)

## rule.set

with the rule pass rules.run, one rule at a time, run by the engine after each turn (P07); a rule whose operations are refused is logged by rules.failed

Native command `rules@1.0.0:rules.enable`. [Inputs](../../parity/rules.json) and [frozen outcomes](../../fixtures/parity/rules.json) with the [clean test](P15.5-ci.txt#L683).

## outlet.set

no settle hour is "" (v1: null); ids are the engine's

Native command `media@1.0.0:media.outletUpdate`. [Inputs](../../parity/outlets.json) and [frozen outcomes](../../fixtures/parity/outlets.json) with the [clean test](P15.5-ci.txt#L664).

- outlets 1.17 changed from refused to accepted. v1 takes null for no settle hour and refuses ""; v2 takes "" (an explicit null is refused everywhere)

## outlet.payout

a payout lands through money 1.1.0 (money.credit), shared out at once by an income split as in v1

Native command `media@1.0.0:media.payout`. [Inputs](../../parity/outlets.json) and [frozen outcomes](../../fixtures/parity/outlets.json) with the [clean test](P15.5-ci.txt#L664).

## stance.set

ids are the engine's

Native command `consent@1.0.0:consent.stance`. [Inputs](../../parity/consent.json) and [frozen outcomes](../../fixtures/parity/consent.json) with the [clean test](P15.5-ci.txt#L607).

## permit.add

ids are the engine's

Native command `consent@1.0.0:consent.permit`. [Inputs](../../parity/consent.json) and [frozen outcomes](../../fixtures/parity/consent.json) with the [clean test](P15.5-ci.txt#L607).

## belief.set

words two beliefs share never pick one

Native command `knowledge@1.0.0:knowledge.believe`. [Inputs](../../parity/knowledge.json) and [frozen outcomes](../../fixtures/parity/knowledge.json) with the [clean test](P15.5-ci.txt#L647).

## rel.status

the two people are always named as a pair (between); a since that is not a time is refused

Native command `relation@1.0.0:relation.status`. [Inputs](../../parity/relationships.json) and [frozen outcomes](../../fixtures/parity/relationships.json) with the [clean test](P15.5-ci.txt#L678).

## milestone.add

a time that is not a time is refused

Native command `relation@1.0.0:relation.first`. [Inputs](../../parity/relationships.json) and [frozen outcomes](../../fixtures/parity/relationships.json) with the [clean test](P15.5-ci.txt#L678).

## ad.run

an ad is paid by a money.post proposal from the paying account; the balance is checked first, as v1 did

Native command `media@1.0.0:media.ad`. [Inputs](../../parity/marketing.json) and [frozen outcomes](../../fixtures/parity/marketing.json) with the [clean test](P15.5-ci.txt#L652).

## upkeep.config

numbers must be numbers; changing clothes after a night is clothing's (see evidence/P06/follow-ups.md)

Native command `meter@1.0.0:meter.upkeep`. [Inputs](../../parity/body.json) and [frozen outcomes](../../fixtures/parity/body.json) with the [clean test](P15.5-ci.txt#L581).

## world.claim

another story's claim comes from the engine as role system with from, chat and rank (v1: src world with _campaign, _chat, _rank)

Native command `city@1.0.0:city.claim`. [Inputs](../../parity/world.json) and [frozen outcomes](../../fixtures/parity/world.json) with the [clean test](P15.5-ci.txt#L732).

## resident.add

a resident walking into the scene keeps the record's looks unless the story writes others in the same answer (v1 kept the record's); ids are the engine's

Native command `resident@1.0.0:resident.add`. [Inputs](../../parity/residents.json) and [frozen outcomes](../../fixtures/parity/residents.json) with the [clean test](P15.5-ci.txt#L681).

## venue.offer

a piece of creator gear on the list (kit: role and grade) belongs to the media modules (P06.4); numbers must be numbers

Native command `prices@1.0.0:prices.offer`. [Inputs](../../parity/prices.json) and [frozen outcomes](../../fixtures/parity/prices.json) with the [clean test](P15.5-ci.txt#L674).

## job.add

ids are the engine's; pay goes through the money module (money.post), never written by work itself

Native command `work@1.0.0:work.add`. [Inputs](../../parity/work.json) and [frozen outcomes](../../fixtures/parity/work.json) with the [clean test](P15.5-ci.txt#L729).

## calendar.add

an unknown place is refused (v1 kept the event with no place)

Native command `calendar@1.0.0:calendar.add`. [Inputs](../../parity/calendar.json) and [frozen outcomes](../../fixtures/parity/calendar.json) with the [clean test](P15.5-ci.txt#L588).

- calendar 3.1 changed from accepted to refused. v1 kept the event with no place when the place was unknown; v2 refuses the unknown place

## calendar.set

a model naming a new day or hours is refused (v1 ignored them without saying so)

Native command `calendar@1.0.0:calendar.update`. [Inputs](../../parity/calendar.json) and [frozen outcomes](../../fixtures/parity/calendar.json) with the [clean test](P15.5-ci.txt#L588).

- calendar 1.18 changed from accepted to refused. v1 ignored a model naming a new day without saying so; v2 refuses it (a field is never silently dropped)

## climate.set

a chance of rain outside 0 to 1 is refused, not clamped

Native command `environment@1.0.0:environment.climate`. [Inputs](../../parity/calendar.json) and [frozen outcomes](../../fixtures/parity/calendar.json) with the [clean test](P15.5-ci.txt#L588).

- calendar 3.2 changed from accepted to refused. v1 turned a chance of rain over 1 into 1; v2 refuses it

## fluid.set

numbers must be numbers (v1 also read "12" as 12)

Native command `fluid@1.0.0:fluid.set`. [Inputs](../../parity/fluids.json) and [frozen outcomes](../../fixtures/parity/fluids.json) with the [clean test](P15.5-ci.txt#L618).

## gear.define

numbers must be numbers (v1 let "abc" through as NaN); a stat needs an id

Native command `gear@1.0.0:gear.define`. [Inputs](../../parity/gear.json) and [frozen outcomes](../../fixtures/parity/gear.json) with the [clean test](P15.5-ci.txt#L622).

## gear.fit

readings the profile does not have are refused (v1 dropped them without a word); wear and repair draws are keyed on a key made from the item's name as v1 made item ids

Native command `gear@1.0.0:gear.fit`. [Inputs](../../parity/gear.json) and [frozen outcomes](../../fixtures/parity/gear.json) with the [clean test](P15.5-ci.txt#L622).

- gear 1.18 changed from accepted to refused. v1 drops readings the profile does not have without a word; v2 refuses them

## gear.service

outcome is good or botched (v1 kept any word); a repair by hand practises the skill meter through the meter module; the rust log is the skills module's

Native command `gear@1.0.0:gear.service`. [Inputs](../../parity/gear.json) and [frozen outcomes](../../fixtures/parity/gear.json) with the [clean test](P15.5-ci.txt#L622).

## travel

a vehicle's fuel, odometer and wear go through gear 1.1.0 (gear.drive); a part's failure draw is keyed on the destination's name as v1 made place ids

Native command `travel@1.0.0:travel.go`. [Inputs](../../parity/travel.json) and [frozen outcomes](../../fixtures/parity/travel.json) with the [clean test](P15.5-ci.txt#L721).

## task.do

a habit it names is counted by the habit module from skill.tried; gear worn by miles or days by a job is not worn (follow-up)

Native command `skill@1.0.0:skill.task`. [Inputs](../../parity/skills.json) and [frozen outcomes](../../fixtures/parity/skills.json) with the [clean test](P15.5-ci.txt#L694).

## timer.start

minutes or a wait out of range are refused, not moved into range

Native command `timer@1.0.0:timer.start`. [Inputs](../../parity/time.json) and [frozen outcomes](../../fixtures/parity/time.json) with the [clean test](P15.5-ci.txt#L712).

- time 4.1 changed from accepted to refused. v1 turned a timer of 0 minutes into one of 1; v2 refuses it (a value is never silently replaced)

## bed.profile

a recovery past 240 minutes is refused (v1 set it to 240)

Native command `bed@1.0.0:bed.profile`. [Inputs](../../parity/intimacy.json) and [frozen outcomes](../../fixtures/parity/intimacy.json) with the [clean test](P15.5-ci.txt#L637).

- intimacy 3.16 changed from accepted to refused. a recovery past 240 minutes is refused (v1 set it to 240)

## door.set

the place is always named (v1 fell back to the scene's)

Native command `place@1.2.0:place.door`. [Inputs](../../parity/geography.json) and [frozen outcomes](../../fixtures/parity/geography.json) with the [clean test](P15.5-ci.txt#L625).

## goal.set

the planner that acts on an auto goal off-screen (decide, runGoals) is in goal 1.1.0 (P09.2), at fixed times of the story day; ids are the engine's

Native command `goal@1.0.0:goal.set`. [Inputs](../../parity/goals.json) and [frozen outcomes](../../fixtures/parity/goals.json) with the [clean test](P15.5-ci.txt#L633).

## map.set

an unknown street kind is refused, not turned into "street"

Native command `place@1.2.0:place.map`. [Inputs](../../parity/geography.json) and [frozen outcomes](../../fixtures/parity/geography.json) with the [clean test](P15.5-ci.txt#L625).

- geography 4.8 changed from accepted to refused. v1 silently turned an unknown street kind into "street"; v2 refuses the unknown value (a field is never silently replaced)

## kit.buy

which listed things are creator gear is kept by media (media.kitOffer; v1 kept it on the price list); the item is made through the item module, and the gear joins the kit when it exists

Native command `media@1.0.0:media.buy`. [Inputs](../../parity/sponsors.json) and [frozen outcomes](../../fixtures/parity/sponsors.json) with the [clean test](P15.5-ci.txt#L702).

## sponsor.offer

an offer a sponsor makes on its own names its real reply-by date in its message (v1 named a later one)

Native command `media@1.0.0:media.sponsorOffer`. [Inputs](../../parity/sponsors.json) and [frozen outcomes](../../fixtures/parity/sponsors.json) with the [clean test](P15.5-ci.txt#L702).

## service.list

the story a listing came from is a field (chat), not v1's hidden _chat

Native command `media@1.0.0:media.serviceList`. [Inputs](../../parity/services.json) and [frozen outcomes](../../fixtures/parity/services.json) with the [clean test](P15.5-ci.txt#L690).

## body.set

numbers must be numbers (v1 also read "12" as 12)

Native command `physique@1.0.0:physique.measure`. [Inputs](../../parity/intimacy.json) and [frozen outcomes](../../fixtures/parity/intimacy.json) with the [clean test](P15.5-ci.txt#L637).

## pos.set

a model placing two people together while one is elsewhere is refused with the reason (v1 moved the player)

Native command `posture@1.0.0:posture.set`. [Inputs](../../parity/spatial.json) and [frozen outcomes](../../fixtures/parity/spatial.json) with the [clean test](P15.5-ci.txt#L696).

## contact.set

two people a model puts in contact while apart are refused with the reason (v1 moved the player); minutes out of 1 to 600 are refused, not moved into range; what touch teaches (felt body facts) is knowledge's (evidence/P06/follow-ups.md)

Native command `touch@1.0.0:touch.set`. [Inputs](../../parity/intimacy.json) and [frozen outcomes](../../fixtures/parity/intimacy.json) with the [clean test](P15.5-ci.txt#L637).

## act.set

as contact.set; the catalog entry (spec) is checked by its schema

Native command `touch@1.0.0:touch.act`. [Inputs](../../parity/intimacy.json) and [frozen outcomes](../../fixtures/parity/intimacy.json) with the [clean test](P15.5-ci.txt#L637).

## bill.set

"" clears the account, debt or owner (v2 takes no nulls); numbers must be numbers; ids are the engine's

Native command `money@1.0.0:money.bill`. [Inputs](../../parity/money.json) and [frozen outcomes](../../fixtures/parity/money.json) with the [clean test](P15.5-ci.txt#L656).

## order.add

ids are the engine's; an order is found by its id or its first thing's name (v1: by id only); delivered things are made through the item module

Native command `order@1.0.0:order.add`. [Inputs](../../parity/orders.json) and [frozen outcomes](../../fixtures/parity/orders.json) with the [clean test](P15.5-ci.txt#L662).

## text.add

a text over 600 characters is refused, not cut; ids are the engine's; a name two people share is refused

Native command `text@1.0.0:text.add`. [Inputs](../../parity/texting.json) and [frozen outcomes](../../fixtures/parity/texting.json) with the [clean test](P15.5-ci.txt#L710).

## await.add

the reply time is chosen as in v1 but from v2's own record keys; v1's signed shift, which put some 8 AM replies before 8, is fixed

Native command `await@1.0.0:await.add`. [Inputs](../../parity/waiting.json) and [frozen outcomes](../../fixtures/parity/waiting.json) with the [clean test](P15.5-ci.txt#L724).

## encounter.config

the roll after each turn is encounter.pass (the engine's); a visit's key names the venue as v1 made place ids; ids are the engine's

Native command `encounter@1.0.0:encounter.config`. [Inputs](../../parity/encounters.json) and [frozen outcomes](../../fixtures/parity/encounters.json) with the [clean test](P15.5-ci.txt#L611).

## substance.define

levels are substance's own, not also a meter; numbers must be numbers

Native command `substance@1.0.0:substance.define`. [Inputs](../../parity/substances.json) and [frozen outcomes](../../fixtures/parity/substances.json) with the [clean test](P15.5-ci.txt#L707).

## substance.set

lastUse is kept as a full time (v1 kept the text as typed)

Native command `substance@1.0.0:substance.set`. [Inputs](../../parity/substances.json) and [frozen outcomes](../../fixtures/parity/substances.json) with the [clean test](P15.5-ci.txt#L707).

## fan.person

the handle is linked to the person in media (fans.people) only; v1 also wrote a fan field on the character

Native command `media@1.0.0:media.fanPerson`. [Inputs](../../parity/fans.json) and [frozen outcomes](../../fixtures/parity/fans.json) with the [clean test](P15.5-ci.txt#L616).

## request.deliver

a meetup is paid in person through money.credit (shared out by the income split, as v1); the to-dos and plans for the work close through story.update and schedule.update

Native command `media@1.0.0:media.deliver`. [Inputs](../../parity/fans.json) and [frozen outcomes](../../fixtures/parity/fans.json) with the [clean test](P15.5-ci.txt#L616).

- fans 1.65 changed from accepted to accepted. the thread is closed through story.update, which notes when it was touched; v1 set the status directly

## autopilot.set

a queue item's ops are kept as given, to run as v2 operations when the item goes through (the writer that fills and runs the queue is a follow-up)

Native command `media@1.0.0:media.autopilot`. [Inputs](../../parity/autopilot.json) and [frozen outcomes](../../fixtures/parity/autopilot.json) with the [clean test](P15.5-ci.txt#L579).

## business.add

ids are the engine's; an unknown place is refused (v1 left the place empty without a word); the client is the scene's player

Native command `business@1.0.0:business.add`. [Inputs](../../parity/businesses.json) and [frozen outcomes](../../fixtures/parity/businesses.json) with the [clean test](P15.5-ci.txt#L586).

## business.set

"" clears the handle, client or owner (v2 takes no nulls); knownBy ["all"] for everyone; numbers must be numbers

Native command `business@1.0.0:business.update`. [Inputs](../../parity/businesses.json) and [frozen outcomes](../../fixtures/parity/businesses.json) with the [clean test](P15.5-ci.txt#L586).

## business.tag

a media command: the tag lives with the comment, message or release, and the people it reaches with the media; the business module only counts those who came (business@1.1.0 business.referred: perks unlock, the client gets a text)

Native command `media@1.0.0:media.tag`. [Inputs](../../parity/services.json) and [frozen outcomes](../../fixtures/parity/services.json) with the [clean test](P15.5-ci.txt#L690).

## business.buy

pays through the money module; perks unlock from referrals that naming the business to fans brings (P06.4)

Native command `business@1.0.0:business.buy`. [Inputs](../../parity/businesses.json) and [frozen outcomes](../../fixtures/parity/businesses.json) with the [clean test](P15.5-ci.txt#L586).

## mark.add

ids are the engine's; a name two people or things share is refused

Native command `mark@1.0.0:mark.add`. [Inputs](../../parity/body.json) and [frozen outcomes](../../fixtures/parity/body.json) with the [clean test](P15.5-ci.txt#L581).

## cycle.set

day1 must be a time; naming a cycle that does not exist is refused (v1 made a new one); ids are the engine's

Native command `cycle@1.0.0:cycle.set`. [Inputs](../../parity/body.json) and [frozen outcomes](../../fixtures/parity/body.json) with the [clean test](P15.5-ci.txt#L581).

## macro

all or nothing: one refused operation refuses the happening (v1 applied what it could); the campaign's happenings are v2 operations

Native command `rules@1.0.0:rules.happen`. [Inputs](../../parity/rules.json) and [frozen outcomes](../../fixtures/parity/rules.json) with the [clean test](P15.5-ci.txt#L683).
