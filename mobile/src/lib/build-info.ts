// Which code is running: the git commit (app.config.js) and, when the JS came over the air
// (EAS Update), which update. Sent with every bug report and shown in DEV on Me.
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { AppState } from 'react-native';

export type BuildInfo = {
  gitSha?: string;
  source: 'dev' | 'build' | 'ota';
  updateId?: string;
  updateCreatedAt?: string;
  channel?: string;
  runtimeVersion?: string;
};

export function buildInfo(): BuildInfo {
  const gitSha = (Constants.expoConfig?.extra as { gitSha?: string } | undefined)?.gitSha;
  if (!Updates.isEnabled) return { gitSha, source: 'dev' };
  const ota = !Updates.isEmbeddedLaunch;
  return {
    gitSha,
    source: ota ? 'ota' : 'build',
    updateId: ota ? Updates.updateId ?? undefined : undefined,
    updateCreatedAt: ota ? Updates.createdAt?.toISOString() : undefined,
    channel: Updates.channel ?? undefined,
    runtimeVersion: Updates.runtimeVersion ?? undefined,
  };
}

// "3f2a9c1 · OTA 12-01 09:14" for the DEV card.
export function buildLabel(b: BuildInfo = buildInfo()): string {
  const sha = b.gitSha ?? 'unknown commit';
  if (b.source === 'dev') return `${sha} · dev server`;
  if (b.source === 'build') return `${sha} · as built`;
  const at = b.updateCreatedAt ? new Date(b.updateCreatedAt) : null;
  const when = at ? `${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : '';
  return `${sha} · OTA ${when}`.trim();
}

// Download new over-the-air updates at launch and whenever the app comes back to the front.
// They apply on the next cold start, or right away from "Restart to update" in DEV.
// Never reloads under a signed-in player: that could drop someone mid check-in. Signed out
// (a fresh install on the intro slides) it restarts into the update straight away, or a new
// tester signs up on the code baked into the TestFlight build and misses every fix since.
let started = false;
let safeToReload = false;
let pending = false;
const reloadNow = () => { Updates.reloadAsync().catch(() => {}); };
/** The root layout says when nobody is signed in, so an update can apply immediately. */
export function setSafeToReload(safe: boolean) {
  safeToReload = safe;
  if (safe && pending) reloadNow();
}
export function startUpdateChecks() {
  if (started || !Updates.isEnabled || __DEV__) return;
  started = true;
  let running = false;
  const check = async (atLaunch = false) => {
    if (running) return;
    running = true;
    try {
      const r = await Updates.checkForUpdateAsync();
      if (r.isAvailable) {
        const f = await Updates.fetchUpdateAsync();
        // Only the launch check restarts the app: later checks run on return from another app,
        // which could be Messages mid sign-in, and a restart there would wipe the code screen.
        if (f.isNew && atLaunch) {
          pending = true;
          if (safeToReload) reloadNow();
        }
      }
    } catch {
      // Offline or the update server is down: try again next time.
    } finally {
      running = false;
    }
  };
  check(true);
  AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
}
