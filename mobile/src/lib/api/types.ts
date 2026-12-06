// What the app asks the backend. Two implementations: Supabase (real) and demo (on-device).
import type { Zone } from '../rules';

export type LogKind = 'ping' | 'extra_fries' | 'extreme';

export type Status = {
  userId: string;
  username: string | null;
  displayName: string;
  onboarded: boolean;
  /** Can use the DEV tools on Me (test pings, reset onboarding). */
  isTester: boolean;
  hasHome: boolean;
  homeLockedUntil: string | null;
  streak: number;
  bestStreak: number;
  friesCredits: number;
  friesPer: number;
  friendCount: number;
  globalMinFriends: number;
  openPing: { id: number; opensAt: string; closesAt: string } | null;
  todayLogged: boolean;
  /** Onboarded but no check-in yet: Home opens one on the spot, whatever the time (Decision #47). */
  firstCheckInDue: boolean;
  extraFries: { id: number; earnedAt: string; expiresAt: string }[];
  season: { name: string; endsAt: string };
  seasonPoints: number;
  allTimePoints: number;
  /** Scoring check-ins this season and in all, for average miles (points / check-ins).
   *  Null on a server without the average-miles update (20261203000001). */
  seasonCheckIns: number | null;
  allTimeCheckIns: number | null;
  /** Set when this is the last saved status because the server couldn't be reached. */
  cachedAt?: string;
  /** Others see you on the leaderboard: you checked in within the last week (boardInactiveDays). */
  onBoard: boolean;
};

export type LogResult = {
  logId: number;
  kind: LogKind;
  zone: Zone;
  distanceMi: number;
  points: number;
  regionName: string | null;
  season: string;
  streak: number;
  extraFriesEarned: number;
};

export type FeedItem = {
  logId: number;
  userId: string;
  displayName: string;
  isMe: boolean;
  kind: LogKind;
  zone: Zone;
  distanceMi: number;
  points: number;
  regionName: string | null;
  spotKind: 'state' | 'top100' | null;
  spotRank: number | null;
  spotState: string | null;
  loggedAt: string;
};

export type LeaderRow = {
  rank: number; userId: string; displayName: string; points: number; logs: number; isMe: boolean;
  /** Their latest check-in today (their local date), shown under the name. Null if none yet. */
  today?: { at: string; points: number; zone: 'home' | 'scoring' | 'passport' } | null;
};

export type Spot = {
  id: number;
  kind: 'state' | 'top100';
  state: string;
  stateName: string;
  rank: number | null;
  lat: number;
  lon: number;
  distanceMi: number;
  land: string | null;
  claimed: boolean;
  claimedAt: string | null;
};

export type Friend = {
  userId: string;
  username: string | null;
  displayName: string;
  status: 'pending' | 'accepted';
  incoming: boolean;
  streak: number | null;
  seasonPoints: number | null;
};

export type MyLog = {
  id: number;
  kind: LogKind;
  zone: Zone;
  distanceMi: number;
  points: number;
  regionName: string | null;
  loggedAt: string;
};

/** Error codes raised by the database functions (see supabase/migrations). */
export type ApiErrorCode =
  | 'no_open_ping'
  | 'no_extra_fries'
  | 'too_far'
  | 'already_claimed'
  | 'no_such_spot'
  | 'home_locked'
  | 'username_taken'
  | 'bad_username'
  | 'no_such_user'
  | 'cannot_friend_self'
  | 'bad_invite'
  | 'too_late'
  | 'no_store_data'
  | 'not_signed_in'
  | 'network'
  | 'unknown';

export class ApiError extends Error {
  constructor(public code: ApiErrorCode, message?: string, public detail?: string) {
    super(message ?? code);
  }
}

export interface Api {
  readonly mode: 'supabase' | 'demo';
  status(): Promise<Status>;
  /**
   * clientId: the phone's id for this check-in; sending it again returns the first result
   * (a retry after a lost answer). timeZone: the phone's zone when it was made (offline).
   */
  submitLog(p: { lat: number; lon: number; kind: LogKind; loggedAt?: string; extremeId?: number; clientId?: string; timeZone?: string }): Promise<LogResult>;
  updateProfile(p: { username?: string; displayName?: string }): Promise<void>;
  /** Makes this player's profile the first time they open the app. Safe to repeat. */
  ensureProfile(): Promise<void>;
  setTimeZone(tz: string): Promise<void>;
  setHome(lat: number, lon: number): Promise<{ lockedUntil: string }>;
  myHome(): Promise<{ lat: number; lon: number; lockedUntil: string | null } | null>;
  completeOnboarding(): Promise<void>;
  registerPushToken(token: string, platform: string): Promise<void>;
  deleteAccount(): Promise<void>;
  friends(): Promise<Friend[]>;
  requestFriend(username: string): Promise<'requested' | 'accepted' | 'pending'>;
  respondFriend(userId: string, accept: boolean): Promise<void>;
  removeFriend(userId: string): Promise<void>;
  createInvite(): Promise<string>;
  acceptInvite(code: string): Promise<{ status: string; friend?: string }>;
  feed(before?: string): Promise<FeedItem[]>;
  leaderboard(scope: 'friends' | 'global', period: 'season' | 'all'): Promise<LeaderRow[]>;
  /** Calls `cb` whenever anyone's check-in changes the board (a new player, new points). Returns the unsubscribe. */
  onBoardChange(cb: () => void): () => void;
  spots(): Promise<Spot[]>;
  myLogs(zone: 'passport' | 'home'): Promise<MyLog[]>;
  /** Opens the one-time first check-in right now. Only while firstCheckInDue; safe to repeat. */
  openFirstCheckIn(): Promise<{ opensAt: string; closesAt: string }>;
  /** Testers only: opens a ping that starts in `delaySeconds` (development builds). */
  openTestPing(delaySeconds: number): Promise<{ opensAt: string; closesAt: string }>;
  /** Testers only: clears onboarding and the home pin so the flow can run from the start. */
  devResetOnboarding(): Promise<void>;
  /** Testers only: adds one Extra Fries to your account. */
  devGrantExtraFries(): Promise<void>;
  /** Testers only: uploads a marked-up screenshot (JPEG, base64) and records the note. Returns the report id. */
  submitBugReport(r: { imageBase64: string; note: string; context: Record<string, unknown> }): Promise<number>;
}

/** Friendly words for an error code. */
export function errorText(e: unknown): string {
  const code = e instanceof ApiError ? e.code : 'unknown';
  switch (code) {
    case 'no_open_ping': return 'Check-in isn\'t open right now. The next one is at 1:20 PM.';
    case 'no_extra_fries': return "You don't have any Extra Fries to use.";
    case 'too_far': return `You need to be within 150 ft of the spot${e instanceof ApiError && e.detail ? ` (you're ${e.detail} away)` : ''}.`;
    case 'already_claimed': return "You've already claimed this one.";
    case 'home_locked': return 'Your home pin is locked until next season.';
    case 'username_taken': return 'That username is taken.';
    case 'bad_username': return 'Usernames are 3 to 20 letters, numbers or underscores.';
    case 'no_such_user': return 'No player has that username.';
    case 'cannot_friend_self': return "That's you!";
    case 'bad_invite': return "That invite link doesn't work.";
    case 'too_late': return 'That check-in is too old to upload.';
    case 'network': return "Couldn't reach the server. Check your connection and try again.";
    default: return e instanceof Error ? e.message : 'Something went wrong.';
  }
}
