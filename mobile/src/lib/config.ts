import Constants from 'expo-constants';
import { versionAtLeast } from './phone';

// Settings come from EXPO_PUBLIC_* variables (see mobile/.env.example). With no
// Supabase URL the app runs in demo mode: everything works on the phone with
// sample players and no account, so the screens can be tried before the backend exists.
export const config = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  webUrl: process.env.EXPO_PUBLIC_WEB_URL ?? 'https://farfromfries.app',
  googleIosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '',
  googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
  // Invite a friend shares this while friends are off (v1). It redirects to the public
  // TestFlight link, but message apps get our own preview card (web/beta.html, web/vercel.json).
  betaUrl: 'https://getmcfarthest.com/beta',
};

export const demoMode = !config.supabaseUrl || !config.supabaseAnonKey;

// Product switches. Friends are off for the first release: one global leaderboard,
// no friend list, feed or invites. The friendship tables, RPCs and screens all stay
// in place, so turning this back on is the whole job on the app side (see
// docs/GAME_RULES.md and supabase/migrations/20261125000001_global_board_only.sql).
export const PHONE_SIGN_IN_FROM = '0.2.0';

export const features = {
  friends: false,
  // Apple and Google sign-in aren't set up on the Supabase project yet: email only.
  socialSignIn: false,
  // Phone numbers replace email sign-in from app version PHONE_SIGN_IN_FROM on: the
  // sign-in screen asks only for a number and texts a code (Twilio Verify through
  // Supabase phone auth, docs/SETUP.md "Text-message sign-in"). Keyed to the app
  // version, not a plain switch, because over-the-air updates reach every build of the
  // same version (runtimeVersion follows appVersion): the 0.1.0 build in App Review
  // keeps email sign-in whatever ships over the air. Development builds (__DEV__, run
  // from `npx expo start`) always ask for a phone number, so it can be tried before 0.2.0.
  phoneSignIn: __DEV__ || versionAtLeast(Constants.expoConfig?.version ?? '0.0.0', PHONE_SIGN_IN_FROM),
};

// The App Store reviewer's account (pre-created, confirmed, tester). Reviewers can't
// receive our emails, so this one address signs in with a password instead of a code.
export const REVIEW_EMAIL = 'appreview@farfromfries.app';
