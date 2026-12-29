# 04 · UI-EXT-01 | Custom and photographic interfaces

**Approved capability.** Separate rendering from authority before the production shell. Prove the same interactions through the ordinary client and a replaceable view. Full Studio authoring follows the foundations. Code identifiers and wire examples below are proposals for adapter design.

## Boundaries

| Boundary | Responsibility | Exclusions |
|---|---|---|
| Protected shell | Identity and privacy switch, connection, required status, source/review, consent, navigation escape, accessible fallback and safe startup | Packages cannot replace or cover protected routes, permission checks or recovery controls |
| Protocol client | Capability discovery, authorized snapshots, typed commands, versioned head, receipts and stream reconciliation | No authoritative state writes in the renderer |
| Presentation registry | Stable component IDs, versioned data shapes, accessible names, allowed action types, fallbacks and layout constraints | No raw tables, provider keys, invisible records or secret selectors |
| Renderer | Layout, local interaction, typed bindings, input validation and intent dispatch | No independent game state or generated charges |
| Studio | Visual authoring, safe declarative source, lint, simulation and versioned export | No writes to live campaigns in preview |

Use contracts/Presentation.ts as a reviewable vocabulary for the thin proof. It does not supersede @cn2/contracts. Build an adapter from authorized server views. Stop stale subscriptions by identity, branch, audience and revision. Recheck eligibility in the authoritative operation. A package cannot grant itself access by declaring a permission. Render private or unauthorized data nowhere, including counts, screen-reader labels, preload URLs, errors, analytics and search indexes.

## Reference interaction

Use contracts/Kitchen.example.json and contracts/Scene.fixture.json with a locally supplied test photo. The sample is a descriptor, not an installable archive. It intentionally omits a real kitchen image and includes a missing-asset exercise. Bind the current mug entity ID to a photo hotspot, an inventory row and a keyboard-operable list action. All three open the same authorized record and source. Sam owns the mug, Robin holds it. Until authorized handoff, a direct move is unavailable. Inspect is a local operation. A permitted transfer requires a real validated intent and receipt. Do not send a transfer merely because an image was selected.

- After an accepted handoff to Sam, update holder labels, eligibility and layer visibility from the new projection. One accepted command creates one effect. Compare both renderers against the exact same head. No extra model calls for switching interfaces.
- If the item is undiscovered or hidden, omit the hotspot, name, count, source, picture variation and list entry. Pick an audience-safe base photo. Do not bake a concealed object into a public background. Offer a neutral background if no safe photo exists.
- A missing photo still yields the permitted item list. If the renderer fails, disable it for this session, preserve the draft, return to default, identify the failed package privately and offer repair, compatible rollback or reset. Safe mode must work before loading any package.

## Photo geometry

Store shapes normalized to original image bounds [0,1]. Keep a per-variant geometry map for alternate shots. For source W,H and content box w,h, use s = min(w/W,h/H) for contain or max for cover. With focal alignment fx,fy use offsets ox=(w−sW)fx and oy=(h−sH)fy plus the content box origin. Map a normalized point (u,v) to (ox+sWu, oy+sHv). Apply the same pan, zoom, rotation and clip transform to art, overlays and regions. Invert it for pointer hits. Reject letterbox hits. Render device pixel ratio separately. Guard empty dimensions. Limit hits to visible, enabled shapes.

Test rectangle, circle, polygon, traced path and alpha mask. Resolve overlapping enabled regions by visible stacking and offer disambiguation when ambiguous. Never enlarge adjacent hit boxes into each other. Provide visible Reveal and an equivalent action list with sufficient target size. If cropping conceals an essential control, use alternate composition, pan or list. Keep keyboard focus visible and move logically when a selected object disappears. Check a room → wardrobe → garment → action → Back trail for state, anchor and focus restoration.

## Registration and updates

1. Resolve bundled or independent packages and pinned dependencies on a copy. Validate a versioned manifest, API range, required and optional modules, layouts, semantic role references, permissions, rights, asset inventory, fallback components and supported controls. Only registered actions and known data types. Reject undeclared files, unsafe paths, active content, excessive expansion and malformed references. Rasterize or sanitize SVG through reviewed tooling. Treat fonts, imported media and author text as untrusted data.
2. Validate before preview or activation. Check schema, links, reachability, permissions, denied fields, binding types, expressions, safe asset references, target visibility and responsive coverage. Bound evaluation steps, recursion, update frequency and resource use. Detect automatic loops. Permit ordinary reversible navigation. Hotspot scripts, arbitrary HTML, JS, host commands and direct external requests are outside the package format. The future SDK needs separate review.
3. Show installation summary including creator, preview, release notes, storage, devices, dependencies, new grants, replacements, accessibility, licensing and fallback. Preserve existing package on refusal. Keep prior version and overrides. Activate an immutable compatible version only after checks succeed. Permit opt-in compatible updates and pinning. Preserve dependency versions for replay.
4. Resolve replacements by explicit user selections per compatible slot. Surface collisions for choice. An unbound slot uses the built-in component. Keep content, authoritative state, accessibility settings and layout profiles independent. The default and simplified renderers must work without Studio.
5. Rules are pure comparisons, bounded arithmetic, time and authorized existence/ownership checks. They may set text, visuals, available actions or permitted local transitions. They cannot silently issue commands, buy media or start a feedback loop. A consequential sequence pauses for explicit review and receipts. On refusal or stale head halt and explain. Never imply transaction-wide rollback unless the server guarantees it.

## Asset delivery and Studio

Generate responsive derivatives and thumbnails without destroying originals. Share safe references by scope. Load active scene first, lazily load detail, bound next-view preload and evict unused data. Reduce animation, speculative downloads and oversized assets on memory or data constraints. Release detached resources at identity change. Test large libraries and multiple photo variants against current repository budgets.

Studio supports drag and non-drag insertion, searchable component and data browsers, tree and numerical editing, guides, masks, non-destructive crop/flip/rotate, asset swaps, layered states, templates, instance overrides with linked update preview, responsive constraints, safe property editing and explicit export. Use simulated time, offline, missing, conflict and restricted data. Canvas actions also exist through keyboard-accessible controls. Error list links to the affected element. Block install for unsafe execution, inaccessible essential actions without fallback, private disclosure, invalid bindings and broken required dependencies. Warn separately for minor layout or optimization opportunities.

Future items include full panoramas, 360-degree scenes, third-party extension SDK, marketplace or commercial delivery. Keep format compatibility possible. No distribution service, licensing change or additional paid dependency is authorized by this handoff.
