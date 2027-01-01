# Development checkout consolidation, 1 January 2027

The main continuum-2 checkout now contains the public narrated setup work and the deployment's engine extensions. Develop and release from main. Older working copies are historical references. Deployment no longer needs a separate engine overlay.

## What came across

- P06 and P07 include continuity commitments, recovery, supplier stock, adult birthdays and vehicle permissions. See the [module reference](../docs/modules/OPERATIONS.md). Existing module versions and fixtures remain available.
- P08 and P12 include chat-driven campaign moves, conditional choices, deterministic race results, [technical story packs](../docs/STORY-PACKS.md) and per-edition reference defaults.
- P10 and P12 include [private world recall](../docs/API-SPECIFICATION.md#campaign-launch) and [server-side installation](../docs/START-CAMPAIGN.md#private-installations-and-interactive-editions). Keep distribution files, author sources, credentials and user data outside the repository and build context.

## Verification and scope

Compare the application, package, fixture and tool trees with the installed revision. Regenerate the module reference, check the staged paths and scan new content for private data. Run the clean-checkout suite against the resulting commit. The [campaign tests](../apps/server/test/launch.test.ts) cover choice effects, intent retry, compound moves and reference defaults. The [technical lore tests](../packages/intelligence/test/technical-lore.test.ts) and [pack tests](../packages/modules/test/packs.test.ts) cover the bundled references.

The first clean run at 9a1e78afecf07b83ec198b2caba429ea7e0385e7 passed all 955 unit and server tests. The browser suite still expected only the original packs. The [selector regression](../apps/web/test/packs.spec.ts) now checks all 34 identifiers and the empty prompt, opens a technical edition and exercises original pack settings and actions after reload. No pack data or runtime code changed for this correction.

This maintenance change preserves the existing implementation ledger and earlier verification records. It introduces no database migration, server operation, private content import or live model test. Existing live and human acceptance checks remain open.
