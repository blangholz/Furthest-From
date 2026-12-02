// Full-size look-alikes of the iOS 26 location and notifications alerts, shown
// just before the real ones (Decisions #29, #54, #55). Each sits where iOS draws
// the real alert, a finger points at the button to tap ("Allow While Using App"
// / "Allow"), and tapping an allow button opens the real alert in the same
// spot, so the player's thumb is already on the right button. "Don't Allow"
// just closes the preview.
//
// The location map is a made-up neighbourhood: we don't have their location yet.
// iOS only: Android's dialogs look different, so there we go straight to the
// real prompt. The small caption above the card keeps it clear this is a
// preview (App Review rejects primers that pass themselves off as the system
// alert).
import { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { fonts } from '@/ui/theme';

const APP = 'McFarthest';
// Same text as NSLocationWhenInUseUsageDescription in app.json.
const LOCATION_REASON =
  "McFarthest uses your location to measure how far you are from the nearest McDonald's. Your exact location is never shown to anyone.";

export const primerSupported = Platform.OS === 'ios';

export type PrimerKind = 'location' | 'notifications';

/**
 * Shows the preview. "Allow While Using App" / "Allow Once" call `request`
 * (which opens the real system alert on top), wait for it, then `onDone`.
 * "Don't Allow" calls `onCancel` without asking iOS.
 */
export function PermissionPrimer({ kind, visible, request, onDone, onCancel }: {
  kind: PrimerKind;
  visible: boolean;
  request: () => Promise<boolean>;
  onDone: (granted: boolean) => void;
  onCancel: () => void;
}) {
  const { width: W } = useWindowDimensions();
  const cardW = Math.min(Math.round(W * 0.8), 340);
  const [asking, setAsking] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const nudge = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    setAsking(false);
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(nudge, { toValue: 1, duration: 450, useNativeDriver: true }),
      Animated.timing(nudge, { toValue: 0, duration: 450, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [visible, fade, nudge]);

  const allow = async () => {
    if (asking) return;
    setAsking(true);
    // The real alert draws on top of ours; hide ours so they don't stack.
    Animated.timing(fade, { toValue: 0, duration: 150, useNativeDriver: true }).start();
    let granted = false;
    try {
      granted = await request();
    } finally {
      onDone(granted);
    }
  };

  const finger = { transform: [{ translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [-6, 2] }) }] };

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={onCancel}>
      <Animated.View style={[StyleSheet.absoluteFill, s.dim, { opacity: fade }]}>
        <View style={s.center}>
          <Text style={s.caption}>iOS will ask next</Text>
          {kind === 'location' ? (
            <View style={[s.card, { width: cardW }]}>
              <View style={s.head}>
                <LocationIcon />
                <Text style={[s.title, { marginTop: 22 }]}>Allow “{APP}” to use your location?</Text>
                <Text style={s.msg}>{LOCATION_REASON}</Text>
              </View>
              <FakeMap width={cardW - 32} />
              <View style={s.buttons}>
                <AlertButton label="Allow Once" onPress={allow} />
                <AlertButton label="Allow While Using App" onPress={allow} finger={finger} />
                <AlertButton label="Don’t Allow" onPress={onCancel} style={s.btnDont} />
              </View>
            </View>
          ) : (
            <View style={[s.card, { width: cardW }]}>
              <View style={s.head}>
                <Text style={s.title}>“{APP}” Would Like to Send You Notifications</Text>
                <Text style={s.msg}>Notifications may include alerts, sounds, and icon badges. These can be configured in Settings.</Text>
              </View>
              <View style={s.buttons}>
                <AlertButton label="Allow" onPress={allow} finger={finger} style={s.btnGrey} />
                <AlertButton label="Allow in Scheduled Summary" onPress={allow} />
                <AlertButton label="Don’t Allow" onPress={onCancel} style={s.btnBlue} textStyle={s.btnBlueText} />
              </View>
            </View>
          )}
        </View>
      </Animated.View>
    </Modal>
  );
}

type FingerStyle = { transform: { translateX: Animated.AnimatedInterpolation<number> }[] };

function AlertButton({ label, onPress, finger, style, textStyle }: {
  label: string;
  onPress: () => void;
  finger?: FingerStyle;
  style?: object;
  textStyle?: object;
}) {
  return (
    <View>
      <Pressable onPress={onPress} style={({ pressed }) => [s.btn, style, pressed && s.pressed]}
        accessibilityRole="button" accessibilityLabel={label}>
        <Text style={[s.btnText, textStyle]} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
      </Pressable>
      {finger ? <Animated.Text pointerEvents="none" style={[s.finger, finger]}>👉</Animated.Text> : null}
    </View>
  );
}

// Blue rounded square with the location arrow and a small "hand" badge, like
// the icon iOS 26 puts on its location alert.
function LocationIcon() {
  return (
    <Svg width={74} height={70} viewBox="0 0 74 70">
      <Rect x={0} y={0} width={64} height={64} rx={16} fill="#3D8EF7" />
      <Path d="M48 15 L17 29 L31 33 L35 47 Z" fill="#fff" strokeLinejoin="round" stroke="#fff" strokeWidth={2} />
      <Rect x={42} y={38} width={32} height={32} rx={9} fill="#2F7FEA" stroke="#F2E36C" strokeWidth={2.5} />
      <G fill="#fff">
        <Rect x={50} y={45} width={3.2} height={12} rx={1.6} />
        <Rect x={54.2} y={43} width={3.2} height={14} rx={1.6} />
        <Rect x={58.4} y={44} width={3.2} height={13} rx={1.6} />
        <Rect x={62.6} y={46.5} width={3.2} height={11} rx={1.6} />
        <Rect x={50} y={53} width={15.8} height={10} rx={4.5} />
        <Rect x={45.5} y={52} width={3.2} height={8} rx={1.6} transform="rotate(-35 47 56)" />
      </G>
    </Svg>
  );
}

