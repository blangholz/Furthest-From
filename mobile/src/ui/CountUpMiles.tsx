// Home's big miles number, counted up from 0 every time the app opens (bug report #57).
// The intro takes ~0.9s for a few miles up to ~1.5s for 150+, easing out so it slows into the
// real number (a little anticipation). It counts greyed out and fades to full ink over the last third of the count (#66):
// no scale or bounce (bug report #64). Later changes (live location) tween quickly with no grey. Reduce Motion: no animation.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, type TextStyle } from 'react-native';
import { formatMiles } from '@/lib/geo';

const DIM = 0.35;
const UPDATE_MS = 250;
const introMs = (mi: number) => Math.min(1500, Math.max(900, 700 + 300 * Math.log10(1 + mi)));
const easeOutQuart = (x: number) => 1 - (1 - x) ** 4;
const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;

/** `onLastQuarter`: fires when the count is 3/4 done (right away with no animation), so Home
 *  can bring the check-in card in as the number lands (bug report #79). */
export function CountUpMiles({ mi, style, onLastQuarter }: {
  mi: number | null | undefined; style: TextStyle | TextStyle[]; onLastQuarter?: () => void;
}) {
  const lastQuarter = useRef(onLastQuarter);
  lastQuarter.current = onLastQuarter;
  const [shown, setShown] = useState<number | null>(null);
  const target = useRef<number | null>(null);
  const shownRef = useRef<number | null>(null);
  const raf = useRef(0);
  const intro = useRef(false);
  const needIntro = useRef(true); // first value after mount or after coming back to the app
  const reduce = useRef(false);
  const opacity = useRef(new Animated.Value(1)).current;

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

  const land = () => { intro.current = false; };

  const startIntro = (to: number) => {
    needIntro.current = false;
    if (reduce.current) { show(to); lastQuarter.current?.(); return; }
    intro.current = true;
    opacity.setValue(DIM);
    show(0);
    const ms = introMs(to);
    tween(0, ms, easeOutQuart, land);
    setTimeout(() => lastQuarter.current?.(), ms * 0.75);
    // The fade to full ink runs during the last third of the count, so both finish together (bug report #66).
    Animated.timing(opacity, { toValue: 1, delay: (ms * 2) / 3, duration: ms / 3, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start();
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
    <Animated.Text style={[style, { opacity }]} adjustsFontSizeToFit numberOfLines={1}
      accessibilityLabel={mi != null && isFinite(mi) ? `${formatMiles(mi)} miles` : undefined}>
      {formatMiles(shown)}
    </Animated.Text>
  );
}
