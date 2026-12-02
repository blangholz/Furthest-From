// A heads-up card shown just before the iOS location and notifications alerts
// (Decisions #29, #54, #55, #56). It's in McFarthest's own style (yellow, ink
// outline, DIN caps) and says outright that iOS asks next, so nobody mistakes it
// for the real alert (a tester did with the iOS look-alike).
//
// Its buttons keep the iOS labels and order, and the card is placed so the
// button the finger points at sits exactly where iOS draws that button
// ("Allow While Using App" / "Allow"). Tapping an allow button opens the real
// alert, and the player's thumb is already on the right spot. "Don't Allow"
// just closes the card.
//
// The location map is a made-up neighbourhood: we don't have their location yet.
// iOS only: Android's dialogs look different, so there we go straight to the
// real prompt.
import { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Svg, { G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { brand } from '@/ui/kit';
import { capsNudge, colors, fonts } from '@/ui/theme';

export const primerSupported = Platform.OS === 'ios';

export type PrimerKind = 'location' | 'notifications';

// Where iOS 26 draws the button we point at, as the distance of its centre
// below the screen's centre. Measured on an iPhone 17 Pro (402 x 874pt) from
// screenshots of the real alerts: "Allow While Using App" centre at 706pt,
// "Allow" (notifications) at 493pt. iOS centres its alerts, so the offset
// carries over to other screen heights.
const TARGET_BELOW_CENTER: Record<PrimerKind, number> = { location: 269, notifications: 56 };
// The real alert is 80% of the screen width (max 340), with buttons 16pt in.
const cardWidth = (w: number) => Math.min(Math.round(w * 0.8), 340);
const PAD = 16;

/**
 * Shows the card. The allow buttons call `request` (which opens the real
 * system alert), wait for it, then `onDone`. "Don't Allow" calls `onCancel`.
 */
export function PermissionPrimer({ kind, visible, request, onDone, onCancel }: {
  kind: PrimerKind;
  visible: boolean;
  request: () => Promise<boolean>;
  onDone: (granted: boolean) => void;
  onCancel: () => void;
}) {
  const { width: W, height: H } = useWindowDimensions();
  const cardW = cardWidth(W);
  const [asking, setAsking] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const nudge = useRef(new Animated.Value(0)).current;
  // Where the target button sits inside the card, so the card can be moved to
  // put it on top of the real one.
  const [btnsY, setBtnsY] = useState<number | null>(null);
  const [target, setTarget] = useState<{ y: number; h: number } | null>(null);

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

  const measured = btnsY != null && target != null;
  const targetCenter = H / 2 + TARGET_BELOW_CENTER[kind];
  const top = measured ? Math.max(48, targetCenter - (btnsY + target.y + target.h / 2)) : 0;

  const finger = { transform: [{ translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [-6, 2] }) }] };
  const onTarget = (e: LayoutChangeEvent) => setTarget({ y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height });
  const pointer = <Animated.Text pointerEvents="none" style={[s.finger, finger]}>👉</Animated.Text>;

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={onCancel}>
      <Animated.View style={[StyleSheet.absoluteFill, s.dim, { opacity: fade }]}>
        <View style={[s.card, { width: cardW, left: (W - cardW) / 2, top, opacity: measured ? 1 : 0 }]}>
          <View style={s.tag}>
            <Text style={s.tagText}>Heads up</Text>
            <Text style={s.tagText}>Not the real one</Text>
          </View>
          {kind === 'location' ? (
            <>
              <Text style={s.title}>iOS will ask for your location next</Text>
              <Text style={s.body}>When it pops up, tap <Text style={s.u}>Allow While Using App</Text>. Your exact spot is never saved or shown to anyone.</Text>
              <FakeMap width={cardW - PAD * 2} />
            </>
          ) : (
            <>
              <Text style={s.title}>iOS will ask to send you notifications next</Text>
              <Text style={s.body}>When it pops up, tap <Text style={s.u}>Allow</Text>. That's how the daily buzz reaches you.</Text>
            </>
          )}
          <View style={s.buttons} onLayout={(e) => setBtnsY(e.nativeEvent.layout.y)}>
            {kind === 'location' ? (
              <>
                <PrimerButton label="Allow once" onPress={allow} />
                <View onLayout={onTarget}><PrimerButton label="Allow while using app" onPress={allow} solid />{pointer}</View>
              </>
            ) : (
              <>
                <View onLayout={onTarget}><PrimerButton label="Allow" onPress={allow} solid />{pointer}</View>
                <PrimerButton label="Allow in scheduled summary" onPress={allow} />
              </>
            )}
            <PrimerButton label="Don't allow" onPress={onCancel} quiet />
          </View>
        </View>
      </Animated.View>
    </Modal>
  );
}

