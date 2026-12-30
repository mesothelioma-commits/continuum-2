# Gameplay remediation · 30 December 2026

This is the follow-up to the [original investigation](README.md). Its observations and checks remain the before-change evidence. Implementation is local to the working tree based on a6115adb62213a445540b05e475b0727e6d0b6b5. No deployment, real data, legacy access or live provider calls.

The [SQLite regressions](../../apps/server/test/gameplay-audit.test.ts) exercise the production director, staged operations, storage and worker with scripted model responses. The [role regressions](../../packages/intelligence/test/roles.test.ts) capture extractor requests and the preflight report. Match cases by AUD identifier.

|Finding|Change and expected regression result|
|---|---|
|AUD-01|Buffer secret-bearing drafts and rewrites. A successful rewrite exposes no provisional secret. Repeated disclosure and incomplete leaks return no draft.|
|AUD-09|Canonical payload comparison. Two differently ordered proposals for the same four-dollar payment produce one debit and a six-dollar balance.|
|AUD-02|Check action and quotation context, item and recipient, and explicit payment amount. A smile cannot move the mug or debit the account.|
|AUD-03|Check both absolute and relative clock evidence, including surrounding speech. Display-only readings, echoes and suggestions cannot advance time.|
|AUD-04|Distinct five-minute actions advance ten minutes. Conflicting estimates on one span wait for review.|
|AUD-05|Preview a batch against the starting minute. Relative or mixed operations totalling thirteen minutes exceed a ten-minute cap.|
|AUD-06|Use previewed elapsed beats and their end offsets. A paused clock or a player-only quotation cannot rewrite a correct earlier reading. Protect consistent and unknown spans. Record clock verdict, beat time, audience and source revision.|
|AUD-07|After a time-only correction, preserve an unchanged supported wait if the next extraction is empty. The clock and phone both end at 15:11.|
|AUD-08|Mark the clock provisional in the next prompt. On delayed recovery the clock reaches 16:01 and the obsolete 15:01 reading goes to Review for a human decision.|
|AUD-10|Run expiry at startup, hourly and on trace writes. A day-29 draft survives. At day 31 the text, event copies and trace expire, while the terminal status and committed message remain.|
|AUD-11|Prioritize relevant operations and reserve the actual connection output allowance. The mug transfer guide fits at 2,048, 4,096 and 8,192 tokens.|
|AUD-13|Require a narrator receipt before treating a manifest as sent. A preflight refusal records zero calls and reports both flags false. A receipt alone does not establish provider delivery.|

## Boundaries

The detector still depends on English evidence and the context builder's privacy classifications. Unrecognized transactions may require a human decision. The changes apply prospectively. No old balance, historical reply or timeline was rewritten. The original probable lore budget issue AUD-12, possible excess extractor scope AUD-14 and Fastify warning AUD-15 remain open. No claim about real gameplay incidence is possible without a compatible approved isolated copy.

P08.2–4 and gates P08.5 and P09.5 are active pending verification tied to an implementation commit and the required gate evidence. The old evidence remains available for comparison. No release is implied.

## Verification

[Sanitized regression results](regression-after.txt) and [synthetic replay observations](after.json) cover the working tree with Node 24.24.0. The standard Chromium run began before the last director refinements. The final Node suite and synthetic replays include those changes.

- Passed 744 Node tests including 13 new regressions, 195 standard Chromium cases and all three opt-in timing cases run separately. At 10,000 turns the median open took 90 ms and the 95th percentile took 116 ms on this machine.
- Passed TypeScript, import lint, module generation, structural verification and Git whitespace checks. All 15 replay cases round-tripped. All 26 pack saves and headings matched the baseline. All 16 database integrity checks passed.
- Earlier failures included TypeScript errors corrected during implementation and an import scan that raced with deletion of a temporary test module. The isolated rerun passed. No outstanding failures in executed checks.
- Six Python reference checks skipped because ../continuum-next-reference/.git was absent. No live or real-copy tests were attempted.
