# Phase 11 | Collection and locks

P11.1 is active. [Focused results](../evidence/P11/P11.1.md) and [the implemented boundary](../docs/MULTIPLAYER-SPECIFICATION.md) cover the first party page and migration 16. Migration 17 is next. Keep the Phase 10 gate open and its evidence tied to its own implementation.

Next build P11.2 against the immutable lock. Resolve conflicts from a common snapshot, verify authority and revision again at commit, persist tie decisions and make retries replay the same result. Bind seats to permitted actors before accepting world operations. Do not grant party accounts raw story access or expose command previews. Protect GM-only text throughout. The current UI uses polling, has no persistent unsent drafts and stops at lock.

Work stays local with synthetic data and scripted replies. No live services, real campaigns, deployment or push.
