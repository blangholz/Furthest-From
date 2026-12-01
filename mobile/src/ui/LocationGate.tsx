// "Location is off": the one thing you see when McFarthest can't read your location.
// Onboarding switches to it the moment location is denied, and once you're in the app it
// covers every screen until location is back on. There's no game without location, so the
// only way forward is fixing it in Settings (or answering the iOS alert, if it can still ask).
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { useLocationAccess, type LocationAccess } from '@/lib/location';
import { DistanceDiagram } from './DistanceDiagram';
import { Body, Card, Small, Title } from './kit';
import { StepScreen, type Primary } from './Steps';
import { colors, space } from './theme';

type Off = Exclude<LocationAccess, 'checking' | 'granted'>;

const STEPS: Record<Off, string[]> = {
  blocked: [
    'Tap Open Settings below.',
    'Tap Location.',
    'Choose "While Using the App" and keep Precise Location on.',
    'Come back here. The game picks up by itself.',
  ],
  'services-off': [
    'Open the Settings app.',
    'Go to Privacy & Security, then Location Services.',
    'Turn Location Services on.',
    'Come back here. The game picks up by itself.',
  ],
  ask: [
    'Tap Share location below.',
    'Choose "Allow While Using App".',
  ],
};

/** The body of the screen, for use inside a StepScreen (onboarding) or the full-screen gate. */
export function LocationOffBody({ access }: { access: Off }) {
  return (
    <>
      <Title>{access === 'ask' ? 'McFarthest needs your location' : 'Location is off'}</Title>
      <DistanceDiagram />
      <Body>Your score is the distance from where you are to the nearest McDonald's. Without your location there's no game, so this is the one thing to fix.</Body>
      <Card label="How to turn it on">
        {STEPS[access].map((line, i) => (
          <View key={i} style={s.step}>
            <Body>{`${i + 1}.`}</Body>
            <View style={{ flex: 1 }}><Body>{line}</Body></View>
          </View>
        ))}
      </Card>
      <Small>It's only read while the app is open. Your exact spot is used for the distance and then thrown away.</Small>
    </>
  );
}

/** The pinned button for each case. `asked` runs after the iOS alert closes. */
export function locationOffPrimary(access: Off, asked: () => void): Primary {
  if (access === 'ask') {
    return { title: 'Share location', onPress: () => { Location.requestForegroundPermissionsAsync().catch(() => {}).finally(asked); } };
  }
  return { title: 'Open Settings', onPress: () => { Linking.openSettings().catch(() => {}); } };
}

// DEV: lets testers see the gate without turning their own location off.
let previewOn = false;
const listeners = new Set<(on: boolean) => void>();
export function previewLocationGate(on: boolean) {
  previewOn = on;
  listeners.forEach((l) => l(on));
}

/** Covers the whole app while location is off. Renders nothing once it's on. */
export function LocationGate({ enabled }: { enabled: boolean }) {
  const { access, recheck } = useLocationAccess(enabled);
  const [preview, setPreview] = useState(previewOn);
  useEffect(() => {
    listeners.add(setPreview);
    return () => { listeners.delete(setPreview); };
  }, []);

  const shown: Off | null = preview ? 'blocked'
    : enabled && access !== 'checking' && access !== 'granted' ? access : null;
  if (!shown) return null;
  const primary = preview
    ? { title: 'Close preview', onPress: () => previewLocationGate(false) }
    : locationOffPrimary(shown, recheck);
  return (
    <SafeAreaView style={[StyleSheet.absoluteFill, s.gate]} edges={['top', 'bottom']}>
      <StepScreen primary={primary}>
        <LocationOffBody access={shown} />
      </StepScreen>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  gate: { backgroundColor: colors.bg },
  step: { flexDirection: 'row', gap: space.sm },
});
