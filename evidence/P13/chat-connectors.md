# Party channel verification

Status verified-offline for implementation 7c78b73b5561190c39485dbc64678e4d10d55123. Live service setup is pending.

Clean checkout CI passed on the implementation commit. TypeScript, dependency boundaries, module generation and kit verification passed. All 879 unit and server cases passed. Chromium passed 203 cases and skipped the three opt-in 20, 1000 and 10000 turn measurements.

- apps/server/test/chat-bridge.test.ts uses locally signed Slack forms, interactive payloads, Ed25519 Discord interactions and simulated delivery. It covers scoped registration and pairing, tampering, stale timestamps, wrong channels, replay after restart, seat projection, revocation, private notes, activation, human and automatic modes, stale approval, cross-platform publication, separate DMs and ambiguous receipts.
- apps/web/test/party.spec.ts covers both endpoint forms, masked inputs, opt-in defaults and the native two-player review loop.
- The combined candidate container also passed all 17 party and connector tests without networking or production data. It preserves an independent server-only engine layer outside the public checkout. No live messages, real signing material, live model calls or platform permission tests were used.

ci: PASS 7c78b73b5561190c39485dbc64678e4d10d55123
