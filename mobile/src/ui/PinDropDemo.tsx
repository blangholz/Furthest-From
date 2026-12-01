// The sign-in pitch's 1:20 PM slide (bug reports #49, #60, #61): "you report a real place".
// Close in on Idlewild Park in Reno (bug report #69), a pin drops and bounces, its coordinates
// type out right under it, then the map pulls back just far enough for the nearest couple of
// real McDonald's to fill in. Holds, then loops.
// No points card (#61). Not interactive; shows the zoomed-out end with Reduce Motion on.
// Replaced CheckInDemo, which stays parked.
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { LatLon } from '@/lib/geo';
import { binPoints, dashes, gridLines, nearProjection } from '@/lib/minimap';
import { NEARBY_STORES } from './pinDropStores';
import { colors, fonts, stroke } from './theme';

// Idlewild Park, Reno, NV: an everyday spot, ~0.4 mi from the Keystone Ave McDonald's.
const RECORD: LatLon = { lat: 39.5232, lon: -119.8335 };
const COORDS = '39.52320° N  119.83350° W';
const HEIGHT = 290;
const PIN_W = 30;
const PIN_H = 40;
const EMOJI = 20; // just a few stores now (#69), so full-size fries
const CELL = 20; // one fries per CELL-px square so the zoomed-out map stays readable
const START_MI = 0.4; // miles across, close in
const END_MI = 5.3; // miles across, pulled back: the nearest five McDonald's (bug report #78)
// The nearest store (440 Keystone Ave), and its distance as the app shows it.
const NEAREST: LatLon = { lat: 39.52786, lon: -119.82703 };
const NEAREST_MI = 0.5;

// The loop, in ms from its start.
const DROP = 650;
const TYPE_AT = DROP + 150;
const TYPE_MS = 900;
const ZOOM_AT = TYPE_AT + TYPE_MS + 500;
const ZOOM_MS = 2600;
// Then a dashed line runs to the nearest store while the coordinates turn into a miles
// counter (bug report #78).
const LINE_AT = ZOOM_AT + ZOOM_MS + 200;
const LINE_MS = 1000;
const END = LINE_AT + LINE_MS + 2600;
const FADE_MS = 300;

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Milliseconds into the current loop; parks at the end with Reduce Motion on. */
function useLoopClock(): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    let live = true;
    let raf = 0;
    let start = 0;
    const frame = (now: number) => {
      if (!live) return;
      if (!start) start = now;
      setMs((now - start) % END);
      raf = requestAnimationFrame(frame);
    };
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live) return;
      if (reduce) setMs(END - 1);
      else raf = requestAnimationFrame(frame);
    });
    return () => { live = false; cancelAnimationFrame(raf); };
  }, []);
  return ms;
}

