import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, Polyline } from 'react-native-maps';
import { api, errorText, type Spot } from '@/lib/api';
import { features } from '@/lib/config';
import { openDirections } from '@/lib/directions';
import { formatFeet, formatMiles, haversineMi, miToFt, type LatLon } from '@/lib/geo';
import { currentFix, useLiveLocation } from '@/lib/location';
import { submitOrQueue, usePending } from '@/lib/offline-queue';
import { RULES } from '@/lib/rules';
import { refreshStatus } from '@/lib/status';
import { storeIndex } from '@/lib/stores';
import { BackTitle, Body, Button, Card, H2, Label, Loading, Pill, Screen, Small, Title } from '@/ui/kit';
import { formatLatLon } from '@/ui/format';
import { colors, radius } from '@/ui/theme';

export default function SpotScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [spot, setSpot] = useState<Spot | null>(null);
  const [busy, setBusy] = useState(false);
  const { pos } = useLiveLocation(true);
  const pending = usePending();

  // Offline, api.spots() answers with the last list saved on this phone.
  const load = () => api.spots().then((l) => setSpot(l.find((s) => String(s.id) === id) ?? null)).catch(() => {});
  useEffect(() => {
    load();
  }, [id]);

  if (!spot) return <Screen><Loading /></Screen>;
  // The nearest McDonald's, shown on the map with a dashed line to the spot (bug report #94).
  const nearest = storeIndex().nearest(spot);
  const ft = pos ? miToFt(haversineMi(pos, spot)) : null;
  const inRange = ft != null && ft <= RULES.claimRadiusFt;
  const name = spot.kind === 'top100' ? `Top 100 #${spot.rank}` : spot.stateName;
  // Ticked here with no service: saved on the phone until it can be sent.
  const waiting = pending.find((p) => p.kind === 'extreme' && p.extremeId === spot.id);

  const claim = async () => {
    setBusy(true);
    try {
      const fix = await currentFix();
      const out = await submitOrQueue({ lat: fix.lat, lon: fix.lon, kind: 'extreme', extremeId: spot.id });
      if (out.queued) {
        Alert.alert('Tick saved', `No service here, so ${name} is saved on your phone with the time and place. It goes in when you're back in service. Keep McFarthest on this phone until then.`);
        return;
      }
      const r = out.result;
      Alert.alert('Ticked!', `${name}: ${formatMiles(r.distanceMi)} miles from the nearest McDonald's.${features.friends ? ' Your friends have been told.' : ''}`);
      await Promise.all([load(), refreshStatus()]);
    } catch (e) {
      Alert.alert('Not ticked', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <BackTitle onBack={() => router.back()}>{name}</BackTitle>
      {spot.kind === 'top100' ? <Body muted>{spot.stateName}</Body> : null}
      {spot.claimed ? <Pill text={`Ticked ${new Date(spot.claimedAt!).toLocaleDateString()}`} />
        : waiting ? <Pill text={`Ticked ${new Date(waiting.loggedAt).toLocaleDateString()} · waiting for service`} /> : null}
      <Card label="Miles from the nearest McDonald's">
        <H2>{formatMiles(spot.distanceMi)} mi</H2>
        {spot.land ? <Small>On {spot.land.replace(/ \((\w+), OA\)$/, ' ($1)')}</Small> : null}
        <Label>{formatLatLon(spot)}</Label>
      </Card>
      <View style={s.map}>
        <MapView style={{ flex: 1 }} showsUserLocation mapType="hybrid"
          initialRegion={regionFor(spot, nearest?.store ?? null)}>
          {nearest ? (
            <>
              <Polyline coordinates={[{ latitude: spot.lat, longitude: spot.lon }, { latitude: nearest.store.lat, longitude: nearest.store.lon }]}
                strokeColor={colors.bg} strokeWidth={2} lineDashPattern={[8, 6]} />
              <Marker coordinate={{ latitude: nearest.store.lat, longitude: nearest.store.lon }} anchor={{ x: 0.5, y: 0.5 }}
                title="Nearest McDonald's" description={nearest.store.place ?? `${formatMiles(nearest.mi)} mi`}>
                <View style={[s.badge, s.storeBadge]}><Text style={s.badgeText}>🍟</Text></View>
              </Marker>
            </>
          ) : null}
          <Marker coordinate={{ latitude: spot.lat, longitude: spot.lon }} anchor={{ x: 0.5, y: 0.5 }} title={name}>
            <View style={[s.badge, s.spotBadge]}><Text style={s.badgeText}>🚩</Text></View>
          </Marker>
          <Circle center={{ latitude: spot.lat, longitude: spot.lon }} radius={RULES.claimRadiusFt * 0.3048}
            strokeColor={colors.bg} fillColor="rgba(238,210,2,0.25)" />
        </MapView>
      </View>
      <Body>{ft == null ? 'Finding you…' : inRange ? "You're here. Tick it." : `You're ${formatFeet(ft)} away. Get within ${RULES.claimRadiusFt} ft to tick it.`}</Body>
      {!spot.claimed && !waiting ? <Button title="Tick it" busy={busy} disabled={!inRange} onPress={claim} /> : null}
      <Button title="Directions" kind="secondary" onPress={() => openDirections(spot, name)} />
      <Small>Remote spots can be far from roads, water and cell service. You can tick a spot with no service: it's saved on your phone and goes in when you're back. Check access, weather and land rules before you go, and carry what you need.</Small>
    </Screen>
  );
}

/** Opens on both the spot and its nearest McDonald's, with some margin; just the spot if there's no store. */
function regionFor(spot: LatLon, store: LatLon | null) {
  if (!store) return { latitude: spot.lat, longitude: spot.lon, latitudeDelta: 0.05, longitudeDelta: 0.05 };
  return {
    latitude: (spot.lat + store.lat) / 2,
    longitude: (spot.lon + store.lon) / 2,
    latitudeDelta: Math.max(Math.abs(spot.lat - store.lat) * 1.5, 0.05),
    longitudeDelta: Math.max(Math.abs(spot.lon - store.lon) * 1.5, 0.05),
  };
}

// Map markers: 🚩 in a yellow box for the spot, 🍟 in an ink box for the nearest McDonald's.
// Square and flat, per the print look (Decision #27).
const s = StyleSheet.create({
  map: { height: 300, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.ink },
  badge: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  spotBadge: { backgroundColor: colors.bg, borderColor: colors.ink },
  storeBadge: { backgroundColor: colors.ink, borderColor: colors.bg },
  badgeText: { fontSize: 16 },
});
