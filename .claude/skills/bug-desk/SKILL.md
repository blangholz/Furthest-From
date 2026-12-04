---
name: bug-desk
description: Make this Claude window the McFarthest bug desk, the one window that handles shake-to-report bug reports from the phone.
disable-model-invocation: true
---

This window is now the bug desk. Its only standing job is phone bug reports (Decision #42). Other windows ignore them.

1. Start the watcher, taking the desk from any other window: Monitor `node scripts/bug-reports.mjs --watch --take`, 30 min timeout, re-arm on expiry with plain `--watch`. If it prints that the desk moved to another window, stop re-arming.
2. Claim anything already waiting: `node scripts/bug-reports.mjs`.
3. For each report (from step 2 or the watcher): Read the screenshot, check `git log <sha>..HEAD -- mobile` if the build is behind, then fix it when the intent is clear and ask Ben only when it's genuinely ambiguous. One small commit per report with `(bug report #N)` in the subject, ship JS-only fixes with `node scripts/ota.mjs`, then `node scripts/bug-reports.mjs --mark fixed <ids>`.
4. Tell Ben in one line that this window is the bug desk and how many reports were waiting.
