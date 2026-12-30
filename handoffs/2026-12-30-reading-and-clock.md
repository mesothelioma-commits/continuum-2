# Reading and clock follow-up

Local changes only, based on caa6370. No existing story edits, commits, live provider use or deployment.

* Reading panel. Reproduced a 32 px layout shift on first save and 12 root attribute mutations during 12 local toggles. Both fell to zero in the synthetic 1,000-turn Chromium regression. Firefox passed three focused Reading checks. Sustained latency reported during play was not reproduced.
* Player text. Right border and 32 px separation from narration. Chromium Reading, workspace and long-story tests passed 34 with three opt-in benchmarks skipped after the change.
* Clock. A mandatory prompt reminder and a separate extractor clock reference reinforce the engine time. Present device readings get a reversible correction during synchronous tracking with review enabled. Device evidence alone cannot establish elapsed time in generated narration. English pattern coverage is intentionally limited. Check actual provider output and timing separately with permission.
* Local server director, campaign launch and intelligence tests passed 129. Type check, import boundaries and kit verification passed. Full clean CI pending a commit.
