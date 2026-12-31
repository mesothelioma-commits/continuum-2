# Signed party channels

Administrator GMs can connect one dedicated channel per service per party. Both services use native seats, private submissions, review and feeds. See [the operator guide](../docs/OPTIONAL-INTEGRATIONS.md#discord-and-slack-parties). No schema migration. Disconnect before downgrade and keep the channel file protected.

Offline checks passed in apps/server/test/chat-bridge.test.ts and apps/web/test/party.spec.ts for signed requests, scoped links, private buttons and deliveries, manual and automatic drafts, review, replay and setup. Live provider installation, permissions, DMs and charges remain unverified. No live credentials or remote messages are used in the suite.

See [offline evidence](../evidence/P13/chat-connectors.md) for counts and remaining live checks.
