# Documentation review · 30 December 2026

[Project home](../README.md) · [Documentation](../docs/README.md) · [Contribution guide](../CONTRIBUTING.md)

**Scope** — Public README and supporting documentation on `main`, based on [caa6370](https://github.com/mesothelioma-commits/continuum-2/commit/caa63704c22a9da10bbb84fc2ca2ef2a723d4b8a). The audit inventoried 1,132 tracked files and scanned 172 original Markdown documents. Manual review focused on user journeys, current specifications, implementation, scripts, decisions and release evidence. Historical test records remain tied to their original revisions.

## Scorecard

All 11 categories assessed, covering 100 possible points. Scores reflect documentation quality and evidence available to a reader. They do not certify deployment readiness.

| Category | Before | After | Reader impact and remaining work |
| --- | ---: | ---: | --- |
| First impression and branding | 6/10 | 9/10 | The opening explained the app but showed no interface. An actual campaign with the app’s own wordmark now demonstrates play. Refresh it when the shell changes. |
| Project clarity | 9/10 | 10/10 | The original handoff example made continuity concrete. The new example ties the same idea to the pictured parcel and separates play options from release status. |
| Visual design and readability | 4/10 | 9/10 | Long paragraphs and a flat link list buried the next action. Short steps and grouped links make the landing page easier to scan. Some older specifications remain dense. |
| Installation and quick start | 7/15 | 13/15 | The original block mixed tests, startup and Compose. Separate paths now cover account creation, restart and a visible success check. Still test Compose end to end. |
| Usage and examples | 8/10 | 9/10 | Party instructions were useful but interrupted setup. A dedicated guide and a reproducible campaign now connect instructions to outcomes. A party screenshot could clarify the review step. |
| Technical accuracy | 11/15 | 14/15 | Updated the test-world control, SQLite decision, production status and campaign backup exception. Recheck older design targets against source when changing each subsystem. |
| Documentation architecture | 6/10 | 9/10 | The README doubled as an engineering directory. The index now separates play, administration, system design and evidence. Keep historical records separate. |
| Navigation and discoverability | 3/5 | 5/5 | Task links and return paths now connect the primary guides and specifications. The archived prototype omission is disclosed. |
| Accessibility | 3/5 | 4/5 | Text equivalents, clear headings and shorter sections help narrow screens. Screen reader and forced-color review remain useful. |
| Community and contribution | 2/5 | 4/5 | Added issue guidance, reproduction steps and contributor checks. The owner still needs to designate a private security contact. |
| Maintainability | 3/5 | 4/5 | Setup lives in one guide, with source links and existing verification commands. Consider adding fragment and image checks to the verifier in a separate change. |
| **Total** | **62/100** | **90/100** | **Needs Improvement → Excellent** |

## Priorities and decisions

- **High** — Prevent first-run failures and loss of progress. Document separate data stores, first administrator creation, safe password entry and campaign backup limits. Identify the development stack and outstanding acceptance explicitly.
- **Medium** — Move party play, troubleshooting and technical navigation out of the README. Retain the AI authorship disclosure, MIT license link and separate campaign terms.
- **Low** — Preserve the original design archive as required by its [archive notes](../docs/ux/README.md). Its prototype link points to an intentionally excluded private file.
- **Optional** — Use the existing mobile campaign image and architecture diagram alongside the new desktop screenshot. Avoid duplicating brand artwork. Refresh the desktop image with the synthetic fixture, default launch selections and an unsent draft. Never include real player content.

## Verification

- The original GitHub page and a local Markdown preview using its page styles were compared in headless Chrome at 390 and 1280 pixels in light and dark modes. The README’s longest paragraph fell from 2,562 characters to 234 in the preview. The README, index, setup, play and contribution guides fit both widths without page-level horizontal overflow. The preview did not run GitHub’s server-side sanitizer on the new files.
- Confirmed the issue tracker responded and the public releases list was empty at review time. No release badge or undocumented reporting address was added.
- Installed locked dependencies with lifecycle scripts disabled. Built the web client and ran the server with Node 24.24.0. A disposable first account signed in on port 35281 because 5280 was occupied. Readiness reported schema 23. The practice clock reached 3:10 and a separate run completed all seven steps, including resume. The sample campaign validated, installed and opened in the workshop. Captured [the screenshot](../docs/assets/clock-shop.png) before sending a turn.
- The sandbox blocked hard links during the first regression run. A rerun outside the sandbox passed `npm run check` including type checks, import boundaries, the generated reference and all 728 tests with zero skipped. The structural verifier and `git diff --check` passed. The Markdown scan checked headings, fenced code, image descriptions, relative paths and fragments. Only the excluded prototype failed to resolve.
- `docker compose config --quiet` passed. The Docker engine was unavailable. Container startup, shell-specific interactive password prompts, the full browser suite, live providers, hardware devices and production deployment were outside the verified results.

## Integration with the Reading and clock update

Before committing, fast-forwarded to [898f01b](https://github.com/mesothelioma-commits/continuum-2/commit/898f01b925262bce63c2a14d6f4cdf8a01d44f76) and retained the [Reading and clock changes](2026-12-30-reading-and-clock.md). The [play guide](../docs/PLAY.md#read-a-turn) covers the current controls and clock behavior. On that revision the web build and 29 director tests passed. A fresh Chrome run verified the first practice step, launched the sample campaign and reproduced the README image byte for byte. The 728-test result above applies to the original audit revision.

## Handoff

Documentation only. No application ticket, parity row, license, release or deployment changed. Review with `git diff --check`, inspect new files with `git status --short` and run `python -I tools/verify-kit.py`. The ledger remains at 74 of 95 verified tickets and 10 of 19 gates. Revert the documentation change as a unit if necessary. Before publishing, preview the branch on GitHub and rehearse the Compose account and backup steps on an isolated Docker host.
