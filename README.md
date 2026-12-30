# Continuum 2.0

**Self-hosted roleplay for solo players and groups of up to five players plus a game master.** Write your next move, follow the consequences and return to the same world later. Connect an AI narrator or write the party’s replies yourself.

[Get started](#get-started) · [Play a campaign](docs/START-CAMPAIGN.md) · [Documentation](docs/README.md) · [Troubleshooting](docs/LOCAL-SETUP.md#troubleshooting) · [Contribute](CONTRIBUTING.md)

![The Clock Shop at 9 AM. Kit is in the workshop. A parcel slides under the door and the player drafts a question about its return address.](docs/assets/clock-shop.png)

*The Clock Shop* opens with a delivery. Imagine handing the parcel to a friend while a guard waits outside. The engine tracks who holds it. Your friend can remember the exchange. The guard still needs a way to learn about it.

Narration can propose changes to the world. The engine checks those changes against saved facts and rules. Open **To review** when a decision needs your judgment.

## Get started

Use the standalone web app on your own computer. The practice story uses scripted replies and needs no API key or SillyTavern installation.

1. [Install locally](docs/LOCAL-SETUP.md) with Node.js 24 or Docker Compose and create your first account.
2. Open [Continuum on localhost](http://127.0.0.1:5280/), sign in and choose **Try a practice story** under **New story**.
3. Choose **Show me where**, then **Advance 10 minutes**. The clock should read **3:10**. Follow the seven steps to hand over an item, correct a fact, take a turn and resume the story.

To play the scene above, [install the included Clock Shop campaign](docs/START-CAMPAIGN.md#play-the-clock-shop). You can read the opening before configuring a narrator.

On Android, [install Continuum from Chrome](docs/PLAY.md#install-on-android) using your server's HTTPS address.

## Where to go next

| I want to… | Start here |
| --- | --- |
| Play solo | [Create a story](docs/PLAY.md) and [choose a narrator](docs/LOCAL-SETUP.md#connect-a-narrator) |
| Run a group | [Collect actions, resolve conflicts and publish replies](docs/PLAY.md#run-a-party) |
| Change the rules | [Explore 25 bundled story packs](docs/STORY-PACKS.md) |
| Write a campaign | [Build a world and branching scenes](docs/CAMPAIGN-SPECIFICATION.md) or [add pictures](docs/OPTIONAL-INTEGRATIONS.md) |
| Protect my progress | [Back up and restore the installation](docs/RECOVERY.md) |

## Project status

**In development.** [Local testing](evidence/P17/P17.5.md) covers a review candidate. Independent acceptance and production rollout remain open. The included Compose configuration is for local development. [Legacy saves cannot be imported](decisions/ADR-0007-no-old-saves.md).

AI wrote all of the application code. The project uses the [MIT license](LICENSE). Separately distributed campaigns can have their own terms.

[Browse the documentation](docs/README.md) · [Report a problem](CONTRIBUTING.md#report-a-problem) · [Review the roadmap](docs/DEVELOPMENT-ROADMAP.md)

## Troubleshooting a story

Use [Story diagnostics](docs/STORY-DIAGNOSTICS.md) in Storyteller or To review to inspect review outcomes, model runs, background work and device delays. Share a redacted report only when you choose.
