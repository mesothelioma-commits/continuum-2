# Guided campaign creation

Open **Library → Campaign Studio → Guided campaign creation**. The manual builder, existing packages and branching Studio remain available. The guide makes an open-ended, private [campaign@2](START-CAMPAIGN.md) edition. It works without an AI connection.

1. Enter your author name, rights statement, opening time, time zone and premise. Describe the tone, world, cast, boundaries, mechanics and opening as needed. Only use material you are entitled to use.
2. Write the synopsis or ask the configured campaign creation model for one proposal. Edit it, lock it, regenerate it or undo the last generation in that section. Locked sections stay available as context. Unlock to edit or generate again.
3. Give each place a distinct name and integer coordinates. The first place starts the story. Add the player first, then the supporting cast. They start together. Review public biographies and voice. Keep secrets out.
4. Optionally add inventory, clothing, balances in cents and future reminders. Owners must exactly match cast names. Recheck references after renaming people. Write or generate the exact opening and verify player agency, continuity and boundaries.
5. Review and **Rehearse initialization**. Read the summary and full private payload. Review model suggestions for factual accuracy, rights and accidental disclosure. Only **Approve and install** saves the edition. Then choose Playtest, Start Campaign or Continue Editing. A playtest uses the normal disposable simulation. Start Campaign again for a fresh story.

## Privacy and failure handling

Drafts and undo history live in tab memory. Leaving the page loses an uninstalled draft. Generation sends the creative brief, date and time and valid current sections to the configured model, including locked content. It does not fetch saves, Library entries, private character notes, account data or previous drafts. Author, rights and time zone metadata stay out of generation. Configured external models can receive the submitted text. Keep secrets, credentials and sensitive information out. Generated details may appear in play, model context and exports. Tone and boundaries are included as narrator guidance. They cannot guarantee model behavior.

The server uses the `create-campaign` purpose, background lane, one attempt and the current gateway policy. Each generation is explicit. The generator receives the requested section's schema. Incomplete, malformed or unsafe responses leave the previous section intact. Cancel a pending generation or edit manually when no model is available. Cancellation may occur after a provider has started processing.

## Authoring API

Authenticated `POST /api/v2/campaigns/guide` accepts up to 512 KiB. See [the strict wire shapes](../packages/contracts/src/guided.ts). The generate action returns only a typed proposal for the requested unlocked section. Locks are an author editing aid scoped to a draft in this tab. The rehearse action compiles the complete draft to an author-only payload with fresh IDs and pinned modules, checks references and runs the normal campaign preview. It returns the payload, summary and approval digest. It has no install action. Approval uses the existing campaign endpoint, which repeats validation and compares the digest before installation.

The generator cannot supply commands, code, a publication mode, a module version or an approval token. The server builds map, placement, item, clothing, account and reminder commands. This guided subset supports up to 60 places, 24 people, 100 items, 16 accounts and 32 reminders within request and model limits. The advanced campaign editor still supports the wider package format.
