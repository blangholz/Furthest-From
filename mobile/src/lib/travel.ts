// Top 100 travel nudge (Benjamin, Dec 4): when you open the app in a new area and an
// unticked Top 100 spot is close, a notification on this phone says so.
//
// Worked out entirely on the phone. The server never learns where you are, and there's no
// background location, so "landing in a new area" means opening the app there (the daily
// 1:20 ping is the usual moment).
import { haversineMi, type LatLon } from './geo';
import type { Spot } from './api/types';

/** Further than this from the last area you were in counts as a new area. */
export const NEW_AREA_MI = 100;
/** Unticked Top 100 spots this close (straight line) are worth a nudge. */
export const NEARBY_MI = 60;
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
  const quietSince = now.getTime() - SPOT_QUIET_DAYS * 86_400_000;
  const best = spots
    .filter((s) => s.kind === 'top100' && !s.claimed)
    .filter((s) => !next.suggested[s.id] || Date.parse(next.suggested[s.id]) < quietSince)
    .map((s) => ({ spot: s, mi: haversineMi(here, s) }))
    .filter((c) => c.mi <= NEARBY_MI)
    .sort((a, b) => a.mi - b.mi)[0];
  if (!best) return { memory: next, nudge: null };
  next.suggested[best.spot.id] = now.toISOString();
  return { memory: next, nudge: best };
}

export function travelMessage(n: { spot: Spot; mi: number }): { title: string; body: string } {
  const mi = Math.max(1, Math.round(n.mi));
  return {
    title: '🍟 Top 100 spot nearby',
    body: `You're about ${mi} mi from Top 100 #${n.spot.rank} in ${n.spot.stateName}. Tick it while you're here.`,
  };
}
