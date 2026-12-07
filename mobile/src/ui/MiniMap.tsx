// An abstract map right under the "You are currently" box, filling its own box edge to edge; the root test page's dot map redrawn in
// the Field Notes style. No map tiles: thin OSM street lines from vector tiles (lib/streets, a trial), thin ruled grid lines, an ink dot per McDonald's,
// a crosshair for you and a dashed line to the nearest. It opens 5x the nearest distance across
// (1 mi away: 5 mi across); pinch or tap + / − to zoom, FIT to reset.
// Zoom is about you, the center. Drawn with plain Views (no SVG dependency), all on the phone.
// With a compass heading the drawing turns about you so up is the way you face, in step with
// the edge compass; the N rides the rim. Dots and grid are drawn past the frame's corners so a
// turned map never shows empty corners.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePinchGesture } from 'react-native-gesture-handler';
import { type LatLon, type Store } from '@/lib/geo';
import { binPoints, clampSpan, clipSegment, dashes, fitSpanMi, gridLines, nearProjection, type Pt } from '@/lib/minimap';
import { storeIndex } from '@/lib/stores';
import { fetchRoads, roadPaths, type Road } from '@/lib/streets';
import { RULES } from '@/lib/rules';
import Svg, { Circle, Path } from 'react-native-svg';
import { useSmoothAngle } from './EdgeCompass';
import { Small } from './kit';
import { colors, fonts, space, stroke } from './theme';

const DOT = 6;
// Thin street lines from OpenStreetMap under everything else (a trial). Set false to hide.
const SHOW_STREETS = true;
// How a McDonald's is drawn (bug report #65, a trial): 'fries' = a small 🍟, 'dot' = the ink dot.
// To switch back, set this to 'dot'. Zoomed-out views that get thinned stay as small dots either way.
const STORE_MARK: 'fries' | 'dot' = 'fries';
const FRIES = 17; // bigger (bug report #67)
const FRIES_BOX = Math.round(FRIES * 1.6); // roomy box so the glyph isn't clipped (#67)
const RING = STORE_MARK === 'fries' ? 38 : 14; // room around the fries (bug report #72)
const BIN_DOT = 4; // smaller dots once a zoomed-out view gets thinned
const BIN_AT = 250; // more dots than this get binned to one per BIN_CELL px
const BIN_CELL = 5;
const CROSS = 14;
const STEP = 2; // + / − zoom factor
const ASPECT = 0.5625; // height / width when no height is given

/** `height` (outline included) sets the box height; otherwise it's ASPECT of the width.
 *  `children` is an overlay in the top-left corner (Home puts the live distance there). It
 *  ignores touches, so pinch and the zoom buttons still work under it. */
export function MiniMap({ pos, nearest, heading = null, home = null, height, children }: {
  pos: LatLon | null; nearest: { store: Store; mi: number } | null; heading?: number | null; home?: LatLon | null; height?: number; children?: ReactNode;
}) {
  const [w, setW] = useState(0);
  const aspect = height && w > 0 ? (height - 2 * stroke) / w : ASPECT;
  // A Card-style outline with no label or padding: the map is the whole box.
  return (
    <View style={[s.box, height ? { height } : null]} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width) - 2 * stroke)}>
      {w > 0 && pos && nearest ? <NearMap w={w} aspect={aspect} pos={pos} nearest={nearest} heading={heading} home={home} /> : (
        <View style={s.waiting}><Small>Finding you…</Small></View>
      )}
      {children ? <View style={s.overlay} pointerEvents="none">{children}</View> : null}
    </View>
  );
}

