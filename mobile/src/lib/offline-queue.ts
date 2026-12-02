// Check-ins with no cell service (spec 9; Benjamin, Dec 2). The daily check-in, an Extra
// Fries one and a tick at a spot all work offline: the phone saves where and when, and
// sends it when service comes back. The server scores it for the time it was made, as
// long as that was inside the window (or before the Extra Fries ran out) and it arrives
// within game_settings.late_upload_grace (7 days).
//
// Each check-in carries its own id, so a send whose answer was lost can safely be sent
// again: the server returns the first result instead of counting it twice.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { api, ApiError, type ApiErrorCode, type LogKind, type LogResult } from './api';
import { storeIndex } from './stores';

const KEY = 'fff-pending-logs-v1';
// A send that hasn't answered by now is treated as no service (saved, sent again later).
const SEND_TIMEOUT_MS = 15_000;
// While something waits and the app is open, try again this often.
const RETRY_MS = 30_000;

export type Pending = {
  clientId: string;
  lat: number;
  lon: number;
  kind: LogKind;
  loggedAt: string;
  timeZone?: string;
  extremeId?: number;
  /** Miles to the nearest McDonald's by the phone's own store list, to show while waiting. */
  estimateMi?: number | null;
};

export type Sent = { item: Pending; result: LogResult };
export type Refused = { item: Pending; code: ApiErrorCode; message: string };
export type SubmitOutcome = { queued: false; result: LogResult } | { queued: true; item: Pending };

const listeners = new Set<() => void>();
const flushedListeners = new Set<(r: { sent: Sent[]; refused: Refused[] }) => void>();
const changed = () => listeners.forEach((l) => l());

async function read(): Promise<Pending[]> {
  try {
    const items = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as Pending[];
    // Logs saved by older builds have no id: give them one now (they never reached the server).
    return items.map((it) => (it.clientId ? it : { ...it, clientId: uuid() }));
  } catch {
    return [];
  }
}
async function write(items: Pending[]) {
  await AsyncStorage.setItem(KEY, JSON.stringify(items));
  changed();
}

function uuid() {
  const h = [...Array(32)].map(() => Math.floor(Math.random() * 16).toString(16));
  h[12] = '4';
  h[16] = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

const deviceZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; }
};

function estimate(lat: number, lon: number): number | null {
  try {
    const n = storeIndex().nearest({ lat, lon });
    return n ? Math.round(n.mi * 100) / 100 : null;
  } catch {
    return null;
  }
}

function send(it: Pending): Promise<LogResult> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new ApiError('network', 'timed out')), SEND_TIMEOUT_MS);
    api.submitLog(it).then((r) => { clearTimeout(t); resolve(r); }, (e) => { clearTimeout(t); reject(e); });
  });
}
const isNetwork = (e: unknown) => e instanceof ApiError && e.code === 'network';

/**
 * Check in now. With no service (or no answer in 15 s) it's saved on the phone and sent
 * later; the caller shows it as saved. Any other refusal (window closed, too far) throws.
 */
export async function submitOrQueue(p: { lat: number; lon: number; kind: LogKind; extremeId?: number }): Promise<SubmitOutcome> {
  const item: Pending = {
    ...p, clientId: uuid(), loggedAt: new Date().toISOString(), timeZone: deviceZone(), estimateMi: estimate(p.lat, p.lon),
  };
  // Anything older goes first, so streaks and Extra Fries are worked out in order.
  if ((await read()).length) await flushQueue().catch(() => {});
  try {
    return { queued: false, result: await send(item) };
  } catch (e) {
    if (!isNetwork(e)) throw e;
    await write([...(await read()), item]);
    startRetrying();
    return { queued: true, item };
  }
}

let flushing: Promise<{ sent: Sent[]; refused: Refused[] }> | null = null;

/**
 * Send everything waiting, oldest first. Stops at the first send that can't get through.
 * A check-in the server refuses for good (window closed, too late, already ticked) is
 * dropped and reported in `refused`, so the player hears about it.
 */
export function flushQueue(): Promise<{ sent: Sent[]; refused: Refused[] }> {
  if (!flushing) {
    flushing = (async () => {
      const items = (await read()).sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
      const sent: Sent[] = [];
      const refused: Refused[] = [];
      let i = 0;
      for (; i < items.length; i++) {
        try {
          sent.push({ item: items[i], result: await send(items[i]) });
        } catch (e) {
          if (isNetwork(e)) break;
          const err = e instanceof ApiError ? e : new ApiError('unknown', String(e));
          refused.push({ item: items[i], code: err.code, message: err.message });
        }
      }
      if (sent.length || refused.length) {
        // Re-read: something may have been saved while this ran.
        const done = new Set([...sent, ...refused].map((x) => x.item.clientId));
        await write((await read()).filter((it) => !done.has(it.clientId)));
        flushedListeners.forEach((l) => l({ sent, refused }));
      }
      return { sent, refused };
    })().finally(() => { flushing = null; });
  }
  return flushing;
}

export async function pendingLogs(): Promise<Pending[]> {
  return read();
}

export async function pendingCount() {
  return (await read()).length;
}

/** Called whenever the list of waiting check-ins changes. Returns the unsubscribe. */
export function onPendingChange(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Called after waiting check-ins were sent or refused. Returns the unsubscribe. */
export function onFlushed(l: (r: { sent: Sent[]; refused: Refused[] }) => void) {
  flushedListeners.add(l);
  return () => { flushedListeners.delete(l); };
}

let timer: ReturnType<typeof setInterval> | null = null;
/** While anything waits, try again every 30 s with the app open. Stops when the list is empty. */
export function startRetrying() {
  if (timer) return;
  timer = setInterval(async () => {
    if (AppState.currentState !== 'active') return;
    await flushQueue().catch(() => {});
    if (!(await read()).length) stopRetrying();
  }, RETRY_MS);
}
export function stopRetrying() {
  if (timer) clearInterval(timer);
  timer = null;
}

const REASON: Partial<Record<ApiErrorCode, string>> = {
  no_open_ping: "it wasn't inside a check-in window",
  too_late: 'it was more than a week old by the time you had service',
  already_claimed: "you'd already ticked that spot",
  no_extra_fries: 'you had no Extra Fries left then',
  too_far: 'it was more than 150 ft from the spot',
  no_such_spot: "that spot isn't in the game anymore",
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const what = (it: Pending) => (it.kind === 'extreme' ? 'tick' : it.kind === 'extra_fries' ? 'Extra Fries check-in' : 'check-in');

/** Words for the pop-up after saved check-ins were sent: what counted, and what couldn't and why. */
export function describeFlush({ sent, refused }: { sent: Sent[]; refused: Refused[] }): { title: string; body: string } | null {
  if (!sent.length && !refused.length) return null;
  const lines = [
    ...sent.map(({ item, result }) =>
      `Your ${what(item)} from ${when(item.loggedAt)} counted: ${result.distanceMi.toFixed(1)} mi${result.zone === 'scoring' ? `, +${result.points.toFixed(1)} points` : ''}.`),
    ...refused.map(({ item, code, message }) => `Your ${what(item)} from ${when(item.loggedAt)} couldn't count: ${REASON[code] ?? message}.`),
  ];
  const title = refused.length && !sent.length ? "A saved check-in didn't count" : 'Back in service';
  return { title, body: lines.join('\n\n') };
}

/** The check-ins waiting for service, kept up to date. */
export function usePending(): Pending[] {
  const [items, setItems] = useState<Pending[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => read().then((l) => live && setItems(l));
    load();
    const un = onPendingChange(load);
    return () => { live = false; un(); };
  }, []);
  return items;
}
