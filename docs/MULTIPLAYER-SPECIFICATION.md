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
