// A big 🍟 that buzzes like a phone getting a notification, for the notifications onboarding
// step (bug report #27): about a third of the screen tall, a quick shake, a pause, repeat.
// Holds still when the phone's Reduce Motion setting is on.
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';

const SHAKES = 8; // back-and-forth twitches per buzz
const TWITCH_MS = 45;
const PAUSE_MS = 900;

export function BuzzingFries() {
  const { height } = useWindowDimensions();
  const box = Math.round(height / 3);
  const size = Math.round(box * 0.72); // the emoji glyph runs taller than its font size
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      const twitch = (to: number) => Animated.timing(t, { toValue: to, duration: TWITCH_MS, easing: Easing.linear, useNativeDriver: true });
      loop = Animated.loop(Animated.sequence([
        ...Array.from({ length: SHAKES }, (_, i) => twitch(i % 2 ? -1 : 1)),
        twitch(0),
        Animated.delay(PAUSE_MS),
      ]));
      loop.start();
    });
    return () => { live = false; loop?.stop(); };
  }, [t]);

  const translateX = t.interpolate({ inputRange: [-1, 1], outputRange: [-5, 5] });
  const rotate = t.interpolate({ inputRange: [-1, 1], outputRange: ['-4deg', '4deg'] });
  return (
    <View style={[s.box, { height: box }]} accessible accessibilityLabel="Fries buzzing like a notification">
      <Animated.Text style={{ fontSize: size, lineHeight: Math.round(size * 1.2), transform: [{ translateX }, { rotate }] }}>🍟</Animated.Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
});
