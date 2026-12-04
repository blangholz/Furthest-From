# McFarthest: setup checklist

Everything here needs an account or a decision from Benjamin. The code is ready
for each step. Nothing secret goes in the repo: keys live in Supabase, EAS or
your local `.env.local`.

## 1. Supabase (backend)

McFarthest goes into the existing project "blangholz's project", next to
your other apps. It keeps to its own two schemas, `fff` (tables and the
functions the app calls) and `fff_private` (internals), and never changes
anything in `public`. What it does share is the sign-in list: someone who
already signed in to another of your apps there can sign in to this one with
the same account. A player's McFarthest profile is only made when they
open this app, and "Delete account" removes their game data but leaves the
shared sign-in.

1. Take a backup first (Database > Backups), since other apps live here.
2. Settings > API > Exposed schemas: add `fff`.
3. Run the migrations. From the repo root on your Mac, with the project's
   database connection string (Settings > Database, "Session pooler"):
   ```bash
   for f in supabase/migrations/*.sql; do psql "<connection string>" -v ON_ERROR_STOP=1 -f "$f" || break; done
   ```
   This skips `supabase db push`, which would trip over your other apps'
   migration history in the same project.
4. In the SQL editor, add the two secrets the minute job uses to send pushes:
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'fff_project_url');
   select vault.create_secret('<random, e.g. openssl rand -hex 32>', 'fff_dispatch_secret');
   ```
   Give push-dispatch the same random value:
   `supabase secrets set FFF_DISPATCH_SECRET=<same random>`. (Don't rely on the
   service role key here: the key injected into Edge Functions may not match the
   legacy key, and every dispatch then fails with 403.)
   Then check Database > Extensions shows `pg_cron` and `pg_net` on. If they
   weren't on when step 3 ran, run `supabase/migrations/20261112000006_cron.sql` again.
5. Deploy the push sender (`brew install supabase/tap/supabase`, `supabase login`,
   `supabase link --project-ref <project-ref>`):
   `supabase functions deploy push-dispatch --no-verify-jwt`.
   Cloud bug desk (Decision #53, optional): `BUG_DESK_TOKEN=$(openssl rand -hex 32)`, put it and
   `BUG_DESK_URL=https://<ref>.supabase.co/functions/v1/bug-desk` in `.env.local`, then
   `supabase secrets set BUG_DESK_TOKEN=...` and `supabase functions deploy bug-desk --no-verify-jwt`.
   GitHub secrets for `.github/workflows/ota.yml`: `EXPO_TOKEN`, `BUG_DESK_URL`, `BUG_DESK_TOKEN`
   (`gh secret set NAME`). See `docs/cloud-bug-desk.md`.
6. Load the stores, spots and state/country shapes (first time with `--regions`):
   ```bash
   python3 pipeline/fff_data.py sql --regions > /tmp/load.sql
   psql "<connection string>" -v ON_ERROR_STOP=1 -f /tmp/load.sql
   ```
   Re-run without `--regions` after each monthly data refresh.
7. Copy the project URL and anon (publishable) key into `mobile/.env.local`
   (see `mobile/.env.example`).

Shared settings to check: Authentication > URL configuration and the email
templates are shared with your other apps. Add `farfromfries://auth-callback`
to the redirect list rather than replacing what's there.

## 2. Email sign-in (magic link / code)

Supabase's built-in email is rate limited to a few per hour. Your shared
project may already send through Resend (Authentication > SMTP settings); if
not, add it there. The app also accepts the 6-digit code from the email, which
needs `{{ .Token }}` in the Magic Link template. That template is shared with
your other apps, so add the code line without removing anything they rely on.

