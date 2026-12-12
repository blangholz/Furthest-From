import { pickCheckInNudge, pickTravelNudge, travelMessage, type TravelMemory } from '../travel';
import type { Spot } from '../api/types';

const RENO = { lat: 39.5296, lon: -119.8138 };
const TONOPAH = { lat: 38.0672, lon: -117.2301 };
const spot = (id: number, lat: number, lon: number, extra: Partial<Spot> = {}): Spot => ({
  id, kind: 'top100', state: 'NV', stateName: 'Nevada', rank: id, lat, lon, distanceMi: 110,
  land: 'BLM', claimed: false, claimedAt: null, ...extra,
});
// About 35 mi from Tonopah, about 190 mi from Reno.
const NEAR = spot(1, 37.93, -116.6);
const FAR = spot(2, 41.9, -114.2);
// About 81 mi east of Tonopah.
const EAST = spot(3, 38.0672, -115.75);
const now = new Date('2026-12-06T21:30:00Z');
const fresh: TravelMemory = { area: null, suggested: {} };

describe('pickTravelNudge', () => {
  it('first open just remembers where you are', () => {
    const r = pickTravelNudge(RENO, fresh, [NEAR], now);
    expect(r.nudge).toBeNull();
    expect(r.memory.area).toEqual(RENO);
  });

  it('nudges in a new area with an unticked Top 100 spot close by', () => {
    const r = pickTravelNudge(TONOPAH, { area: RENO, suggested: {} }, [FAR, NEAR], now);
    expect(r.nudge?.spot.id).toBe(1);
    expect(r.nudge!.mi).toBeLessThan(60);
    expect(r.memory.area).toEqual(TONOPAH);
    expect(r.memory.suggested['1']).toBe(now.toISOString());
    expect(travelMessage(r.nudge!).body).toMatch(/^You're about \d+ mi from Top 100 #1 in Nevada\. Tick it while you're here\.$/);
  });

  it('stays quiet in the same area', () => {
    const near = { lat: RENO.lat + 0.5, lon: RENO.lon };
    expect(pickTravelNudge(near, { area: RENO, suggested: {} }, [NEAR], now).nudge).toBeNull();
  });

  it('skips ticked spots, state spots and ones suggested in the last 30 days', () => {
    const area = { area: RENO, suggested: {} };
    expect(pickTravelNudge(TONOPAH, area, [{ ...NEAR, claimed: true }], now).nudge).toBeNull();
    expect(pickTravelNudge(TONOPAH, area, [{ ...NEAR, kind: 'state' }], now).nudge).toBeNull();
    expect(pickTravelNudge(TONOPAH, { area: RENO, suggested: { 1: '2026-11-20T00:00:00Z' } }, [NEAR], now).nudge).toBeNull();
    expect(pickTravelNudge(TONOPAH, { area: RENO, suggested: { 1: '2026-10-01T00:00:00Z' } }, [NEAR], now).nudge?.spot.id).toBe(1);
  });
});

describe('travel radius', () => {
  it('a Top 100 spot about 81 mi away counts in a new area', () => {
    const r = pickTravelNudge(TONOPAH, { area: RENO, suggested: {} }, [EAST], now);
    expect(r.nudge?.spot.id).toBe(3);
  });
});

describe('pickCheckInNudge', () => {
  const home: TravelMemory = { area: TONOPAH, suggested: {} };
  it('nudges after a check-in near an unticked spot, even at home', () => {
    const state = { ...NEAR, kind: 'state' as const, rank: null };
    const r = pickCheckInNudge(TONOPAH, home, [state], now);
    expect(r.nudge?.spot.id).toBe(1);
    expect(r.memory.area).toEqual(TONOPAH);
    expect(travelMessage(r.nudge!)).toEqual({
      title: '🍟 Tick spot nearby',
      body: `You're about ${Math.round(r.nudge!.mi)} mi from Nevada's furthest spot. Tick it while you're here.`,
    });
  });
  it('75 mi is the limit', () => {
    expect(pickCheckInNudge(TONOPAH, home, [EAST], now).nudge).toBeNull();
  });
  it('once per spot per 30 days', () => {
    const first = pickCheckInNudge(TONOPAH, home, [NEAR], now);
    const next = pickCheckInNudge(TONOPAH, first.memory, [NEAR], new Date(now.getTime() + 86_400_000));
    expect(next.nudge).toBeNull();
  });
});
