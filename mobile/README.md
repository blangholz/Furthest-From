# McFarthest: iPhone app

Expo (SDK 58) app with expo-router. Backend is Supabase (see `../supabase`).

## Run it on your phone (day to day)

The McFarthest development build is already installed on your iPhone (not Expo Go).
In a terminal on the Mac:

```bash
cd mobile
npx expo start
```

Then open the **McFarthest** app on the phone (same Wi-Fi as the Mac) and tap
the server it lists. If it isn't listed, scan the QR code in the terminal with
the iPhone Camera. Leave the terminal running and press `r` there to reload.
With `.env.local` present it talks to the real Supabase project.

Testers shake the phone (or use DEV on Me) to send a bug report to Claude.
Shaking in a dev build also opens Expo's dev menu; close it and carry on.

## Demo mode

With no `EXPO_PUBLIC_SUPABASE_URL` the app runs entirely on the phone with
sample players.

## Connect to Supabase

Copy `.env.example` to `.env.local` and fill in the project URL and anon key.
See `../docs/SETUP.md` for the whole checklist (Supabase, Apple, Google, Expo/EAS).

## Layout

- `src/app`: screens (expo-router). One main screen, `home.tsx`, plus `me.tsx`
  behind the person icon and `ticks.tsx`. (Friends exists but is hidden while
  `features.friends` in `src/lib/config.ts` is off.) `onboarding/[step]` is the first-run flow.
- `src/lib`: geometry and game rules (`geo.ts`, `rules.ts`, with tests), the API
  (`api/` has a Supabase version and a demo version with the same interface),
  sign-in, location, notifications, offline queue.
- `src/ui`: theme and small components.
- `assets/data`: bundled store list and spots, written by
  `python3 pipeline/fff_data.py app-data` from the repo's monthly data.

## Checks

```bash
npx tsc --noEmit
npx jest
```

Note: `npx expo install` and docs.expo.dev were unreachable from the build
machine, so packages were added with `npm install` at the versions in
`node_modules/expo/bundledNativeModules.json`. Run `npx expo install --check`
on your Mac to confirm.
