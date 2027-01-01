# Start Campaign and the campaign@2 format

[Documentation](README.md) · [Play](PLAY.md) · [Local setup](LOCAL-SETUP.md)

## Play The Clock Shop

Start with a [local account](LOCAL-SETUP.md). The example uses the file `fixtures/clock-shop.campaign.json` in your checkout. Launching the opening makes no provider call. Sending a normal turn afterwards can use configured services and incur charges.

1. Open **Library → Campaign Studio → Install campaign**.
2. Under **Campaign file**, select [the Clock Shop file](../fixtures/clock-shop.campaign.json). Choose **Validate campaign**, review the summary and choose **Approve and install**.
3. Choose **Start Campaign** for *The Clock Shop*. Check the role, time and world. Keep the defaults for this run and confirm **Start Campaign** in the dialog. Cancelling leaves the installed edition intact.
4. Look for the workshop at 9 AM and the line “The workshop bell rings. A parcel slides under the door.” Try drafting “I turn the parcel over. Is there a return address?”

[View the opening on a phone](../evidence/P12/campaign-opening.png) · [See the desktop view](assets/clock-shop.png)

You can also launch an installed edition from **Home** or **Library** and customize unlocked fields.

**Start Again** opens a fresh setup for the pinned edition. Use Manage Versions to start another installed version. A running story autosaves normally. Raw story backup export is unavailable for campaign runs because it contains private simulation data. Keep a [database backup](RECOVERY.md).

## Creating an edition

Use Campaign Studio to build from visible World Studio places and Library material. Check the generated JSON before approval. The builder copies selected content. Later Library edits do not flow into the package. Use the operation lists for detailed geography, schedules and simulation state. For a working example open the fixture's payload. The authoritative strict schemas are CampaignBody, CampaignSetup, CardBody and PresetValues in packages/contracts/src/index.ts.

A file is a JSON object with **payload** and **checksum**. The checksum is lowercase SHA-256 over the core canonical JSON of the payload, before default filling on import. Studio's author review produces a normalized downloadable file and computes its checksum. Integrity does not establish publisher identity. Review before installing. Changes require reapproval and a new positive integer version under the same stable id. No code, plugins, credentials, remote asset fetches, database rows or replay events belong in a package.

* Use format `continuum-2/campaign@2`, stable id, version, title, description, author, rights, publication and optional cover. Use metadata-free PNG data URLs for cover and portraits. Declare the rights to all included work.
* Embed world with stable id, version, title, timezone (an Intl time zone), shared and ordered operations. Set at to local YYYY-MM-DDTHH:mm and location to the opening place name. The time zone identifies the wall clock. The simulation advances by game minutes without automatic DST conversion. Put places before routes, parents before dependents and actors before references. Define schedules, climate, calendar, travel and commerce through the corresponding installed commands.
* List exact module id/version pins and any supported settings in modules. Include transitive dependencies. optional adds opt-in pins. Default setup must work without them. Optional pins do not conditionally remove operations. Missing commands, unknown schemas, dependency errors and conflicting versions block setup. Use preset to recommend story settings and overrides to unlock supported fields. The standard preset is applied first, then campaign values and finally permitted changes. Provider configuration stays on the account.
* Each cast role needs a unique lowercase key id, label, playable flag and one or more variants with id and card. The first playable role and first pairing (otherwise first variants) supply defaults. Set persona to allow a Library persona. Only editable name, age, gender, pronouns, looks and about values can be replaced. Use distinctive role ids instead of player when multiple roles are playable. Pairings contain name and versions keyed by role and select every variable role. Omit pairings for free combinations.
* For additional fields give id, label, kind (text, long, toggle, number or choice), initial and optional min/max or choices. Variants may supply defaults. Reference names with `@{role-id}`, the chosen player with `@{player}`, and values with `@{role-id.field-id}`. An entire payload value consisting of one reference preserves numeric and boolean types. Embedded references produce text. Keep cast names literal and unique. Changing a name does not rewrite literal strings elsewhere.
* Operations contain kind, payload and optionally schema. Use named references understood by the module's command, never ids copied from a save. Each launch allocates fresh engine identities. Build starting outfits and equipment after items, bills after accounts, and rules after their dependencies. Use knowledge operations for scoped facts. Use native schedules and rules for future events and conditional behavior. An actions entry maps label, id and params to a defined rules macro.
* The engine pins modules, begins the clock, creates actors, selects the player and applies cards. Then it plans world operations, each selected variant's operations followed by that role's playerOps or otherOps, pairing operations and campaign operations. Finally it moves the player to location and sets the scene. Do not repeat scene.player, clock.begin, clock.set, clock.advance or cast.use. Position the rest of the cast explicitly. Preview errors count steps from the start of the generated sequence.
* A player variant opening takes precedence over opening, then the first narrative text. One authored reply is recorded when provided. An empty open-ended setup hands control to the player. No ending or graph is required. Optional narrative nodes have title, text and choices with label and zero-based target. Choices reveal their destination on the active branch. Use guidance only for instructions the narrator may see immediately.

## Trust and playtests

