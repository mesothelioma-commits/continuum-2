# ADR-0004 Database: SQLite, one writer per server, PostgreSQL kept possible

27 December 2026 · Proposed for P02.1 · Awaiting owner sign-off · Evidence: [P02.1](../evidence/P02/P02.1.md)

## Problem and constraints

The kit proposed PostgreSQL for a multiuser deployment and asked for a comparison with SQLite before pinning. v2 runs on the owner's home server for a household and invited players, not as a public service. Correctness and recovery come first, then operator effort.

## Decision (proposed)

1. **SQLite** in WAL mode with full sync, through a repository layer (packages/persistence) that keeps the staged turn's rules: expected head, receipts, one transaction per commit, outbox.
2. **One writer per server.** All writes go through one connection in the server process, in a queue, so SQLite's busy handler never decides who waits (its unfairness gave a 5.9 s worst case with 32 competing writer processes). Workers send their commits to that queue instead of opening their own write connections. Reads use separate connections.
3. **Backups** are VACUUM INTO with an integrity check and count comparison, then an atomic restore (fixing the legacy finding in registers/findings).
4. **PostgreSQL stays possible.** SQL stays in the repository layer; the P02.1 harness keeps both stores so a later switch is measured, not guessed. Reconsider if v2 ever serves many concurrent users, needs several server processes, or the single writer's queue time p95 passes 50 ms in P16.
5. **Driver.** node:sqlite while it holds up (still experimental in Node 22); better-sqlite3 if it changes or misbehaves. Pinned at the P02 gate.

## Alternatives

- PostgreSQL (the kit's proposal): about 2.5 times the write throughput across separate stories and fair under heavy contention, but one more container, password, backup routine and upgrade path to run, for load this deployment will not reach.
- SQLite with many writer processes: rejected; that is where the tail latency came from.

## Verification and rollback

P03.2 (fresh boot), P04.2 (two matching requests, one commit), P04.4 (crash at each boundary), P16 (load and tail latency on the server). Rollback before P04: switch the repository to the PostgreSQL store from the spike and rerun the harness.
