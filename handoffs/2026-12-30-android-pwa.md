# Android installation

Local work based on 889708c. The production build includes a root-scoped web manifest, standard and maskable PNG icons rendered from the existing mark, a single-use install prompt on sign-in and Home, and a network-only navigation worker with a static reconnect page. The install identity and launch path are both the site root. No API, data or proxy changes.

The workspace project passed both [PWA cases](../apps/web/test/pwa.spec.ts) and the per-device theme test. Chromium reported no installability errors with Pixel 7 emulation. Verified icon dimensions, offline navigation, empty Cache Storage, retry and return to sign-in. The prompt acceptance event was simulated. TypeScript passed. No physical Android installation, real provider, live site update or full regression run.

For physical acceptance, use [the Android steps](../docs/PLAY.md#install-on-android), launch from the app drawer, sign in, check the chosen theme and reopen the app after a server update.

## Combined clock and installation release

[Countdown tests](../apps/server/test/countdown.test.ts) cover rejected time, old slip guidance, reversible spoken countdowns, explicit completed activity, ambiguous deadlines and delayed tracking. Targeted run passed 49 scripted cases, four workspace browser cases including diagnostics, TypeScript and imports. No full CI, live AI or physical handset test. Verify future countdowns against the story clock and check individual tracker passes in diagnostics.
