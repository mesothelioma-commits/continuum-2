# P06 follow-ups

Legacy behaviour found while rebuilding a domain that belongs to a module built earlier, or to a later ticket. Each
must be owned (built, or recorded as dropped with a reason) before the P06.5 gate.

| Legacy behaviour | Legacy source | Owner | Status |
| --- | --- | --- | --- |
| Something carried in the hands for 12 story hours is set down where the person is | src/state/ops.js settleHands | item | open |
| Cups, food and the like are put down within 30 minutes (phones, bags and keys stay) | src/state/ops.js setDownHeld | item | open |
| A thread nobody touched in 30 story days is dropped (missions and goals stay) | src/state/ops.js settleHands | objectives (P06.4) | open |
| After a night or most of a day, yesterday's clothes go back to the person's bedroom (jewelry and glasses stay); only with upkeep set | src/state/body.js offscreenUpkeep | body / clothing | open |
| Seeing is knowing: after each turn, body facts someone can plainly see (zone uncovered, lit, in view) become known to them | src/state/physical.js sightPass | knowledge (P07) | open |
| Feeling is knowing: a touching hand learns the body facts of the zone it touches (not those one can only see) | src/state/physical.js touchReveal | knowledge (P07) | open |
| "Has felt" facts from measurements on contact (grip, hug height, waist, lap) | src/state/physical.js learnFromContact, contactNotes | knowledge (P07) | open |
| Positions relative to someone end when the two are no longer in the same place | src/state/physical.js physicalPass | posture | open |
| The prompt's notes of clothes taken off automatically for oral sex or intercourse | src/state/physical.js bareHips (s.autoUndress) | prompt (P08) | open |
| How someone is on a substance for the prompt: bands after tolerance, what is still coming on, mixes, after-effects, cravings for regulars, their profile | src/state/substances.js substanceReadings, substanceLines | prompt (P08); substance exports feltLevel | open |
| What the tracker may report: forms and stashes | src/state/substances.js substanceGuide, stashGuide | tracker (P07) | open |
| "About 4 drinks left" on a stash's label | src/state/substances.js stashLabel | web (P09) | open |
| Naming a business to fans in a reply or on a release (business.tag); fans told decide, seeded, whether they go | src/state/business.js business.tag | business with outlets and projects (P06.4) | open |
| Referrals: those who decided to go come weeks later; viewers of a tagged release go; a perk tier reached unlocks the perk and the business texts its client | src/state/business.js simulateBusinesses, textClient | business with outlets and texts (P06.4) | open |
| Businesses the characters know, and the perks they have earned, in the prompt | src/state/business.js businessLines | prompt (P08) | open |
| Using a service from another story, its owners' replies, and the listings each story publishes (service.list, service.use, service.reply) | src/state/services.js | world history across stories (P06.4 / P10) | open |
| Sales of releases, tips and subscriptions (sale.record) | src/state/economy.js | media: outlets and projects (P06.4) | open |
| Creator gear: buying and grading it (kit.buy, kit.set), and gear on a venue's price list (venue.offer kit) | src/state/kit.js, src/state/economy.js | media (P06.4) | open |
| Prices, jobs and orders in the prompt | src/state/economy.js economyLines, src/state/life.js | prompt (P08) | open |
| Travel: distance on the world's map, time by mode and hour, fares, fuel and miles of wear for the vehicle taken, where it is parked (travel.map, travel) | src/state/gear.js travel, tripEstimate | travel (P06.4) with gear | open |
| Skills: skill.set, skill.practice, the log of a skill's best and last practice, and rust after a month idle (gear.service practises through meter today) | src/state/gear.js practice, rustSkills | skill 1.0.0 (P06.4); gear 1.1.0 to practise through skill.practice so a repair is logged (P08) | done in skill 1.0.0; gear's log open |
| Skilled jobs that use up gear stats and wear gear (task.define, task.do consumes, wear) | src/state/gear.js TASK_OPS, useUp | skill 1.0.0 (P06.4); wear by miles or days needs a gear command (gear 1.1.0, P08) | done but miles/days wear |
| Gear in the prompt: news, parts due, low fuel, readiness | src/state/gear.js gearLines | prompt (P08) | open |
| A model's scene summary that has someone naked ("finds Robin naked") takes their clothes off, as a posture or look does (person.set) | src/state/ops.js scene.set, physical.js undressIfNaked | scene with person (P06.4) | open |
| A resident walking into the scene keeps their record's looks and who they are | src/state/ops.js char.add residentFor | resident 1.0.0 (P06.4) | done (the story's own words on arrival win: a recorded difference) |
| The rule pass after each turn (rules.run for each rule, up to four passes while rules fire, rules.failed for a refused one) and rule notes and closing lines in the prompt (ruleNotes, ruleClosing) | src/rules.js runRules, activeNotes, activeClosing; src/history.js | turn pipeline (P07) | open |
| Rule conditions on threads, projects, outlets, cast, pack options, scene stage and shoots | src/rules.js test | rules 1.1.0 with those modules (P06.4 media, narrative) | open |
| A yes given while impaired needs a sober re-check (consent reads rules' capacity: impaired()) | src/state/ops.js deal.respond | consent 1.1.0 (P08) | open |
| Translating a v1 campaign's rules, capacity and happenings (v1 operations) into v2 operations | src/campaign.js | campaign import (P08) | open |
| Dealing a hand (draw, hold'em, high card, dice) with the table's button | src/state/games.js dealHand | table button (P10) | open |
| Voice sheet, narration and the tic check in the prompt and the style monitor | src/state/voice.js voiceLines, narrationLine; src/style.js | turn pipeline (P07) | open |
| The goal planner: options from free time, money, things, hours and travel, others' consent as questions; runGoals acts on auto goals for people away from the scene in the tick; goal conflicts and abandonIf | src/state/goals.js decide, runGoals, goalConflicts | goal 1.1.0 (P07 with the tick) | open |
| Where a resident's routine puts them now, and their lines in the prompt | src/state/residents.js routineNow, residentKnown | turn pipeline (P07) | open |
| Trait, drive, personality and habit lines in the prompt (traits by zone in view, drive strength words, learned levels) | src/state/body.js, bonds.js bondLines, goals.js, life.js habitNow | turn pipeline (P07) | open |
| The NPC, people and personality writers (who gets a profile, the model calls, their prompts) and profile lines in the prompt | src/state/npc.js, people.js, persona.js, src/npc-writer.js | turn pipeline and writers (P07) | open |
| The city's weekly life (residents' trips, pets, ups and downs, partners, venue news and short renovations; runCityLife from the tick) | src/state/citylife.js runCityLife | city 1.1.0 (P07 with the tick) | open |
| Sharing the world between stories (publishing city events, news and claims; catching up in publication order; conflicts shown) | src/state/world.js | world sync (P09) | open |
| Threads, slips and city news in the prompt; slips corrected in the next reply | src/prompt.js, src/state/ops.js slip.add | turn pipeline (P07) | open |
| Opening hours (place.add and place.set hours; open now, next change) | src/state/life.js parseHours, openStatus | hours 1.0.0 (P06.4) | done |
| Short closures (a renovation) that close a place with hours for a while; read by openStatus | src/state/citylife.js closedNow | hours 1.1.0 with city 1.1.0 (P07) | open |
| The encounter roll after each turn (encounter.pass) and the stranger's lines in the prompt (who she is drawn to by now, interests, limits) | src/state/history.js, src/state/encounters.js encounterLines | turn pipeline (P07) | open |
| What a viewer sees on a floor plan (planView: dark rooms, who is visible, doors, spots, last-known markers) and its drawing | src/state/floorplan.js planView, planSvg, planText | client (P11) | open |
| A take that ends logs what the cameras captured and puts the footage on each camera that shot it | src/state/production.js project.record, media.js captureNow | media, cameras (P06.4) | done (media 1.0.0, parity family cameras) |
| A release starts the audience wave (done: media 1.0.0, parity family audience) and the posting agent's automatic marketing; outlet autoPromote sites | src/state/production.js project.release, outlet.set; marketing.js autoMarketing | media, marketing (P06.4) | done (media 1.0.0, parity families audience and marketing) |
| A video or photo sent to the fan who ordered it delivers their custom | src/state/gallery.js media.send fanOrder | media, fans (P06.4) | done (media 1.0.0, parity family fans) |
| The turn loop runs media.cameras after each turn's operations (v1's camera pass), as it runs encounter.pass | src/store.js, src/state/history.js cameraPass | turn loop (P07) | open |
| Camera and release prompt lines: cameras in the scene, who is in frame, privacy warnings while recording, release dashboards, prices still to choose | src/state/media.js mediaLines, waveText | prompt (P07) | open |
| Marketing prompt lines and the marketing dashboard model: accounts, per-site totals, the posting agent's skips | src/state/marketing.js accountList, marketingReport, marketingLines, marketingModel | prompt (P07), app (P11) | open |
| Fan prompt lines and the fan desk: inbox and comment summaries, focus, threads with one fan, the page note, highlights' quiet count, community line | src/state/fans.js fanLines, inboxLine, showLine, talkLine, commentSummary, fanThread, pageNote, quietLine, communityLine | prompt (P07), app (P11) | open |
| The fan writer: words for a fan's follow-up, answer or new message in the fan's own voice (a person's when the handle is theirs) | src/fanwriter.js and the fan desk | model calls (P08) | open |
| Tube prompt lines (what is on screen, a video playing) and the tube page in the app | src/state/tube.js tubeLines, videoLine, tubeModel | prompt (P07), app (P11) | open |
| A pack's platform options: which platforms a story has on (platform-<id> options, a definition's own default) and which it cannot switch off (a registered channel or a release); platform kinds described in words | src/state/platforms.js enabledPlatforms, lockedPlatforms, platformKey, KIND_TEXT; src/packs.js | packs (P10), app (P11) | open |
| Posting schedule prompt lines and the phone's schedule page; Skip ahead filming for the schedule or the bank (video ideas from one background model call, holdBank while it films) | src/state/postplan.js postPlanLines, weekStatus, postPlanModel, ideaPrompt, parseIdeas, plainIdea, bankOps, videoOps, homeRooms; app/skip.mjs | prompt (P07), model calls (P08), app (P11) | open |
| The autopilot's plan and writer: what to queue (replies, requests, bookings without clashes, promos, ads, deals, bills), running Auto items after the grace time, the daily report and the crew member's mention; the phone's autopilot page | src/state/autopilot.js autopilotOf, modeNow, bookings, plan, report lines; src/autopilotwriter.js | model calls (P08), turn loop (P07), app (P11) | open |
| Sponsorship prompt lines and the phone's Deals screen | src/state/deals.js dealLines, dealsModel | prompt (P07), app (P11) | open |
| Creator gear prompt line (what their gear adds to a video) | src/state/kit.js kitLines | prompt (P07) | open |
| Shoot prompt lines and the director's bar: plans waiting, the shoot on set (beat, takes, lengths, off-script), filmed and edited videos waiting to be posted, kinds of video to pitch; who a new plan starts with | src/state/shoot.js shootLines, lengthText, pitchConcepts, conceptsFor, defaultRoles | prompt (P07), app (P11) | open |
| Service and business prompt lines: other stories' services the characters could find, uses waiting for an answer, businesses the characters know and what naming them has earned; the world history that lists services and carries answers between stories | src/state/services.js serviceLines, src/state/business.js businessLines, src/world history | prompt (P07), world (P09) | open |
