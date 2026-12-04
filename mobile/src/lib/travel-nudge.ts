// Runs the tick spot nudges (see travel.ts): travel each time the app comes back, nearby after a check-in.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { api } from './api';
import type { Spot } from './api/types';
import type { LatLon } from './geo';
import { notificationPermission } from './notifications';
import { pickCheckInNudge, pickTravelNudge, travelMessage, type TravelMemory, type TravelResult } from './travel';

const KEY = 'fff.travel-nudge.v1';

async function readMemory(): Promise<TravelMemory> {
  try { return { area: null, suggested: {}, ...JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') }; }
  catch { return { area: null, suggested: {} }; }
}

async function deliver(r: TravelResult, delaySeconds: number) {
  await AsyncStorage.setItem(KEY, JSON.stringify(r.memory));
  if (!r.nudge) return;
  await Notifications.scheduleNotificationAsync({
    content: { ...travelMessage(r.nudge), data: { type: 'tick_spot', spot_id: r.nudge.spot.id } },
    trigger: delaySeconds > 0
      ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: delaySeconds }
      : null,
  });
}

/** On every return to the app: a new area near an unticked Top 100 spot. */
export async function checkTravelNudge(spots: Spot[] | null | undefined): Promise<void> {
  if (!spots?.length) return;
  // Never asks: only runs once location and notifications are already allowed.
  if (!(await Location.getForegroundPermissionsAsync()).granted) return;
  if (!(await notificationPermission(false))) return;
  const fix = (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 }))
    ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  if (!fix) return;
  const here = { lat: fix.coords.latitude, lon: fix.coords.longitude };
  await deliver(pickTravelNudge(here, await readMemory(), spots, new Date()), 0);
}

/** Right after a check-in (online or saved offline), at the spot it was made. */
export async function checkCheckInNudge(here: LatLon): Promise<void> {
  if (!(await notificationPermission(false))) return;
  const spots = await api.spots();
  if (!spots?.length) return;
  // A few seconds later, so the check-in's own result shows first.
  await deliver(pickCheckInNudge(here, await readMemory(), spots, new Date()), 4);
}
