# Original story packs

[Documentation](README.md) · [Play](PLAY.md) · [Local setup](LOCAL-SETUP.md)

Open **Modules** in a story, expand **Story packs**, choose an edition and check **Enable this pack**. Set the options, then choose **Save pack** before selecting another entry. Uncheck and save to turn it off. Restore defaults fills in the original option values for review. Original pack data shows the complete definition including notes, rules, catalogs and actions.

Packs start off. Only the story owner can change them. Settings travel with the branch and its history. A save can install or update required modules. Turning a pack off withdraws its unchanged definitions while retaining modules, later edits and consequences. Roll back the last module change to restore a previous selection. A registered channel or published video keeps its platform enabled.

## Editions

- **Content** includes Adult studio, Car and workshop, Computers and electronics, Fitness and outdoors, Kitchen and herbs, and Photo and video gear. Each also has a separately pinned switchable chat edition. Identical definitions apply once. Definitions supply the available gear, tasks, prices and concepts. They do not automatically give the player possessions.
- **Other switchable packs** include Complete people, Creator platforms, In bed, Love languages, NPC profiles, Outfits, Personalities and Vices. Creator platforms has four individual site switches plus speed, fee and fan choices. Enabled Vices options determine the available quick actions. Draft appends text without sending it. Record applies the bundled operation for the current player immediately. Avoid recording and narrating the same use twice.
- **Narration** includes Intimate narration, Their own choices and the three lore packs for adult subjects, marijuana and lingerie. Lore limits apply across active packs. Defaults are six entries and 5,000 characters. Adjust them under Lore limits for all packs. Each pack also keeps its own entry cap.

Enabled packs can send guidance, custom text and matching reference entries to the story model. The tracker sees the extraction notes with native operation names. Normal model permissions and review still apply. Turning on a pack never makes a model call by itself.

## Implementation

The [register](../registers/packs.csv) pins each edition and original SHA-256. The [bundled data](../packages/modules/src/packs/original.json) and adapted matching expressions are covered by the [original license](../packages/modules/src/packs/LICENSE). Only built-in editions are selectable. No external files, scripts or old engine are required at runtime.

The pack settings are part of a modules.changed event and replay through packs@1.0.0. Commands run in deterministic batches within that transition. Original options gate definitions and actions. Lore uses the latest message, the preceding three lines and the scene summary. Fresh matches come first. The character limit covers the entire reference block including the heading, knowledge notes and line breaks. When the first entry is too long, only complete sentences that fit with its full note are included. Character references in scene guidance use present people. Stage selection and how characters respond to attempts use Continuum 2 state and narration. Their own choices factors in applicable stances, limits, agreements, recent pressure and relationships without recording a proposed action. Exact behavioral equivalence with the old host remains unverified.
