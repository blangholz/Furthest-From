// The one-time "Congratulations" pop-up after a player's first check-in (the one Home opens
// right after onboarding, Decision #47): the points it earned (miles from the nearest
// McDonald's), where that puts them on the season board, how the streak turns into Extra
// Fries, and that from now on check-ins are only at 1:20 PM or with Extra Fries.
// Same InfoSheet look as "How scoring works". Home decides when (see maybeShowFirstCheckIn).
import { api, type LogResult } from '@/lib/api';
import { features } from '@/lib/config';
import { formatMiles } from '@/lib/geo';
import { RULES } from '@/lib/rules';
import { ordinal } from './format';
import { InfoSheet } from './InfoSheet';

export type FirstCheckIn = {
  result: LogResult;
  rank: number | null;
  credits: number;
  per: number;
};

/** After the first check-in (status said firstCheckInDue before it), returns the pop-up's data. */
export async function maybeShowFirstCheckIn(
  result: LogResult,
  streak: { credits: number; per: number } | null,
  wasFirst: boolean,
): Promise<FirstCheckIn | null> {
  if (!wasFirst || result.kind !== 'ping' || !streak) return null;
  let rank: number | null = null;
  if (result.zone === 'scoring') {
    try {
      const rows = await api.leaderboard(features.friends ? 'friends' : 'global', 'season');
      rank = rows.find((r) => r.isMe)?.rank ?? null;
    } catch {
      // No rank line if the board can't load.
    }
  }
  return { result, rank, credits: streak.credits, per: streak.per };
}

export function FirstCheckInSheet({ data, onClose }: { data: FirstCheckIn | null; onClose: () => void }) {
  return <InfoSheet visible={data != null} title="Congratulations!" items={data ? firstCheckInItems(data) : []} onClose={onClose} />;
}

const pingTime = () => {
  const { hour, minute } = RULES.pingLocalTime;
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
};

export function firstCheckInItems({ result, rank, credits, per }: FirstCheckIn): [string, string][] {
  const pts = formatMiles(result.points);
  const items: [string, string][] = [];
  if (result.zone === 'home') {
    items.push(['Points', `0. You're within ${RULES.homeRadiusMi} miles of your home pin, so this one scores zero. Check in away from home to score.`]);
  } else if (result.zone === 'passport') {
    items.push(['Points', `0. You're outside the lower 48, so this one scores no points, but it still counts for your streak.`]);
  } else {
    items.push(['Points', `+${pts}. You were ${formatMiles(result.distanceMi)} miles from the nearest McDonald's, so you earned ${pts} points.`]);
    if (rank) items.push(['Leaderboard', `That puts you ${ordinal(rank)} on the leaderboard this season.`]);
  }
  if (result.extraFriesEarned) {
    items.push(['Streak', `${credits} of ${per}. You also earned Extra Fries: a bonus check-in you can use any time.`]);
  } else if (result.zone === 'home') {
    items.push(['Streak', `${credits} of ${per}. Home check-ins keep your streak alive but don't add to it. Get to ${per} away from home and you earn Extra Fries: a bonus check-in you can use any time.`]);
  } else {
    items.push(['Streak', `${credits} of ${per}. Every check-in adds to your streak. Get to ${per} and you earn Extra Fries: a bonus check-in you can use any time.`]);
  }
  items.push(['From now on', `Check-ins open once a day at ${pingTime()}, for an hour. The only other way to check in is with Extra Fries.`]);
  return items;
}