function NearMap({ w, aspect, pos, nearest, heading, home }: { w: number; aspect: number; pos: LatLon; nearest: { store: Store; mi: number }; heading: number | null; home: LatLon | null }) {
  // Default zoom: 5x the distance to the nearest store, across.
  const fit = fitSpanMi(nearest.mi);
  // Zoom is kept relative to the fit, so it follows you as the nearest store changes.
  const [zoom, setZoom] = useState(1);
  const spanMi = clampSpan(fit / zoom);
  const zoomTo = (spanWanted: number) => setZoom(fit / clampSpan(spanWanted));

  const proj = useMemo(() => nearProjection(pos, spanMi, w, aspect), [pos, spanMi, w, aspect]);
  // Draw out to the frame's half-diagonal on every side, so turning never uncovers a corner.
  const pad = Math.ceil(Math.hypot(proj.w, proj.h) / 2 - proj.h / 2);
  const inPad = (p: Pt) => p.x >= -pad && p.y >= -pad && p.x <= proj.w + pad && p.y <= proj.h + pad;
  const dots = useMemo(() => {
    const pts = storeIndex()
      .within(pos, proj.spanMi * 0.7, 4000)
      .map((s) => proj.project(s))
      .filter(inPad);
    if (pts.length <= BIN_AT) return { pts, size: DOT };
    const shifted = pts.map((p) => ({ x: p.x + pad, y: p.y + pad }));
    const binned = binPoints(shifted, proj.w + 2 * pad, proj.h + 2 * pad, BIN_CELL).map((p) => ({ x: p.x - pad, y: p.y - pad }));
    return { pts: binned, size: BIN_DOT };
  }, [pos, proj, pad]);
  const me = proj.project(pos);
  const store = proj.project(nearest.store);
  const storeOn = inPad(store);
  const shift = (p: Pt, d: number) => ({ x: p.x + d, y: p.y + d });
  // The dashed line stops at the ring's edge, not under the fries (bug report #75).
  const gap = Math.hypot(store.x - me.x, store.y - me.y);
  const lineEnd = storeOn && gap > RING / 2
    ? { x: store.x - ((store.x - me.x) / gap) * (RING / 2), y: store.y - ((store.y - me.y) / gap) * (RING / 2) }
    : store;
  const clipped = clipSegment(shift(me, pad), shift(lineEnd, pad), proj.w + 2 * pad, proj.h + 2 * pad);
  const line = clipped ? ([shift(clipped[0], -pad), shift(clipped[1], -pad)] as [Pt, Pt]) : null;
  const roads = useRoads(pos, spanMi, proj.w, (Math.hypot(proj.w, proj.h) / 2 / proj.w) * spanMi);
  const paths = useMemo(() => (roads.length ? roadPaths(roads, proj.project, pad) : null), [roads, proj, pad]);
  const stepPx = (proj.gridMi * proj.w) / proj.spanMi;
  // Home zone: a very light circle, RULES.homeRadiusMi around your home pin, with a 🏠 at its center.
  const homePt = home ? proj.project(home) : null;
  const homeR = (RULES.homeRadiusMi * proj.w) / proj.spanMi;
  const grid = (mid: number, size: number) => gridLines(mid + pad, stepPx, size + 2 * pad).map((v) => v - pad);

  // Heading-up: turn the drawing about you (the center) by -heading; labels counter-turn.
  const turn = useSmoothAngle(heading == null ? null : -heading);
  const rotate = turn.interpolate({ inputRange: [-720, 720], outputRange: ['-720deg', '720deg'] });
  const upright = turn.interpolate({ inputRange: [-720, 720], outputRange: ['720deg', '-720deg'] });
  const nR = proj.h / 2 - 12; // N sits just inside the rim, due north of you

  // Pinch: scale the drawing live (cheap), then redraw at the new zoom when the fingers lift.
  const live = useRef(new Animated.Value(1)).current;
  const pinch = usePinchGesture({
    runOnJS: true,
    onUpdate: (e) => live.setValue(spanMi / clampSpan(spanMi / e.scale)),
    onDeactivate: (e) => {
      zoomTo(spanMi / e.scale);
      live.setValue(1);
    },
  });

  return (
    <GestureHandlerRootView>
      <GestureDetector gesture={pinch}>
        <View style={[s.frame, { width: proj.w, height: proj.h }]} accessible
          accessibilityLabel={`Map of McDonald's near you, ${fmtMi(proj.spanMi)} miles across${heading != null ? ', turned to the way you face' : ''}`}>
          <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: live }, { rotate }] }]}>
            {homePt ? (
              <Svg pointerEvents="none" width={proj.w + 2 * pad} height={proj.h + 2 * pad} style={{ position: 'absolute', left: -pad, top: -pad }}>
                <Circle cx={homePt.x + pad} cy={homePt.y + pad} r={homeR} fill={colors.ink} fillOpacity={0.05}
                  stroke={colors.ink} strokeOpacity={0.2} strokeWidth={1} />
              </Svg>
            ) : null}
            {paths ? (
              <Svg pointerEvents="none" width={proj.w + 2 * pad} height={proj.h + 2 * pad} style={{ position: 'absolute', left: -pad, top: -pad }}>
                <Path d={paths.minor} stroke={colors.ink} strokeOpacity={0.15} strokeWidth={0.75} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                <Path d={paths.major} stroke={colors.ink} strokeOpacity={0.25} strokeWidth={1.25} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            ) : null}
            {grid(me.x, proj.w).map((x) => <View key={`x${x}`} style={[s.vline, { left: x }]} />)}
            {grid(me.y, proj.h).map((y) => <View key={`y${y}`} style={[s.hline, { top: y }]} />)}
            {dots.pts.map((p, i) => (STORE_MARK === 'fries' && dots.size === DOT
              ? <Animated.Text key={i} style={[s.fries, { left: p.x - FRIES_BOX / 2, top: p.y - FRIES_BOX / 2, transform: [{ rotate: upright }] }]}>🍟</Animated.Text>
              : <Dot key={i} p={p} size={dots.size} />))}
            {homePt && inPad(homePt) ? (
              <Animated.Text style={[s.fries, { left: homePt.x - FRIES_BOX / 2, top: homePt.y - FRIES_BOX / 2, transform: [{ rotate: upright }] }]}>🏠</Animated.Text>
            ) : null}
            {line ? dashes(line[0], line[1]).map((d, i) => (
              <View key={`d${i}`} style={[s.dash, { left: d.x - d.len / 2, top: d.y - 0.5, width: d.len, transform: [{ rotate: `${d.deg}deg` }] }]} />
            )) : null}
            {storeOn ? <View style={[s.ring, { left: store.x - RING / 2, top: store.y - RING / 2 }]} /> : null}
            <Crosshair p={me} />
            {heading != null ? (
              <Animated.Text style={[s.nRim, { left: me.x - 9, top: me.y - nR - 9, transform: [{ rotate: upright }] }]}>N</Animated.Text>
            ) : null}
          </Animated.View>
          {heading == null ? <Text style={s.n}>N</Text> : null}
          <View style={s.scale}>
            <View style={[s.scaleBar, { width: stepPx }]} />
            <Text style={s.mapText}>{fmtMi(proj.gridMi)} mi</Text>
          </View>
          <View style={s.zoom}>
            {zoom !== 1 ? <ZoomButton label="Fit" a11y="Zoom to fit" onPress={() => setZoom(1)} /> : null}
            <ZoomButton label="−" a11y="Zoom out" onPress={() => zoomTo(spanMi * STEP)} />
            <ZoomButton label="+" a11y="Zoom in" onPress={() => zoomTo(spanMi / STEP)} />
          </View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

