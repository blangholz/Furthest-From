jest.mock('expo-location', () => ({}));
jest.mock('expo-sensors', () => ({ DeviceMotion: {} }));
import { angleGap, headingRate, pullToCompass, turnTo } from '../location';

describe('pullToCompass', () => {
  it('takes the first reading as is', () => {
    expect(pullToCompass(null, 42, 50, 1000)).toBe(42);
  });
  it('moves only a little toward a nearby reading', () => {
    const h = pullToCompass(0, 10, 50, 1000);
    expect(h).toBeGreaterThan(0);
    expect(h).toBeLessThan(1);
  });
  it('goes the short way across north and stays unwrapped', () => {
    expect(pullToCompass(359, 1, 1000, 1000)).toBeGreaterThan(359);
    expect(pullToCompass(720, 350, 1000, 1000)).toBeLessThan(720);
  });
  it('catches up faster when far off', () => {
    const near = pullToCompass(0, 20, 100, 1000) / 20;
    const far = pullToCompass(0, 90, 100, 1000) / 90;
    expect(far).toBeGreaterThan(near * 3);
  });
  it('snaps after a long gap', () => {
    expect(pullToCompass(0, 180, 5000, 1000)).toBe(180);
  });
});

describe('headingRate', () => {
  const rate = (alpha: number, beta: number, gamma: number) => ({ alpha, beta, gamma });
  it('flat face up: turning left (positive z) lowers the heading', () => {
    expect(headingRate(rate(30, 0, 0), { x: 0, y: 0, z: -9.8 })).toBeCloseTo(-30);
  });
  it('upright portrait: turning about the long axis counts', () => {
    expect(headingRate(rate(0, 30, 0), { x: 0, y: -9.8, z: 0 })).toBeCloseTo(-30);
    expect(headingRate(rate(30, 0, 0), { x: 0, y: -9.8, z: 0 })).toBeCloseTo(0);
  });
  it('tilted 45: blends both axes', () => {
    const g = { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 };
    expect(headingRate(rate(10, 10, 0), g)).toBeCloseTo(-10 * Math.SQRT2);
  });
  it('null without gravity', () => {
    expect(headingRate(rate(10, 0, 0), { x: 0, y: 0, z: 0 })).toBeNull();
  });
});

describe('angles', () => {
  it('turnTo is signed and short', () => {
    expect(turnTo(350, 10)).toBe(20);
    expect(turnTo(10, 350)).toBe(-20);
    expect(angleGap(350, 10)).toBe(20);
  });
});
