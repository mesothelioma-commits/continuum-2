# Five-player and GM play

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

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

## P11.1 implemented boundary

A story has one party and the owner is GM. The five player seats are separate from the GM role. The GM can explicitly take a seat. Existing accounts are assigned by exact account lookup. Labels and the party name are shared. The current policy is simultaneous collection with no timeout. Each seat must send an action, a GM note or an explicit pass. A pass can include a GM note. Words intended for the group remain visible only to their author and GM during collection and lock.

The party revision protects GM actions. Seat IDs, collection epochs and seat revisions allow concurrent contributions without a global revision race. An authorized retry returns the original receipt. The lock freezes the whole collection and increments the lock generation. New seats after lock wait for reopening. Removing a locked participant invalidates the current lock and reopens for the remaining seats. The prior snapshot stays immutable. Pausing prevents advancement while allowing revocation.

Reopening increments seat epochs. It keeps submissions on the same head and clears them when rebasing onto a changed story. A replaced seat gets a fresh ID. Account closure or changed authentication epoch invalidates the old seat. Remove and reassign it to restore access. A stale lock cannot be used for resolution. P11.2 must recheck head, current lock, pause, participant epochs and active accounts in the resolution transaction. No resolver, turn order, GM delegation, model call or publication is connected yet.
