jest.mock('@/lib/api', () => ({ api: {} }));
jest.mock('@/lib/config', () => ({ features: { friends: false } }));
jest.mock('../InfoSheet', () => ({ InfoSheet: () => null }));

import { firstCheckInItems } from '../FirstCheckInSheet';

const result = (zone: 'scoring' | 'home' | 'passport', extraFriesEarned = 0) => ({
  logId: 1, kind: 'ping' as const, zone, distanceMi: 12.3, points: zone === 'scoring' ? 12.3 : 0,
  regionName: 'Oregon', season: 'Fall 2026', streak: 1, extraFriesEarned,
});

describe('firstCheckInItems', () => {
  it('always ends with the 1:20 PM / Extra Fries schedule', () => {
    for (const zone of ['scoring', 'home', 'passport'] as const) {
      const items = firstCheckInItems({ result: result(zone), rank: 4, credits: 1, per: 5 });
      expect(items[items.length - 1][0]).toBe('From now on');
      expect(items[items.length - 1][1]).toMatch(/1:20 PM.*Extra Fries/);
    }
  });
  it('scores and ranks a scoring check-in', () => {
    const items = firstCheckInItems({ result: result('scoring'), rank: 4, credits: 1, per: 5 });
    expect(items.map((i) => i[0])).toEqual(['Points', 'Leaderboard', 'Streak', 'From now on']);
  });
  it('explains a zero-point home check-in without a rank', () => {
    const items = firstCheckInItems({ result: result('home'), rank: null, credits: 0, per: 5 });
    expect(items[0][1]).toMatch(/^0\. .*home pin/);
    expect(items.map((i) => i[0])).not.toContain('Leaderboard');
  });
});
