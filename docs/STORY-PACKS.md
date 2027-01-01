# Story packs

[Documentation](README.md) · [Play](PLAY.md) · [Local setup](LOCAL-SETUP.md)

The picker lists 25 original packs and nine [technical lore packs](#technical-lore-packs).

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

## Technical lore packs

These nine Continuum 2.0 narration packs are available separately in **Modules → Story packs**. An account can have defaults for a specific installed campaign edition. Those defaults apply to existing saves and new starts. To override a default for a branch, change **Enable this pack** and choose **Save pack**.

Write normally in chat. For example, asking about focus peaking can bring a camera reference into the narrator's context. The narrator can use that detail when it fits the scene and the speaker's knowledge. A reference never adds an item, assigns a skill or decides what happened.

| Pack (version 1.0.0) | Entries | Selected references |
| --- | ---: | --- |
| Vehicles, generations and trims | 31 | [Subaru BRZ](https://www.subaru.com/vehicles/brz/features.html) · [Toyota GR Corolla](https://pressroom.toyota.com/2027-gr-corolla-carries-proven-performance-with-track-tested-awd-lineup/) |
| Engines, transmissions and drivetrains | 28 | [ZF clutches](https://media-aftermarket.zf.com/us/aftermarket-portal/our-portfolio/passenger-cars/products/clutches/) · [Eaton differentials](https://www.eaton.com/gb/en-gb/products/differentials-traction-control/limited-slip-differentials.html) |
| Aftermarket parts and modification terminology | 23 | [Garrett turbochargers](https://www.garrettmotion.com/turbo-replacement/turbo-diagnosis/knowledge-base/) · [Tire Rack alignment](https://www.tirerack.com/upgrade-garage/what-are-the-different-alignment-settings) |
| Diagnostics and workshop practice | 24 | [HSE workshop guidance](https://www.hse.gov.uk/mvr/mechanical-repair/under-vehicles.htm) · [Garrett diagnostics](https://www.garrettmotion.com/turbo-replacement/turbo-diagnosis/knowledge-base/) |
| Driving technique and vehicle dynamics | 23 | [Alignment settings](https://www.tirerack.com/upgrade-garage/what-are-the-different-alignment-settings) · [Limited-slip differentials](https://www.eaton.com/gb/en-gb/products/differentials-traction-control/limited-slip-differentials.html) |
| Automotive culture and scene language | 22 | [SCCA autocross](https://www.scca.com/motorsports/autocross/) · [Time Trials rules](https://www.scca.com/wp-content/uploads/2026/06/TT-Rules_v102726.pdf#page=23) |
| Computer hardware and electronics | 26 | [Intel memory profiles](https://www.intel.com/content/www/us/en/gaming/extreme-memory-profile-xmp.html?wapkw=xmp) · [USB-IF terminology](https://www.usb.org/sites/default/files/usb_type-c_language_product_and_packaging_guidelines_20230320.pdf#page=3) |
| Photography and video equipment | 26 | [Nikon aperture](https://www.nikonusa.com/learn-and-explore/c/tips-and-techniques/what-is-aperture) · [Sony focus peaking](https://helpguide.sony.net/ilc/2540/v1/en/contents/0405M_peaking_display.html) |
| Firearms, weapons and action continuity | 25 | [SAAMI glossary](https://saami.org/saami-glossary/?letter=C&term=cylinder) · [ATF storage and safety](https://www.atf.gov/firearms/tools-and-services-firearms-industry/apply-for-a-license/learn-about-firearms-safety-and-security) |

All 228 entries are bundled locally. The links above are for further reading. Chat does not fetch those pages. Campaign references get first use of the shared entry and character limits. Matching favors the latest message and filters repeated text. Each technical pack can contribute up to three entries per turn. The narrator can omit a detail or make a mistake. These references support fiction and should never be used as operating or safety instructions.
