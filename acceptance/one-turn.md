# Vertical slice • One set of keys

Use synthetic fixtures. Start with P04 storage and add assertions as each module lands. Automate the complete journey by P15.

At 09:59 in branch A, Alex holds one unique key. Bea is present. Cam is elsewhere. Only Alex knows the locker code. A scheduled public announcement is due at 10:00. Fork branch B before play.

1. Alex hands Bea the key. Resolve a validated transfer with a stable action ID. Interrupt after storage commits and before prose returns. Reopen the app and retry the same action. Assert one transfer, one current holder, no duplicate durable work and a recoverable response.
2. Submit a conflicting transfer from a stale tab. Reject it and refresh the holder. Have the model claim Cam took the key. Reject the unsupported change and withhold inconsistent prose. Neither failure changes ownership.
3. Advance through 10:00, reconnect two clients and resume in a new chat. Observe one announcement, consistent clock and holder, and no repeat on reload. Cam can learn the public announcement. Inspect Cam's input, response, search and event stream for absence of the transfer and code.
4. Restore a copy and replay without a provider. Compare normalized facts, visibility, pending jobs and event order with the source. Branch B retains its initial holder, time and pending announcement.
5. Repeat from a second native client (another tab or device) and from a fresh install with no SillyTavern present, using independent fixtures. Compare canonical observations. Retain the command IDs, scoped event traces and redacted diffs as evidence.
