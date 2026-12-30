# P15.2 tracking and recovery

The native engine uses stable occurrence and revision IDs. All new tests use synthetic data and scripted or loopback services.

## Defects and controls

- Delayed failures could post a review after an edit. The regression checks the entire SQLite review list, including closed entries, during success, truncation, partial refusal and parsing failure.
- While one reply awaited tracking, later replies could be processed immediately. In the failed control, handoffs 1 and 2 ran before handoff 0. The overlapping-worker test also timed out. New replies now queue behind the oldest outstanding dependency. Tests reopen SQLite between dispatches, pause midway through 19, 20, 21 and 41 replies, race workers, edit a request in flight and check holder and review count.
- A partial replacement lost its valid changes or could displace accepted tracking. Re-reads now preserve the prior result, stage new valid changes for a decision and recognize missing quotes or unknown commands. The interrupted turn and a later dependent clock change are checked again from disk.
- A 105-reply queue checks 99, 100, 101 and 105 exhausted occurrences with ten extra idle drains at each boundary. Each occurrence used three calls. The scan reads the review log once per search.
- Completion tests pass loopback gateway output into scripted extraction and reopen the result. Additional tests exercise fallback admission, a final-slot race, combined and cost-only limits, a switched story, failed dispatches, fractional usage, prompt identity and explicit acceptance of partial narration.

Two early test assumptions were wrong. Hiding a line retains its committed effects. A completed empty operations array is a valid empty reading. The tests now distinguish a fresh occurrence from undo and an explicit empty result from a damaged answer. A billing test also initially expected uncertain exposure to be released. The existing protection correctly retains it.

## Coverage boundary

The review ledger covers 24 of the 27 historical tracking and model scenarios, 18 earlier audit rows and 43 individual legacy cases. These are overlapping views of tested behavior. ST-403 and ST-404 retain extension-specific obligations despite native retry and revision controls. LLM-302 retains the older cap decision. Native tests account for 59, 60, 61 and 205 operations without reinstating the old limit. The 74 redesigned commands still require decisions. See [current parity evidence](P15.5.md).

No legacy host, live model, production data, deployment or device tests were used. SQLite reload tests use new connections to temporary files. They do not simulate a physical power loss.

The first tracking run on 9029f2a passed clean CI and caught every planted fault. The first gate read only the first failing test after each fault. A preexisting test found track15d ahead of both P15.2 tests, so the gate incorrectly reported missing mutation evidence. The track15c run also reported the independent story-copy control. Its failure was absent in clean CI. Investigate it separately from the intended mutation detection.

The corrected parser checks the expected detector per fault, including a detector that runs after another suite. Regression tests reject a borrowed detector, repeated block, wrong SHA, broken mutation or failed total. Fourteen independent reruns of the story-copy control passed on the restored implementation. The extra failure during mutation was not reproduced on clean code.

Clean build 84b761faf7cf3f91de9abea8ffcac61a416e9a3e passed 685 Node and 187 Chromium cases. The 3 optional timing cases were skipped. All four tracking faults were caught. See [results](P15.5.md).

The extra story-copy detector recurred only during the partial replacement mutation. Its setup deliberately changes a reply so one quoted clause is absent on re-read. The same test passed in both clean checkouts and all 14 independent clean reruns.
