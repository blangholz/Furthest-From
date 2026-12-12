// The sign-in screen's map (bug reports #7, #30, #34): the real record spot, the lower 48's
// furthest point from a McDonald's (119.8 mi, central Nevada near Tonopah), drawn in the
// Home minimap's look (ruled grid, crosshair, dashed lines) on a true flat projection.
// Fries are real McDonald's towns; ink dots are landmarks with no McDonald's.
// The three nearest stores (Pahrump, Bishop, Ely) are all ~120 mi out: the point sits
// at the center of the empty circle they define. No location needed.
// It opens close in on the record spot and Ely, then zooms out to the whole area (bug report #41).
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import type { LatLon } from '@/lib/geo';
import { dashes, gridLines, nearProjection } from '@/lib/minimap';
import { Crosshair } from './MiniMap';
import { colors, fonts, stroke } from './theme';

// points/public/top100_r50.csv, rank 1.
const RECORD: LatLon = { lat: 37.92599, lon: -116.31842 };
const RECORD_MI = 119.8;
// Centered a little southwest of the record so Bishop, Ely, Pahrump and Las Vegas all fit.
const CENTER: LatLon = { lat: 37.72, lon: -116.63 };
const SPAN_MI = 350; // miles across
const ASPECT = 0.7; // the height/width SPAN_MI was framed for (bug report #36)
const GRID_MI = 50;

type Side = 'r' | 'l' | 't';
type Place = LatLon & { name: string; side: Side };
// From data/atp. The first three are the record's nearest stores.
const STORES: Place[] = [
  { name: 'Pahrump', lat: 36.2091, lon: -115.986, side: 'l' },
  { name: 'Bishop', lat: 37.3652, lon: -118.395, side: 'l' },
  { name: 'Ely', lat: 39.2433, lon: -114.8695, side: 'l' },
  { name: 'Las Vegas', lat: 36.2, lon: -115.2, side: 'r' },
  { name: 'Hawthorne', lat: 38.5329, lon: -118.6241, side: 'r' },
  { name: 'Lone Pine', lat: 36.6023, lon: -118.062, side: 'r' },
];
const LANDMARKS: Place[] = [
  { name: 'Tonopah', lat: 38.0672, lon: -117.2301, side: 'l' },
  { name: 'Area 51', lat: 37.235, lon: -115.811, side: 'r' },
  { name: 'Beatty', lat: 36.9086, lon: -116.7592, side: 'r' },
  { name: 'Death Valley', lat: 36.457, lon: -116.866, side: 'r' },
];
const EMOJI = 18;
const LABEL_W = 80;

function label(p: { x: number; y: number }, side: Side, gap: number) {
  if (side === 'r') return { left: p.x + gap, top: p.y - 6, width: LABEL_W, textAlign: 'left' as const };
  if (side === 'l') return { left: p.x - gap - LABEL_W, top: p.y - 6, width: LABEL_W, textAlign: 'right' as const };
  return { left: p.x - LABEL_W / 2, top: p.y - gap - 12, width: LABEL_W, textAlign: 'center' as const };
}

/** Fills its parent (give it flex: 1), so the sign-in intro fits one screen (bug report #40).
 *  Zooms out when the box is shorter than ASPECT so the whole area still fits top to bottom. */
export function WelcomeMap() {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { w, h } = size;
  const t = useZoomOut(w > 0 && h > 0);
  const proj = w > 0 && h > 0 ? zoomProjection(t, w, h) : null;
  return (
    <View style={s.box} accessible
      accessibilityLabel="Map of central Nevada: the spot near Tonopah that is 119.8 miles from the nearest McDonald's, in Pahrump, Bishop and Ely"
      onLayout={(e) => setSize({ w: Math.floor(e.nativeEvent.layout.width) - 2 * stroke, h: Math.floor(e.nativeEvent.layout.height) - 2 * stroke })}>
      {proj ? <Drawing proj={proj} t={t} /> : null}
    </View>
  );
}

const ELY: LatLon = STORES[2];
// Close-up on the record and Ely, then the zoom out, during which the line to Ely draws
// and the miles count up from 0 (bug report #43).
const HOLD_MS = 800; // halved (bug report #45)
const ZOOM_MS = 3000;
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/** 0 = close on the record spot and Ely, 1 = the whole area. Starts once the box is measured;
 *  jumps straight to 1 with Reduce Motion on. */
function useZoomOut(ready: boolean): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    let start = 0;
    let cancelled = false;
    const frame = (now: number) => {
      if (!start) start = now;
      const x = Math.min(1, Math.max(0, (now - start - HOLD_MS) / ZOOM_MS));
      setT(ease(x));
      if (x < 1 && !cancelled) raf = requestAnimationFrame(frame);
    };
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) setT(1);
      else raf = requestAnimationFrame(frame);
    });
    return () => { cancelled = true; cancelAnimationFrame(raf); };
  }, [ready]);
  return t;
}

