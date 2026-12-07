jest.mock('expo-location', () => ({}));
import { angleGap, smoothHeading } from '../location';

describe('smoothHeading', () => {
  it('takes the first reading as is', () => {
    expect(smoothHeading(null, 42, 50)).toBe(42);
  });
  it('moves only part way toward a new reading', () => {
    const h = smoothHeading(0, 10, 50);
    expect(h).toBeGreaterThan(0);
    expect(h).toBeLessThan(5);
  });
  it('goes the short way across north', () => {
    const h = smoothHeading(355, 5, 50);
    expect(angleGap(h, 0)).toBeLessThan(5);
    expect(h > 350 || h < 5).toBe(true);
  });
  it('settles on a steady reading', () => {
    let h: number | null = 0;
    for (let i = 0; i < 60; i++) h = smoothHeading(h, 90, 50);
    expect(angleGap(h!, 90)).toBeLessThan(0.1);
  });
  it('averages out wobble', () => {
    let h: number | null = 100;
    for (let i = 0; i < 40; i++) h = smoothHeading(h, i % 2 ? 106 : 94, 50);
    expect(angleGap(h!, 100)).toBeLessThan(2);
  });
  it('snaps after a long gap', () => {
    expect(smoothHeading(0, 180, 5000)).toBe(180);
  });
});
