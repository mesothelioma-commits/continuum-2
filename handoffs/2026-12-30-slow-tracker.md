# Saving reviewed replies during slow state extraction

See docs/NARRATIVE-INTELLIGENCE.md for eligibility and recovery. The turn service opts into the handoff only where the commit can persist a tracking job. The original tracker result stays in the director, and only a matching first job may use it. Existing corrections and the privacy gate stay inline. No module or schema changes.

The focused suite passed 142 scripted tests including slow-tracker, director, worker, contextual timing, activity and role coverage. A typecheck caught an index signature in the restart test. The corrected file passed all three handoff tests again. No live model call, full regression or device test. Actual end-to-end savings still need measurement. Compare turn completion against review and tracking receipts, including worker traces. Delayed state can remain visible until the worker completes.
