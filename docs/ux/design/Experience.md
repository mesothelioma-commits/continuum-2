# Story workspace and interaction baseline

UX06–08 bridge reconstructed from the approved interaction history and working UX12 build. Follow the detailed UX01–05 experience and formatting contracts wherever later choices leave them unchanged.

## Read and act

Open to the same playthrough, branch and paragraph with the current draft. Keep the narrator's prose central and the player's action distinct. Use a single chronological reading column, no channel list. Keep a compact strip for story clock, place, present people, connection and pending review count. Example fixture, Tuesday 9:40 PM · Kitchen · Robin · Connected · 2 to review. Counts reflect authorized information only. On narrow widths use a labeled presence count opening a roster. Provide names and status for assistive technology. Unknown time stays unknown. Browser time never advances fiction.

When following the end, pin the newest passage above the composer. When reading earlier prose, retain message ID, paragraph and logical offset, show Jump to latest and a quiet new-content cue. Preserve this anchor through prepends, image sizing, font changes, opening tools and folding. Avoid streaming scroll theft. Page older history with stable anchors and accessible Load earlier. Preserve selection and find-in-story capabilities when windowing long stories.

| Context | Arrangement |
|---|---|
| Desktop | Left rail starts at 240 px, resizes 200–360, collapses to 64 or hides. Center 65–80ch prose. Optional right inspector starts closed, 360 px within 300–520. Collapse side regions before squeezing prose. |
| Tablet and open fold | Use one overlay when a persistent inspector would crowd the passage. Preserve the selected record, tab, focus target and return path. Keep content out of a detected hinge. |
| Phone | Story, Character, Phone, More. First and last remain accessible. Middle two are configurable. More opens a labeled sheet for remaining authorized destinations, settings and search. One Back dismisses one layer. |
| Short cover | Preserve visible bottom navigation while typing by default. Offer Hide while typing. This later approved choice replaces the earlier automatic hiding rule in 02-Experience. Move secondary passage controls to Actions during compact typing. Keep Send, active line, status and a path to expanded editing. |

Use available CSS dimensions, independent of device name. The reference uses Auto compact below 720 px wide and at most 760 px tall, plus Compact and Standard overrides on narrow layouts. Test 390×560 short, 420×690 cover, 824×618 unfolded and 390×844 ordinary phone as synthetic cases. Reflow at 320 CSS px and 200% zoom. Make room for safe areas, browser chrome and keyboard once. Size to the visible viewport, observe resize and offset changes, coalesce updates and avoid subtracting keyboard height twice. Keep a stable DOM editing node and IME session through transitions. Persist selectionStart, selectionEnd and direction alongside draft changes. Restore after reflow only if the user has not moved on.

## Keyboard contract

The short-cover simulator belongs in the preview harness. Focus opens it, outside activation or Escape dismisses it, and interacting with its height picker keeps editing active. Preserve bottom controls and their full touch areas. On hardware use the native keyboard. Keep desktop Enter to send, mobile Enter for newline, Shift+Enter for newline and Ctrl/Cmd+Enter to send. Guard composition and repeated shortcuts in both editors. Respect physical keyboards on touch devices. Offer explicit Send throughout. Bound inline editor growth and expand to a full writing surface using the same model. Test voice input, text replacements and emoji selection.

At 18 px prose and one input line, the 390×560 reference produced **399, 179, 139, 99 and 59 px** of story viewport for keyboard heights 0, 220, 260, 300 and 340 respectively. Target ≥390 closed and ≥135 at 260 with navigation shown. Report actual readable lines separately. Preserve draft and controls even in the 340 stress case. Keep options to collapse chrome or expand editing.

## Presentation

Use reference/UX01-05/contracts/Tokens.json plus 03-Design-System.md. Build a token preview and state gallery. Use 4, 8, 12, 16, 24 and 32 px spacing steps. Start phone prose at 18 px with roughly 1.55 leading. Support family, size, leading and independent plain, quoted and asterisk colors. Inter is the interface reference. The prototype bundles Source Serif 4 for prose. Preserve the early Charter option when available locally. Keep raw copy exact. Parse typed spans before safe inline text, handle straight and curly quotes, nested actions and unmatched delimiters. Never interpret player markup as executable HTML.

Support Graphite, Light, true-black AMOLED and Contrast. WarmPaper and Monochrome values carry the original proposal status. System preference, user selection, approved campaign defaults and device overrides follow the token resolution contract. Keep personal accessibility choices effective in every skin. Test actual composited backgrounds, ≥4.5:1 body contrast, visible focus, non-color cues, reduced motion, forced colors and ≥44×44 CSS px targets. Warn on low contrast, provide per-color reset and keep an accessible fallback. Place essential text on opaque surfaces over photos.

Keep a master switch for optional notifications and independent channel controls. Preserve durable inbox records, inline save errors and essential confirmations. Return focus to the invoker after sheets. Announce significant transitions once, never every token. Test touch, keyboard and both hand positions.
