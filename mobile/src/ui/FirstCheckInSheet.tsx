// The one-time "Congratulations" pop-up after a player's first scoring check-in: the points
// it earned (miles from the nearest McDonald's), where that puts them on the season board,
// and how the streak strip turns into Extra Fries. Same InfoSheet look as "How scoring works".
// Shown once per install; Home decides when (see maybeShowFirstCheckIn).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, type LogResult } from '@/lib/api';
import { features } from '@/lib/config';
import { formatMiles } from '@/lib/geo';
import { ordinal } from './format';
import { InfoSheet } from './InfoSheet';

const SEEN_KEY = 'fff.firstCheckInSeen';

export type FirstCheckIn = {
  result: LogResult;
  rank: number | null;
  credits: number;
  per: number;
};

/** For a normal check-in that scored, returns the pop-up's data the first time only. */
export async function maybeShowFirstCheckIn(
  result: LogResult,
  streak: { credits: number; per: number } | null,
): Promise<FirstCheckIn | null> {
  if (result.kind !== 'ping' || result.zone !== 'scoring' || !streak) return null;
  try {
    if (await AsyncStorage.getItem(SEEN_KEY)) return null;
    await AsyncStorage.setItem(SEEN_KEY, '1');
  } catch {
    return null;
  }
  let rank: number | null = null;
  try {
    const rows = await api.leaderboard(features.friends ? 'friends' : 'global', 'season');
    rank = rows.find((r) => r.isMe)?.rank ?? null;
  } catch {
    // No rank line if the board can't load.
  }
  return { result, rank, credits: streak.credits, per: streak.per };
}

/** DEV: let the pop-up show again on the next scoring check-in. */
export const resetFirstCheckIn = () => AsyncStorage.removeItem(SEEN_KEY);

export function FirstCheckInSheet({ data, onClose }: { data: FirstCheckIn | null; onClose: () => void }) {
  return <InfoSheet visible={data != null} title="Congratulations!" items={data ? firstCheckInItems(data) : []} onClose={onClose} />;
}

export function firstCheckInItems({ result, rank, credits, per }: FirstCheckIn): [string, string][] {
  const pts = formatMiles(result.points);
  return [
    ['Points', `+${pts}. You were ${formatMiles(result.distanceMi)} miles from the nearest McDonald's, so you earned ${pts} points.`],
    ...(rank ? [['Leaderboard', `That puts you ${ordinal(rank)} on the leaderboard this season.`] as [string, string]] : []),
    result.extraFriesEarned
      ? ['Streak', `${credits} of ${per}. You also earned Extra Fries: a bonus check-in you can use any time.`]
      : ['Streak', `${credits} of ${per}. Every check-in adds to your streak. Get to ${per} and you earn Extra Fries: a bonus check-in you can use any time.`],
  ];
}
