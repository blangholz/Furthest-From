// Onboarding, as a plain ordered list of steps. Benjamin will wireframe and
// iterate on this flow, so each step is self-contained: reorder, add or drop
// steps by editing ONBOARDING_STEPS. A step calls next() when it's done.
//
// Every step renders through StepScreen, which pins the primary button to the
// same spot at the bottom of the screen on every step (with a reserved slot
// under it for an optional small "skip" link, so the primary never moves).
import * as Location from 'expo-location';
import * as Notifications_ from 'expo-notifications';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Pressable, ScrollView, Share, StyleSheet, Text,
  TextInput, View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import MapView, { Circle, Marker, type MapPressEvent } from 'react-native-maps';
import { api, errorText } from '@/lib/api';
import { config, features } from '@/lib/config';
import type { LatLon } from '@/lib/geo';
import { currentFix, readLocationAccess, type LocationAccess } from '@/lib/location';
import { notificationPermission, registerForPush } from '@/lib/notifications';
import { RULES } from '@/lib/rules';
import { BuzzingFries } from '@/ui/BuzzingFries';
import { DistanceDiagram } from '@/ui/DistanceDiagram';
import { Body, Button, Card, Small, Title } from '@/ui/kit';
import { capsNudge, colors, font, fonts, radius, space } from '@/ui/theme';
import { StepScreen, useFocusOnEnter, type Primary } from '@/ui/Steps';
import { LocationOffBody, locationOffPrimary } from '@/ui/LocationGate';
import { PermissionPrimer, primerSupported, type PrimerKind } from './PermissionPrimer';

export type StepProps = { next: () => void };
export type Step = { key: string; Component: (p: StepProps) => React.ReactElement };

/** Runs the iOS look-alike first (see PermissionPrimer), then the real prompt. */
function usePrimer(kind: PrimerKind, request: () => Promise<boolean>, after: (granted: boolean) => void) {
  const [visible, setVisible] = useState(false);
  const start = async () => {
    if (primerSupported) setVisible(true);
    else after(await request().catch(() => false));
  };
  const element = (
    <PermissionPrimer kind={kind} visible={visible} request={() => request().catch(() => false)}
      onDone={(g) => { setVisible(false); after(g); }} />
  );
  return { start, element };
}

