# Surface contracts and vertical slices

The following thirteen destinations are a coverage checklist. Navigation groups and tools need no extra permanent tabs. Use the matching UX9 section in reference/UX09-12 for all ten choices per gameplay area. All facts link to a shared source view or a clear reason for unavailability. Reuse the same authorized entity ID across screens.

| Destination | First interaction and integration | Acceptance and gap check |
|---|---|---|
| Home · 9.9 | Resume by story, branch and anchor. Reuse listStories and createStory. Show version, last play, outstanding work and verified backup timestamp with real-world zone. | Separate fresh copy from shared world. Validate duplicates and missing assets before import. Restore into a new copy. Check backup and archive capabilities separately. |
| Story · 9.10 | Open StoryView, type and follow a turn. Context menu exposes edit, history, source, alternative, continue, fork and review. | Revision and fork endpoints are anchors. Verify alternate and continuation behavior independently. Never simulate a continuation by sending empty text. |
| Character · 9.1 | Self first, known people via roster. Overview, Body, Abilities, History. Collapse portrait and private details. | Link worn layer to Inventory. Keep observed expression separate from unknown mood. Verify projection beyond base actors. |
| Inventory · 9.2 | Search items and container paths. Separate owner, holder, location, worn layer, contents and history. Inspect before use, lend, request or move. | A transfer alone cannot stand for consent, a loan or ownership change. Handle refusal, containment cycles, capacity, inaccessible layers and stale targets. |
| Phone · 9.3 | Threads, calls, apps, bank, Fansite page, comments, messages, requests, sales, payouts, schedule and sponsor deals. | Separate player connection from in-world availability. Track unanswered calls and drafts per recipient. One timer consequence, scheduled publication and ledger posting per event. Verify business services before enabling. |
| Map · 9.6 | Accessible place list alongside map. Compare routes, time, cost and known closures. Preview travel then commit. | At four minutes into a 12-minute walk retain elapsed time, position and remaining plan on reload. No client-side clock ticks as facts. |
| Journal · 9.5 | Filter goals, threads, memories and timeline by person, place, event, branch and date. Open dated sources and return to filters. | Compare claims by effective time and meaning. A holder and a different owner are compatible. Keep private notes out of prompts and exports unless expressly authorized. |
| Relationships · 9.4 | Show known people and agreements from the active viewpoint. Link proposals, acceptance and withdrawal to their source. | Respect branch-specific history and undisclosed intent. No relationship inference from a hidden score. |
| World · 9.7 | Public events with source, date, revision and relevance. Check city and plans projections and world membership. | A corrected closure keeps earlier evidence. Update linked route and plan once. Distinguish published time from effective time. |
| Assets · 9.8 | Inspect permitted references, missing files, job state and provenance. Provide text fallback throughout. | Reconcile unknown acceptance by durable job ID before retry. Never create a second charge or fetch private thumbnails without access. |
| Campaign Studio | Authorized entry for versioned scenario, cards, templates and UI packs. Link the actual engineering P12 dependency. | Preview disposable data only. Never mutate active campaigns while authoring. |
| World Studio | Separate setting authorship, place graph, rules and version preview. Track P12 dependency. | Preserve pinned versions. Require migration preview and recovery before switching. |
| Administration | P10.4 owner control entry, settings and restricted operations. Check admin/model routes and gate later tools separately. | Hide unauthorized entries and deny deep links and endpoints. Keep credentials out of browser storage and diagnostics. |

## Supporting tools

- **Card and persona** carry version, scope, active identity, permitted fields and source. Separate authored templates from current character facts. Preview context changes and keep other branches intact.
- **Preset and prompt inspector** show inherited settings, effective model assignment, eligible prompt sections and redactions. Check ai, quality, work, calls and traces handlers. Provide readable provenance before raw diagnostics. Never render secret prompts or hidden knowledge through an unrestricted debug path.
- **Alternative and fork** distinguish an alternate reply for one turn from divergent history. Show descendants affected before replacement. Select an explicit parent and fork point, keep the original reachable, reconcile the new scope and recover each branch’s own draft.
- **Provider controls** follow ADR-0001. Keep adapters neutral. Optional spending limits default off. Show enabled limits and ask or pause at the boundary. No automatic downgrade, mandatory quota or silent omissions. Use synthetic provider fixtures by default.
- **Search and Back** filter authorized records before ranking, suggestions and counts. Save entity, filters, tab, anchor and invoking control in the return trail. Resolve a direct link without prior history to a safe parent.

For every row, test normal, empty, loading, offline, unavailable, refused, conflict, partial and error paths. Differentiate a character declining a request from permission denial. Keep retry local to the failed action and avoid fabricated missing values.
