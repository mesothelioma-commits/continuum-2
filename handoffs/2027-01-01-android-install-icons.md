# Android install artwork, 1 January 2027

The earlier brand update changed the three install PNGs in place. A read-only check of the deployed manifest and its icons returned the current files, but the image responses allowed almost 23 hours of caching. A stale phone cache is plausible. The handset was unavailable for inspection.

The [Vite production build](../apps/web/vite.config.ts) now writes icon filenames derived from the PNG contents into the output manifest. The source artwork and original URLs remain available to older manifests. The manifest path, app identity, start URL, scope and network-only service worker stay unchanged. No account or story data is involved.

All three [PWA checks](../apps/web/test/pwa.spec.ts) passed with installed Chromium after the sandbox could not locate its browser executable. The checks compare Chromium's manifest to the served one, verify the icon addresses and bytes, decode the images and check installability. The three built PNGs also matched the supplied artwork archive. TypeScript, import boundaries and kit structure passed. Full regression and physical Android testing were skipped.

After an authorized release, follow the [deployment check](../docs/DEPLOYMENT.md#android-web-app) and confirm the install prompt on an Android phone that previously loaded the old artwork.
