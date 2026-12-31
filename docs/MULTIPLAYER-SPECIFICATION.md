# Five-player and GM play

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

## Round states

```mermaid
stateDiagram-v2
 [*] --> Collecting
 Collecting --> Locked
 Locked --> Resolving
 Resolving --> AwaitingApproval
 AwaitingApproval --> Published
 AwaitingApproval --> Recovery
 Resolving --> Recovery
 Recovery --> AwaitingApproval
 Recovery --> Collecting
 Published --> Collecting
```

Pause is an independent flag. Reject new advancement while paused. In-flight results may stage but never publish until authority is rechecked. Explicit cancellation retains an audit trail and never reverses an unrelated completed transaction.

- **Collecting** — Each authenticated seat may revise its own action until lock. Preserve separate public and private projections, including GM-only instructions. Define missing-seat deadline policy at setup. Default to waiting, never invent an absent player's action.
- **Locked** — Freeze seat identities, membership epochs, submission revisions, selected public text and branch head. Changing an input creates a new lock revision. Returning to identical text never revalidates an old generation.
- **Resolving** — Validate all actions against the common snapshot. Respect explicit dependencies. Resolve contested objects by authored initiative, stored tie-break result or GM adjudication. Apply agreed nonconflicting changes once. Show refused actions privately with appropriate explanation.
- **Awaiting approval** — Generate a public account and permitted private perspectives using separate projections. Each delivery names the generation, exact locked input, output revision, recipient, completion signals and approval. A GM-only prompt cannot become a public input through an edit. A regenerated or edited response loses prior approval.
- **Published** — Verify selected version, authorization epoch and input identity inside the commit. Write a recipient-specific outbox row. Require delivery deduplication and cursor recovery. Membership revocation blocks further delivery. Never replay new secrets to a former participant.
- **Recovery** — Preserve a committed resolution if narration fails. Regenerate only from its authorized source. Review incomplete responses explicitly. Never use whichever chat row happens to be last.

**Pilot** — Five actors submit a pursuit, a competing vehicle claim, a private note, a declined action and a delayed observation. Race two GM clients, disconnect a player, revoke a seat, regenerate after editing and restoring words, deliver twice and rejoin. Compare every prompt, feed, notification, attachment, export and memory against an independent audience matrix. Zero unauthorized disclosure, duplicated costs or duplicate state awards. Run both simultaneous and turn-ordered policies.

## P11.1 initial collection

A story has one party and the owner is GM. The five player seats are separate from the GM role. The GM can explicitly take a seat. Existing accounts are assigned by exact account lookup. Labels and the party name are shared. The current policy is simultaneous collection with no timeout. Each seat must send an action, a GM note or an explicit pass. A pass can include a GM note. Words intended for the group remain visible only to their author and GM during collection and lock.

The party revision protects GM actions. Seat IDs, collection epochs and seat revisions allow concurrent contributions without a global revision race. An authorized retry returns the original receipt. The lock freezes the whole collection and increments the lock generation. New seats after lock wait for reopening. Removing a locked participant invalidates the current lock and reopens for the remaining seats. The prior snapshot stays immutable. Pausing prevents advancement while allowing revocation.

Reopening increments seat epochs. It keeps submissions on the same head and clears them when rebasing onto a changed story. A replaced seat gets a fresh ID. Account closure or changed authentication epoch invalidates the old seat. Remove and reassign it to restore access. A stale lock cannot be used for resolution. Resolution rechecks the current lock, branch, pause, participant epochs and active accounts. The owner retains GM authority.

## P11.2 | Resolve a locked round

The default remains simultaneous play with everyone required. Before submissions the GM may choose ordered play, invite by party ID, set a deadline and choose abstention or player-authored standing actions. The deadline is the earliest time the GM can lock with missing actions under those policies. No timer invents an action. A standing policy without stored words abstains. A submission is ready immediately and can be revised before lock. A shared briefing gives late arrivals context without opening historical private feeds.

The GM binds a seat to a known present character before submission. At lock the GM records initiative, an optional exclusive claim, a prerequisite, a decision and optionally an item to carry. All items and characters must be available to the owner at that head. Freeform prose never becomes an arbitrary engine command. Eligible simultaneous actions use descending initiative and frozen seat order on ties. Ordered play uses seat order. Blocked prerequisites and cycles fail privately. Declined actions cannot win claims.

The application plans each item against the common snapshot, checks the combined plan, then commits one validated module event for the winning transfers in the same SQLite transaction as the immutable resolution. Other actions receive narrative outcomes. These do not directly mutate other simulation modules. The owner receives a story change notification only after commit. The original lock, GM choices, results and resulting head remain recorded. Cancelling narration cannot reverse a resolved award.

## P11.3 | Audience and review

The initial shared account contains accepted public action text only. Each frozen seat also has a separate personal result. The GM can write a replacement or explicitly request narration through the configured gateway for one audience at a time. The gateway receives the recorded group actions and, for a private request, that seat's outcome. No GM instructions, other seats' drafts, full chat, private memory or prior alternate enter that request. No provisional text is sent to a player.

Versions retain their audience, origin, completion status and optional model call ID. The GM can select a complete earlier version. Every edit, selection or generation clears approval, even if the same text returns. Approval requires the exact set of complete selected versions. Publication rechecks the party revision, approval, head, lock, authority and pause. Delivery rows carry a unique ID, lock cursor, round, approval, seat epoch and selected public and private version IDs.

## P11.4 | Recovery and delivery

A command retry uses the original key and body. A generation reserves a request before any model work. A duplicate never launches another call. A late completion must match the reservation, owner epoch, active roster and resolution head. A pause survives completion. A length stop, cancelled stream, error or empty answer needs recovery. Discard a stranded request after a crash, then choose a complete alternate, request a new generation or write a new version.

Publication appends one GM public receipt and one shared-plus-personal receipt for each frozen seat, atomically. Only the currently authenticated recipient can retrieve that feed. Leaving and rejoining creates a different seat. Players cannot read earlier seat history. A newly seated player waits until the next collection. Removal after resolution cancels outstanding publication for that round. Cancel explicitly before advancing past a stale resolution. Published transcripts are durable. Cursor reads can repeat the same IDs without creating deliveries. The party transcript stays separate from the owner's solo chat and its extraction pipeline. [Optional group delivery](OPTIONAL-INTEGRATIONS.md) in P13.4 uses these same receipts. A group may receive the approved public version. A private route is bound to one account and one specific seat. Lost acknowledgements are checked by ID and never cause a blind resend.

## Signed chat commands

[Discord and Slack](OPTIONAL-INTEGRATIONS.md#discord-and-slack-parties) share the native round. A dedicated destination needs an administrator GM who proves channel access. Seat links pin account epoch, seat and bound actor. Check these at use and before sending private segments. Never fall back from private to group. Check the approved public feed separately. Start cursors at the current published generation. Pause group delivery on observed seat removal. A GM must still check external membership. No chat service can change the canonical state by submitting prose. Automatic drafting uses normal lock, uncontested decisions and generation with one reservation. Publication still requires a human GM.
