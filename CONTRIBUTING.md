# Contribute to Continuum 2.0

[Project home](README.md) · [Documentation](docs/README.md) · [Implementation rules](CLAUDE.md)

## Report a problem

Check [local setup](docs/LOCAL-SETUP.md#troubleshooting) and [turn recovery](docs/PLAY.md#recover-an-interrupted-turn) first. For a reproducible, non-sensitive problem, search [GitHub Issues](https://github.com/mesothelioma-commits/continuum-2/issues) for a match.

Include the commit (`git rev-parse HEAD`), operating system, browser, Node or Compose version, steps using a fresh practice story or [sample campaign](fixtures/clock-shop.campaign.json), expected result and what happened. For a documentation issue, include the page, heading and the step that failed.

Keep credentials, databases, model traces, private story text and identifying screenshots out of public reports. Keep suspected vulnerabilities private. The [security specification](docs/SECURITY-AND-PRIVACY.md) describes controls. A private reporting address has not been documented.

## Find the right place

Use the main `continuum-2` checkout. Keep private campaigns, exports, attachments and operator data outside it. Use synthetic fixtures for development. Review the staged file list and content before publishing. Ignore rules do not protect files already tracked by Git.

Read the [repository rules](CLAUDE.md), [roadmap](docs/DEVELOPMENT-ROADMAP.md), [architecture](docs/ARCHITECTURE.md), [requirements](docs/PRODUCT-REQUIREMENTS.md) and the [standalone app decision](decisions/ADR-0002-standalone-app.md) and related records. Check the [ledger](registers/backlog.json) for dependencies and existing ticket IDs.

| Change | Start here |
| --- | --- |
| Screen or browser interaction | [Web client](apps/web/src/App.tsx) and [browser scenarios](apps/web/test/practice.spec.ts) |
| Request handling | [Server](apps/server/src/main.ts) and [contracts](packages/contracts/src/index.ts) |
| Story behavior | [Application](packages/application/src/index.ts), [core](packages/core/src/index.ts) and [modules](packages/modules/src/index.ts) |
| Context or narration | [Intelligence](packages/intelligence/src/index.ts) |
| Storage and upgrades | [Persistence](packages/persistence/src/index.ts) and [recovery](docs/RECOVERY.md) |

## Run offline checks

Install the Node toolchain and dependencies from [local setup](docs/LOCAL-SETUP.md#nodejs). Use Python 3.13 to match [CI](.github/workflows/ci.yml). Run from the repository root with synthetic data. No live credentials are needed.

```sh
npm run check
python -I tools/verify-kit.py
```

The first command runs TypeScript, import boundaries, generated module documentation checks and tests. The second checks the structure of the project records. Neither grants release approval.

For changes to the browser experience, install Chromium once and run the browser tests. The test server needs port 5290 free.

```sh
npx --workspace @cn2/web playwright install chromium
npm run --workspace @cn2/web test:e2e
```

For a clean checkout of the committed revision, run `bash tools/ci.sh` with Git, Bash, Node 24 and Python available. This installs dependencies and Chromium in the course of verification. Uncommitted changes are excluded.

## Prepare a change

1. Keep a focused diff. For behavior changes, reproduce the issue with a failing test first. Include relevant denial, retry and recovery cases.
2. Update the task guide where readers first need the information. Link it from the [documentation index](docs/README.md). Keep the root README short. Use synthetic screenshots, descriptive alt text and repository-relative links. Check small screens and both themes.
3. For changed module definitions, run `npm run gen:modules -- --write` and inspect the [generated reference](docs/modules/OPERATIONS.md). Preserve the [original UX handoff](docs/ux/README.md).
4. Record the tested revision, results, skipped checks and remaining risks. Follow the [evidence](templates/EVIDENCE.md) and [handoff](templates/SESSION-HANDOFF.md) formats where applicable. Keep offline results distinct from live acceptance.
5. Summarize the reader or player impact, related ticket and validation in the pull request. Follow the [owner authorization rules](CLAUDE.md) for pushes, real data, live calls, publishing and deployment.
