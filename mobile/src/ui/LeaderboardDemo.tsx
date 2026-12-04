// A pretend friends leaderboard for the sign-in pitch's "compete with your friends" slide
// (#42 follow-up): you check in a big one, your points light up and count, and your row
// slides past Sam's (bug report #48). Loops. Drawn like Home's leaderboard card (ruled rows, label, pts on the right).
// Later: use the inviter's name when the app was opened from an invite link.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { seasonName } from '@/lib/rules';
import { Card } from './kit';
import { colors, font, space } from './theme';

type Player = { name: string; pts: number; gain?: number };
const PLAYERS: Player[] = [
  { name: 'Maya', pts: 412.6 },
  { name: 'Sam', pts: 398.4 },
  { name: 'You', pts: 371.9, gain: 33.2 },
  { name: 'Jo', pts: 288.0 },
];
const MOVER = 2; // You
const PASSED = 1; // Sam
const ROW_H = 46;
const WAIT_MS = 1200;
const COUNT_MS = 1400;
const SWAP_MS = 600;
const HOLD_MS = 2400;

export function LeaderboardDemo() {
  const [gained, setGained] = useState(0); // 0..1 of your gain shown
  const [swapped, setSwapped] = useState(false);
  // Your row in reverse ink while it scores and climbs (bug report #68), faded in and out (#77).
  const lit = useRef(new Animated.Value(0)).current;
  const setLit = (on: boolean) => Animated.timing(lit, { toValue: on ? 1 : 0, duration: 300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start();
  const moverY = useRef(new Animated.Value(MOVER * ROW_H)).current;
  const passedY = useRef(new Animated.Value(PASSED * ROW_H)).current;
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let live = true;
    let raf = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, fn: () => void) => timers.push(setTimeout(() => { if (live) fn(); }, ms));
    const swap = (to: boolean, ms: number) => {
      Animated.parallel([
        Animated.timing(moverY, { toValue: (to ? PASSED : MOVER) * ROW_H, duration: ms, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.timing(passedY, { toValue: (to ? MOVER : PASSED) * ROW_H, duration: ms, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
      ]).start();
      setSwapped(to);
    };
    const cycle = () => {
      later(WAIT_MS, () => {
        let start = 0;
        const tick = (now: number) => {
          if (!live) return;
          if (!start) { start = now; setLit(true); }
          const x = Math.min(1, (now - start) / COUNT_MS);
          setGained(1 - (1 - x) ** 3);
          if (x < 1) raf = requestAnimationFrame(tick);
          else {
            swap(true, SWAP_MS);
            later(SWAP_MS + 150, () => setLit(false)); // lands: back to normal ink
            later(SWAP_MS + HOLD_MS, () => {
              Animated.timing(fade, { toValue: 0, duration: 300, useNativeDriver: true }).start(() => {
                if (!live) return;
                setGained(0);
                swap(false, 0);
                Animated.timing(fade, { toValue: 1, duration: 300, useNativeDriver: true }).start(() => { if (live) cycle(); });
              });
            });
          }
        };
        raf = requestAnimationFrame(tick);
      });
    };
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live) return;
      if (reduce) { setGained(1); swap(true, 0); } else cycle();
    });
    return () => { live = false; cancelAnimationFrame(raf); timers.forEach(clearTimeout); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moverY, passedY, fade]);

  const rank = (i: number) => (i === MOVER ? (swapped ? PASSED : MOVER) : i === PASSED ? (swapped ? MOVER : PASSED) : i) + 1;
  // The season the viewer is in now, named like Home's board (bug report #47).
  return (
    <Card label={`Season · ${seasonName(new Date())}`}>
      <Animated.View style={[s.board, { opacity: fade }]} accessible
        accessibilityLabel="A leaderboard: you check in 33 miles out and pass Sam for second place">
        {PLAYERS.slice(1).map((_, i) => <View key={i} style={[s.rule, { top: (i + 1) * ROW_H }]} />)}
        {PLAYERS.map((p, i) => {
          const pts = p.pts + (p.gain ?? 0) * (i === MOVER ? gained : 0);
          const y = i === MOVER ? moverY : i === PASSED ? passedY : i * ROW_H;
          return (
            <Animated.View key={p.name} style={[s.row, { transform: [{ translateY: y }] }]}>
              <Text style={[s.name, i === MOVER && s.you]}>{rank(i)}. {p.name}</Text>
              <View style={{ flex: 1 }} />
              <Text style={s.pts}>{pts.toFixed(1)} pts</Text>
              {i === MOVER ? (
                <Animated.View pointerEvents="none" style={[s.litLayer, { opacity: lit }]}>
                  <Text style={[s.name, s.you, s.textLit]}>{rank(i)}. {p.name}</Text>
                  <View style={{ flex: 1 }} />
                  <Text style={[s.pts, s.ptsLit]}>{pts.toFixed(1)} pts</Text>
                </Animated.View>
              ) : null}
            </Animated.View>
          );
        })}
      </Animated.View>
    </Card>
  );
}

const s = StyleSheet.create({
  board: { height: PLAYERS.length * ROW_H },
  rule: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.ink },
  // Opaque, inset 1pt so the rules show between rows; you (drawn last) slide over Sam.
  row: { position: 'absolute', left: 0, right: 0, top: 1, height: ROW_H - 1, backgroundColor: colors.bg, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { ...font.body, color: colors.ink },
  pts: { ...font.value, color: colors.ink, marginTop: 5, paddingHorizontal: 4, paddingTop: 1, fontVariant: ['tabular-nums'] },
  // Your row reads bold instead of the reverse-ink points (bug report #58, was #48). DIN ships
  // in one weight on iOS, so a hard sideways ink shadow thickens the strokes, print style.
  // The lit copy of your row, laid over it and faded with opacity.
  litLayer: { position: 'absolute', top: 0, bottom: 0, left: -space.sm, right: -space.sm, paddingHorizontal: space.sm, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  textLit: { color: colors.bg, textShadowColor: colors.bg },
  ptsLit: { color: colors.bg },
  you: { textShadowColor: colors.ink, textShadowOffset: { width: 0.7, height: 0 }, textShadowRadius: 0 },
});
