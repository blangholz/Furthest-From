# McFarthest bug inbox

Private. Phone bug reports (shake to report) land here every hour from the
"Bug inbox (hourly)" Action in `blangholz/Furthest-From` (Decision #53). The same run then has
Claude work the desk: it fixes tester reports, and opens an issue here for anything Ben has to
approve or answer. This file is copied from `docs/bug-inbox/README.md` there on every run, so
edit it there.

## Folders

| Path | What it is | Who writes it |
| --- | --- | --- |
| `reports/<id>/` | New report waiting for a fix: `report.md` (one-line summary), `report.json` (note, context, build), `screenshot.<ext>` | The Action |
| `handled/<id>/` | Fixed, already fixed or declined. Adds `outcome.md` | The desk |
| `needs-ben/<id>/` | Waiting on Ben: a public report to approve, or a question. Adds `question.md` and has an open issue | The desk |
| `requests/*.json` | Status changes for the Action to apply, then delete | The desk (or Ben) |
| `held.json` | Report ids handed back to Ben's Mac desk. The Action keeps them `new` and never files them again | The Action |
| `log.md` | One line per Action run that changed something | The Action |

## Approving and answering (issues)

Every report in `needs-ben/` has an open issue labeled `bug-report`, plus `public` (a report
from a non-tester, never fixed without approval) or `question` (a tester report the desk
couldn't settle). On the issue, add the label `approved` to have it fixed, `declined` to drop
it, or reply with an answer. The next hourly run picks it up. Comments from the desk start
with "🤖 Bug desk:".

A request file looks like `{"status": "fixed", "ids": [12], "why": "already fixed in 4b2d6a6"}`.
`status` is `fixed`, `wontfix` or `new`. `new` hands the report back to the Mac `/bug-desk`.
Reports with a pushed `(bug report #N)` commit need no request: the over-the-air Action marks
them fixed after it ships.

## Rules

- Never copy report text, names or screenshots into `blangholz/Furthest-From` (it is public),
  into commit messages beyond `(bug report #N)`, or into GitHub issues.
- No keys or tokens in this repo.