// Name only. Usernames come back when friends ship (Decision #26): friends find
// each other by username, and nothing else uses it yet.
function Name({ next }: StepProps) {
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  useFocusOnEnter(field);
  const save = async () => {
    if (!displayName.trim() || busy) return;
    setBusy(true);
    try {
      await api.updateProfile({ displayName: displayName.trim() });
      next();
    } catch (e) {
      Alert.alert('Hmm', errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <StepScreen primary={{ title: 'Next', busy, disabled: !displayName.trim(), onPress: save }}>
      <Title>What should we call you?</Title>
      <TextInput ref={field} style={s.input} placeholder="Your name" value={displayName} onChangeText={setDisplayName} maxLength={40}
        autoFocus autoComplete="name" textContentType="name" returnKeyType="next" onSubmitEditing={save} />
      <Small>Shown on the leaderboard.</Small>
    </StepScreen>
  );
}

async function requestLocation(): Promise<boolean> {
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

function LocationStep({ next }: StepProps) {
  // 'blocked' (denied, iOS won't ask again) and 'services-off' can only be fixed in Settings,
  // so the step turns into the "Location is off" screen and points them there right away.
  const [state, setStateRaw] = useState<LocationAccess>('checking');
  const stateRef = useRef(state);
  const setState = (v: LocationAccess) => { stateRef.current = v; setStateRaw(v); };
  const moved = useRef(false);
  const go = () => {
    if (moved.current) return;
    moved.current = true;
    next();
  };

  const check = async () => {
    const was = stateRef.current;
    const now = await readLocationAccess().catch(() => 'ask' as const);
    setState(now);
    // Back from Settings with location turned on: carry on by itself.
    if ((was === 'blocked' || was === 'services-off') && now === 'granted') go();
  };

  // Only while this step is on screen: earlier steps stay mounted under later ones.
  useFocusEffect(useCallback(() => {
    moved.current = false;
    check();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check(); });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []));

  const primer = usePrimer('location', requestLocation, async (granted) => {
    const now = await readLocationAccess().catch(() => (granted ? 'granted' as const : 'blocked' as const));
    setState(now);
    if (now === 'granted') go();
  });

  if (state === 'blocked' || state === 'services-off') {
    return (
      <StepScreen primary={locationOffPrimary(state, check)}>
        <LocationOffBody access={state} />
      </StepScreen>
    );
  }

  const primary: Primary = state === 'granted' ? { title: 'Share location', onPress: go }
    : { title: 'Share location', disabled: state === 'checking', onPress: primer.start };

  return (
    <StepScreen primary={primary}>
      <Title>Location is how you play</Title>
      <DistanceDiagram />
      <Body>Your score is the distance from where you are to the nearest McDonald's, so McFarthest needs your location to work. It isn't optional: without it there's no game.</Body>
      {/* Bug report #86. */}
      <Body>Friends don't see your location, just how far you are from a McDonald's.</Body>
      <Small>It's only read while the app is open: to show your live distance, check in, or claim a spot. No background tracking.</Small>
      <Small>Your exact spot is used to work out the distance and then thrown away. It's never saved or shown to anyone.</Small>
      {primer.element}
    </StepScreen>
  );
}

const FALLBACK: LatLon = { lat: 39.5296, lon: -119.8138 }; // Reno, until we know better

function formatAddress(a: Location.LocationGeocodedAddress | undefined): string | null {
  if (!a) return null;
  const street = [a.streetNumber, a.street].filter(Boolean).join(' ') || a.name;
  return [street, a.city, a.region].filter(Boolean).join(', ') || null;
}

function HomePin({ next }: StepProps) {
  const map = useRef<MapView>(null);
  const [pin, setPin] = useState<LatLon | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);

  const moveTo = (p: LatLon, zoom = false) => {
    setPin(p);
    if (zoom) map.current?.animateToRegion({ latitude: p.lat, longitude: p.lon, latitudeDelta: 0.2, longitudeDelta: 0.2 }, 400);
  };

  // Show the map right away (bug report #71): the last known position is instant, Reno after a
  // second if there's none, then the accurate fix glides the pin over unless they've already
  // placed it themselves.
  const placed = useRef(false);
  useEffect(() => {
    let live = true;
    const first = (p: LatLon) => { if (live) setPin((cur) => cur ?? p); };
    Location.getLastKnownPositionAsync().then((f) => { if (f) first({ lat: f.coords.latitude, lon: f.coords.longitude }); }).catch(() => {});
    const t = setTimeout(() => first(FALLBACK), 1000);
    currentFix()
      .then((f) => { if (live && !placed.current) moveTo({ lat: f.lat, lon: f.lon }, true); })
      .catch(() => first(FALLBACK));
    return () => { live = false; clearTimeout(t); };
  }, []);

  // Name the pinned spot so they can confirm it's really home.
  useEffect(() => {
    if (!pin) return;
    let live = true;
    setLabel(null);
    Location.reverseGeocodeAsync({ latitude: pin.lat, longitude: pin.lon })
      .then((r) => { if (live) setLabel(formatAddress(r[0])); })
      .catch(() => {});
    return () => { live = false; };
  }, [pin]);

  const search = async () => {
    const q = query.trim();
    if (!q || searching) return;
    setSearching(true);
    try {
      const [hit] = await Location.geocodeAsync(q);
      if (!hit) Alert.alert("Couldn't find that", 'Try adding the city or ZIP code.');
      else { placed.current = true; moveTo({ lat: hit.latitude, lon: hit.longitude }, true); }
    } catch {
      Alert.alert("Couldn't find that", 'Try adding the city or ZIP code.');
    } finally {
      setSearching(false);
    }
  };

  const useHere = () => currentFix().then((f) => (placed.current = true, moveTo({ lat: f.lat, lon: f.lon }, true))).catch(() => {
    Alert.alert('No location yet', "We couldn't get a fix. Search for your address instead.");
  });

  const save = async () => {
    if (!pin) return;
    setBusy(true);
    try {
      await api.setHome(pin.lat, pin.lon);
      next();
    } catch (e) {
      Alert.alert('Hmm', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StepScreen primary={{ title: 'Set home here', busy, disabled: !pin, onPress: save }}>
      <Title>Where's home?</Title>
      <Body>Check-ins within {RULES.homeRadiusMi} miles of home score zero. Only you can see it, and it stays put for the season.</Body>
      <View style={s.searchRow}>
        <TextInput style={[s.input, { flex: 1 }]} placeholder="Search your home address" value={query} onChangeText={setQuery}
          autoComplete="street-address" textContentType="fullStreetAddress" returnKeyType="search" onSubmitEditing={search} />
        <Pressable style={s.searchBtn} onPress={search} disabled={!query.trim() || searching} accessibilityRole="button" accessibilityLabel="Search">
          {searching ? <ActivityIndicator color={colors.bg} /> : <Text style={s.searchBtnText}>Find</Text>}
        </Pressable>
      </View>
      <View style={s.map}>
        {pin ? (
          <MapView ref={map} style={{ flex: 1 }} initialRegion={{ latitude: pin.lat, longitude: pin.lon, latitudeDelta: 0.25, longitudeDelta: 0.25 }}
            onPress={(e: MapPressEvent) => (placed.current = true, moveTo({ lat: e.nativeEvent.coordinate.latitude, lon: e.nativeEvent.coordinate.longitude }))}>
            <Marker coordinate={{ latitude: pin.lat, longitude: pin.lon }} draggable
              onDragEnd={(e) => { placed.current = true; moveTo({ lat: e.nativeEvent.coordinate.latitude, lon: e.nativeEvent.coordinate.longitude }); }} />
            <Circle center={{ latitude: pin.lat, longitude: pin.lon }} radius={RULES.homeRadiusMi * 1609.344}
              strokeColor={colors.bg} fillColor="rgba(238,210,2,0.2)" />
          </MapView>
        ) : null}
      </View>
      <Small>{label ? `Pin: ${label}` : 'Tap the map or drag the pin to fine-tune.'}</Small>
      <Pressable onPress={useHere} hitSlop={8} accessibilityRole="button">
        <Text style={s.link}>Use my current location</Text>
      </Pressable>
    </StepScreen>
  );
}

async function requestNotifications(): Promise<boolean> {
  return notificationPermission(true);
}

function Notifications({ next }: StepProps) {
  const finish = async (granted: boolean) => {
    if (granted) await registerForPush().catch(() => {});
    next();
  };
  const primer = usePrimer('notifications', requestNotifications, finish);
  // Already allowed (or already denied, so iOS won't show its alert): skip the preview.
  const start = async () => {
    const cur = await Notifications_.getPermissionsAsync();
    if (cur.granted || !cur.canAskAgain) finish(cur.granted);
    else primer.start();
  };
  return (
    <StepScreen primary={{ title: 'Turn on notifications', onPress: start }} skip={{ title: 'Not now', onPress: next }}>
      <Title>We need to buzz you</Title>
      <BuzzingFries />
      <Body>The game runs on one check-in a day. At 1:20 PM, wherever you are, your phone buzzes and you have an hour to check in.</Body>
      {/* Fine print in the same small text as the location step's notes (bug report #56). */}
      <Small>To play, McFarthest has to be able to send you that alert. Miss it and you score nothing that day.{features.friends ? " You'll also hear when a friend checks in a big one." : ''}</Small>
      {primer.element}
    </StepScreen>
  );
}

function Friends({ next }: StepProps) {
  const [username, setUsername] = useState('');
  const invite = async () => {
    try {
      const code = await api.createInvite();
      await Share.share({ message: `Play McFarthest with me: ${config.webUrl}/i/${code}` });
    } catch (e) {
      Alert.alert('Hmm', errorText(e));
    }
  };
  return (
    <StepScreen primary={{ title: 'Start playing', onPress: next }}>
      <Title>Bring your friends</Title>
      <Body>McFarthest is better with friends. Send an invite link or add someone by username.</Body>
      <Button title="Share an invite link" kind="secondary" onPress={invite} />
      <Card>
        <TextInput style={s.input} placeholder="Friend's username" autoCapitalize="none" value={username} onChangeText={setUsername} />
        <Button title="Send request" kind="quiet" disabled={username.length < 3} onPress={async () => {
          try {
            await api.requestFriend(username);
            Alert.alert('Sent', `Friend request sent to ${username}.`);
            setUsername('');
          } catch (e) {
            Alert.alert('Hmm', errorText(e));
          }
        }} />
      </Card>
    </StepScreen>
  );
}

export const ONBOARDING_STEPS: Step[] = [
  { key: 'name', Component: Name },
  { key: 'location', Component: LocationStep },
  { key: 'home', Component: HomePin },
  { key: 'notifications', Component: Notifications },
  ...(features.friends ? [{ key: 'friends', Component: Friends }] : []),
];

const s = StyleSheet.create({
  input: { borderWidth: 1, borderColor: colors.ink, borderRadius: radius.sm, padding: space.md, fontSize: 17, ...fonts.input },
  searchRow: { flexDirection: 'row', gap: space.sm },
  searchBtn: { backgroundColor: colors.ink, paddingHorizontal: space.lg, justifyContent: 'center', minWidth: 64, alignItems: 'center' },
  searchBtnText: { ...fonts.condensed, color: colors.bg, fontSize: 21, letterSpacing: 1, ...capsNudge(21) },
  map: { height: 300, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.ink },
  link: { ...font.body, color: colors.ink, textDecorationLine: 'underline', paddingVertical: space.xs },
});
