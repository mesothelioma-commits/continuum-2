"""P01.1: give every file of the reference a disposition, an owner phase and a v2 target.

Writes the columns of registers/source-index.csv: disposition (preserved, redesigned, superseded, retired,
unresolved), mappedTo (the v2 place), owner (the phase that carries it, and its lead) and evidence (why). The rules
are explicit below: a source file is named one by one; tests follow the module they test; the rest go by folder.
Retired or superseded rows need the owner's acceptance (registers/decision-tickets.csv).

Run: python -I tools/p01/triage_sources.py   (rewrites the four columns; the row count and blobs are unchanged)
"""
import csv, json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REF = ROOT.parent / 'continuum-next-reference'
LEADS = {}
for line in (ROOT / 'docs/DEVELOPMENT-ROADMAP.md').read_text(encoding='utf8').splitlines():
    cells = [c.strip() for c in line.split('|')]
    if len(cells) > 5 and cells[1].startswith('P') and cells[1][1:].isdigit():
        LEADS[cells[1]] = cells[4]

M = 'packages/modules/'
# path -> (disposition, owner phase, v2 target). Redesigned: the behavior is kept, its structure changes.
SRC = {
    # P04 durable history and the operation core
    'src/state/history.js': ('redesigned', 'P04', 'packages/core (event log, replay, checkpoints)'),
    'src/state/journal.js': ('redesigned', 'P04', 'packages/core (atomic reduction; refusal leaves state unchanged)'),
    'src/state/model.js': ('redesigned', 'P04', 'packages/contracts (state schema, identity lookup)'),
    'src/state/ops.js': ('redesigned', 'P04', 'packages/core (command dispatch) + per-module commands; op compatibility map'),
    'src/state/opfields.js': ('superseded', 'P04', 'packages/contracts (generated command schemas) (DT-004)'),
    'src/state/version.js': ('superseded', 'P03', 'build metadata (DT-004)'),
    'src/state/hash.js': ('preserved', 'P04', 'packages/core (stable hash)'),
    'src/state/diff.js': ('preserved', 'P04', 'packages/core (state diff for previews)'),
    'src/state/words.js': ('preserved', 'P07', 'packages/intelligence (text features)'),
    'src/provenance.js': ('redesigned', 'P04', 'packages/core (provenance from the event log)'),
    'src/trace.js': ('redesigned', 'P04', 'packages/application (turn trace)'),
    'src/inspect.js': ('preserved', 'P06', M + 'inventory + spatial (inspect one thing)'),
    'src/store.js': ('redesigned', 'P04', 'packages/application (story state service; the SillyTavern glue is retired, ADR-0002)'),
    'src/host.js': ('redesigned', 'P03', 'packages/application ports (no SillyTavern host, ADR-0002)'),
    # P05 modules, packs, campaigns, rules
    'src/packs.js': ('redesigned', 'P05', 'packages/application (module and pack registry)'),
    'src/authoring.js': ('preserved', 'P05', 'packages/application (pack dependency graph)'),
    'src/campaign.js': ('redesigned', 'P05', 'packages/contracts (campaign format) + loader'),
    'src/rules.js': ('preserved', 'P05', M + 'rules (campaign when/while rules)'),
    'src/cast.js': ('preserved', 'P12', 'packages/application (cast and lead roles)'),
    'src/author.js': ('preserved', 'P12', 'apps/web authoring (export a world as a campaign)'),
    'src/actions.js': ('preserved', 'P10', 'apps/web action buttons'),
    # P06 domains
    'src/state/acts.js': ('preserved', 'P06', M + 'intimacy (pack-gated acts and positions)'),
    'src/state/bed.js': ('preserved', 'P06', M + 'intimacy (arousal, profiles)'),
    'src/state/fluids.js': ('preserved', 'P06', M + 'intimacy (fluids)'),
    'src/state/stances.js': ('preserved', 'P06', M + 'relationships (stances, consent)'),
    'src/state/stancegen.js': ('preserved', 'P08', 'packages/intelligence (stance drafting)'),
    'src/state/permits.js': ('preserved', 'P06', M + 'relationships (standing go-aheads)'),
    'src/state/bonds.js': ('preserved', 'P06', M + 'relationships (milestones, drives)'),
    'src/state/love.js': ('preserved', 'P06', M + 'relationships (love languages)'),
    'src/state/body.js': ('preserved', 'P06', M + 'physiology (marks, needs, upkeep)'),
    'src/state/physical.js': ('preserved', 'P06', M + 'physiology + spatial (presence, clothing, washing)'),
    'src/state/meals.js': ('preserved', 'P06', M + 'physiology (meals)'),
    'src/state/substances.js': ('preserved', 'P06', M + 'health (substances)'),
    'src/state/outfits.js': ('preserved', 'P06', M + 'inventory (clothing)'),
    'src/state/people.js': ('preserved', 'P06', M + 'characters (complete people)'),
    'src/state/persona.js': ('preserved', 'P06', M + 'personality'),
    'src/state/voice.js': ('preserved', 'P08', M + 'narrative (voice sheets)'),
    'src/state/npc.js': ('preserved', 'P06', M + 'characters (NPC profiles)'),
    'src/state/residents.js': ('preserved', 'P09', M + 'society (residents)'),
    'src/state/knowledge.js': ('preserved', 'P07', M + 'knowledge'),
    'src/state/space.js': ('preserved', 'P06', M + 'spatial (reach, sight)'),
    'src/state/topology.js': ('preserved', 'P06', M + 'geography + spatial (rooms, seats, hands)'),
    'src/state/floorplan.js': ('preserved', 'P06', M + 'geography (plans and maps)'),
    'src/state/gear.js': ('preserved', 'P06', M + 'vehicles + skills (gear, travel)'),
    'src/state/kit.js': ('preserved', 'P06', M + 'media (creator kit)'),
    'src/state/economy.js': ('preserved', 'P06', M + 'economy (prices, jobs)'),
    'src/state/growth.js': ('preserved', 'P06', M + 'economy (savings)'),
    'src/state/split.js': ('preserved', 'P06', M + 'economy (income split)'),
    'src/state/life.js': ('preserved', 'P06', M + 'economy + time (hours, bills, orders)'),
    'src/state/business.js': ('preserved', 'P06', M + 'society (businesses)'),
    'src/state/services.js': ('preserved', 'P09', M + 'society (services across stories)'),
    'src/state/deals.js': ('preserved', 'P06', M + 'media (sponsorships)'),
    'src/state/marketing.js': ('preserved', 'P06', M + 'media (marketing)'),
    'src/state/production.js': ('preserved', 'P06', M + 'media (outlets, projects)'),
    'src/state/postplan.js': ('preserved', 'P06', M + 'media (posting schedule)'),
    'src/state/platforms.js': ('preserved', 'P06', M + 'media (creator platforms)'),
    'src/state/media.js': ('preserved', 'P06', M + 'media (audience, framing)'),
    'src/state/gallery.js': ('preserved', 'P06', M + 'media (recordings as things)'),
    'src/state/shoot.js': ('preserved', 'P06', M + 'media (shoots)'),
    'src/state/live.js': ('preserved', 'P06', M + 'media (live shows)'),
    'src/state/tube.js': ('preserved', 'P06', M + 'media (tube catalogue)'),
    'src/state/fans.js': ('preserved', 'P06', M + 'communication + media (fans)'),
    'src/state/fanperson.js': ('preserved', 'P06', M + 'communication (meet a fan)'),
    'src/state/fantext.js': ('preserved', 'P08', 'packages/intelligence (fan words)'),
    'src/state/newstext.js': ('preserved', 'P09', M + 'society (news articles)'),
    'src/state/games.js': ('preserved', 'P06', M + 'objectives (fair table games)'),
    'src/state/encounters.js': ('preserved', 'P09', M + 'autonomy (chance encounters)'),
    'src/state/arrivals.js': ('preserved', 'P06', M + 'time (arrivals at appointments)'),
    'src/state/calendar.js': ('preserved', 'P06', M + 'environment + time (calendar, climate)'),
    'src/state/citylife.js': ('preserved', 'P09', M + 'autonomy (living city)'),
    'src/state/cityops.js': ('preserved', 'P09', M + 'society (city events)'),
    'src/state/population.js': ('preserved', 'P09', M + 'society (population)'),
    'src/state/tiers.js': ('preserved', 'P09', M + 'autonomy (attention tiers)'),
    'src/state/agenda.js': ('preserved', 'P09', M + 'autonomy (due work, catch-up)'),
    'src/state/goals.js': ('preserved', 'P09', M + 'autonomy (goals, plans, off-screen ledger)'),
    'src/state/autopilot.js': ('preserved', 'P09', M + 'media (fan page autopilot)'),
    'src/state/world.js': ('redesigned', 'P09', 'packages/core (shared worlds and branches)'),
    'src/state/timeline.js': ('redesigned', 'P09', 'packages/core (shared-world timelines)'),
    'src/clock.js': ('preserved', 'P06', M + 'time (clock)'),
    'src/dates.js': ('preserved', 'P08', 'packages/intelligence (dates in prose)'),
    'src/weekday.js': ('preserved', 'P08', 'packages/intelligence (weekday check)'),
    'src/timeskip.js': ('preserved', 'P08', 'packages/intelligence (time skips in player text)'),
    'src/gps.js': ('preserved', 'P06', M + 'geography (phone map)'),
    'src/media.js': ('preserved', 'P13', M + 'media (pictures and voice around the story)'),
    'src/shots.js': ('preserved', 'P13', 'packages/intelligence (picture prompts)'),
    'src/director.js': ('preserved', 'P13', 'packages/intelligence (scene picture prompt)'),
    'src/comfy.js': ('preserved', 'P13', 'adapters/comfyui'),
    'src/fansend.js': ('preserved', 'P06', M + 'communication (drafts and sends)'),
    'src/fanquote.js': ('preserved', 'P08', 'packages/intelligence (fan quote check)'),
    # P07 memory and knowledge
    'src/knows.js': ('preserved', 'P07', M + 'knowledge (who told whom)'),
    'src/recall.js': ('preserved', 'P07', 'packages/intelligence (recall)'),
    'src/retrieve.js': ('preserved', 'P07', 'packages/intelligence (hybrid retrieval)'),
    'src/memories.js': ('preserved', 'P07', 'packages/application (memories list)'),
    'src/chapters.js': ('preserved', 'P07', 'packages/intelligence (chapter summaries)'),
    # P08 narration and tracking
    'src/tracker.js': ('redesigned', 'P08', 'packages/application (proposal pipeline) + apps/worker'),
    'src/extract.js': ('preserved', 'P08', 'packages/intelligence (extraction prompt)'),
    'src/interpret.js': ('preserved', 'P08', 'packages/intelligence (act screening)'),
    'src/actionlog.js': ('preserved', 'P08', 'packages/application (action log)'),
    'src/render.js': ('preserved', 'P08', 'packages/intelligence (state to prompt)'),
    'src/inject.js': ('retired', 'P08', 'none: v2 owns generation (ADR-0002, DT-006)'),
    'src/style.js': ('preserved', 'P08', 'packages/intelligence (response style)'),
    'src/repair.js': ('preserved', 'P08', 'packages/intelligence (reply repair)'),
    'src/echo.js': ('preserved', 'P08', 'packages/intelligence (echo check)'),
    'src/speakers.js': ('preserved', 'P08', 'packages/intelligence (speakers)'),
    'src/tics.js': ('preserved', 'P08', 'packages/intelligence (pet phrases)'),
    'src/agency.js': ('preserved', 'P08', 'packages/intelligence (player agency)'),
    'src/attempts.js': ('preserved', 'P08', 'packages/intelligence (attempts)'),
    'src/correct.js': ('preserved', 'P08', 'packages/application (corrections in plain words)'),
    'src/quality.js': ('preserved', 'P08', 'packages/application (quality windows)'),
    'src/contextreport.js': ('preserved', 'P08', 'packages/intelligence (context report)'),
    'src/turnprep.js': ('preserved', 'P08', 'packages/application (turn preparation)'),
    'src/model.js': ('redesigned', 'P08', 'packages/intelligence (AI gateway, finish signals; ADR-0001)'),
    'src/budget.js': ('redesigned', 'P08', 'packages/intelligence (owner-set spending limits, ADR-0001)'),
    'src/health.js': ('preserved', 'P10', 'packages/application (long-chat health)'),
    'src/dashboard.js': ('preserved', 'P10', 'apps/web (dashboard tiles)'),
    'src/fanwriter.js': ('preserved', 'P09', 'apps/worker (fan writer)'),
    'src/newswriter.js': ('preserved', 'P09', 'apps/worker (news writer)'),
    'src/npcwriter.js': ('preserved', 'P09', 'apps/worker (NPC writer)'),
    'src/outfitwriter.js': ('preserved', 'P09', 'apps/worker (outfit writer)'),
    'src/peoplewriter.js': ('preserved', 'P09', 'apps/worker (people check)'),
    'src/personawriter.js': ('preserved', 'P09', 'apps/worker (personality builder)'),
    'src/stancewriter.js': ('preserved', 'P09', 'apps/worker (stance writer)'),
    'src/autopilotwriter.js': ('preserved', 'P09', 'apps/worker (autopilot writer)'),
    'src/worldsync.js': ('redesigned', 'P14', 'tools/importers (world history, read once) + packages/persistence (ADR-0002)'),
    'src/library.js': ('redesigned', 'P14', 'tools/importers (campaign library, read once) + packages/application library (ADR-0002)'),
    'src/continue.js': ('preserved', 'P10', 'packages/application (continue in a new chat)'),
    'src/handoff.js': ('preserved', 'P10', 'packages/application (handoff)'),
    # P11 multiplayer
    'src/party.js': ('redesigned', 'P11', M + 'multiplayer (round coordinator)'),
    'src/slack.js': ('preserved', 'P13', 'adapters/slack (optional group transport, P13.4)'),
    # App
    'app/server.mjs': ('redesigned', 'P03', 'apps/server'),
    'app/db.mjs': ('redesigned', 'P03', 'packages/persistence (schema, migrations; ADR due in P02.1)'),
    'app/auth.mjs': ('redesigned', 'P03', 'apps/server (accounts and sessions)'),
    'app/jobs.mjs': ('redesigned', 'P03', 'packages/persistence (outbox and leases) + apps/worker'),
    'app/metrics.mjs': ('preserved', 'P03', 'packages/persistence (local diagnostics)'),
    'app/backup.mjs': ('redesigned', 'P03', 'packages/persistence (backup; atomic restore, see registers/findings)'),
    'app/checkpoints.mjs': ('redesigned', 'P04', 'packages/persistence (replay points)'),
    'app/engine.mjs': ('redesigned', 'P04', 'packages/application (story state service)'),
    'app/play.mjs': ('redesigned', 'P08', 'packages/application (turn use cases) + apps/server routes'),
    'app/prompt.mjs': ('preserved', 'P08', 'packages/intelligence (prompt assembly)'),
    'app/llm.mjs': ('redesigned', 'P08', 'packages/intelligence (provider adapters, ADR-0001)'),
    'app/setup.mjs': ('redesigned', 'P08', 'apps/server (connections and characters)'),
    'app/settings.mjs': ('preserved', 'P10', 'apps/web (settings screen)'),
    'app/chats.mjs': ('redesigned', 'P14', 'packages/application (import, export, transfer)'),
    'app/stimport.mjs': ('preserved', 'P14', 'tools/importers (cards, personas, presets; ADR-0002)'),
    'app/campaigns.mjs': ('redesigned', 'P12', 'packages/application (campaign library)'),
    'app/library.mjs': ('redesigned', 'P12', 'packages/application (library files)'),
    'app/parties.mjs': ('redesigned', 'P11', M + 'multiplayer + apps/server'),
    'app/fans.mjs': ('preserved', 'P10', 'apps/web (phone fan app)'),
    'app/studio.mjs': ('preserved', 'P10', 'apps/web (shoot tools)'),
    'app/images.mjs': ('preserved', 'P13', 'adapters/comfyui + packages/persistence (assets)'),
    'app/avatars.mjs': ('preserved', 'P10', 'apps/web (avatars)'),
    'app/health.mjs': ('preserved', 'P10', 'packages/application (health checks)'),
    'app/skip.mjs': ('preserved', 'P09', 'packages/application (skip ahead)'),
    'app/README.md': ('redesigned', 'P18', 'docs (user documentation for v2)'),
    'app/Dockerfile': ('redesigned', 'P03', 'deploy (v2 images)'),
    'app/Dockerfile.dockerignore': ('redesigned', 'P03', 'deploy'),
    'app/public/app.js': ('redesigned', 'P10', 'apps/web (every screen; framework per P02.2)'),
    'app/public/paging.js': ('preserved', 'P10', 'apps/web (paging)'),
    'app/public/planedit.js': ('preserved', 'P10', 'apps/web (floor plan editor)'),
    'app/public/speech.js': ('preserved', 'P10', 'apps/web (read aloud, dictation)'),
    'app/public/app.css': ('redesigned', 'P10', 'apps/web (design system)'),
    'app/public/index.html': ('redesigned', 'P10', 'apps/web'),
    'app/public/manifest.webmanifest': ('preserved', 'P10', 'apps/web (installable app)'),
    'app/public/fonts/opendyslexic/OFL.txt': ('preserved', 'P10', 'apps/web (font licence)'),
    # The SillyTavern extension
    'index.js': ('retired', 'P13', 'none: the extension entry is retired (ADR-0002, DT-006)'),
    'manifest.json': ('retired', 'P13', 'none: extension manifest (ADR-0002, DT-006)'),
    'style.css': ('retired', 'P13', 'none: extension styles (ADR-0002, DT-006)'),
}
for f in ['icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon.svg', 'fonts/opendyslexic/OpenDyslexic-Bold.woff2', 'fonts/opendyslexic/OpenDyslexic-Italic.woff2', 'fonts/opendyslexic/OpenDyslexic-Regular.woff2']:
    SRC['app/public/' + f] = ('preserved', 'P10', 'apps/web (assets)')
