# Play a story

[Documentation](README.md) · [Local setup](LOCAL-SETUP.md) · [Campaigns](START-CAMPAIGN.md)

## Install on Android

Open your server's HTTPS address in Chrome on Android. On the sign-in page or Home, tap **Install Continuum** and confirm. You can also use Chrome's three-dot menu, then **Add to Home screen** and **Install**. If you only see a shortcut option, check that you opened the HTTPS site in Chrome rather than an in-app browser.

Launch Continuum from its icon. It opens in a standalone window and respects your account's Home and resume settings. You can choose **Reading** then **Colours, this device** for an AMOLED theme. Play needs a connection to your server. If you open the app offline, reconnect and tap **Try again**.

## Try a turn without AI

On **Home**, choose **Try a practice story**. Use **Show me where** to locate each control. Advance the clock, hand the item to Robin and open **Known** to see what Sam knows. Follow the guide to correct a location, undo the correction and apply it again.

At **Take a turn**, enter “I ask Robin about the rain.” Choose **Send**. A scripted reply appears. Choose **Go to Home**, then **Resume**. The guide should show **7 of 7 steps**. Practice stays scripted even when the installation has a narrator.

## Start your own story

- **Quick Play** starts you at home at 9 AM using your account name.
- For a controlled experiment, enter a title under **New story**. Expand **Who, where, when and which world**. Under **What it starts with**, select **The test world: Robin, Sam and a mug**. Create the story, open **Scene**, pass the mug to Sam and advance the clock. Reload and check the holder and time.
- To use an authored opening, [start a campaign](START-CAMPAIGN.md). Each launch creates its own story. Keep a [database backup](RECOVERY.md) for campaign progress.

For ordinary AI turns, ask the administrator to [configure a narrator](LOCAL-SETUP.md#connect-a-narrator). In a story, open **Modules** to inspect the active rules or enable [story packs](STORY-PACKS.md). A pack can change module dependencies. Turning it off can leave past consequences in place.

## Read a turn

Your lines have a bar on the right and extra space before the narrator’s reply. Open **Reading** to choose what Enter does. Check the hint beside the composer before sending. Changes take effect on this device while the account save is pending. See [Reading and transcript behavior](UX-INTEGRATION.md#reading-panel-responsiveness).

Use the story clock to check the time. A line such as “The phone shows 9:30” does not by itself advance the simulation. With continuity review and synchronous tracking enabled, some English clock readings can be corrected when the reply finishes. The draft may show a different time while it streams. See [how clock readings are checked](NARRATIVE-INTELLIGENCE.md#current-clock-readings).

## Run a party

The story owner acts as game master (GM). Each player needs an account on the same installation. A seat gives access to the party transcript. It does not grant access to the owner's full story.

1. Open **Parties**, select the story, enter a **Party name** and choose **Start party**.
2. Enter an **Account name** and a **Seat label** safe for everyone to see. Choose **Add seat** for each of up to five players. Bind a seat to a visible character before it submits if you plan to award an item.
3. In **Round rules**, pick ordered or simultaneous play and decide what happens if someone is absent. Joining by ID starts off.
4. Players open **Parties** in their accounts and choose the party. Submit an action, send the GM a private note or pass. Copy unfinished text before leaving. Only submitted actions survive a reload.
5. Choose **Lock round** when ready. Allow or decline actions. If two people reach for the same parcel, give their actions a common claim. Reopen the round if submissions need to change.
6. **Resolving applies approved item transfers immediately.** Check the recipient before resolving. Write the shared account and individual replies. Asking a configured narrator sends the indicated material to that provider and may cost money.
7. Check each audience's text, approve the displayed versions and publish. Confirm that the shared reply appears in the transcript before starting another round.

See the [multiplayer specification](MULTIPLAYER-SPECIFICATION.md) for round states and visibility rules.

## Find a story or check a fact

On **Home**, use **Arrange this page** to reorder sections or show hidden ones. Under **More**, pin, rename, archive or move a story to the trash. Automatic trash deletion starts off. [Save a private copy](RECOVERY.md#one-story) where available.

**Library** keeps versions of cards, personas and presets. Choose a persona at creation, bring a character into a story with **Cards**, or adjust narration under **Storyteller**. In **World**, the owner can share public events between stories and preview conflicts before returning.

Use Ctrl+K or Cmd+K to find a page, person, item or action. **Reading** lists shortcuts and controls the Enter key. Use **Show it in the story** to inspect a source on this branch. **Compare versions** opens a changed line’s history. If a correction expires, review its effects again before approving.

## Recover an interrupted turn

1. Open **Connection** for the latest receipt. **Check again** and **Refresh story** read the current state. If approval was interrupted, check whether the change already happened.
2. Use **Check unfinished reply** to look up a stopped reply without sending again. **Review draft** returns to your text. **Send** is a separate action.
3. If two tabs changed the draft, compare both and keep or combine the text before closing either tab. If storage fails, use **Copy it** or select and copy manually, even in a read-only story.
4. To reopen with standard settings and picture views disabled, append `?safe` to a page address without an existing query. For interface comparisons see [the two story shells](UX-INTEGRATION.md).

Administrators can refresh server status with **Administration → Server → Check again**.

## Play in Discord or Slack

Start a party for an owned story. Open Discord and Slack in the party room. Follow the [connection guide](OPTIONAL-INTEGRATIONS.md#discord-and-slack-parties) for private channels, account links, optional AI drafts and turn commands. You can still play entirely in Parties.

## Customize a campaign

On a supported campaign choose **Play Preset** to go straight to role and world selection, or **Customize** to talk with the narrator or edit the details. Finish, review and save. Open **My Setups** to launch either perspective, continue an existing story or save a variation. See [the walkthrough](NARRATED-CAMPAIGN-SETUP.md).
