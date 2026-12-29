# Phase 10 checks that still need observation

These are procedures, with no results claimed. Use the local scripted installation, synthetic accounts and disposable stories. Record the full implementation commit, date, browser, OS, input device, viewport or posture and assistive software version. Record the first failed step and whether recovery succeeded. Use anonymous participant numbers. Keep prose, account names, credentials and identifying screenshots out of evidence.

## 11-T03 and 11-T05

1. Open an empty practice story. Navigate from the story heading to the input and Send. Check that the reading order follows the visible story and the empty Send control explains why it is unavailable.
2. Use a hardware keyboard, the on-screen keyboard, dictation and an input method with candidate selection. Accept a candidate, edit a word and insert a line break. Record whether anything was submitted before an intentional send.
3. On a physical folding phone, keep the keyboard open and fold and unfold while editing. Compare selection, text, scroll position, the visible input and the location of Send. Repeat in landscape and split screen. Repeat the core journey in iOS Safari.
4. With the screen reader running, send once, listen for turn status and write a new draft during the reply. Check that a single completed pair appears and the new text survives. Open Connection, inspect Turn receipt and close the panel. Record announcements, repeated speech, focus order and where focus returns.
5. Interrupt only the test client's connection. Listen for the offline announcement, then recover. Confirm that checking delivery does not send a new turn. Open a correction preview by keyboard, cancel it and check focus and the unchanged fact.

Record NVDA, TalkBack and VoiceOver separately. Automated accessibility scans, named HTML regions and emulated viewports do not establish these observations.

## Early-T01

Use the [production criteria](../../docs/ux/qa/Production.csv). Five first-time participants each try the simulated key transfer, passage of time, secret, correction, resume and recovery. Record elapsed time, interventions, which mode each person identified and the scripted provider call count for external services. Four of five must complete unaided within ten minutes. All must identify live mode. Mock play must make zero external provider calls.

## Early-T16

Use a disposable local test server. Play for over six hours with many images, tab suspension, slow data, tool switches and a restart of the disposable server. Record latency and memory trends, compare with the project budgets, and compare drafts, command identities and committed lines before and after interruptions. Look for missing drafts and duplicate effects. The shorter 11-T14 run has a separate acceptance criterion.
