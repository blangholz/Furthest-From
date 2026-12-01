// Phone numbers for SMS sign-in codes (Twilio Verify through Supabase phone auth).
// Supabase wants E.164 (+15551234567). People type numbers every which way, so accept
// US/Canada numbers without a country code and anything that already starts with +.

/** E.164 for a typed number, or null if it can't be one. Bare 10-digit numbers are +1. */
export function toE164(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) {
    // Country code plus subscriber number: 8 to 15 digits, never starting with 0.
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  }
  if (digits.length === 10 && /^[2-9]/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1') && /^[2-9]/.test(digits.slice(1))) return `+${digits}`;
  return null;
}

/** What the phone field keeps from typed or autofilled text (bug report #84): US/Canada
 *  numbers as up to ten bare digits for the digit boxes (a leading 1 or +1 dropped), and
 *  anything else starting with + kept as typed, for the free-text field. */
export function phoneEntry(text: string): string {
  const digits = text.replace(/\D/g, '');
  if (text.includes('+')) {
    if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
    return `+${text.replace(/[^\d\s()-]/g, '').trimStart()}`;
  }
  return (digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits).slice(0, 10);
}

/** A friendly way to show an E.164 number back: +1 (775) 555-0123 for US/Canada. */
export function formatPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `+1 (${m[1]}) ${m[2]}-${m[3]}` : e164;
}

/** True when version a (like "0.2.0") is at least version b. Missing parts count as 0. */
export function versionAtLeast(a: string, b: string): boolean {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return true;
}
