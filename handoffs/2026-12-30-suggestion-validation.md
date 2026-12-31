# Simulation suggestion validation

See docs/NARRATIVE-INTELLIGENCE.md for scope and limitations. The evidence gate is in the simulation role. The worker checks current state before reviewsOf. No migration, queue cleanup, model change or web build required.

Quick verification uses node --test apps/server/test/suggestion-validation.test.ts apps/server/test/review-levels.test.ts apps/server/test/work.test.ts packages/intelligence/test/responsibilities.test.ts alongside typecheck, import boundaries, module generation check and kit verification. The new tests inspect raw stored reviews in isolated stories with scripted responses. For false negatives compare the simulation step's dropped list with the worker trace notes.