UI = 'none in SillyTavern: retired with the extension; its functions become native apps/web screens (ADR-0002, DT-006)'
for f in ['actionbar', 'acts-ui', 'author-tab', 'casthost', 'customize', 'dashboard', 'fandesk', 'health-tab', 'keepplace', 'notify', 'packs-tab', 'panel', 'settings', 'shootbar', 'stances-ui']:
    SRC[f'src/ui/{f}.js'] = ('retired', 'P10', UI)

ROOTFILES = {
    'README.md': ('redesigned', 'P18', 'README (v2)'),
    'CHANGELOG.md': ('preserved', 'P01', 'reference history (read-only; source of historical scenarios)'),
    'AGENTS.md': ('superseded', 'P00', 'AGENTS.md / CLAUDE.md of this repository (DT-004)'),
    'CLAUDE.md': ('superseded', 'P00', 'CLAUDE.md of this repository (DT-004)'),
    'CONTRIBUTING.md': ('redesigned', 'P18', 'CONTRIBUTING (v2)'),
    'LICENSE': ('unresolved', 'P02', 'licence for v2 (DT-003, decided in P02.4)'),
    'package.json': ('redesigned', 'P03', 'workspace manifest'),
    '.gitignore': ('redesigned', 'P03', '.gitignore'),
    '.gitattributes': ('preserved', 'P00', '.gitattributes (LF)'),
    '.dockerignore': ('redesigned', 'P03', 'deploy'),
    '.github/workflows/test.yml': ('redesigned', 'P03', 'CI for v2'),
    'schema/campaign.schema.json': ('redesigned', 'P05', 'packages/contracts (campaign schema; old format read by the importer)'),
    'examples/tavern-night.continuum.json': ('preserved', 'P12', 'example campaign (and a migration fixture)'),
    'extras/comfyui/cn_load_image_base64.py': ('preserved', 'P13', 'adapters/comfyui (custom node)'),
}
DOCS = {
    'docs/OPS-REFERENCE.md': ('superseded', 'P05', 'generated command reference (v2) (DT-004)'),
    'docs/development/FEATURE-PROGRESS.md': ('preserved', 'P01', 'reference history (read-only)'),
    'docs/development/FEATURE-INVENTORY.md': ('preserved', 'P01', 'registers/features.csv (source)'),
    'docs/development/features.json': ('preserved', 'P01', 'registers/features.csv (source)'),
    'docs/development/features.schema.json': ('retired', 'P01', 'none: registers/features.csv replaces it (DT-002)'),
    'docs/development/F09.5-WORKERS.md': ('preserved', 'P01', 'reference (extension worker evaluation)'),
}
TOOLS = {
    'tools/gen-ops-reference.mjs': ('redesigned', 'P05', 'generator for contracts and the command reference'),
    'tools/release-check.mjs': ('redesigned', 'P18', 'release gate'),
    'tools/release-evidence.mjs': ('redesigned', 'P18', 'release evidence'),
    'tools/deploy.sh': ('redesigned', 'P18', 'deploy (v2)'),
    'tools/pack-bundle.mjs': ('preserved', 'P12', 'pack bundling'),
    'tools/audit-chat.mjs': ('preserved', 'P14', 'migration audit tool'),
    'tools/shadow.mjs': ('preserved', 'P15', 'shadow comparison tool'),
    'tools/recall-eval.mjs': ('preserved', 'P07', 'recall evaluation'),
    'tools/population-budget.mjs': ('preserved', 'P09', 'population budget measurement'),
}


