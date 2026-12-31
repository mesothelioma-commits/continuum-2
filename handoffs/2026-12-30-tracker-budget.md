# Adaptive tracker retry and token reporting

See docs/NARRATIVE-INTELLIGENCE.md and docs/DEPLOYMENT.md. The per-connection trackerOutput and trackerRetryOutput fields are optional in the existing JSON connection format. No database migration or module update. The first extraction and its single cutoff retry each fit their own context and cost reservation. The expanded retry ends the automatic chain. Reasoning counts come from usage metadata only. Older zero-text cutoff receipts cannot establish how much output was reasoning.

Quick checks passed with 174 focused scripted tests and seven workspace browser tests covering administration and diagnostics. Typechecking, dependency and import boundaries, module generation check and kit verification passed. Vite emitted dependency annotation and bundle size warnings. Full regression, live provider requests and physical devices were skipped.