// A made-up street grid with a blue "you are here" dot. Not their real
// surroundings: we don't have a location until they say yes.
function FakeMap({ width }: { width: number }) {
  const h = 180;
  const label = { fill: '#6B6B6B', fontSize: 11, fontWeight: '600' as const, letterSpacing: 1 };
  return (
    <View style={[s.map, { width, height: h }]}>
      <Svg width={width} height={h} viewBox={`0 0 300 ${h}`} preserveAspectRatio="xMidYMid slice">
        <Rect x={0} y={0} width={300} height={h} fill="#EFECE3" />
        {/* Blocks with a hint of buildings. */}
        <Rect x={8} y={60} width={70} height={42} fill="#E7E3D8" />
        <Rect x={200} y={20} width={60} height={50} fill="#E7E3D8" />
        <Rect x={95} y={120} width={58} height={50} fill="#E7E3D8" />
        <Rect x={232} y={150} width={16} height={12} fill="#CFE3C4" />
        <G stroke="#FFFFFF" strokeLinecap="round">
          {/* Main streets. */}
          <Line x1={-10} y1={52} x2={310} y2={52} strokeWidth={9} />
          <Line x1={-10} y1={112} x2={160} y2={112} strokeWidth={7} />
          <Line x1={86} y1={-10} x2={86} y2={190} strokeWidth={7} />
          <Line x1={268} y1={-10} x2={268} y2={190} strokeWidth={8} />
          <Line x1={130} y1={40} x2={240} y2={190} strokeWidth={9} />
          {/* Side streets. */}
          <Line x1={30} y1={52} x2={30} y2={190} strokeWidth={4} />
          <Line x1={190} y1={-10} x2={190} y2={52} strokeWidth={4} />
          <Line x1={230} y1={-10} x2={230} y2={190} strokeWidth={4} />
          <Line x1={86} y1={150} x2={160} y2={150} strokeWidth={4} />
          <Line x1={230} y1={92} x2={310} y2={92} strokeWidth={4} />
        </G>
        <SvgText x={100} y={46} {...label}>MAPLE AVE</SvgText>
        <SvgText x={40} y={107} {...label}>CEDAR ST</SvgText>
        <SvgText {...label} x={0} y={0} transform="translate(178 100) rotate(54)">ORCHARD DR</SvgText>
        <SvgText {...label} x={0} y={0} transform="translate(276 120) rotate(90)">ELM AVE</SvgText>
        <SvgText {...label} x={0} y={0} transform="translate(22 170) rotate(-90)">BIRCH LN</SvgText>
        {/* You are here. */}
        <Circle cx={160} cy={82} r={26} fill="#3D8EF7" opacity={0.15} />
        <Circle cx={160} cy={82} r={10} fill="#fff" />
        <Circle cx={160} cy={82} r={7.5} fill="#2F7FEA" />
      </Svg>
      <View style={s.precise}>
        <Svg width={13} height={13} viewBox="0 0 24 24">
          <Path d="M21 3 L3 10.5 L11 13 L13.5 21 Z" fill="#1F7AF0" />
        </Svg>
        <Text style={s.preciseText}>Precise: On</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  dim: { backgroundColor: 'rgba(40,34,0,0.22)' },
  // iOS centres its alerts on the screen, so the preview does too.
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  caption: {
    position: 'absolute', top: 58, left: 24, right: 24, textAlign: 'center',
    color: 'rgba(20,18,10,0.7)', fontSize: 13, ...fonts.alternate, letterSpacing: 1, textTransform: 'uppercase',
  },
  card: {
    backgroundColor: '#F2E36C', borderRadius: 36, paddingBottom: 16,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.7)',
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 10 },
  },
  head: { paddingHorizontal: 26, paddingTop: 26 },
  // System font on purpose: it has to match the real alert (Decision #29/#46).
  title: { fontSize: 21, fontWeight: '600', color: '#000', lineHeight: 26 },
  msg: { marginTop: 10, fontSize: 17, color: 'rgba(70,64,30,0.62)', lineHeight: 23 },
  map: { marginTop: 22, alignSelf: 'center', borderRadius: 22, overflow: 'hidden' },
  precise: {
    position: 'absolute', top: 10, left: 10, flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 11, paddingVertical: 6,
  },
  preciseText: { fontSize: 15, color: '#1F7AF0', fontWeight: '600' },
  buttons: { marginTop: 24, paddingHorizontal: 16, gap: 9 },
  btn: { height: 48, borderRadius: 24, paddingHorizontal: 14, backgroundColor: 'rgba(120,100,0,0.13)', alignItems: 'center', justifyContent: 'center' },
  btnDont: { backgroundColor: 'rgba(60,56,30,0.42)' },
  btnGrey: { backgroundColor: 'rgba(90,85,60,0.28)' },
  btnBlue: { backgroundColor: '#3A84EE' },
  btnBlueText: { color: '#fff' },
  pressed: { opacity: 0.6 },
  btnText: { fontSize: 19, color: '#000', fontWeight: '500' },
  finger: { position: 'absolute', left: -44, top: 4, fontSize: 34 },
});
