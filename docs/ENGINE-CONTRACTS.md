# Commands, events and invariants

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Authority model

A principal requests a command. The server derives the actor and capabilities from membership. The model proposes typed operations and cannot assign itself a role. Validate input shape, ownership, visibility, state-dependent preconditions, units and permissions. Evaluate the complete batch on an isolated candidate. Rejected writes emit no events, projections, payments or notifications. An audit receipt may record the refusal outside world history.

```ts
type Context = Readonly<{
  worldId: string; campaignId: string; branchId: string; actorId: string;
  principalId: string; head: string; authorizationEpoch: number; clockMinute: number;
}>;
type Operation = Readonly<{ kind: string; schema: number; payload: unknown }>;
type Result<E> =
  | { ok: true; events: readonly E[]; affected: readonly string[] }
  | { ok: false; errors: readonly { code: string; index: number; field?: string }[] };
interface Module<S,E> {
  plan(ctx: Context, view: Readonly<S>, ops: readonly Operation[]): Result<E>;
  reduce(view: Readonly<S>, event: E): S;
  validate(view: Readonly<S>): readonly string[];
}
```

Shapes are illustrative. Generate concrete discriminated unions from the registered schemas. Use opaque string IDs, decimal strings for wire revisions and integers for canonical quantities. Pass recorded outcomes into the reducer. Do not read the network, wall clock, random source or mutable UI during replay.

## Transaction semantics

1. Normalize once. Reject explicit null, malformed members, empty batches and unknown fields. Report all failing input indexes. Use separate legacy adapters for recognized old shapes.
2. Resolve entity IDs within authorized scope. Ambiguity returns candidates for the authorized player. Never infer a specific object from a duplicate label alone.
3. Run dependencies in declared order. Module effects yield proposals, not direct calls to another reducer. Sort simultaneous independent events by effective instant, priority and persisted sequence. Reject recursion or dependency cycles before commit.
4. Validate resulting cross-module invariants. Commit only against the expected head. Record causation, evidence, input revision, schema and outcome. Return a receipt even for an accepted no-op.
5. Preview follows exactly the same pipeline on a disposable snapshot. Apply consumes its context token and exact proposal or requests a new preview. Automatic tracking may queue incomplete suggestions, but must preserve the old accepted set until a complete replacement succeeds.

## Required properties

One live holder per object. No containment cycles. An owner can differ from the holder. Location references resolve. A settled ledger balances per currency. Time advances only through explicit validated causes. A refused action leaves no state change. Physical reactions do not establish consent. Private evidence cannot widen its own audience. Corrections, alternate selection, retries and imports cannot duplicate side effects.

## As built (P05)

The first module system is in code (`packages/core/src/modules.ts`, exemplar modules in `packages/modules`). What exists:

- **One pipeline.** `plan()` serves both preview and commit. It normalizes the batch (1 to 50 operations; explicit nulls, unknown fields, unknown operations, uninstalled modules and wrong schema versions are refused, and every failing index is reported), checks the role against each operation's permissions, plans each operation on a disposable copy of the world, runs hooks and proposals in dependency order, then checks every installed module's invariants. A refusal returns codes (`docs/modules/OPERATIONS.md` lists them per operation); nothing is written.
- **Authority.** A module emits only events in its own namespace, reads other modules only through selectors of modules it declares (requires or optional), and proposes operations only to those modules. Anything else refuses the batch as `undeclared_write` or `undeclared_read`. Hook and proposal chains that repeat an operation or go deeper than 8 steps are refused as `cycle`.
- **References.** Operations name things by id or by name. A name that matches two or more records is refused as `ambiguous`, with the candidates; a duplicate label never picks an object.
- **Previews.** A preview stores the planned event under a single-use token for its author, branch and head (10 minutes). Applying it commits exactly that event, once, only while the branch is still at that head; otherwise the answer is stale or refused and nothing is used up.
- **Shapes.** Context and results follow the sketch above in spirit; concrete names are in the code. Model access (role `model`) and the authorization epoch in commands arrive with later phases.
