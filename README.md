# Continuum 2.0

Continuum 2.0 is a self-hosted web app for solo and group roleplay. Write what your character says or does, see how the scene unfolds, and return later to a world that remembers what happened. You can connect an AI narrator or run a party as the game master (GM) and write the replies yourself.

> **Continuum 2.0 is an AI-generated app. AI wrote all of the application code. No human did any of the coding.**

## How a turn works

Imagine your character gives a key to a friend while a guard is outside. Continuum tracks who holds the key and who witnessed the handoff. The friend can remember receiving it, while the guard needs a way to learn about it. When you resume the story, those details still matter.

The narrator writes the scene. The game engine checks proposed changes against the story’s rules and saved facts. If a change needs your judgment, open **To review** to see what it would do before you decide.

## What you can do

- **Play a continuing story.** Track locations, possessions, relationships, money, travel and time. Check a memory against the original scene and correct a mistaken fact.
- **Build a world.** Use [World Studio](#world-studio) to define places, residents, calendars and travel routes. In [Campaign Studio](#campaign-studio), write branching paths, play through them and review what others will see before sharing.
- **Run a party for up to five players.** Collect actions in order or all at once. Players can send private notes to the GM, who can resolve competing actions and publish both shared and individual replies.
- **Customize each story.** Reuse character cards, personas and storytelling presets. Choose from 25 bundled [story packs](#story-packs) and manage gameplay modules for each story.
- **Choose a narrator.** Connect an OpenAI-compatible service, Anthropic or a local Ollama instance. Administrators can set optional spending limits.
- **Keep your stories.** Save a story to a file, restore it as a separate copy or back up the whole installation.

## Try it first

Follow the [local setup instructions](#running-continuum-20-locally), sign in and choose **Try a practice story** on Home. The seven-step guide uses scripted replies and makes no AI calls. You can start without an API key or SillyTavern.

For a first experiment, create a story with **Start with the test world** selected. Open **Scene**, pass the mug from Robin to Sam and advance the clock. Reload the story to check who has the mug and what time it is.

[Party guide](#playing-with-a-party) · [Self-hosting and recovery](docs/DEPLOYMENT.md) · [Development documents](#architecture-and-delivery-documents) · [MIT licence](LICENSE)

## Playing with a party

On Home, open **Parties**. The story owner chooses a story and a party name, then adds up to five existing accounts by name. Give each a label safe for the group to see. Players open Parties from their own accounts, write a proposed group action or a note for the GM, or pass. The GM can pause, remove a seat, lock when everyone is ready, or reopen. Copy unsent words before leaving. Only submitted actions survive a reload.

In **Round rules**, choose simultaneous or ordered play and how to handle missing players. Joining by ID is off by default. Bind a seat to a visible character before it submits if you want to award an item. At lock, allow or decline actions and give competing actions a common claim. Resolve applies approved item transfers immediately. Review the shared account and each personal reply, approve the displayed versions, then publish to the party transcript. Start the next round to collect new actions.

You can write every reply yourself. Asking the configured narrator sends the indicated projection to that service and may incur charges. A seat alone cannot read the owner's story. See [multiplayer rules](docs/MULTIPLAYER-SPECIFICATION.md).

## Running Continuum 2.0 locally

Needs Node 24 (`.node-version`) and Python 3 for the kit checks.

```sh
npm ci                                   # install from the lockfile
npm run check                            # type check, dependency boundaries, unit and server tests
npm run -w @cn2/web build                # build the web app
printf 'a long password\n' | CN2_DATA_DIR=/abs/data node apps/server/src/admin.ts create-account <name>   # the first one; more under Administration
CN2_DATA_DIR=/abs/data CN2_MOCK_PROVIDER=true node apps/server/src/main.ts   # http://127.0.0.1:5280
tools/ci.sh                              # everything, from a clean checkout, including the browser tests
docker compose up --build -d             # the same server in a container (compose.yaml)
```

In a story, `?shell=classic` opens the first interface and `?shell=new` the new one (P10, [what is built](docs/UX-INTEGRATION.md)).

Open Connection in the story to inspect the latest turn receipt. Check again and Refresh story only read the story. Review draft puts the cursor back in your words. Send is a separate action. Reading settings show when an account update needs another try.

If device storage fails, copy your text before leaving the page. "Copy it" includes the draft and any text waiting beside it. If the browser denies clipboard access, select and copy the text manually. A read-only story still lets you copy an existing draft.

If two tabs edit the same turn, compare the drafts before sending. Keep this box, use the other draft, or combine both. Resolve the choice before closing the tab. A reload can recover the displaced copy when tab storage works. If a stopped reply cannot be loaded, choose "Check unfinished reply" to look it up again without sending another turn.

When a correction expires, check its effects again before approving. If the reply to an approval is lost, check the refreshed story first. The change may already have happened. Administration → Server shows the time of the last check. Choose "Check again" to refresh it.

Choose "Show it in the story" to check a source on the current branch. If the line has changed, "Compare versions" opens its history. If someone edits a line while you are writing, compare the current words with yours. "Keep my edit" leaves the final save up to you.

Home begins with the story played last. Choose "Try a practice story" for a seven-step guide with scripted replies and no AI calls. "Arrange this page" changes the order, hides sections and can reopen your last story when you open the app already signed in. Signing in at Home always leaves you there. Automatic trash deletion is off until you confirm a duration. Add `?safe` to a page address to start with standard settings and no picture views. In World, the owner can share public events between their stories, preview a return and resolve conflicts. "Quick Play" starts one with everything in it; "More" beside a story pins, renames, archives or throws it in the trash, from where it can be put back or deleted for good. "Save a copy" there gives a story as a file and "Restore a story" adds one as a new story; an administrator also has "Back up now" for the whole installation ([restoring one](docs/DEPLOYMENT.md)). "Library" holds your cards, personas and presets in versions: a new story can start with a persona, "Cards" in a story takes someone in, and "Storyteller" says how it is told. Ctrl or Cmd and K finds a page, a person, a thing or something to do; Reading has the other keys and what Enter does.

Settings are environment variables starting with CN2_ (apps/server/src/config.ts); unknown ones are refused. No AI key or SillyTavern is needed to start.

An administrator (the first account) adds AI connections under Administration, AI: any OpenAI-compatible service, Anthropic, or Ollama. Keys are kept in `model-keys.json` in the data directory. Spending limits are optional and off until set. Once a connection writes for stories, each reply is also read for what it changed; what does not fit waits under To review in the story (`GET /api/v2/stories/{id}/reviews`) for its owner, who sees in words what it would change before deciding. A wrong fact is put right from the page of the thing or person.

When a newer build first opens an existing database it saves a checked copy in `<data>/backups/` before upgrading the schema; follow [recovery](docs/RECOVERY.md) to keep newer play separately and test an earlier build in an unused directory. Daily and monthly checked backups run automatically. Ticking "Start with the test world" when making a story adds Robin and Sam in a kitchen and a mug Robin holds, with buttons to pass the mug and move the clock (the Phase 4 check). They are in the story's Scene panel. Each story's "Modules" panel shows the modules it runs and lets the owner update, disable, install or roll them back (Phase 5); the server checks the whole set and refuses a change that would break a dependency. Module operations are listed in [docs/modules/OPERATIONS.md](docs/modules/OPERATIONS.md), generated by `npm run gen:modules -- --write`. From Phase 6 the gameplay modules (places, scene, posture, items and clothing; time, plans, timers, weather and light; knowledge, memories and privacy; relationships, consent and texts; meters, marks, cycles, fluids, touch, arousal and substances; money, jobs, prices, orders, businesses and gear; people, residents, personality, goals, profiles, threads, the city, voices, notes, card games, rules, skills, habits, opening hours, floor plans, travel and encounters; and the creator's media business, from platforms and projects to fans, sponsors, shoots and services: every legacy operation family) are checked step by step against recordings of the legacy engine (`parity/`, `fixtures/parity/`, `packages/modules/test/parity.test.ts`); `node tools/p06/legacy-record.mjs <legacy checkout>` checks the recordings, and `python -I tools/p06/register.py` the operation register. From Phase 7 a story's memory is built from its history for each person in it (`packages/intelligence/src/memory/`): who knows each fact and how they learned it (seen, overheard, felt, told, read), what they believe, and what was so once; what a viewer may be shown is chosen before anything is searched or ranked, so one person's secret never reaches another's memory, summaries or ranking; a fact or memory the player takes out or corrects cannot come back from the story model; and a model's summary must cite its records and is withdrawn when any of them changes, is forgotten or is not in the branch. `node packages/intelligence/test/evaluate.ts` scores retrieval on a made-up six-month story. An independent audit of ce9ebc9 found 16 problems; each is now a regression test and is fixed ([record](evidence/audit-ce9ebc9/README.md)). A page that was open when a turn was cut off gets the player's text back on its next load.

Continuum 2.0 is released under the [MIT licence](LICENSE) (DT-003). Campaigns sold separately carry their own terms.

The historical scenarios support regression testing. Track current audit remediation separately. SHA256SUMS describes the original distribution only. Keep a pristine copy to check transport integrity after download.

### World Studio

Open **Library** and choose **World Studio** to build a setting without a campaign. [World Studio instructions](docs/CAMPAIGN-SPECIFICATION.md) cover calendars, travel, residents, rule visibility and version recovery. Saving keeps the template private.

### Campaign Studio

In **Library**, open **Campaign Studio** and start in a saved world. Edit the example branches, preview and try each path before saving. Choose **Review public export** to inspect the complete shareable file. A second installation can preview the package before installing. See the [authoring guide](docs/CAMPAIGN-SPECIFICATION.md).

### Assets and optional services

Choose **Library** then **Assets** and select a story you own. Add a picture, mark a spot, save a version or restore a private picture file. The list and story text remain available without a picture. Image generation, local voice and group delivery are off by default. See [optional integrations](docs/OPTIONAL-INTEGRATIONS.md).

## Story packs

Open Modules inside a story and choose Story packs. The [pack guide](docs/STORY-PACKS.md) covers the 25 bundled editions, settings and actions.

## Architecture and delivery documents

- [Continuum 2.0 development roadmap](docs/DEVELOPMENT-ROADMAP.md)
- [Product requirements and scope](docs/PRODUCT-REQUIREMENTS.md)
- [Architecture and dependency rules](docs/ARCHITECTURE.md)
- [Commands, events and invariants](docs/ENGINE-CONTRACTS.md)
- [Entity identity and ownership](docs/ENTITY-IDENTITY.md)
- [State management, history and recovery](docs/STATE-MANAGEMENT.md)
- [Logical database schema and constraints](docs/DATABASE-SCHEMA.md)
- [Quality-first AI orchestration](docs/AI-ORCHESTRATION.md)
- [Narrative intelligence and acceptance](docs/NARRATIVE-INTELLIGENCE.md)
- [Memory, knowledge and retrieval](docs/MEMORY-ARCHITECTURE.md)
- [Persistent worlds and time](docs/WORLD-SIMULATION.md)
- [Independent character behavior](docs/CHARACTER-AUTONOMY.md)
- [Module implementation and migration order](docs/MODULE-DEVELOPMENT-GUIDE.md)
- [Five-player and GM play](docs/MULTIPLAYER-SPECIFICATION.md)
- [Typed API and external adapters](docs/API-SPECIFICATION.md)
- [Flagship application and design system](docs/UI-DESIGN-SYSTEM.md)
- [Building the interface design: slices, conflicts and gaps](docs/UX-INTEGRATION.md)
- [World and campaign authoring](docs/CAMPAIGN-SPECIFICATION.md)
- [Behavior inventory and parity decisions](docs/FEATURE-PARITY-MATRIX.md)
- [Local parity results and outstanding reviews](evidence/P15/P15.5.md)
- [Gameplay qualification and remaining device checks](evidence/P16/P16.5.md)
- [Local candidate and independent acceptance requirements](evidence/P17/P17.5.md)
- [Verification plan and release gates](docs/TESTING-REQUIREMENTS.md)
- [Performance, responsiveness and capacity](docs/PERFORMANCE-REQUIREMENTS.md)
- [Trust boundaries and privacy acceptance](docs/SECURITY-AND-PRIVACY.md)
- [Migration and feature-preserving cutover](docs/MIGRATION-STRATEGY.md)
- [Self-hosting, release and recovery](docs/DEPLOYMENT.md)

## Working records

- [Ticket ledger](registers/backlog.json) and [inventory guide](docs/FEATURE-PARITY-MATRIX.md)
- [Features](registers/features.csv), [operations](registers/operations.csv), [packs](registers/packs.csv), [test files](registers/tests.csv), [historical scenarios](registers/historical-scenarios.csv) and [source inventory](registers/source-index.csv)
- [Decision record](templates/ADR.md), [evidence record](templates/EVIDENCE.md) and [session handoff](templates/SESSION-HANDOFF.md)
- [Structural verifier](tools/verify-kit.py) and [first cross-system test](acceptance/one-turn.md)

See [the implementation rules](CLAUDE.md) before contributing. The [original rebuild guide](START-HERE.md) provides historical context.

## Start Campaign

[Install, customize, playtest and launch a campaign](docs/START-CAMPAIGN.md) from the Library. Try the [synthetic sample](fixtures/clock-shop.campaign.json) with an isolated story.
