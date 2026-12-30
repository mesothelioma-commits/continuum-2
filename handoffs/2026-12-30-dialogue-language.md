# Language consistency in dialogue

Local P08 follow-up to 3a0aa46. [Narration rules](../packages/intelligence/src/roles/core.ts) ask for consistent language in dialogue and narration, including greetings and nicknames. Earlier generated words alone do not authorize a change.

When review is enabled, [the check](../packages/intelligence/src/roles/prose.ts) can suggest inspecting one isolated word in a different script in an otherwise Latin-script reply. It looks for player and author cues and skips common name and quotation patterns. A script does not identify a language. This can miss same-script switches, capitalized words or multiple insertions and can flag deliberate dialogue. No translation, edit or additional model call occurs.

[Prompt and script tests](../packages/intelligence/test/roles.test.ts) and [server tests](../apps/server/test/countdown.test.ts) use synthetic dialogue. Live model compliance remains unmeasured. No deployment or gate change.
