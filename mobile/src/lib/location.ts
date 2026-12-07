import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { DeviceMotion } from 'expo-sensors';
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

// Fused heading. The compass alone wobbles a few degrees as the phone tilts, and filtering it
// smooth makes it lag. So the gyroscope drives the turn frame by frame (smooth and instant) and
// the compass only pulls it slowly back to true north, which cancels the gyro's drift.
// Without a gyro sample lately (no DeviceMotion), the compass is low-passed on its own instead.
const PULL_TAU_MS = 1000; // compass correction with the gyro running
const SOLO_TAU_MS = 250; // compass-only smoothing
const FAR_DEG = 30; // further off than this (just started, interference passed): catch up 4x faster
const STATE_STEP = 2; // degrees; the React state only follows coarse moves

/** Shortest distance between two compass angles, 0..180. */
export function angleGap(a: number, b: number) {
  return Math.abs(((b - a + 540) % 360) - 180);
}

/** Signed shortest turn from a to b, -180..180. */
export const turnTo = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

/** One compass reading's pull on the estimate (degrees, unwrapped). */
export function pullToCompass(est: number | null, compass: number, dtMs: number, tauMs: number) {
  if (est == null || dtMs > 2000) return compass; // first reading, or back after a pause
  const err = turnTo(est, compass);
  const tau = Math.abs(err) > FAR_DEG ? tauMs / 4 : tauMs;
  return est + (1 - Math.exp(-Math.max(0, dtMs) / tau)) * err;
}

/**
 * Clockwise turn rate about the vertical in deg/s, from DeviceMotion's rotationRate (deg/s;
 * alpha=z, beta=y, gamma=x) and gravity (any units, device frame, pointing at the ground).
 * Works however the phone is tilted. Null when gravity isn't known.
 */
export function headingRate(rate: { alpha: number; beta: number; gamma: number }, g: { x: number; y: number; z: number }) {
  const n = Math.hypot(g.x, g.y, g.z);
  if (!(n > 0.5)) return null;
  return (rate.gamma * g.x + rate.beta * g.y + rate.alpha * g.z) / n;
}

// One shared estimate, unwrapped (it can run past 360). Listeners get every update and move
// Animated values directly, so the 60 Hz turn never re-renders React.
let fused: number | null = null;
const listeners = new Set<(deg: number) => void>();
const emit = () => {
  const deg = fused;
  if (deg != null) listeners.forEach((cb) => cb(deg));
};

/** Follow the fused heading (unwrapped degrees). Returns the unsubscribe. */
export function onHeading(cb: (deg: number) => void) {
  listeners.add(cb);
  if (fused != null) cb(fused);
  return () => void listeners.delete(cb);
}

/**
 * Compass heading (0-360, clockwise from true north) for heading-up drawing, null without a
 * compass. Runs the sensors while the app is in the foreground. Only starts once location is
 * already granted (pass enabled once a position has arrived), so it never triggers its own
 * prompt. The returned number only moves in STATE_STEP steps: animate from onHeading instead.
 */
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
    let motion: { remove: () => void } | null = null;
    let cancelled = false;
    let compassAt = 0;
    let gyroAt = 0;
    let lastTs: number | null = null;
    const off = onHeading((deg) => {
      const next = ((deg % 360) + 360) % 360;
      setHeading((prev) => (prev != null && angleGap(prev, next) < STATE_STEP ? prev : next));
    });
    (async () => {
      if (!(await Location.getForegroundPermissionsAsync()).granted) return;
      try {
        DeviceMotion.setUpdateInterval(16);
        motion = DeviceMotion.addListener((m) => {
          const r = m.rotationRate;
          if (!r || !m.acceleration || !m.accelerationIncludingGravity) return;
          const ts = r.timestamp;
          const dt = lastTs == null ? 0 : ts - lastTs;
          lastTs = ts;
          if (fused == null || !(dt > 0 && dt < 0.2)) return;
          const g = m.accelerationIncludingGravity;
          const a = m.acceleration;
          const w = headingRate(r, { x: g.x - a.x, y: g.y - a.y, z: g.z - a.z });
          if (w == null) return;
          gyroAt = Date.now();
          fused += w * dt;
          emit();
        });
      } catch {
        // no motion sensors: compass only
      }
      if (cancelled) return motion?.remove();
      sub = await Location.watchHeadingAsync((h) => {
        const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
        if (deg == null || deg < 0) return;
        const now = Date.now();
        fused = pullToCompass(fused, deg, now - compassAt, now - gyroAt < 500 ? PULL_TAU_MS : SOLO_TAU_MS);
        compassAt = now;
        emit();
      });
      if (cancelled) sub.remove();
    })().catch(() => {}); // no compass (simulator, web): the map just stays north-up
    return () => {
      cancelled = true;
      off();
      sub?.remove();
      motion?.remove();
    };
  }, [enabled, active]);

  return heading;
}
