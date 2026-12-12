// Edge compass: dots and a tiny N that ride the screen's margin, in the gutter around the
// cards. Each dot is a McDonald's within RADIUS_MI (plus the nearest, however far), placed
// where a line from the middle of the screen toward it would cross the margin; farther
// ones fade out. The N does the same for true north, and a
// small arrow on the margin points the way to walk to get farther from McDonald's. Turn the
// phone and everything slides round the edge.
// Hidden without a compass heading (simulator, web): a north-up guess would just be wrong.
// The track follows the display's rounded corners (radius estimated, see lib/edge.ts) and
// runs up beside the status bar. Positions are precomputed as interpolate tables so all movement runs on the native driver,
// fed every frame by the fused gyro + compass heading (lib/location onHeading).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { displayCornerRadius, edgeTables } from '@/lib/edge';
import { onHeading, turnTo } from '@/lib/location';
import { colors, space, stroke } from './theme';

export const RADIUS_MI = 5;
const DOT = 8;
const N_BOX = 14;
const ARROW_W = 10;
const ARROW_H = 10;
const INSET = space.lg / 2; // middle of the screen gutter
const SPAN = 720; // table covers -SPAN..SPAN so unwrapped angles never fall off the end

/**
 * Screen angle (degrees, clockwise from screen-up) of a bearing on the map, given the way you
 * face: offset - heading. Follows the fused heading every frame straight into the Animated
 * value, with no React render and no tweening (the gyro already makes it smooth). 0 when off.
 */
export function useHeadingAngle(offset: number, on: boolean) {
  const v = useRef(new Animated.Value(0)).current;
  const at = useRef(offset);
  at.current = offset;
  useEffect(() => {
    // A zero-length native animation hands the value to the native driver, so every
    // setValue below goes straight to the UI thread instead of through a React commit.
    Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }).start();
    if (!on) return;
    return onHeading((h) => v.setValue(turnTo(0, at.current - h)));
  }, [on, v]);
  return v;
}

export type EdgeStore = { key: string; bearing: number; mi: number };
type Geo = { cx: number; cy: number; t: ReturnType<typeof edgeTables> };

function place(geo: Geo, v: Animated.Value, size: number) {
  return {
    left: geo.cx - size / 2,
    top: geo.cy - size / 2,
    transform: [{ translateX: v.interpolate(geo.t.x) }, { translateY: v.interpolate(geo.t.y) }],
  };
}

/** Nearest is solid; fades linearly to 0.2 at the edge of the radius. */
const fade = (mi: number) => Math.max(0.2, 1 - 0.8 * Math.min(1, mi / RADIUS_MI));

function StoreDot({ geo, store }: { geo: Geo; store: EdgeStore }) {
  const v = useHeadingAngle(store.bearing, true);
  return (
    <Animated.View style={[s.dot, { opacity: fade(store.mi) }, place(geo, v, DOT)]} />
  );
}

/** Small triangle on the margin, rotated to point outward along the escape direction. */
function EscapeArrow({ geo, bearing }: { geo: Geo; bearing: number }) {
  const v = useHeadingAngle(bearing, true);
  const rotate = v.interpolate({ inputRange: [-SPAN, SPAN], outputRange: [`${-SPAN}deg`, `${SPAN}deg`] });
  const p = place(geo, v, ARROW_W);
  return (
    <Animated.View style={[s.arrowBox, { left: p.left, top: geo.cy - ARROW_H / 2, transform: [...p.transform, { rotate }] }]}>
      <View style={s.arrow} />
    </Animated.View>
  );
}

/**
 * `stores` should be sorted farthest first so the nearest draws on top.
 * track 'screen': fill the whole screen and ride the display edge (rounded corners).
 * track 'border': place inside a wrapper around a box and ride that box's border line.
 */
export function EdgeCompass({ stores, escape, heading, track = 'screen' }: {
  stores: EdgeStore[]; escape: number | null; heading: number | null; track?: 'screen' | 'border';
}) {
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const north = useHeadingAngle(0, heading != null);

  // 'screen' hugs the physical display, rounded corners included, INSET in from the glass.
  // 'border' runs down the middle of the box's stroke, sharp corners (Decision #27).
  const geo = useMemo(() => {
    if (!box) return null;
    const inset = track === 'border' ? stroke / 2 : INSET;
    const W = box.w / 2 - inset;
    const H = box.h / 2 - inset;
    const r = track === 'border' ? 0 : Math.max(0, displayCornerRadius(box.w, insets.bottom) - inset);
    return { cx: box.w / 2, cy: box.h / 2, t: edgeTables(W, H, r, SPAN) };
  }, [box, insets.bottom, track]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {geo && heading != null ? (
        <>
          {stores.map((st) => <StoreDot key={st.key} geo={geo} store={st} />)}
          {escape != null ? <EscapeArrow geo={geo} bearing={escape} /> : null}
          <Animated.Text style={[s.n, track === 'border' && s.nOnLine, place(geo, north, N_BOX)]}>N</Animated.Text>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  arrowBox: { position: 'absolute', width: ARROW_W, height: ARROW_H, alignItems: 'center', justifyContent: 'center' },
  // CSS-border triangle pointing up (sharp, flat print look).
  arrow: { width: 0, height: 0, borderLeftWidth: ARROW_W / 2, borderRightWidth: ARROW_W / 2, borderBottomWidth: ARROW_H,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: colors.ink },
  dot: { position: 'absolute', width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: colors.ink },
  n: {
    position: 'absolute', width: N_BOX, height: N_BOX, lineHeight: N_BOX, textAlign: 'center',
    fontSize: 11, fontWeight: '800', color: colors.ink,
  },
  // On a border the N cuts the line, like a label set into a ruled box.
  nOnLine: { backgroundColor: colors.bg },
});