Done (Nov 2026): the shared Magic Link template and subject now branch on the
redirect. `{{ if eq .RedirectTo "farfromfries://auth-callback" }}` sends the
McFarthest email (`supabase/templates/mcfarthest_magic_link.html`: the 6-digit
code plus a `{{ .ConfirmationURL }}` button that goes through Supabase and back
into the app with `?code=`), and `{{ else }}` sends PackUpGear's original email
unchanged. To edit it, PATCH `mailer_templates_magic_link_content` and
`mailer_subjects_magic_link` through the Management API (`/v1/projects/<ref>/config/auth`)
and keep both branches. Changes can take up to 10 minutes to show up, because
the auth server caches templates.

### McFarthest's own sender (send-email hook)

SMTP gives the whole project one sender (today PackUp, auth@packupgear.com). The
`send-email` function (`supabase/functions/send-email/`) is a Send Email auth hook
that picks the sender per app:

- McFarthest sign-in emails (redirect `farfromfries://...`, kinds magiclink,
  signup, email) go out from `MCFARTHEST_FROM` with the McFarthest template.
- Everything else, PackUp included, is rendered from the project's own templates
  and sent from the project's existing sender, so it reads as it does today.

Turning the hook on moves **every** auth email in the project, PackUp's too, off
SMTP and onto this function. Turning it off in the dashboard puts SMTP back at once.

1. **Domain: getmcfarthest.com** (bought Dec 1 2026 at Squarespace, DNS on
   Squarespace). **Done Dec 1 2026:** the domain is added in Resend (us-east-1) and
   these three records are in Squarespace > Domains > getmcfarthest.com > DNS >
   Custom records, copied from Resend:

   | Type  | Host (Squarespace)  | Value |
   |-------|---------------------|-------|
   | TXT   | `resend._domainkey` | the long `p=...` key Resend shows for this domain |
   | CNAME | `send`              | `send.forge.rmta.net` |
   | CNAME | `rsend`             | `rsend.forge.rmta.net` |

   Type only the host part (`send`, not `send.getmcfarthest.com`). Resend then checks
   on its own until the domain shows Verified (minutes, up to a few hours). Leave
   Squarespace's Email Security preset as it is: its `_dmarc` (`p=reject`, strict)
   still passes, because Resend signs with DKIM for getmcfarthest.com itself.
2. **Resend key.** Resend > API Keys > create one with sending access (full access,
   or one per domain covering both this and packupgear.com). Keep it to yourself.
3. **Copy the project's templates** (read-only; needs a personal access token from
   supabase.com > Account > Access Tokens):
   ```bash
   SUPABASE_ACCESS_TOKEN=<token> SUPABASE_PROJECT_REF=<ref> \
     node --experimental-strip-types supabase/functions/send-email/export_packup_templates.mjs
   ```
   It writes `supabase/functions/send-email/packup_templates.json` and previews in
   `/tmp/send-email-preview/`. Open `magic_link.html` there next to a real PackUp
   email. If it exits with "Do NOT turn the hook on", stop and send me the list.
   Re-run it whenever you edit a template in the dashboard, then redeploy.
4. **Deploy:**
   ```bash
   supabase secrets set MCFARTHEST_RESEND_API_KEY=<key> MCFARTHEST_FROM="McFarthest <signin@getmcfarthest.com>"
   supabase functions deploy send-email --no-verify-jwt
   ```
5. **Turn it on:** Dashboard > Authentication > Hooks > Send Email > HTTPS, URL
   `https://<ref>.supabase.co/functions/v1/send-email`. Generate the secret there, then
   `supabase secrets set SEND_EMAIL_HOOK_SECRET="v1,whsec_..."` and save the hook.
6. **Check both apps:** sign in to McFarthest (email from McFarthest) and to PackUp
   (email from PackUp, same as before). If PackUp's looks wrong, turn the hook off.

Tests: `node --experimental-strip-types --test supabase/functions/send-email/lib_test.mjs`.
After editing `supabase/templates/mcfarthest_magic_link.html`, run
`node supabase/functions/send-email/sync_mcfarthest_email.mjs`.

### Text-message sign-in (Twilio Verify)

