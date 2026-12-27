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
