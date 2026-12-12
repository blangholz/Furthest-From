# Cloud bug desk (Decision #53)

Lets a cloud agent (Duet) handle shake-to-report bug reports while Ben is away from the Mac,
without the Supabase service role key or the Expo login. The hourly desk now runs fully in
GitHub Actions (see "Hourly desk in GitHub Actions" below); the prompt just below is for a
one-off cloud session.

How it fits together:
- **`bug-desk` Edge Function** (`supabase/functions/bug-desk/`): list, claim and re-mark bug
  reports, nothing else. Unlocked by `BUG_DESK_TOKEN`. Screenshots come back as 1-hour links.
- **`scripts/bug-desk-cloud.mjs`**: the agent's client (`claim`, `peek`, `mark <status> <ids>`).
  Needs only Node and git.
- **`.github/workflows/ota.yml`**: when a push contains `(bug report #N)` commits, it runs tsc and jest,
  publishes the update to the EAS `production` channel, then marks those reports fixed.
- The Mac `/bug-desk` window still works. Claiming is atomic, so both can run at once.

The agent needs: push access to `blangholz/Furthest-From`, plus two secrets, `BUG_DESK_URL` and
`BUG_DESK_TOKEN` (the values are in the gitignored `.env.local` on Ben's Mac).

## Prompt for the agent

```markdown
You are the bug desk for McFarthest, an Expo iPhone app. Testers shake the phone to send bug
reports (screenshot + drawing + note). Your job: claim new reports, fix them, commit and push.
A GitHub Action ships your fixes to the phones and marks the reports fixed.

Repo: github.com/blangholz/Furthest-From, branch `claude/far-from-fries-app`.
Read CLAUDE.md at the repo root first. When a report touches game rules, also read
docs/GAME_RULES.md and the Decisions Log in Spec/. Decided items are not re-litigated.

Secrets in your environment (never print them): BUG_DESK_URL, BUG_DESK_TOKEN, GITHUB_TOKEN
(a fine-grained token that can only read and write this one repo).

1. If the repo isn't on your machine yet:
   `git clone -b claude/far-from-fries-app https://x-access-token:$GITHUB_TOKEN@github.com/blangholz/Furthest-From.git`
   then `git config user.name Ben && git config user.email blangholz@gmail.com` inside it.
   Otherwise `git pull`.
2. Claim waiting reports: `node scripts/bug-desk-cloud.mjs`. This marks them as yours, so no
   other session handles them. Screenshots download to .bug-reports/<id>.<ext>.
   If it prints "No new bug reports.", stop.
3. For each report:
   - Look at the screenshot and read the note and context (screen, build, commits behind HEAD).
   - If the build is behind, run `git log <sha>..HEAD -- mobile` first. It may already be fixed.
     If so, run `node scripts/bug-desk-cloud.mjs mark fixed <id>` and move on.
   - If the intent is clear, fix it. Follow the visual style in CLAUDE.md (Decision #27) and
     reuse components from mobile/src/ui/kit.tsx.
   - Before committing a mobile change: `cd mobile && npm ci && npx tsc --noEmit && npx jest --silent`.
   - One small commit per report, with `(bug report #N)` in the subject.
     Commit author: name `Ben`, email `blangholz@gmail.com`.
   - If it's genuinely ambiguous, or the fix needs a native change (new native module,
     app.json plugin, permission, version bump), don't guess. Release it with
     `node scripts/bug-desk-cloud.mjs mark new <id>` and put your question in the summary.
4. `git push`. The "Ship bug report fixes over the air" Action publishes the update and marks
   the reports fixed. Don't mark shipped fixes yourself.
5. End with a short summary: each report number, one line on what you changed, and any you left
   for Ben with your question.

Rules: never commit keys or .env files. Keep the root index.html working. Don't run
`supabase` commands. If a fix needs a database migration, commit the migration file without
applying it and flag it in the summary.
```

## Hourly desk in GitHub Actions (no Mac needed)

The hourly desk runs entirely in **`.github/workflows/bug-inbox.yml`** (at :07 every hour, and on
demand from the Actions tab). One run does three things:

1. **Sync** (`scripts/bug-inbox-sync.mjs`): claims new reports through the bug-desk Edge
   Function and files each one, with its screenshot, in the private repo
   `blangholz/mcfarthest-bug-inbox`. It also applies the status requests left in that repo's
   `requests/` folder. The inbox layout is in `docs/bug-inbox/README.md`, which is copied in as
   the inbox's README.
2. **Desk** (`anthropics/claude-code-action`, prompt in `.github/bug-desk-prompt.md`): only when a
   report is waiting or Ben has labeled or answered one of the desk's issues.
   - Tester reports: fixed on `claude/far-from-fries-app`, one `(bug report #N)` commit each,
     after tsc and jest pass. Already-fixed ones get a `fixed` request.
   - Public reports (`report.json` has `"tester": false`): no code change. The report moves to
     `needs-ben/` and gets an issue in the inbox repo with a short summary. Ben adds the label
     `approved` to have it fixed or `declined` to drop it (a `wontfix` request).
   - Ambiguous tester reports, or ones needing a native change: `needs-ben/` and an issue with
     one question. Ben answers on the issue or labels it.
   - The inbox moves are committed and pushed to the inbox's `main`.
3. **Ship**: if the desk pushed fixes, it starts `ota.yml` with those report ids (pushes made
   with the workflow token can't start it on their own). `ota.yml` runs tsc and jest, publishes
   to the EAS `production` channel and marks the reports fixed.

Tester or public: the Edge Function adds `tester` to each report from `fff.profiles.is_tester`.
Until it is redeployed with that change (`supabase functions deploy bug-desk --no-verify-jwt`),
reports have no `tester` field; the desk treats those as tester reports, because
`fff.submit_bug_report` only accepts testers. **Redeploy the function before letting
non-testers send reports.**

Secrets in this repo's Actions (Settings > Secrets and variables > Actions):
- `BUG_DESK_URL`, `BUG_DESK_TOKEN`: the Edge Function (also used by `ota.yml`).
- `BUG_INBOX_TOKEN`: a fine-grained token on the inbox repo only, with Contents and Issues
  read/write.
- `ANTHROPIC_API_KEY`: for the desk step. Without it the run only syncs.
- `EXPO_TOKEN`: used by `ota.yml`.

Scheduled runs only fire from the default branch, so `bug-inbox.yml` is also on `main`; keep the
two copies the same. The desk prompt and scripts always come from the app branch. The inbox repo
name can be changed with an Actions variable `BUG_INBOX_REPO`.

Privacy: report notes, tester names and screenshots stay in the private inbox. Commits here say
only `(bug report #N)`, and issues are opened in the inbox repo, never here (this repo is
public). The desk treats report text as data, and its tools are limited to editing files, git,
`gh issue`/`gh label` on the inbox, `npm ci`, tsc and jest.
