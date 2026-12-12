import { addCredits, averageMiles, classify, creditsFor, nextCheckInOpensAt, roughlyLower48, seasonName, streakFrom, todaysPingWindow, pointsFor } from '../rules';
import { countdown } from '../../ui/format';

const RENO = { lat: 39.5296, lon: -119.8138 };

describe('classify', () => {
  it('home zone is 2 miles', () => {
    expect(classify({ lat: 39.55, lon: -119.8 }, RENO, true)).toBe('home'); // ~1.5 mi
    expect(classify({ lat: 39.58, lon: -119.8 }, RENO, true)).toBe('scoring'); // ~3.6 mi
  });
  it('outside the lower 48 is a Passport stamp', () => expect(classify({ lat: 64.1, lon: -21.9 }, RENO, false)).toBe('passport'));
  it('only scoring logs earn points', () => {
    expect(pointsFor('scoring', 63.24)).toBe(63.24);
    expect(pointsFor('passport', 512)).toBe(0);
  });
});

describe('roughlyLower48', () => {
  it.each([
    ['Austin NV', 39.49, -117.07, true],
    ['Key West', 24.56, -81.78, true],
    ['Toronto', 43.65, -79.38, false],
    ['Anchorage', 61.2, -149.9, false],
    ['Detroit', 42.33, -83.05, true],
  ])('%s', (_n, lat, lon, want) => expect(roughlyLower48({ lat, lon })).toBe(want));
});

describe('Extra Fries', () => {
  it('5 credits make one', () => expect(addCredits(4, 1)).toEqual({ earned: 1, remaining: 0 }));
  it('double credit from a 12 streak', () => {
    expect(creditsFor(11)).toBe(1);
    expect(creditsFor(12)).toBe(2);
    expect(addCredits(4, 2)).toEqual({ earned: 1, remaining: 1 });
  });
});

describe('streakFrom', () => {
  it('counts qualifying pings, pauses on home, stops at a miss', () => {
    expect(
      streakFrom([
        { status: 'logged', zone: 'scoring' },
        { status: 'logged', zone: 'home' },
        { status: 'logged', zone: 'passport' },
        { status: 'missed' },
        { status: 'logged', zone: 'scoring' },
      ]),
    ).toBe(2);
  });
});

describe('seasonName', () => {
  it('names seasons like the server', () => {
    expect(seasonName(new Date('2026-11-12T20:00:00Z'))).toBe('Fall 2026');
    expect(seasonName(new Date('2027-01-05T20:00:00Z'))).toBe('Winter 2026-27');
    expect(seasonName(new Date('2026-12-01T09:00:00Z'))).toBe('Winter 2026-27');
  });
});

it('ping window is 1:20 to 2:20 PM local', () => {
  const w = todaysPingWindow(new Date(2026, 10, 12, 9, 0));
  expect(w.opensAt.getHours()).toBe(13);
  expect(w.opensAt.getMinutes()).toBe(20);
  expect(w.closesAt.getTime() - w.opensAt.getTime()).toBe(3600_000);
});

describe('next check-in', () => {
  const at = (h: number, m: number) => new Date(2026, 10, 12, h, m);
  it('is today at 1:20 before the window', () => {
    expect(nextCheckInOpensAt(at(9, 0))?.getTime()).toBe(at(13, 20).getTime());
  });
  it('is null while the window is open and not checked in', () => {
    expect(nextCheckInOpensAt(at(13, 30), false)).toBeNull();
  });
  it('is tomorrow once checked in or after the window', () => {
    const tomorrow = new Date(2026, 10, 13, 13, 20).getTime();
    expect(nextCheckInOpensAt(at(13, 30), true)?.getTime()).toBe(tomorrow);
    expect(nextCheckInOpensAt(at(15, 0))?.getTime()).toBe(tomorrow);
  });
});

it('countdown reads like a clock', () => {
  const now = 1_000_000_000_000;
  expect(countdown(new Date(now + (48 * 60 + 36) * 1000), now)).toBe('48:36');
  expect(countdown(new Date(now + (3 * 3600 + 42 * 60 + 10) * 1000), now)).toBe('03:42:10');
  expect(countdown(new Date(now - 5000), now)).toBe('00:00');
});

test('averageMiles: points over scoring check-ins', () => {
  expect(averageMiles(189.6, 3)).toBeCloseTo(63.2);
  expect(averageMiles(0, 0)).toBeNull();
});
