import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Body, brand, BurgerMark, Button, Gap, H2, Screen, Small } from '@/ui/kit';
import { colors, font, space } from '@/ui/theme';
import { WelcomeMap } from '@/ui/WelcomeMap';

// Step one of sign-in: the pitch, then one button to the sign-in options (bug report #38).
export default function SignIn() {
  return (
    <Screen fill edges={['top', 'bottom']}>
      {/* Same burger + wordmark, size and spot as Home's header (bug reports #29, #31). */}
      <View style={s.brandRow}>
        <BurgerMark />
        <Text style={s.name} adjustsFontSizeToFit numberOfLines={1}>{brand('McFarthest')}</Text>
      </View>
      {/* The map takes whatever height is left, so the screen fits one page (bug report #40). */}
      <View style={s.map}><WelcomeMap /></View>
      {/* Headline under the map, right above the pitch (bug reports #32, #33). */}
      <H2>In the lower 48, the furthest you can be from a McDonald's is 119.8 miles.</H2>
      <Body muted>
        Compete with your friends to see who spends the most time far away from McDonald's.
      </Body>
      <Body muted>
        Once a day at 1:20 PM, report your location and earn points per mile you are from the nearest McDonald's.
      </Body>
      {/* Extra room above the button, like Home's (bug report #40). */}
      <Gap size={space.sm} />
      <Button title="Get McFurthest" onPress={() => router.push('/sign-in-email')} />
      <Small>Not affiliated with or endorsed by McDonald's. Store locations are used only to measure distance.</Small>
    </Screen>
  );
}

const s = StyleSheet.create({
  map: { flex: 1, minHeight: 180 },
  // Mirrors Home's brandRow/wordmark exactly (bug report #31).
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  // DIN Condensed caps sit high in the line box: nudge down so they center on the burger (as on Home).
  name: { ...font.title, fontSize: 30, lineHeight: 34, marginTop: 6, color: colors.ink, flexShrink: 1 },
});
