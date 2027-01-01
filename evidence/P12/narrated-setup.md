# Narrated setup offline checks

Work in progress on the working tree based on 10e04b79e61beb691de8b98a38c585ad615a4605. This is the starting revision. The extension has no release commit. P12.2 and P12.4 are active. P12.5 retains its existing blockers.

## Reproduction

Use Node 24, the disposable test accounts and the synthetic print workshop package. No private assets or live model calls are required.

* npm run check exercised the first implementation and passed 946 tests, type checks, import boundaries and generated module checks. Subsequent regressions cover answer bindings, automatic debit notice dates and individual preference corrections. See final checks below.
* node --test apps/server/test/narrated-setup.test.ts passed all five groups. These exercise actual install and approval, preset equivalence, multi-topic answers, suggestions, correction, malformed or canceled generations, stale review rejection, denial to a different owner, profile round trips, incompatible limits, unknown and zero, both roles, revision conflicts, duplicate and resume, retry, independent histories, world synchronization, read-only denial, blocked archive export, deadline funds, missing channels, first paid shift, autopay notice and nine independently mapped settings.
* The mobile-width Playwright test apps/web/test/narrated.spec.ts installs through Library, checks preset bypass, changes a name, reviews the prologue, saves, takes the other perspective, creates a shared world, edits and duplicates, then follows the original revision's resume link. Initial browser attempts navigated before sign-in and used a label locator that missed the prefilled textarea. Both were corrected. The focused test passed. The [390 x 844 review capture](narrated-setup-review.png) was inspected locally. Set CN2_LAUNCH_SHOTS to an existing output directory to capture it again.
* The application tests used a scripted model. The browser supplied a proposal through a simulated ask response, then called the real review, save and launch routes. A real service could reject a proposal, be unavailable, or cost money. No physical phone, screen reader, live provider, owner save, production migration, deployment or clean-commit CI was exercised. Model output is never applied automatically.

## Final checks

* The final npm run check passed type checking, dependency and import rules, module generation verification and all 948 tests with zero failures or skips.
* The full Playwright run with traces off passed 205 tests. Three optional long-story measurements gated by CN2_MEASURE were skipped. After the last preference editor change the three campaign browser tests passed again, including proposal acceptance, independent pressures, private editing, review, both launch entry paths and an old revision's resume link.
* The structural verifier and git diff whitespace check passed. The structural result counts previously verified tickets and does not qualify this extension for release. Vite reported the existing chunk size and annotation warnings.
