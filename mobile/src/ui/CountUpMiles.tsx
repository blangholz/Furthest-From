// Home's big miles number, counted up from 0 every time the app opens (bug report #57).
// The intro takes ~0.9s for a few miles up to ~1.5s for 150+, easing out so it slows into the
// real number (a little anticipation). It counts greyed out, then lands: full ink plus a small
// bump. Later changes (live location) tween quickly with no grey. Reduce Motion: no animation.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, type TextStyle } from 'react-native';
import { formatMiles } from '@/lib/geo';

const DIM = 0.35;
const UPDATE_MS = 250;
const introMs = (mi: number) => Math.min(1500, Math.max(900, 700 + 300 * Math.log10(1 + mi)));
const easeOutQuart = (x: number) => 1 - (1 - x) ** 4;
const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;

export function CountUpMiles({ mi, style }: { mi: number | null | undefined; style: TextStyle | TextStyle[] }) {
  const [shown, setShown] = useState<number | null>(null);
  const target = useRef<number | null>(null);
  const shownRef = useRef<number | null>(null);
  const raf = useRef(0);
  const intro = useRef(false);
  const needIntro = useRef(true); // first value after mount or after coming back to the app
  const reduce = useRef(false);
  const opacity = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(1)).current;

  const show = (v: number) => { shownRef.current = v; setShown(v); };

  const tween = (from: number, ms: number, ease: (x: number) => number, done?: () => void) => {
    cancelAnimationFrame(raf.current);
    let start = 0;
    const frame = (now: number) => {
      if (!start) start = now;
      const to = target.current ?? from; // follows a target that moves mid-animation
      const x = Math.min(1, (now - start) / ms);
      show(from + (to - from) * ease(x));
      if (x < 1) raf.current = requestAnimationFrame(frame);
      else done?.();
    };
    raf.current = requestAnimationFrame(frame);
  };

  const land = () => {
    intro.current = false;
    scale.setValue(1.06);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
    ]).start();
  };

  const startIntro = (to: number) => {
    needIntro.current = false;
    if (reduce.current) { show(to); return; }
    intro.current = true;
    opacity.setValue(DIM);
    show(0);
    tween(0, introMs(to), easeOutQuart, land);
  };

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((r) => { reduce.current = r; }).catch(() => {});
    // Coming back to the app counts up again.
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') needIntro.current = true;
      if (st === 'active' && needIntro.current && target.current != null) startIntro(target.current);
    });
    return () => { sub.remove(); cancelAnimationFrame(raf.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = mi != null && isFinite(mi) ? mi : null;
    target.current = v;
    if (v == null) { cancelAnimationFrame(raf.current); intro.current = false; opacity.setValue(1); show(NaN); return; }
    if (needIntro.current) startIntro(v);
    else if (!intro.current && shownRef.current != null && isFinite(shownRef.current) && !reduce.current) {
      tween(shownRef.current, UPDATE_MS, easeOutCubic);
    } else if (!intro.current) show(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mi]);

  return (
    <Animated.Text style={[style, { opacity, transform: [{ scale }] }]} adjustsFontSizeToFit numberOfLines={1}
      accessibilityLabel={mi != null && isFinite(mi) ? `${formatMiles(mi)} miles` : undefined}>
      {formatMiles(shown)}
    </Animated.Text>
  );
}
