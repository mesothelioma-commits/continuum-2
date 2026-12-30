// Only handle page navigations. Never cache responses or intercept API traffic,
// including EventSource, attachments, model calls and authenticated downloads.
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET' || request.mode !== 'navigate') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || /^\/(api|health)(\/|$)/.test(url.pathname)) return;
    event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Continuum offline</title>
<style>body{background:#14191c;color:#eef2ef;font:1rem/1.5 system-ui;margin:15vh auto;padding:1.5rem;max-width:28rem}
a{display:inline-block;background:#76dfca;color:#14191c;font-weight:600;text-decoration:none;padding:.8rem 1.25rem;border-radius:.5rem}</style></head>
<body><main><h1>Continuum is offline</h1><p>Check your connection and try again when the server is available.</p>
<a href="">Try again</a></main></body></html>`, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    })));
});