/** Streets for the current zoom tier and grid cell; keeps the last set while the next loads. */
function useRoads(pos: LatLon, spanMi: number, w: number, radiusMi: number): Road[] {
  const [roads, setRoads] = useState<{ key: string | null; roads: Road[] }>({ key: null, roads: [] });
  const req = SHOW_STREETS ? fetchRoads(pos, spanMi, w, radiusMi) : null;
  const key = req?.key ?? null;
  useEffect(() => {
    if (!req) {
      setRoads({ key: null, roads: [] });
      return;
    }
    let live = true;
    req.roads.then((r) => live && setRoads({ key: req.key, roads: r }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return roads.roads;
}

const fmtMi = (mi: number) => (mi >= 10 ? String(Math.round(mi)) : String(Number(mi.toFixed(1))));

function ZoomButton({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  const wide = label.length > 1;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [s.zoomBtn, wide && s.zoomWide, pressed && s.zoomPressed]}>
      {({ pressed }) => <Text style={[s.zoomText, wide && s.zoomTextSmall, pressed && { color: colors.bg }]}>{label}</Text>}
    </Pressable>
  );
}

const Dot = ({ p, size }: { p: Pt; size: number }) => (
  <View style={[s.dot, { left: p.x - size / 2, top: p.y - size / 2, width: size, height: size, borderRadius: size / 2 }]} />
);

/** You: a thin ink cross with a small open square at the middle. */
export const Crosshair = ({ p }: { p: Pt }) => (
  <View pointerEvents="none" style={[s.cross, { left: p.x - CROSS, top: p.y - CROSS }]}>
    <View style={s.crossH} />
    <View style={s.crossV} />
    <View style={s.crossBox} />
  </View>
);

const s = StyleSheet.create({
  box: { borderWidth: stroke, borderColor: colors.ink, overflow: 'hidden' },
  waiting: { paddingHorizontal: space.lg, paddingVertical: space.md },
  frame: { overflow: 'hidden' },
  // Grid lines overhang the frame so they still reach the edges while a pinch shrinks the drawing.
  vline: { position: 'absolute', top: -2000, bottom: -2000, width: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  hline: { position: 'absolute', left: -2000, right: -2000, height: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  dot: { position: 'absolute', backgroundColor: colors.ink },
  dash: { position: 'absolute', height: 1, backgroundColor: colors.ink },
  ring: { position: 'absolute', width: RING, height: RING, borderRadius: RING / 2, borderWidth: 1.5, borderColor: colors.ink },
  // The emoji renders a little low in its line box; lift it so it centers in the ring (bug report #74).
  fries: { position: 'absolute', width: FRIES_BOX, height: FRIES_BOX, fontSize: FRIES, lineHeight: FRIES_BOX, textAlign: 'center', overflow: 'visible', marginTop: -Math.round(FRIES * 0.12) },
  cross: { position: 'absolute', width: CROSS * 2, height: CROSS * 2, alignItems: 'center', justifyContent: 'center' },
  crossH: { position: 'absolute', width: CROSS * 2, height: 1.5, backgroundColor: colors.ink },
  crossV: { position: 'absolute', width: 1.5, height: CROSS * 2, backgroundColor: colors.ink },
  crossBox: { width: 8, height: 8, borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.bg },
  n: { ...fonts.condensed, position: 'absolute', top: 4, left: 6, fontSize: 13, color: colors.ink },
  nRim: { ...fonts.condensed, position: 'absolute', width: 18, height: 18, lineHeight: 18, textAlign: 'center', fontSize: 13,
    color: colors.ink, backgroundColor: colors.bg },
  // Inset to clear the N in the top-left corner (Figma: Combined vicinity and current distance 2).
  overlay: { position: 'absolute', left: 25, top: 14, maxWidth: 170, gap: 2 },
  scale: { position: 'absolute', left: 6, bottom: 4, gap: 2 },
  scaleBar: { height: 4, borderWidth: 1, borderTopWidth: 0, borderColor: colors.ink },
  mapText: { ...fonts.alternate, fontSize: 10, letterSpacing: 1, color: colors.ink },
  zoom: { position: 'absolute', right: 6, bottom: 6, flexDirection: 'row', gap: 6 },
  zoomBtn: { width: 32, height: 32, borderWidth: 1, borderColor: colors.ink, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  zoomWide: { width: 44 },
  zoomPressed: { backgroundColor: colors.ink },
  zoomText: { ...fonts.condensed, fontSize: 22, lineHeight: 26, marginTop: 4, color: colors.ink },
  zoomTextSmall: { fontSize: 14, lineHeight: 18, marginTop: 2 },
});
