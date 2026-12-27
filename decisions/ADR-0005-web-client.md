# ADR-0005 Web client: React, with the protocol in a framework-free client

27 December 2026 · Proposed for P02.2 · Awaiting owner sign-off · Evidence: [P02.2](../evidence/P02/P02.2.md)

## Problem

The kit named React and asked for Svelte to be tried on the same prototype before pinning.

## Decision (proposed)

1. **React 19** with Vite for apps/web.
2. **The protocol stays outside the framework**: a plain TypeScript client (snapshot, event replay, drafts, command ids, stale and busy answers), as in spikes/ui/shared. Views subscribe to it. This keeps reconnection and safety rules testable without a browser and lets the view layer be replaced.
3. **Every screen passes the P02.2 checks**: axe with no violations in each state, keyboard paths, live regions for streamed text, and reconnection tests in the browser.

## Why React

Both prototypes passed every check with the same markup, so neither is better for players today. React has the wider choice of accessible components and testing tools for the screens still to come (P10–P12), and a slower, more predictable history of breaking changes. Svelte's smaller script (17 against 71 KB) does not matter on a home network.

## Alternatives

Svelte 5: a valid choice with less code per screen; chosen against for the smaller component ecosystem and the recent change of syntax. Switching later costs only the views, because of point 2.