Phone numbers replace email sign-in from app version 0.2.0 on (`PHONE_SIGN_IN_FROM`
in `mobile/src/lib/config.ts`). The switch is keyed to the app version on purpose: OTA
updates reach every build of the same version, so the 0.1.0 build in App Review keeps
email sign-in whatever ships over the air.

1. **Twilio (done Dec 1 2026).** Account is on pay-as-you-go. Verify service
   **McFarthest**: SMS only, 6-digit codes, Fraud Guard on, United States allowed.
   No phone number bought and no A2P 10DLC or toll-free registration: Verify sends
   from Twilio's own registered senders. Where the three values live:
   - **Account SID** (starts `AC`): console.twilio.com home page, Account Info panel.
   - **Auth Token**: same panel, hidden until you click Show. Never paste it into
     chat or the repo.
   - **Verify Service SID** (starts `VA`): Twilio Console > Verify > Services >
     McFarthest > Settings, "Service SID".
2. **Supabase (done Dec 1 2026).** Dashboard > Authentication > Sign In /
   Providers > Phone: turn it on, SMS provider **Twilio Verify**, paste the three
   values into Twilio Account SID, Twilio Auth Token and Twilio Verify Service SID,
   save. This setting is project-wide on the shared project, but PackUp never asks
   for a text code, so PackUp is unchanged.
3. **App Review number (done Dec 1 2026).** Same Phone page, "Test Phone Numbers and
   OTPs": `15555550100=123456`, valid until June 1 2027 (extend it there if review
   runs later). No text is sent to it; that code always works. Put "(555) 555-0100,
   code 123456" in App Store Connect > App Review Information for the 0.2.0 build
   (it replaces the appreview@ email login). Done Dec 1 2026 for build 5: the phone user
   (id 30659363-…) exists with `fff.profiles.is_tester = true` so review sees the DEV tools.
   The service role can't write `fff.profiles`; use `supabase db query --linked` (from a
   scratch workdir if the CLI rejects `db.major_version` in config.toml).
4. **Rate limit.** Dashboard > Authentication > Rate Limits: check "SMS sent per
   hour". Each text costs money, so keep it low (the default is fine to start).
5. **Ship it as 0.2.0.** Set `"version": "0.2.0"` in `mobile/app.json`, build and
   upload to TestFlight (section 5). Deploy `web/` first so `/sms` (text message
   terms) and the updated `/privacy` are live. Don't bump the version while 0.1.0 is
   in review only to OTA: a 0.2.0 update can't reach 0.1.0 phones anyway.
6. **Check it.** Sign in with your own number on the 0.2.0 build. A phone sign-in
   makes a new account, separate from any email one, so McFarthest scores from email
   accounts don't carry over.
7. **Fresh leaderboard.** `supabase/migrations/20261201000001_board_since.sql` was
   applied Dec 1 2026 (it changes nothing by itself). The day 0.2.0 goes out, run
   `update fff.game_settings set board_since = now();` in the SQL editor: the board
   then counts only check-ins from that moment on. Nothing is deleted; setting it
   back to null shows the old board.
8. **Old email accounts stay** (Benjamin, Dec 1). The Supabase users are shared with
   PackUp, so never delete one that PackUp uses; with board_since set, old email
   accounts simply drop off the board.

Code: `mobile/src/lib/phone.ts` (turns typed numbers into +1... form, tests in
`mobile/src/lib/__tests__/phone.test.ts`), `sendPhoneCode` / `verifyPhoneCode` in
`mobile/src/lib/auth.tsx`, the phone step in `mobile/src/app/sign-in-email.tsx`.
Wording on the phone step matches `web/sms.html`; change both together.

## 3. Apple (needed for TestFlight and the App Store)

1. Apple Developer Program ($99/year).
2. Register the bundle id `app.farfromfries` (or pick another and change `mobile/app.json`)
   with Sign in with Apple, Push Notifications and Associated Domains.
3. Supabase > Authentication > Providers > Apple: turn on and add the bundle id as a client id.
4. Put your Team ID into `web/.well-known/apple-app-site-association` (replace `TEAMID`).

