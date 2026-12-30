# Account-specific device themes

Local changes based on 8600e83. Reading and Find or do save the selected theme with each account's device settings. Cached themes survive. New browser profiles follow the device. Older server values and queued theme changes cannot override a local selection. No server migration is required.

Offline verification passed four preference tests, ten workspace browser cases, TypeScript, kit structure and diff checks. The new Reading test uses separate desktop and touch browser contexts plus a second account on the desktop. Safe start and cross-device line spacing remain covered. No physical devices or full regression run for this interface change.
