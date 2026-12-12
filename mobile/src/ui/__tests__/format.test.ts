import { formatLatLon, ordinal } from '../format';

describe('formatLatLon', () => {
  it('writes GPS-style coordinates with hemispheres', () => {
    expect(formatLatLon({ lat: 43.58841, lon: -118.95123 })).toBe('43.5884° N, 118.9512° W');
    expect(formatLatLon({ lat: -33.8688, lon: 151.2093 })).toBe('33.8688° S, 151.2093° E');
  });
});

describe('ordinal', () => {
  it('handles the teens and the usual endings', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
  });
});
