# Production validation and evidence

Keep the historical results unchanged. Production.csv combines 36 early journeys, 35 later scenarios and new integration checks. Every production row starts Untested. Its parent column routes work for triage. Some original journeys depend on future engineering phases. States.csv expands the original 11 components × 21 states. Add remaining component families from contracts/Components.csv as they ship. Record a reason for any inapplicable cell. Use the archived Phase 11 register as a detailed run template.

## Outstanding UX12 evidence

29 passes within recorded scopes, five blocked and one untested. The following are release evidence gaps. Test on the implementation being assessed and record the exact build separately.

| ID | Lead role | Required observation |
|---|---|---|
| 11-T03 | Mobile QA | Galaxy Z Fold 8 Wide closed portrait first. Samsung Keyboard, enlarged keys, hardware input, IME, dictation, one and two hands. Ten fold cycles during active tasks. Report native occlusion and actual readable lines. |
| 11-T05 | Accessibility QA | NVDA with Firefox on Windows 11, TalkBack with Chrome on Android, VoiceOver with Safari on iOS. Keyboard traversal, modal return, single completion announcement, 200% zoom, 320 CSS px, reduced motion and large text. |
| 11-T11 | Recovery QA | Download an actual synthetic export, restore into a separate clean browser profile and compare authorized records, asset availability, private notes, ledger, draft, branch and item paths. Check original unchanged and malformed restore rejected. |
| 11-T13 | Performance QA | Short, 1,000 and 10,000 turn fixtures spanning 90+ fictional days, long prose, nested objects, media metadata and 100 contacts. Capture ≥30 end-to-end samples per task, device and fixture. |
| 11-T14 | Session QA | 60 active minutes of composing, navigation, media, folding and recovery. Record responsiveness and retained memory at 0, 30, 60 minutes and after cleanup. |
| 11-T15 | Component QA | Exercise the state grid with service fixtures, verify recovery and denial paths, then run the owner and four volunteer exercises when arranged. Record help and independent completion. |

Test Windows 11 Chrome, Edge and Firefox, ordinary Android phones, the foldable closed and open, iOS Safari and tablet overlay. Capture OS, versions, viewport, keyboard, handedness, theme, text size, role, branch, fixture and assistive tools. Separate emulation, physical testing, synthetic service and live evidence. The current Playwright config exercises Chromium only.

## Measurements and triage

Track input to next rendered glyph, activation to usable panel and warm resume to readable anchored passage with editable draft. Sort durations and take rank ceil(0.95 × n). Targets are 100, 250 and 2,000 ms respectively. Attach raw timings and sample counts. Count draft losses, duplicate consequences and cross-scope leaks separately with zero tolerance. Avoid synchronous full-history saves. The optional `node tests/measure.cjs dist` from prototype/ times model work only.

P0 includes loss, wrong branch, disclosure and duplicate irreversible consequences. Stop and isolate the affected test. P1 includes blocked essential controls, unusable cover, wrong time or silent overwrite. Hold those journeys. P2 is recoverable friction and P3 polish. Record precise steps, expected and actual results, sanitized evidence, commit, issue, owner and retest. Use Pass, Fail, Blocked, Untested or Not applicable. Explain the last three. Never aggregate a partial test into a pass.

## Repository checks for Claude Code

Confirm root package engines and scripts at the working commit. At baseline use Node 24.11+ within major 24 and the pinned npm version. After repository setup run targeted unit and contract tests, `npm run check`, `npm run build --workspace @cn2/web`, `npm run test:e2e --workspace @cn2/web` with the required local fixtures and browsers, and `python tools/verify-kit.py` following its current usage. Review generated diffs. Add browser regressions under apps/web/test/*.spec.ts. Use synthetic offline services by default. Keep any real-copy work under repository controls. No live approval is conveyed by this file.

Publish a local evidence note for the tested implementation commit with checks run, failures, skips, paths, open dependencies, rollback rehearsal and next eligible ticket. Follow repository policy before any external sharing. Package validation only checks the handoff and its fixtures.
