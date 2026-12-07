import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { LatLon } from './geo';

// "While Using the App" only. No background location, ever.
// Nothing in here asks for permission. The iOS alert only ever comes from a button the
// player taps: "Share location" in onboarding or on the location gate.

/**
 * Where location stands for McFarthest:
 * - 'ask': not decided yet (or "Allow Once" ran out), so iOS can still show its alert.
 * - 'blocked': denied, and iOS won't ask again. Only Settings can fix it.
 * - 'services-off': Location Services is off for the whole phone.
 */
export type LocationAccess = 'checking' | 'ask' | 'blocked' | 'services-off' | 'granted';

export async function readLocationAccess(): Promise<Exclude<LocationAccess, 'checking'>> {
  const cur = await Location.getForegroundPermissionsAsync();
  if (cur.granted) {
    const on = await Location.hasServicesEnabledAsync().catch(() => true);
    return on ? 'granted' : 'services-off';
  }
  return cur.canAskAgain ? 'ask' : 'blocked';
}

/** Current location access, re-read every time the app comes back (from Settings, say). */
export function useLocationAccess(enabled = true) {
  const [access, setAccess] = useState<LocationAccess>('checking');
  const recheck = useCallback(async () => {
    const now = await readLocationAccess().catch(() => 'granted' as const); // never lock anyone out on an error
    setAccess(now);
    return now;
  }, []);
  useEffect(() => {
    if (!enabled) return;
    recheck();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') recheck(); });
    return () => sub.remove();
  }, [enabled, recheck]);
  return { access, recheck };
}

/** One accurate fix, for logging a ping, using Extra Fries or claiming a spot. */
export async function currentFix(): Promise<LatLon & { accuracyM: number | null }> {
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation });
  return { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracyM: pos.coords.accuracy ?? null };
}

/** Live position while the app is open and in the foreground (for the big distance number). */
export function useLiveLocation(enabled: boolean) {
  const [pos, setPos] = useState<(LatLon & { accuracyM: number | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!enabled || !active) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      // Never ask from here: the alert would pop over the location gate before the player
      // has read it. The gate asks on its button; coming back from the alert re-runs this.
      if (!(await Location.getForegroundPermissionsAsync()).granted) {
        setError('Location is off for McFarthest. Turn it on in Settings to see your distance.');
        return;
      }
      setError(null);
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 25, timeInterval: 5000 },
        (p) => setPos({ lat: p.coords.latitude, lon: p.coords.longitude, accuracyM: p.coords.accuracy ?? null }),
      );
      if (cancelled) sub.remove();
    })().catch((e) => setError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [enabled, active]);

  return { pos, error };
}

/**
 * Compass heading (degrees clockwise from true north, magnetic if true is unavailable)
 * while the app is in the foreground. Only starts once location is already granted
 * (pass enabled once a position has arrived), so it never triggers its own prompt.
 * Updates under 2 degrees are dropped to keep re-renders down.
 */
// The compass reading wobbles a few degrees as the phone tilts (iOS tilt-compensates with the
// accelerometer). Low-pass it over time so the map turns steadily instead of twitching.
const HEADING_TAU_MS = 300; // time constant of the filter
const HEADING_STEP = 1.5; // degrees; smaller moves don't re-render

/** Shortest distance between two compass angles, 0..180. */
export function angleGap(a: number, b: number) {
  return Math.abs(((b - a + 540) % 360) - 180);
}

/** One step of a time-based low-pass on a compass angle, going the short way round 0/360. */
export function smoothHeading(prev: number | null, deg: number, dtMs: number) {
  if (prev == null || dtMs > 2000) return deg; // first reading, or back after a pause
  const k = 1 - Math.exp(-Math.max(0, dtMs) / HEADING_TAU_MS);
  const d = ((deg - prev + 540) % 360) - 180;
  return (prev + k * d + 360) % 360;
}

export function useHeading(enabled: boolean) {
  const [heading, setHeading] = useState<number | null>(null);
  const [active, setActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!enabled || !active) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    let smooth: number | null = null;
    let lastAt = 0;
    (async () => {
      if (!(await Location.getForegroundPermissionsAsync()).granted) return;
      sub = await Location.watchHeadingAsync((h) => {
        const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
        if (deg == null || deg < 0) return;
        const now = Date.now();
        smooth = smoothHeading(smooth, deg, now - lastAt);
        lastAt = now;
        const next = smooth;
        setHeading((prev) => (prev != null && angleGap(prev, next) < HEADING_STEP ? prev : next));
      });
      if (cancelled) sub.remove();
    })().catch(() => {}); // no compass (simulator, web): the radar just stays north-up
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [enabled, active]);

  return heading;
}
