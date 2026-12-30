# Start Campaign handoff

See the [local ledger](../evidence/P12/start-campaign.md) and [format guide](../docs/START-CAMPAIGN.md). No release or deployment. Migration 23 is needed on the target database. Use a fresh disposable database for testing.

Entry points share apps/web/src/Campaigns.tsx. The server routes use packages/application/src/launch.ts. A setup is replayed through the planner on every preview and launch. The key is reused when retrying an unchanged form. Existing editions are immutable. Updating the template does not upgrade saves.

Before release run clean-checkout CI on an approved commit. Exercise actual devices, nondeveloper sharing and long sessions separately. Review multiplayer, private projections and backup policy before distributing commercial editions. Raw campaign save export is blocked. World Studio copying is limited to visible places and detailed simulation authoring uses the operation JSON. Zone metadata does not add daylight saving transitions.