## 4. Google sign-in (optional)

Create an OAuth "Web application" client in Google Cloud and add it in Supabase >
Authentication > Providers > Google, with the redirect URL Supabase shows.
Skip it for launch if you like: Apple and email cover iPhone users.

## 5. Expo / EAS (builds)

Build settings are in `mobile/eas.json`. Each profile reads the EAS environment of
the same name (development, preview, production).

Done:
- expo.dev project `far-from-fries` (owner `blangholzs-team`), set in `mobile/app.json`.
- `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are set in all three
  EAS environments (2026-11-26). Builds without them would run in demo mode.

Still needed (Benjamin):
1. Apple Developer membership active (section 3).
2. Optional: expo.dev > Project settings > GitHub: link `blangholz/Furthest-From`,
   base directory `mobile`, so builds can start from GitHub without your Mac.

### First development build (your phone)
A development build replaces Expo Go: real pushes, Sign in with Apple, and magic
links that open the app. Run these from `mobile/` once Apple is active:

```bash
npx eas-cli@latest device:create    # once: open the link on your iPhone to register it
npx eas-cli@latest build --profile development --platform ios
```
The first build asks you to sign in to Apple once (interactive). Answer **yes** to
letting EAS create the distribution certificate, provisioning profile and the push
notifications key. After that, builds and credentials run without you.

Install from the link or QR code the build prints. Then start the dev server with
`npx expo start` (no `--go`) and open it from the McFarthest app.

### TestFlight
```bash
npx eas-cli@latest build --profile production --platform ios
npx eas-cli@latest submit --platform ios --latest
```
The first submit creates the App Store Connect app record. Before anyone outside
your own Apple ID can test, App Store Connect needs a privacy policy URL (see
`web/privacy.html`) and a beta review. The name check from Decision #25 should
happen before this step.

## 6. Website (invite links, privacy page)

Pages: `index.html`, `invite.html`, `privacy.html`, `sms.html` (text message terms, served at `/sms`).

`web/` is a static site. `index.html` is the getmcfarthest.com splash page (Dec 1);
the contact address on every page is fries@getmcfarthest.com, which forwards to
Benjamin's Gmail through Squarespace email forwarding (deploy only once a test mail
to it arrives).

To host it at getmcfarthest.com (Benjamin):
1. Vercel: New Project from `blangholz/Furthest-From`, root directory `web`, no build
   command; production branch `claude/far-from-fries-app` until PR #1 merges.
2. Vercel > Project > Domains: add `getmcfarthest.com` and `www.getmcfarthest.com`.
3. Squarespace > getmcfarthest.com > DNS: remove the "Squarespace Defaults" A records
   and the `www` CNAME, then add the A and CNAME records Vercel shows. Leave the Resend
   records (`send`, `rsend`, `resend._domainkey`) and the email forwarding records alone.

Deploy it on Vercel (or any static host) at your domain. `farfromfries.app` is a placeholder used in `mobile/app.json`
(associated domains), `mobile/src/lib/config.ts` (EXPO_PUBLIC_WEB_URL) and
`web/`. Change all three if you pick another domain.

## Decisions still open

- Name: McFarthest (Decision #25), pending an App Store and trademark check.
- Domain: farfromfries.app is a placeholder; bundle id `app.farfromfries` and scheme `farfromfries` still use the old name.
- Seasons: built as meteorological seasons (Mar 1, Jun 1, Sep 1, Dec 1) on Pacific time.
- Passport distances outside the US, Canada and Mexico need worldwide store data;
  today they measure to the nearest North American store, which is wrong abroad.
- Privacy page draft in `web/privacy.html` needs a contact address and a read-through.
- Sign-in email sender: built (send-email hook, section 2) but not on yet. Needs a
  verified McFarthest domain in Resend, then the steps in section 2. Until then
  emails still come from "PackUp <auth@packupgear.com>".
