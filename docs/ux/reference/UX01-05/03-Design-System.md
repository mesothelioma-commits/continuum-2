# 03 · Design system and implementation rules

Read contracts/Tokens.json as the baseline scale, Decisions.csv UX04 and UX05 for variants, contracts/Components.csv for component families and contracts/States.csv for the initial 11 components across 21 conditions. The original nine-state sheet remains for comparison. Each state cell describes a cue or interaction. Nonapplicable visual states must be explicitly justified in the gallery. Do not generate a button for every state.

## Token resolution

1. Resolve base scale, semantic role and component variant. Choose the user's explicit theme or schedule, otherwise follow OS light/dark. Graphite is the dark reference. Match the preferred theme per device. Never use an automatically activated campaign skin without acceptance.
2. Apply approved package defaults in their namespace. Apply account choices, compatible campaign/playthrough overrides and device or viewport preferences only in each setting's permitted scope. A user-chosen value beats an author's suggestion. Enforce administrator constraints and accessibility throughout. Do not allow author colors to erase focus or private audience indicators.
3. Show inherited source, local overrides and reset path. Bundle profiles by selectable category, with preview, undo, redo, reset, export and import of validated data. Keep layout overrides separate from synchronized drafts. On package updates show diffs and preserve compatible edits.
4. Convert nominal CSS px typography to rem and proportional leading. Use relative reading measure and wrapping. Preserve 44 × 44 px minimum interactive targets even when the visual glyph or compact row is smaller. Increase actual row pitch rather than overlap hit areas. Prefer 48 px for mobile. Treat decorative line tokens as decoration only. Use functionalBorder for essential boundaries. Measure the actual adjacent colors including selected, active, focus and overlay states.
5. UI Inter, narrative Charter with local fallbacks. Check distribution rights before bundling fonts. Source artwork is optional and off by default behind prose. Use solid readable foreground surfaces over photos. Default control style is small corner radius, solid primary, outlined secondary, labeled tertiary. Use distinct destructive language. Preserve browser forced colors, semantic focus and high contrast. Honor reduced motion by suppressing nonessential animation, autoplay parallax and decorative movement.

## Formatting behavior

Keep raw message immutable under presentation changes. Store formatting separately from source text, revisions, prompt content and raw copy. Resolve typed spans first, then parse safe supported inline markup. Recommended parser behavior for review follows.

| Input case | Display and test |
|---|---|
| Rain falls. | Narration profile. Plain copy matches input. |
| "Wait," says Jo. | Only the quoted range receives dialogue color and optional smart quotes. Apostrophes inside words remain intact. |
| *Robin turns.* | Action profile with hidden pair and italics. Configurable visible delimiters. |
| “Look *here*,” Jo says. | Allow nested local action style inside quote and restore dialogue afterward. Test exact raw range mapping. |
| Escaped markers, code, URLs, double-star Markdown | Protect literals, code and established strong markup. Never parse arbitrary HTML. |
| Stream ends temporarily mid-quote | Leave incomplete delimiters readable, reparse affected tail on completion, preserve anchor and selection. |
| Explicit OOC, document, thought, party speaker | Style only when authorized metadata or explicit registered patterns support attribution. |
| User-defined pairs | Literal bounded, conflict-checked pairs with deterministic precedence. No executable expressions. |

Plain, quote and action each expose independent font, size, weight, color, italic, leading, spacing, alignment and inheritance. Provide live sample, optional authorized preview, device and before/after. Keep source accessible and formatting reset local. Do not infer secret speakers or send rendered text to a provider.

## Component acceptance contract

Each family exposes purpose, typed props, allowed events, source/receipt state, named variants, keyboard behavior, focus target, screen-size transformations, text alternatives, theme roles and test fixtures. Reuse semantic native elements where possible. For complex interactions follow the matching WAI-ARIA Authoring Practices pattern. Order DOM by reading and task order. A disabled explanation must be reachable without focusing a disabled control. Restrict only when authorized to reveal the restriction.

Model interaction, selection, data, persistence and authorization separately. A selected record can be offline and stale. Denied/revoked content is removed before rendering any cached fallback. Saving and loading must not mask errors or discard text. During conflict suspend dependent commits, compare permitted changes and revalidate. Dismissal restores originating focus or a logical neighbor if removed. Only a true modal traps focus. Put destructive confirmation above the current task, prevent background operations and return to prior layer.

Use one primary action per group. Tabs accept arrow navigation following the selected activation model. Inputs use persistent labels, descriptive errors after field completion or submit, error summary with links and preservation on failure. Tables expose headers and sort direction, mobile list equivalents, bulk scope and stable focus across virtualization. Charts include labeled values and data tables. Every drag or custom gesture has a visible keyboard/touch equivalent.

## Development gallery

Create a fixture entry per family and variant. Include realistic, empty, extreme, RTL or long labels, 200% text, high contrast, forced colors, narrow, folded/unfolded, keyboard and reduced motion cases. Capture normal, focused, loading, permission transition, offline and recovery. Include examples, supported props, callbacks, code ownership, automated checks and manual procedures. Test combined states, including pending + offline, stale + selected and identity change during load.