# Tests named for a feature rather than a file: name -> (owner phase, what they test).
TESTS = {
    'adult-narration': ('P05', 'packs: adult narration'), 'adult-studio': ('P05', 'packs: adult studio'), 'lore-adult': ('P05', 'packs: lore'),
    'lore-cannabis': ('P05', 'packs: lore'), 'lore-lingerie': ('P05', 'packs: lore'), 'lore': ('P05', 'packs: lore'), 'vices': ('P05', 'packs: vices'),
    'electronics': ('P05', 'packs: computers and electronics'), 'fitness': ('P05', 'packs: fitness'), 'kitchen': ('P05', 'packs: kitchen'),
    'photovideo': ('P05', 'packs: photo and video'), 'own-choices-firm': ('P05', 'packs: own choices'), 'library-packs': ('P05', 'packs: library'),
    'switchable': ('P05', 'packs: switching'), 'feature-registry': ('P01', 'feature register'), 'op-contracts': ('P04', 'command contracts'),
    'op-fields': ('P04', 'command fields'), 'core': ('P04', 'core reduction'), 'identity': ('P04', 'identity and lookup'), 'snapshots': ('P04', 'replay points'),
    'architecture': ('P04', 'architecture rules (purity)'), 'containers': ('P06', 'inventory: containers'), 'lending': ('P06', 'inventory: lending'),
    'stacks': ('P06', 'inventory: stacks'), 'wear': ('P06', 'inventory: clothing'), 'dress-pref': ('P06', 'inventory: clothing'),
    'arrive-dress': ('P06', 'physiology: dressing on arrival'), 'washing': ('P06', 'physiology: washing'), 'property-items': ('P06', 'property'),
    'prices': ('P06', 'economy: prices'), 'postbank': ('P06', 'media: posting'), 'sponsorships': ('P06', 'media: sponsorships'),
    'audience': ('P06', 'media: audience'), 'custom-project': ('P06', 'media: projects'), 'shoot-groups': ('P06', 'media: shoots'),
    'video-comments': ('P06', 'media: comments'), 'video-ideas-cast': ('P06', 'media: ideas'), 'fan-in-story': ('P06', 'communication: fans'),
    'here-inside': ('P06', 'spatial: here and inside'), 'move-continuity': ('P06', 'spatial: moving'), 'back-home': ('P06', 'time: returns'),
    'arrive': ('P06', 'time: arrivals'), 'await-in-person': ('P06', 'time: waiting'), 'schedule': ('P06', 'time: schedule'), 'time-left': ('P06', 'time: time left'),
    'closing': ('P06', 'time: closing hours'), 'offers-here': ('P06', 'economy: offers'), 'nightout': ('P09', 'autonomy: nights out'),
    'catch-up': ('P09', 'autonomy: catch-up'), 'capacity': ('P09', 'society: capacity'), 'day-montage': ('P09', 'time skip montage'),
    'past-days': ('P09', 'past days'), 'skip-deals': ('P09', 'skip ahead: deals'), 'skip-marketing': ('P09', 'skip ahead: marketing'),
    'worldhistory': ('P09', 'shared worlds'), 'worldshare': ('P09', 'shared worlds'), 'personas': ('P09', 'personalities'),
    'memory-age': ('P07', 'memory'), 'memory-records': ('P07', 'memory'), 'notes-keep': ('P07', 'notes'), 'made-so-far': ('P07', 'story so far'),
    'scenefacts': ('P07', 'scene facts'), 'then-now': ('P07', 'then and now'), 'context': ('P08', 'context assembly'), 'prompt-measure': ('P08', 'prompt measurement'),
    'replies': ('P08', 'replies'), 'review': ('P08', 'review queue'), 'tracker-groups': ('P08', 'tracking groups'), 'tracker-notes': ('P08', 'tracking notes'),
    'autoreply': ('P08', 'auto replies'), 'time-talk': ('P08', 'time in prose'), 'voices-apart': ('P08', 'voices'), 'sentence-spaces': ('P08', 'text cleanup'),
    'text-show': ('P08', 'text display'), 'quality-trend': ('P08', 'quality trend'), 'llm-routing': ('P08', 'AI gateway routing (ADR-0001)'),
    'tuning': ('P08', 'tuning'), 'script': ('P08', 'scripts'), 'screen': ('P08', 'screening'), 'stages': ('P08', 'stages'), 'second-lead': ('P08', 'second lead'),
    'american': ('P08', 'American English'), 'swipes': ('P04', 'versions of a reply'), 'preview': ('P08', 'previews'), 'imports': ('P14', 'imports'),
    'health-state': ('P10', 'health'), 'panel-parity': ('P10', 'every panel function available in the web app'), 'keepplace': ('P10', 'place keeping (the SillyTavern part retired, ADR-0002)'),
    'reading-settings': ('P10', 'reading settings'), 'pictures': ('P13', 'pictures'), 'operator': ('P10', 'operator screens'),
    'fixture-conversations': ('P01', 'golden conversations'),
}