function PrimerButton({ label, onPress, solid, quiet }: { label: string; onPress: () => void; solid?: boolean; quiet?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [s.btn, solid && s.btnSolid, quiet && s.btnQuiet, pressed && { opacity: 0.7 }]}>
      <Text style={[s.btnText, solid && { color: colors.bg }, quiet && s.btnQuietText]} numberOfLines={1} adjustsFontSizeToFit>
        {brand(label)}
      </Text>
    </Pressable>
  );
}

// A made-up street grid in ink, with the crosshair marker. Not their real
// surroundings: we don't have a location until they say yes.
function FakeMap({ width }: { width: number }) {
  const h = 150;
  const label = { fill: colors.muted, fontSize: 9, fontWeight: '700' as const, letterSpacing: 1, fontFamily: 'DIN Alternate' };
  return (
    <View style={[s.map, { width, height: h }]}>
      <Svg width={width - 2} height={h - 2} viewBox="0 0 300 150" preserveAspectRatio="xMidYMid slice">
        <G fill={colors.ink} opacity={0.08}>
          <Rect x={6} y={54} width={66} height={36} />
          <Rect x={190} y={10} width={26} height={28} />
          <Rect x={92} y={108} width={50} height={14} />
        </G>
        <G stroke={colors.ink} fill="none">
          <Path d="M-5 44H305M-5 98H150M80 -5V155M262 -5V155M120 34L220 160" strokeWidth={2.5} />
          <Path d="M28 44V155M180 -5V44M222 -5V155M80 128H150M222 80H305" strokeWidth={1} />
        </G>
        <SvgText x={94} y={39} {...label}>MAPLE AVE</SvgText>
        <SvgText x={34} y={93} {...label}>CEDAR ST</SvgText>
        <SvgText {...label} x={0} y={0} transform="translate(170 86) rotate(52)">ORCHARD DR</SvgText>
        <SvgText {...label} x={0} y={0} transform="translate(268 100) rotate(90)">ELM AVE</SvgText>
        <G stroke={colors.ink} strokeWidth={2}>
          <Line x1={150} y1={56} x2={150} y2={96} />
          <Line x1={130} y1={76} x2={170} y2={76} />
        </G>
        <Rect x={144} y={70} width={12} height={12} fill={colors.bg} stroke={colors.ink} strokeWidth={2} />
        <SvgText x={160} y={68} fill={colors.ink} fontSize={13} fontWeight="700" letterSpacing={1} fontFamily="DIN Condensed">YOU</SvgText>
      </Svg>
    </View>
  );
}

const s = StyleSheet.create({
  dim: { backgroundColor: 'rgba(26,26,20,0.55)' },
  card: { position: 'absolute', backgroundColor: colors.bg, borderWidth: 2, borderColor: colors.ink, padding: PAD },
  tag: { flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 8, borderBottomWidth: 1, borderColor: colors.ink },
  tagText: { ...fonts.alternate, fontSize: 12, letterSpacing: 1.5, color: colors.muted },
  title: { ...fonts.condensed, fontSize: 30, lineHeight: 31, letterSpacing: 1, color: colors.ink, marginTop: 14 },
  body: { ...fonts.alternate, fontSize: 14, lineHeight: 19, letterSpacing: 0.4, color: colors.ink, marginTop: 10 },
  u: { textDecorationLine: 'underline' },
  map: { marginTop: 14, borderWidth: 1, borderColor: colors.ink, overflow: 'hidden' },
  // Same height and gap as the iOS 26 alert's buttons, so the target lines up.
  buttons: { marginTop: 16, gap: 9 },
  btn: { height: 48, borderWidth: 1, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  btnSolid: { backgroundColor: colors.ink },
  btnQuiet: { borderColor: 'transparent', height: 38 },
  btnText: { ...fonts.condensed, fontSize: 19, letterSpacing: 1.5, color: colors.ink, ...capsNudge(19) },
  btnQuietText: { color: colors.muted, fontSize: 16 },
  finger: { position: 'absolute', left: -46, top: 5, fontSize: 32 },
});
