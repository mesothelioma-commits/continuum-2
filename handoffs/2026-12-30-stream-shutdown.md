# Shutdown with connected story pages

Local follow-up to c68be9d for P03.2 and P03.4. No deployment or changes to live data.

Fastify drains active HTTP responses before running the hook that cancels and settles reply attempts. The event endpoint held responses open indefinitely. The [server](../apps/server/src/app.ts) now ends those streams in preClose and detaches each heartbeat and subscription on shutdown or normal disconnect. Existing reply cleanup still runs before the store closes. Clients can reconnect using the existing replay protocol.

The [regression tests](../apps/server/test/turns.test.ts) cover an early disconnect, two open streams reaching EOF and an in-progress reply recorded as interrupted with an open stream. The multiple-stream case timed out on the base revision. All 30 focused boot, identity and turn tests passed with the fix.

Docker reproduction used local continuum2:c68be9d with no network, temporary data and two authenticated story event readers inside the container. Docker stop with the existing 20-second allowance took 20,257 ms and reported exit 137 without an OOM kill. With only app.ts replaced and a local test build label, the same check returned exit 0 in 251, 256 and 244 ms. These are local measurements. They establish a reproducible cause of the symptom without identifying the connections present during earlier deployments.

The installed service still runs the older code. Its next stop may exhibit the original delay. Check the replacement process on a subsequent shutdown.