Selection exposes metadata, art, role identities and appearance, unlocked biography, fields and defaults, pairings, module pins and effective settings. Treat these as public. Keep secrets out of labels, presets, guidance, public operations and cards. Use scoped knowledge and deferred narrative for unrevealed content. Author notes are separate. Distribution editions reject authorNotes and private card notes and disable source editing and full inspection. Review all free text for secrets before sharing. A person controlling the file, server or database can read embedded content. This is not encryption or copy protection.

Scene rehearsal remains available for scenario@1. Live starts of those limited scenarios use visible places, cast, a derived clock and the first objective. Use campaign@2 for simulation state. Full simulation Playtest starts a separate isolated story. Open Modules to inspect an author test, restart, discard or keep it. A restart replaces the test after successful construction. Keeping removes disposable status. Ordinary interaction can incur provider charges.

Shared play is explicit. First create a shared instance when permitted. Later launches can join a matching active world as writer or read-only participant from now. Only normal shared-world publications cross stories. The template fingerprint includes the entire world definition. A matching title alone is insufficient.

## Resource limits

The HTTP envelope is limited to 16 MiB. Validation bounds nesting to 32 and visits to 400,000 values. Allow up to 200 roles with 20 variants each, 100 pairings, 15,000 world and 15,000 campaign operations, 2,000 per supplemental list, 30,000 combined authored commands and 24 million serialized expanded payload characters. The planner processes bounded batches in order. Art is limited to 1.4 million data URL characters per image and must pass the picture validator. The opening is limited to 50,000 characters. World Studio supports 2,000 places and 6,000 routes. Module constraints still apply. Preview every supported role and pairing before publishing. Installation checks the default, and launch rechecks the selected configuration.

## Simulation setup checks

At new launch, explicitly configured enabled channels are materialized when no platform selection operation was supplied. Disabled platforms stay disabled. An unregistered outlet can hold a handle while awaiting verification. Keep pending status in an open story thread until an actual response. A profile or tolerance referencing a known bundled substance can supply its missing definition at setup when there is no explicit pack selection for it. Authored definitions take precedence. Older saves retain their recorded setup.

## Private installations and interactive editions

For an operator-managed distribution edition, keep the source outside the web root. Set `CN2_DATA_DIR` to the initialized data directory. Run `node apps/server/src/install-campaign.ts <account> <path>` for the preview, then repeat with the returned approval as the final argument. This uses the same validation, account-bound approval and immutable installation as Studio. Only the server reads the file. File, database and backup access can expose unreleased text.

An edition can supply `lore` entries with `terms` and `text`. These are public references. Up to six whole-term matches from the current message and four recent lines supplement narrator guidance. Never put restricted knowledge here.

Narrative nodes may grant stable keys through `grants`. A choice can require all listed threshold groups, each written as `{"of":["first","second","third"],"count":2}`, or hide itself when any key in `unless` has been earned. Repeated keys count once. Only reached nodes on the current branch contribute. A `pendingOrder` condition matches a currently ordered item by order name. Use unique names. The client submits the index of the visible option at the displayed head. A choice with `operations` plans up to 50 native commands as the owner and commits both lines and the effects together. Do not use a choice to duplicate changes already made through free play.

An optional `race` specifies vehicle, driver, course, surface, tires, condition, opponent, seed, decisions, authored percentage chance and a loss destination. Identical inputs produce the same result. Both outcomes share the choice's operations. Vehicle state and odds are authored inputs, not a live physics calculation.

Profile 1.1 adds clock-driven adult birthdays. Travel 1.2 adds opt-in owner restrictions on named vehicles with one-trip guest permission. Clear those settings before a module downgrade. See the [command reference](modules/OPERATIONS.md).

## Reusable setups

An edition with an interview offers **Play Preset**, **Customize** and **My Setups**. See [Narrated campaign setup](NARRATED-CAMPAIGN-SETUP.md) for the example, binding rules, premise checks, role selection and replay.

## Narrating confirmed actions

Campaign choices with operations are planned once. The writer gets the start time and the already projected final world, including any remaining travel. The reviewer checks the endpoint. A clear early arrival or out-of-range device reading can trigger one fresh draft. An unresolved contradiction with the active route stops the step before commit. A successful trace includes actual committed minutes. These actions never run a second extraction over the planned operations.

Write nicknames directionally in the public character profile. For example, use ‘Sam calls Robin "Roo" affectionately.’ Keep the speaker and the person named explicit. Install a new edition to change the default for future stories. Existing stories retain their own profiles.

## Rewriting or replaying a reply

The opening and verbatim scripted choice results stay fixed. For the latest generated reply, choose **Rewrite reply** to replace only the narration. The app keeps the earlier wording in version history. The current clock, items, money, character details, scene progression and subsequent manual changes stay in place. A reply still awaiting tracking must finish first. Practice stories use scripted replies.

Choose **Alternate timeline** to play the turn again on a separate branch. With unchanged input, the alternate uses the recorded path and revalidates the choices from the pre-turn state. Ambiguous or unavailable choices stop the attempt. The original branch keeps its own reply, effects and any later corrections. Use the reply arrows to return to it. **Undo the last change** reverses a manual change on the current branch.