/** The view at zoom `t`: center slides from the record–Ely midpoint to CENTER, and the span
 *  grows geometrically (steady zoom speed) from the close-up to the full frame. */
function zoomProjection(t: number, w: number, h: number) {
  const endSpan = Math.max(SPAN_MI, (SPAN_MI * ASPECT * w) / h);
  const c = Math.cos((RECORD.lat * Math.PI) / 180);
  const dxMi = Math.abs(ELY.lon - RECORD.lon) * 69 * c;
  const dyMi = Math.abs(ELY.lat - RECORD.lat) * 69;
  const startSpan = Math.min(endSpan, 1.3 * Math.max(dxMi, (dyMi * w) / h));
  const mid = { lat: (RECORD.lat + ELY.lat) / 2, lon: (RECORD.lon + ELY.lon) / 2 };
  const center = { lat: mid.lat + (CENTER.lat - mid.lat) * t, lon: mid.lon + (CENTER.lon - mid.lon) * t };
  return nearProjection(center, startSpan * (endSpan / startSpan) ** t, w, h / w);
}

function Drawing({ proj, t }: { proj: NonNullable<ReturnType<typeof nearProjection>>; t: number }) {
  const { w, h, project } = proj;
  const me = project(RECORD);
  const step = (GRID_MI * w) / proj.spanMi;
  const stores = STORES.map((p) => ({ ...p, at: project(p) }));
  const ely = stores[2].at; // ELY
  const mid = { x: (me.x + ely.x) / 2, y: (me.y + ely.y) / 2 };
  return (
    <>
      {gridLines(me.x, step, w).map((x, i) => <View key={`x${i}`} style={[s.vline, { left: x }]} />)}
      {gridLines(me.y, step, h).map((y, i) => <View key={`y${i}`} style={[s.hline, { top: y }]} />)}
      {/* One line, to Ely, carrying the distance (bug report #39); Pahrump and Bishop stay as fries. */}
      {dashes(me, { x: me.x + (ely.x - me.x) * t, y: me.y + (ely.y - me.y) * t }).map((d, i) => (
        <View key={`d${i}`} style={[s.dash, { left: d.x - d.len / 2, top: d.y - 0.75, width: d.len, transform: [{ rotate: `${d.deg}deg` }] }]} />
      ))}
      {LANDMARKS.map((p) => {
        const at = project(p);
        return (
          <View key={p.name}>
            <View style={[s.dot, { left: at.x - 2.5, top: at.y - 2.5 }]} />
            <Text style={[s.place, label(at, p.side, 6)]}>{p.name}</Text>
          </View>
        );
      })}
      {stores.map((p) => (
        <View key={p.name}>
          <Text style={[s.fries, { left: p.at.x - EMOJI / 2 - 2, top: p.at.y - EMOJI / 2 - 2 }]}>🍟</Text>
          <Text style={[s.place, label(p.at, p.side, EMOJI / 2 + 2)]}>{p.name}</Text>
        </View>
      ))}
      {t > 0 ? <Text style={[s.dist, { left: mid.x + 8, top: mid.y - 14 }]}>{(RECORD_MI * t).toFixed(1)} mi</Text> : null}
      <Crosshair p={me} />
      <Text style={s.n}>N</Text>
      <Text style={s.scale}>Grid {GRID_MI} mi</Text>
    </>
  );
}

const s = StyleSheet.create({
  box: { flex: 1, borderWidth: stroke, borderColor: colors.ink, overflow: 'hidden' },
  vline: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  hline: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  dash: { position: 'absolute', height: 1.5, backgroundColor: colors.ink },
  dot: { position: 'absolute', width: 5, height: 5, backgroundColor: colors.ink },
  fries: { position: 'absolute', width: EMOJI + 4, fontSize: EMOJI, lineHeight: EMOJI + 4, textAlign: 'center' },
  place: { ...fonts.condensed, position: 'absolute', fontSize: 11, lineHeight: 13, letterSpacing: 0.5, color: colors.muted },
  // A boxed tag in heavy ink so the record distance reads first (bug report #39).
  dist: { ...fonts.condensed, position: 'absolute', fontSize: 20, lineHeight: 22, paddingTop: 4, letterSpacing: 1, color: colors.ink, backgroundColor: colors.bg, borderWidth: stroke, borderColor: colors.ink, paddingHorizontal: 6, fontVariant: ['tabular-nums'] },
  n: { ...fonts.condensed, position: 'absolute', top: 4, left: 6, fontSize: 13, color: colors.ink },
  scale: { ...fonts.condensed, position: 'absolute', bottom: 3, left: 6, fontSize: 10, letterSpacing: 0.5, color: colors.muted },
});
