// Tick spot nudges (Benjamin, Dec 4), shown as notifications on this phone:
// - Travel: open the app in a new area (100+ mi from the last one) with an unticked Top 100
//   spot within 100 mi.
// - Nearby: check in within 75 mi of any unticked spot (Top 100 or state), traveling or not.
// Either way the same spot isn't suggested again for 30 days.
//
// Worked out entirely on the phone. The server never learns where you are, and there's no
// background location, so "landing in a new area" means opening the app there (the daily
// 1:20 ping is the usual moment).
import { haversineMi, type LatLon } from './geo';
import type { Spot } from './api/types';

/** Further than this from the last area you were in counts as a new area. */
export const NEW_AREA_MI = 100;
/** In a new area, unticked Top 100 spots this close (straight line) are worth a nudge. */
export const TRAVEL_MI = 100;
/** After any check-in, unticked spots of either kind this close are worth a nudge. */
export const CHECK_IN_MI = 75;
/** The same spot is not suggested again for this long. */
export const SPOT_QUIET_DAYS = 30;

export type TravelMemory = {
  /** The area you were last in: moves only when you've gone NEW_AREA_MI or more. */
  area: LatLon | null;
  /** Spot id -> when it was last suggested (ISO). */
  suggested: Record<string, string>;
};

export type TravelResult = {
  memory: TravelMemory;
  nudge: { spot: Spot; mi: number } | null;
};

export function pickTravelNudge(here: LatLon, memory: TravelMemory, spots: Spot[], now: Date): TravelResult {
  // First time: remember where you are, say nothing.
  if (!memory.area) return { memory: { ...memory, area: here }, nudge: null };
  if (haversineMi(memory.area, here) < NEW_AREA_MI) return { memory, nudge: null };
  const next: TravelMemory = { area: here, suggested: { ...memory.suggested } };
  return pickSpot(here, next, spots, now, TRAVEL_MI, ['top100']);
}

/** After a check-in: the nearest unticked spot within CHECK_IN_MI, new area or not. */
export function pickCheckInNudge(here: LatLon, memory: TravelMemory, spots: Spot[], now: Date): TravelResult {
  return pickSpot(here, memory, spots, now, CHECK_IN_MI, ['top100', 'state']);
}

function pickSpot(here: LatLon, memory: TravelMemory, spots: Spot[], now: Date, maxMi: number,
                  kinds: Spot['kind'][]): TravelResult {
  const next: TravelMemory = { ...memory, suggested: { ...memory.suggested } };
  const quietSince = now.getTime() - SPOT_QUIET_DAYS * 86_400_000;
  const best = spots
    .filter((s) => kinds.includes(s.kind) && !s.claimed)
    .filter((s) => !next.suggested[s.id] || Date.parse(next.suggested[s.id]) < quietSince)
    .map((s) => ({ spot: s, mi: haversineMi(here, s) }))
    .filter((c) => c.mi <= maxMi)
    .sort((a, b) => a.mi - b.mi)[0];
  if (!best) return { memory: next, nudge: null };
  next.suggested[best.spot.id] = now.toISOString();
  return { memory: next, nudge: best };
}

export function travelMessage(n: { spot: Spot; mi: number }): { title: string; body: string } {
  const mi = Math.max(1, Math.round(n.mi));
  const what = n.spot.kind === 'top100' ? `Top 100 #${n.spot.rank} in ${n.spot.stateName}` : `${n.spot.stateName}'s furthest spot`;
  return {
    title: n.spot.kind === 'top100' ? '🍟 Top 100 spot nearby' : '🍟 Tick spot nearby',
    body: `You're about ${mi} mi from ${what}. Tick it while you're here.`,
  };
}
