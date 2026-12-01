// A big 🍟 that buzzes like a phone getting a notification (bug report #27), for the
// onboarding notifications step. Takes about a quarter of the screen: a short burst of
// shakes, a pause, repeat. Holds still when the system's Reduce Motion is on.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';

const SHAKES = 8; // back-and-forth moves per burst
const SHAKE_MS = 45;
const PAUSE_MS = 1100;

export function BuzzingFries() {
  const { height } = useWindowDimensions();
  const box = Math.round(height / 4.2); // a bit smaller (bug report #55)
  const size = Math.round(box * 0.62);
  const t = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (still) { t.setValue(0); return; }
    const step = (to: number) => Animated.timing(t, { toValue: to, duration: SHAKE_MS, easing: Easing.linear, useNativeDriver: true });
    const burst = Array.from({ length: SHAKES }, (_, i) => step(i % 2 === 0 ? 1 : -1));
    const loop = Animated.loop(Animated.sequence([Animated.delay(400), ...burst, step(0), Animated.delay(PAUSE_MS)]));
    loop.start();
    return () => loop.stop();
  }, [still, t]);

  const translateX = t.interpolate({ inputRange: [-1, 1], outputRange: [-size * 0.05, size * 0.05] });
  const rotate = t.interpolate({ inputRange: [-1, 1], outputRange: ['-7deg', '7deg'] });

  return (
    <View style={[s.wrap, { height: box }]} accessible accessibilityLabel="Fries buzzing like a phone notification">
      <Animated.Text style={{ fontSize: size, lineHeight: Math.round(size * 1.2), transform: [{ translateX }, { rotate }] }}>🍟</Animated.Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
});