export function PinDropDemo() {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ms = useLoopClock();
  const { w, h } = size;

  const drop = clamp01(ms / DROP);
  const typed = Math.round(clamp01((ms - TYPE_AT) / TYPE_MS) * COORDS.length);
  const z = ease(clamp01((ms - ZOOM_AT) / ZOOM_MS));
  const k = ease(clamp01((ms - LINE_AT) / LINE_MS)); // line drawn + miles counted, 0..1
  const counting = ms >= LINE_AT;
  const opacity = Math.min(1, ms / FADE_MS, (END - ms) / FADE_MS);

  let map = null;
  if (w > 0 && h > 0) {
    const proj = nearProjection(RECORD, START_MI * (END_MI / START_MI) ** z, w, h / w);
    const me = proj.project(RECORD);
    const step = (proj.gridMi * w) / proj.spanMi;
    // Fries come in as the view pulls back, so the close-up stays a bare grid.
    const stores = z > 0.05
      ? binPoints(NEARBY_STORES.map(([lat, lon]) => proj.project({ lat, lon })), w, h, CELL) : [];
    const pinY = me.y - PIN_H - (1 - Easing.bounce(drop)) * (me.y + PIN_H);
    const ring = clamp01((ms - DROP) / 600);
    // To the nearest store, stopping short of its fries.
    const near = proj.project(NEAREST);
    const len = Math.hypot(near.x - me.x, near.y - me.y);
    const stop = Math.max(0, len - EMOJI / 2 - 4);
    const tip = len > 0 ? { x: me.x + ((near.x - me.x) / len) * stop * k, y: me.y + ((near.y - me.y) / len) * stop * k } : me;
    map = (
      <>
        {gridLines(me.x, step, w).map((x, i) => <View key={`x${i}`} style={[s.vline, { left: x }]} />)}
        {gridLines(me.y, step, h).map((y, i) => <View key={`y${i}`} style={[s.hline, { top: y }]} />)}
        {stores.map((p, i) => (
          <Text key={i} style={[s.fries, { left: p.x - EMOJI / 2 - 2, top: p.y - EMOJI / 2 - 2, opacity: clamp01((z - 0.05) * 4) }]}>🍟</Text>
        ))}
        {counting ? dashes(me, tip).map((d, i) => (
          <View key={`d${i}`} style={[s.dash, { left: d.x - d.len / 2, top: d.y - 0.75, width: d.len, transform: [{ rotate: `${d.deg}deg` }] }]} />
        )) : null}
        {ring > 0 && ring < 1 ? (
          <View style={[s.ring, { left: me.x - 40, top: me.y - 40, opacity: 1 - ring, transform: [{ scale: 0.2 + 0.8 * ring }] }]} />
        ) : null}
        <View style={{ position: 'absolute', left: me.x - PIN_W / 2, top: pinY }}><Pin /></View>
        {/* Right under the pin's tip (bug report #60). */}
        {typed > 0 ? (
          <View style={[s.coordsRow, { top: me.y + 6 }]} pointerEvents="none">
            {/* The coordinates turn into the miles to the nearest store, counting up (#78). */}
            <Text style={s.coords} numberOfLines={1}>
              {counting ? `${(NEAREST_MI * k).toFixed(1)} miles` : (
                <>{COORDS.slice(0, typed)}<Text style={{ opacity: 0 }}>{COORDS.slice(typed)}</Text></>
              )}
            </Text>
          </View>
        ) : null}
        <Text style={s.n}>N</Text>
        <Text style={s.scale}>Grid {proj.gridMi} mi</Text>
      </>
    );
  }

  return (
    <View style={[s.box, { opacity }]} accessible
      accessibilityLabel={`A pin drops at ${COORDS} in Idlewild Park, Reno, then the map pulls back to the five nearest McDonald's; the closest is ${NEAREST_MI} miles away`}
      onLayout={(e) => setSize({ w: Math.floor(e.nativeEvent.layout.width) - 2 * stroke, h: Math.floor(e.nativeEvent.layout.height) - 2 * stroke })}>
      {map}
    </View>
  );
}

function Pin() {
  // A flat ink map pin with a yellow hole, print style: no shading.
  const r = PIN_W / 2;
  return (
    <Svg width={PIN_W} height={PIN_H} viewBox={`0 0 ${PIN_W} ${PIN_H}`}>
      <Path d={`M${r} ${PIN_H} C${r - 4} ${PIN_H - 10} 0 ${r + 9} 0 ${r} A${r} ${r} 0 0 1 ${PIN_W} ${r} C${PIN_W} ${r + 9} ${r + 4} ${PIN_H - 10} ${r} ${PIN_H} Z`}
        fill={colors.ink} />
      <Circle cx={r} cy={r} r={r * 0.38} fill={colors.bg} />
    </Svg>
  );
}

const s = StyleSheet.create({
  box: { height: HEIGHT, borderWidth: stroke, borderColor: colors.ink, overflow: 'hidden' },
  vline: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  hline: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  fries: { position: 'absolute', width: EMOJI + 4, fontSize: EMOJI, lineHeight: EMOJI + 4, textAlign: 'center' },
  dash: { position: 'absolute', height: 1.5, backgroundColor: colors.ink },
  ring: { position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: stroke, borderColor: colors.ink },
  // A boxed tag like slide 1's distance, so it reads over the fries.
  coordsRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  coords: {
    ...fonts.condensed, fontSize: 17, lineHeight: 20, paddingTop: 3, paddingHorizontal: 6, letterSpacing: 1,
    color: colors.ink, backgroundColor: colors.bg, borderWidth: stroke, borderColor: colors.ink, fontVariant: ['tabular-nums'],
  },
  n: { ...fonts.condensed, position: 'absolute', top: 4, left: 6, fontSize: 13, color: colors.ink },
  scale: { ...fonts.condensed, position: 'absolute', bottom: 3, left: 6, fontSize: 10, letterSpacing: 0.5, color: colors.muted },
});
