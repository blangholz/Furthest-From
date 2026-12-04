// Runs the Top 100 travel nudge (see travel.ts) each time the app comes back.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import type { Spot } from './api/types';
import { notificationPermission } from './notifications';
import { pickTravelNudge, travelMessage, type TravelMemory } from './travel';

const KEY = 'fff.travel-nudge.v1';

export async function checkTravelNudge(spots: Spot[] | null | undefined): Promise<void> {
  if (!spots?.length) return;
  // Never asks: only runs once location and notifications are already allowed.
  if (!(await Location.getForegroundPermissionsAsync()).granted) return;
  if (!(await notificationPermission(false))) return;
  const fix = (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 }))
    ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  if (!fix) return;
  let memory: TravelMemory = { area: null, suggested: {} };
  try { memory = { ...memory, ...JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') }; } catch {}
  const r = pickTravelNudge({ lat: fix.coords.latitude, lon: fix.coords.longitude }, memory, spots, new Date());
  await AsyncStorage.setItem(KEY, JSON.stringify(r.memory));
  if (!r.nudge) return;
  await Notifications.scheduleNotificationAsync({
    content: { ...travelMessage(r.nudge), data: { type: 'travel', spot_id: r.nudge.spot.id } },
    trigger: null,
  });
}
