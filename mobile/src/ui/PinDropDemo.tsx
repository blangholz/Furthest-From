// The sign-in pitch's 1:20 PM slide (bug report #49): less app UI, more "you report a real
// place". A pin drops onto a ruled grid at the lower 48's furthest point from a McDonald's,
// its coordinates type out, then the signed result counts the miles and points up. Loops.
// Not interactive; holds on the result with Reduce Motion on.
// Replaces CheckInDemo (notification -> check-in card -> result), which stays parked.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { gridLines } from '@/lib/minimap';
import { Card, Row, Rows } from './kit';
import { colors, font, fonts, stroke } from './theme';

// points/public/top100_r50.csv, rank 1 (same spot as the WelcomeMap on slide 1).
const COORDS = '37.92599° N  116.31842° W';
const MILES = 119.8;
const PLACE = 'Central Nevada';
const NEAREST = 'Ely, NV';
const HEIGHT = 290;
const GRID = 28;
const PIN_W = 34;
const PIN_H = 46;

type Phase = 'drop' | 'coords' | 'result';
const DROP_MS = 650;
const TYPE_MS = 1100;
const STEPS: [Phase, number][] = [['drop', DROP_MS + 250], ['coords', TYPE_MS + 900], ['result', 3800]];
const COUNT_MS = 1300;

function FadeIn({ children }: { children: ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });
  return <Animated.View style={{ opacity: v, transform: [{ translateY }] }}>{children}</Animated.View>;
}

export function PinDropDemo() {
  const [phase, setPhase] = useState<Phase>('drop');
  const [cycle, setCycle] = useState(0);
  const [typed, setTyped] = useState(0); // characters of COORDS shown
  const [k, setK] = useState(0); // 0..1 of the count-up

  useEffect(() => {
    let live = true;
    let raf = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const tween = (ms: number, set: (x: number) => void) => {
      cancelAnimationFrame(raf);
      let start = 0;
      const tick = (now: number) => {
        if (!live) return;
        if (!start) start = now;
        const x = Math.min(1, (now - start) / ms);
        set(x);
        if (x < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const run = () => {
      let at = 0;
      for (const [p, ms] of STEPS) {
        timers.push(setTimeout(() => {
          if (!live) return;
          setPhase(p);
          if (p === 'drop') { setTyped(0); setK(0); setCycle((c) => c + 1); }
          if (p === 'coords') tween(TYPE_MS, (x) => setTyped(Math.round(x * COORDS.length)));
          if (p === 'result') tween(COUNT_MS, (x) => setK(1 - (1 - x) ** 3));
        }, at));
        at += ms;
      }
      timers.push(setTimeout(() => { if (live) run(); }, at));
    };
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live) return;
      if (reduce) { setPhase('result'); setTyped(COORDS.length); setK(1); } else run();
    });
    return () => { live = false; cancelAnimationFrame(raf); timers.forEach(clearTimeout); };
  }, []);

  return (
    <View style={s.stage} accessible
      accessibilityLabel={`A check-in: a pin drops at ${COORDS}, ${MILES} miles from the nearest McDonald's, and scores ${MILES} points`}>
      {phase === 'result' ? (
        <FadeIn key={`r${cycle}`}>
          <Card label="Signed · 1:20 PM">
            <Text style={s.points}>+{(MILES * k).toFixed(1)} points</Text>
            <Rows>
              <Row left="Place" right={PLACE} />
              <Row left="Nearest McDonald's" right={NEAREST} />
              <Row left="Distance" right={`${(MILES * k).toFixed(1)} mi`} />
            </Rows>
          </Card>
        </FadeIn>
      ) : (
        <Drop key={`d${cycle}`} typed={typed} />
      )}
    </View>
  );
}

/** The grid, the falling pin with a ring where it lands, and the coordinates under it. */
function Drop({ typed }: { typed: number }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const fall = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(fall, { toValue: 1, duration: DROP_MS, easing: Easing.bounce, useNativeDriver: true }),
      Animated.timing(ring, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [fall, ring]);

  const { w, h } = size;
  const mid = { x: w / 2, y: h / 2 };
  const translateY = fall.interpolate({ inputRange: [0, 1], outputRange: [-h, 0] });
  const ringScale = ring.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] });
  const ringOpacity = ring.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] });
  const shown = COORDS.slice(0, typed);

  return (
    <View style={s.drop}>
      <View style={s.map} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {w > 0 ? (
          <>
            {gridLines(mid.x, GRID, w).map((x, i) => <View key={`x${i}`} style={[s.vline, { left: x }]} />)}
            {gridLines(mid.y, GRID, h).map((y, i) => <View key={`y${i}`} style={[s.hline, { top: y }]} />)}
            <Animated.View style={[s.ring, { left: mid.x - 40, top: mid.y - 40, opacity: ringOpacity, transform: [{ scale: ringScale }] }]} />
            <View style={[s.tick, { left: mid.x - 6, top: mid.y - 0.75, width: 12, height: 1.5 }]} />
            <View style={[s.tick, { left: mid.x - 0.75, top: mid.y - 6, width: 1.5, height: 12 }]} />
            {/* The pin's tip sits on the grid point. */}
            <Animated.View style={{ position: 'absolute', left: mid.x - PIN_W / 2, top: mid.y - PIN_H, transform: [{ translateY }] }}>
              <Pin />
            </Animated.View>
            <Text style={s.n}>N</Text>
          </>
        ) : null}
      </View>
      <Text style={s.coords} numberOfLines={1}>
        {shown}
        <Text style={s.hide}>{COORDS.slice(typed)}</Text>
      </Text>
    </View>
  );
}

function Pin() {
  // A flat ink map pin with a yellow hole, print style: no shading.
  const r = PIN_W / 2;
  return (
    <Svg width={PIN_W} height={PIN_H} viewBox={`0 0 ${PIN_W} ${PIN_H}`}>
      <Path d={`M${r} ${PIN_H} C${r - 4} ${PIN_H - 12} 0 ${r + 10} 0 ${r} A${r} ${r} 0 0 1 ${PIN_W} ${r} C${PIN_W} ${r + 10} ${r + 4} ${PIN_H - 12} ${r} ${PIN_H} Z`}
        fill={colors.ink} />
      <Circle cx={r} cy={r} r={r * 0.38} fill={colors.bg} />
    </Svg>
  );
}

const s = StyleSheet.create({
  stage: { height: HEIGHT, justifyContent: 'center' },
  drop: { height: HEIGHT, gap: 10 },
  map: { flex: 1, borderWidth: stroke, borderColor: colors.ink, overflow: 'hidden' },
  vline: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  hline: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.muted, opacity: 0.45 },
  tick: { position: 'absolute', backgroundColor: colors.ink },
  ring: { position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: stroke, borderColor: colors.ink },
  n: { ...fonts.condensed, position: 'absolute', top: 4, left: 6, fontSize: 13, color: colors.ink },
  coords: { ...font.value, fontSize: 22, color: colors.ink, textAlign: 'center' },
  hide: { opacity: 0 },
  points: { ...font.title, color: colors.ink, fontVariant: ['tabular-nums'] },
});
