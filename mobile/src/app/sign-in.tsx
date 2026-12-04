import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { brand, BurgerMark, Button, H2, Screen, Small } from '@/ui/kit';
import { colors, font, space } from '@/ui/theme';
import { PinDropDemo } from '@/ui/PinDropDemo';
import { LeaderboardDemo } from '@/ui/LeaderboardDemo';
import { WelcomeMap } from '@/ui/WelcomeMap';

// The pitch before sign-in, as three slides (bug report #42): the record map, then one
// point per slide. Each slide is its own pushed screen (/sign-in?slide=N), so swipe-back
// works; the last one's button opens the sign-in options (sign-in-email, #38).
// Every slide fits one screen with the button in the same spot (#40).
const SLIDES = [
  "In the lower 48, the furthest you can get from a McDonald's is 119.8 miles.",
  "Compete with your friends to see who spends the most time furthest from McDonald's.",
  "Once a day at 1:20 PM, report your location and earn points per mile for how far you are from a McDonald's.",
];

export default function SignIn() {
  const { slide } = useLocalSearchParams<{ slide?: string }>();
  const i = Math.min(SLIDES.length - 1, Math.max(0, Number(slide) || 0));
  const last = i === SLIDES.length - 1;
  const next = () => (last ? router.push('/sign-in-email') : router.push({ pathname: '/sign-in', params: { slide: String(i + 1) } }));

  return (
    <Screen fill edges={['top', 'bottom']}>
      <View style={s.progress}>
        {SLIDES.map((_, j) => <View key={j} style={[s.bar, { height: j <= i ? 4 : 1 }]} />)}
      </View>
      {/* Same burger + wordmark, size and spot as Home's header (bug reports #29, #31). */}
      <View style={s.brandRow}>
        <BurgerMark />
        <Text style={s.name} adjustsFontSizeToFit numberOfLines={1}>{brand('McFarthest')}</Text>
      </View>
      {i === 0 ? (
        <>
          {/* The map takes whatever height is left (bug report #40). */}
          <View style={s.map}><WelcomeMap /></View>
          <H2>{SLIDES[0]}</H2>
        </>
      ) : (
        <>
          {/* A picture per slide: friends overtaking on the board, then a pin dropping on the record spot (bug report #49). */}
          <View style={s.picture}>{i === 1 ? <LeaderboardDemo /> : <PinDropDemo />}</View>
          <H2>{SLIDES[i]}</H2>
          {/* Under the check-in slide, where location comes up (bug reports #87, #92). */}
          {last ? <Small>Your location is never shared.</Small> : null}
        </>
      )}
      {/* Extra room above the button, like Home's (bug report #40). */}
      <View style={{ height: space.sm }} />
      <Button title={last ? 'Get McFurthest' : 'Next'} onPress={next} />
      {/* The disclaimer shows on slide 1 only; later slides keep its space, invisible, so the
          button stays in exactly the same spot on every slide (bug report #46). */}
      <View style={i > 0 && s.hidden} importantForAccessibility={i > 0 ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={i > 0}>
        <Small>Not affiliated with or endorsed by McDonald's. Store locations are used only to measure distance.</Small>
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6 },
  bar: { flex: 1, alignSelf: 'center', backgroundColor: colors.ink },
  map: { flex: 1, minHeight: 180 },
  picture: { flex: 1, justifyContent: 'center' },
  hidden: { opacity: 0 },
  // Mirrors Home's brandRow/wordmark exactly (bug report #31).
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  // DIN Condensed caps sit high in the line box: nudge down so they center on the burger (as on Home).
  name: { ...font.title, fontSize: 30, lineHeight: 34, marginTop: 6, color: colors.ink, flexShrink: 1 },
});
