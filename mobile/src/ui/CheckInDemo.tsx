// PARKED (bug report #49): replaced on sign-in by PinDropDemo. Kept so "bring back the check-in demo" works.
// A fake check-in for the sign-in pitch's 1:20 PM slide: the notification drops in, Home's
// check-in card shows up and its button gets "tapped", then the signed result card counts the
// miles and points up. Loops. Drawn with Home's pieces (Card, Rows, the solid ink button).
// Not interactive; holds on the result with Reduce Motion on.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { brand, Card, Row, Rows, Small } from './kit';
import { capsNudge, colors, font, fonts, space } from './theme';

const MILES = 47.3;
const PLACE = 'Black Rock Desert, NV';
const STREAK = 6;
type Phase = 'notify' | 'open' | 'tap' | 'result';
const STEPS: [Phase, number][] = [['notify', 1800], ['open', 1100], ['tap', 500], ['result', 3600]];
const COUNT_MS = 1300;
const HEIGHT = 290;

function FadeIn({ children, from = 12 }: { children: ReactNode; from?: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] });
  return <Animated.View style={{ opacity: v, transform: [{ translateY }] }}>{children}</Animated.View>;
}

export function CheckInDemo() {
  const [phase, setPhase] = useState<Phase>('notify');
  const [cycle, setCycle] = useState(0);
  const [k, setK] = useState(0); // 0..1 of the count-up

  useEffect(() => {
    let live = true;
    let raf = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const countUp = () => {
      let start = 0;
      const tick = (now: number) => {
        if (!live) return;
        if (!start) start = now;
        const x = Math.min(1, (now - start) / COUNT_MS);
        setK(1 - (1 - x) ** 3);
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
          if (p === 'notify') { setK(0); setCycle((c) => c + 1); }
          if (p === 'result') countUp();
        }, at));
        at += ms;
      }
      timers.push(setTimeout(() => { if (live) run(); }, at));
    };
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live) return;
      if (reduce) { setPhase('result'); setK(1); } else run();
    });
    return () => { live = false; cancelAnimationFrame(raf); timers.forEach(clearTimeout); };
  }, []);

  const showCard = phase === 'open' || phase === 'tap';
  return (
    <View style={s.stage} accessible
      accessibilityLabel={`A check-in: at 1:20 PM the phone buzzes, you check in from ${PLACE}, ${MILES} miles from the nearest McDonald's, and score ${MILES} points`}>
      {phase === 'notify' ? (
        <FadeIn key={`n${cycle}`} from={-40}>
          <View style={s.banner}>
            <View style={s.bannerTop}>
              <Text style={s.bannerApp}>{brand('🍟 McFarthest')}</Text>
              <Text style={s.bannerTime}>1:20 PM</Text>
            </View>
            <Text style={s.bannerBody}>Check-in is open. You have an hour. How far out are you?</Text>
          </View>
        </FadeIn>
      ) : null}
      {showCard ? (
        <FadeIn key={`o${cycle}`}>
          <Card>
            <Text style={s.openTitle}>Check-in open · closes in</Text>
            <Text style={s.clock}>59:46</Text>
            <Small>Your exact spot is used for the score and then thrown away.</Small>
            <View style={[s.button, phase === 'tap' && s.pressed]}>
              <Text style={s.buttonText}>Check in</Text>
            </View>
          </Card>
        </FadeIn>
      ) : null}
      {phase === 'result' ? (
        <FadeIn key={`r${cycle}`}>
          <Card label="Signed · 1:20 PM">
            <Text style={s.points}>+{(MILES * k).toFixed(1)} points</Text>
            <Rows>
              <Row left="Place" right={PLACE} />
              <Row left="Distance" right={`${(MILES * k).toFixed(1)} mi`} />
              <Row left="Streak" right={String(k >= 1 ? STREAK : STREAK - 1)} />
            </Rows>
          </Card>
        </FadeIn>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  stage: { height: HEIGHT, justifyContent: 'center' },
  banner: { backgroundColor: colors.ink, padding: space.md, gap: 4 },
  bannerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bannerApp: { ...fonts.condensed, fontSize: 15, letterSpacing: 1, color: colors.bg },
  bannerTime: { ...fonts.condensed, fontSize: 13, color: colors.bg, opacity: 0.8 },
  bannerBody: { ...font.body, color: colors.bg },
  openTitle: { ...font.h2, color: colors.ink },
  clock: { ...font.value, fontSize: 22, color: colors.ink, fontVariant: ['tabular-nums'] },
  button: { backgroundColor: colors.ink, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6, transform: [{ scale: 0.97 }] },
  buttonText: { ...fonts.condensed, color: colors.bg, fontSize: 22, letterSpacing: 2, ...capsNudge(22) },
  points: { ...font.title, color: colors.ink, fontVariant: ['tabular-nums'] },
});
