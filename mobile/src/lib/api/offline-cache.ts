// Keeps the last good answer for the calls the game needs with no cell service (your
// status and the tick spots), on this phone, per player. When the server can't be
// reached the last answer comes back instead, so the app opens and check-ins still work
// out in the backcountry. Any other error is passed through as is.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, type Api, type Spot, type Status } from './types';

const PREFIX = 'fff-cache-v1:';
const isNetwork = (e: unknown) => e instanceof ApiError ? e.code === 'network' : /network|fetch|timed? ?out|reach the server/i.test(String((e as Error)?.message ?? e));

export type Cached<T> = T & { cachedAt?: string };

export function withOfflineCache(base: Api, userId: () => Promise<string | null>): Api {
  async function cached<T extends object>(name: string, call: () => Promise<T>): Promise<Cached<T>> {
    const who = await userId().catch(() => null);
    const key = who ? `${PREFIX}${who}:${name}` : null;
    try {
      // A call that hangs on a weak signal counts as no connection after 12 s.
      const v = await new Promise<T>((resolve, reject) => {
        const t = setTimeout(() => reject(new ApiError('network', 'timed out')), 12_000);
        call().then((x) => { clearTimeout(t); resolve(x); }, (e) => { clearTimeout(t); reject(e); });
      });
      if (key) AsyncStorage.setItem(key, JSON.stringify({ at: new Date().toISOString(), v })).catch(() => {});
      return v;
    } catch (e) {
      if (!key || !isNetwork(e)) throw e;
      const raw = await AsyncStorage.getItem(key).catch(() => null);
      if (!raw) throw e;
      const { at, v } = JSON.parse(raw) as { at: string; v: T };
      // Arrays can't carry a field through JSON round trips cleanly; mark objects only.
      return Array.isArray(v) ? v : { ...v, cachedAt: at };
    }
  }
  return {
    ...base,
    status: () => cached<Status>('status', () => base.status()),
    spots: () => cached<Spot[]>('spots', () => base.spots()),
  };
}
