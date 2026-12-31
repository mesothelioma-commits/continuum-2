# Contextual time

The tracker now estimates one whole-turn interval, following the approach in the legacy extractor. See docs/NARRATIVE-INTELLIGENCE.md for limits. The same clock preview is used during normal and deferred tracking. Existing activity hints and local defaults remain compatible. No schema migration or module upgrade.

The first scripted run caught an explicit wait being skipped on an estimate-only response. Explicit elapsed evidence now takes precedence. The focused rerun passed 96 tests across context-time, errands, owner-tool, activity-reading, clock-sync, hybrid-time, pacing, time-filled and role responsibilities. No live provider, historical rewrite or full regression run.