def test_owner(path, mapped):
    name = path.split('/')[-1].removesuffix('.test.js')
    if name in TESTS:
        ph, what = TESTS[name]
        return ('preserved', ph, f'port intent: tests of {what}')
    for cand in [f'src/state/{name}.js', f'src/{name}.js', f'app/{name}.mjs']:
        if cand in mapped:
            d, ph, tgt = mapped[cand]
            return ('preserved', ph, f'port intent: tests of {tgt}')
    if name.startswith('reaudit') or name.startswith('audit') or 'regression' in name:
        return ('preserved', 'P15', 'port intent: historical failure tests (registers/historical-scenarios*.csv)')
    if name.startswith('app-') or name.startswith('app'):
        return ('preserved', 'P10', 'port intent: app behavior tests')
    return ('preserved', 'P15', 'port intent: behavior tests (to be split per module in tests.csv)')


def main():
    p = ROOT / 'registers/source-index.csv'
    with p.open(encoding='utf8', newline='') as f:
        reader = csv.DictReader(f); fields = reader.fieldnames; rows = list(reader)
    if 'owner' not in fields:
        fields = fields + ['owner']
    mapped = {**SRC, **ROOTFILES, **DOCS, **TOOLS}
    out, unknown = [], []
    for r in rows:
        path = r['path']
        if path in mapped: d, ph, tgt = mapped[path]; why = 'named'
        elif path.startswith('tests/fixtures/') or path == 'tests/harness/fixture.mjs':
            d, ph, tgt, why = 'preserved', 'P01', 'fixtures/legacy-0.99.160 (golden inputs, unedited)', 'folder'
        elif path.startswith('tests/'):
            (d, ph, tgt), why = test_owner(path, mapped), 'test of a mapped module'
        elif path.startswith('packs/') and path.endswith('.pack.json'):
            d, ph, tgt, why = 'preserved', 'P05', 'content pack (registers/packs.csv)', 'folder'
        elif path.startswith('packs/'):
            d, ph, tgt, why = 'preserved', 'P12', 'pack build script (rebuilds its pack; must not write the reference)', 'folder'
        elif path.startswith('docs/'):
            d, ph, tgt, why = 'redesigned', 'P18', 'docs (v2): ' + path.split('/')[-1], 'folder'
        else:
            unknown.append(path); d, ph, tgt, why = 'unresolved', 'P01', 'no rule yet', 'none'
        r.update(disposition=d, mappedTo=tgt, owner=f'{ph} {LEADS.get(ph, "")}'.strip(), evidence=f'tools/p01/triage_sources.py ({why})')
        out.append(r)
    for k in mapped:
        if k not in {r['path'] for r in rows}:
            raise SystemExit(f'rule names a file that is not in the index: {k}')
    with p.open('w', encoding='utf8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator='\n'); w.writeheader(); w.writerows(out)
    from collections import Counter
    print(len(out), 'rows;', dict(Counter(r['disposition'] for r in out)), '; unknown:', unknown)


if __name__ == '__main__':
    main()
