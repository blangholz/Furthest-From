// The player's status (streak, open ping, Extra Fries...), shared by every screen.
import { useSyncExternalStore } from 'react';
import { api, type Status } from './api';

// Give up on a status request after this long, so a dead connection shows an error
// screen instead of hanging on a blank one.
const TIMEOUT_MS = 15_000;

type Snapshot = { status: Status | null; error: unknown };
let snap: Snapshot = { status: null, error: null };
let inflight: Promise<Status | null> | null = null;
// Bumped by clearStatus (sign-out, and the signed-out start). A request started before
// that is stale: its answer (usually "not signed in") must not land after you sign in,
// or the "Couldn't load your game" screen flashes up right after the code is accepted.
let generation = 0;
const listeners = new Set<() => void>();
const set = (next: Snapshot) => {
  snap = next; // a new object, so useSyncExternalStore re-renders on errors too
  listeners.forEach((l) => l());
};

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Couldn't reach the server.")), TIMEOUT_MS);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export function refreshStatus(): Promise<Status | null> {
  if (!inflight) {
    const mine = generation;
    const p: Promise<Status | null> = withTimeout(api.status())
      .then((s) => {
        if (mine !== generation) return null;
        set({ status: s, error: null });
        return s;
      })
      .catch((e) => {
        if (mine !== generation) return null;
        // Keep the last good status (screens keep working); only surface the error.
        set({ status: snap.status, error: e });
        return null;
      })
      .finally(() => {
        if (inflight === p) inflight = null;
      });
    inflight = p;
  }
  return inflight;
}

export function clearStatus() {
  generation += 1;
  inflight = null;
  set({ status: null, error: null });
}

export function subscribeStatus(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const statusSnapshot = () => snap;

// Reading only: no load on mount. The root layout loads the status once you're signed in
// (and on every return to the app). A load fired on mount while signed out fails with
// not_signed_in, and that error flashed "Couldn't load your game" right after sign-in.
export function useStatus() {
  const s = useSyncExternalStore(subscribeStatus, statusSnapshot);
  return { status: s.status, error: s.error, refresh: refreshStatus };
}
