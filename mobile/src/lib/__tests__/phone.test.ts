import { formatPhone, toE164, versionAtLeast } from '../phone';

describe('toE164', () => {
  it('reads US numbers typed without a country code', () => {
    expect(toE164('(775) 555-0123')).toBe('+17755550123');
    expect(toE164('775.555.0123')).toBe('+17755550123');
    expect(toE164('1 775 555 0123')).toBe('+17755550123');
  });
  it('keeps numbers that already have a +', () => {
    expect(toE164('+44 20 7946 0958')).toBe('+442079460958');
    expect(toE164(' +1 775 555 0123 ')).toBe('+17755550123');
  });
  it('rejects things that cannot be a number', () => {
    expect(toE164('')).toBeNull();
    expect(toE164('555-0123')).toBeNull();
    expect(toE164('075 555 0123')).toBeNull();
    expect(toE164('+0123456789')).toBeNull();
    expect(toE164('+1234')).toBeNull();
  });
});

describe('formatPhone', () => {
  it('formats US numbers and leaves others alone', () => {
    expect(formatPhone('+17755550123')).toBe('+1 (775) 555-0123');
    expect(formatPhone('+442079460958')).toBe('+442079460958');
  });
});

describe('versionAtLeast', () => {
  it('compares app versions part by part', () => {
    expect(versionAtLeast('0.1.0', '0.2.0')).toBe(false);
    expect(versionAtLeast('0.2.0', '0.2.0')).toBe(true);
    expect(versionAtLeast('0.10.0', '0.2.0')).toBe(true);
    expect(versionAtLeast('1.0', '0.2.0')).toBe(true);
    expect(versionAtLeast('0.0.0', '0.2.0')).toBe(false);
  });
});
