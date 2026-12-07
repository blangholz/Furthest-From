// Your own home pin, for Home: a light circle on the Vicinity map and the "Home check-in" button
// label. Read once per player (my_home is only ever your own pin) and kept in memory; refetched
// when the player or hasHome changes. Failing quietly just means no circle.
import { useEffect, useState } from 'react';
import { api } from './api';
import { type LatLon } from './geo';
import { useStatus } from './status';

let cache: { key: string; home: LatLon | null } | null = null;

export function useHomePin(): LatLon | null {
  const { status } = useStatus();
  const key = status ? `${status.userId}:${status.hasHome}` : null;
  const [home, setHome] = useState<LatLon | null>(cache && cache.key === key ? cache.home : null);
  useEffect(() => {
    if (!key || !status?.hasHome) {
      setHome(null);
      return;
    }
    if (cache?.key === key) {
      setHome(cache.home);
      return;
    }
    let live = true;
    api.myHome()
      .then((h) => {
        const pin = h ? { lat: h.lat, lon: h.lon } : null;
        cache = { key, home: pin };
        if (live) setHome(pin);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return home;
}
