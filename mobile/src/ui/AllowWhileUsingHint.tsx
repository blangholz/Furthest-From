// Which button to tap on the iOS location alert: a small, static picture of the iOS 26 alert
// (icon, title, our purpose string, map with "Precise: On", the three pill buttons) with a
// pulsing ring and a 👈 on "Allow While Using App". "Allow Once" brings the location-off
// screen back on every launch. It's scaled down, sits under a caption and does nothing when
// tapped, so it reads as a picture of what's coming, not the alert itself (App Review).
// Colors are taken from a device screenshot of the real alert over the yellow page (Dec 1).
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { Label } from './kit';
import { colors, space } from './theme';

// Same text as NSLocationWhenInUseUsageDescription in app.json.
const REASON = "McFarthest uses your location to measure how far you are from the nearest McDonald's. Your exact location is never shown to anyone.";
const BLUE = '#3B86F7';

export function AllowWhileUsingHint() {
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || !live) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 0.25, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]));
      loop.start();
    }).catch(() => {});
    return () => { live = false; loop?.stop(); };
  }, [pulse]);

  return (
    <View style={s.wrap} accessible accessibilityLabel="On the pop-up, tap Allow While Using App">
      <Label>On the pop-up, tap</Label>
      <View style={s.alert}>
        <View style={s.icon}>
          <Svg width={17} height={17} viewBox="0 0 24 24">
            <Path d="M21 3 3 10.5l7.5 3L13.5 21z" fill="#fff" />
          </Svg>
        </View>
        <Text style={s.title}>Allow “McFarthest” to use your location?</Text>
        <Text style={s.body}>{REASON}</Text>
        <View style={s.map}>
          <Svg width="100%" height="100%" viewBox="0 0 252 48" preserveAspectRatio="xMidYMid slice">
            <Line x1={-10} y1={14} x2={260} y2={10} stroke="#fff" strokeWidth={5} />
            <Line x1={-10} y1={38} x2={260} y2={35} stroke="#fff" strokeWidth={4} />
            <Line x1={60} y1={-10} x2={70} y2={80} stroke="#fff" strokeWidth={4} />
            <Line x1={110} y1={-5} x2={190} y2={75} stroke="#fff" strokeWidth={6} />
            <Line x1={210} y1={-10} x2={215} y2={80} stroke="#fff" strokeWidth={4} />
          </Svg>
          <View style={s.dot} />
          <View style={s.precise}>
            <Svg width={9} height={9} viewBox="0 0 24 24"><Path d="M21 3 3 10.5l7.5 3L13.5 21z" fill={BLUE} /></Svg>
            <Text style={s.preciseText}>Precise: On</Text>
          </View>
        </View>
        <View style={s.pill}><Text style={s.pillText}>Allow Once</Text></View>
        <View>
          <View style={s.pill}><Text style={s.pillText}>Allow While Using App</Text></View>
          <Animated.View pointerEvents="none" style={[s.ring, { opacity: pulse }]} />
          <Text style={s.finger}>👈</Text>
        </View>
        <View style={[s.pill, s.pillDont]}><Text style={s.pillText}>Don’t Allow</Text></View>
      </View>
    </View>
  );
}

const PILL = 32;
const s = StyleSheet.create({
  wrap: { gap: space.sm, alignItems: 'center' },
  alert: { width: 280, borderRadius: 28, backgroundColor: '#F7E96A', padding: 14, gap: 6 },
  icon: { width: 30, height: 30, borderRadius: 8, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14, lineHeight: 17, fontWeight: '600', color: '#000' },
  body: { fontSize: 11, lineHeight: 14, color: '#6F6A44' },
  map: { height: 48, borderRadius: 12, overflow: 'hidden', backgroundColor: '#F4F2E7' },
  dot: { position: 'absolute', left: '55%', top: 17, width: 14, height: 14, borderRadius: 7, backgroundColor: BLUE, borderWidth: 2, borderColor: '#fff' },
  precise: { position: 'absolute', left: 6, top: 6, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 },
  preciseText: { fontSize: 10, fontWeight: '600', color: BLUE },
  pill: { height: PILL, borderRadius: PILL / 2, backgroundColor: '#E0CD45', alignItems: 'center', justifyContent: 'center' },
  pillDont: { backgroundColor: '#9C987A' },
  pillText: { fontSize: 14, color: '#000' },
  ring: { position: 'absolute', top: -3, left: -3, right: -3, bottom: -3, borderRadius: PILL / 2 + 3, borderWidth: 3, borderColor: colors.ink },
  finger: { position: 'absolute', right: -44, top: 0, fontSize: 32, lineHeight: PILL },
});
