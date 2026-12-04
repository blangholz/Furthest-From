import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { AuthProvider, useAuth } from '@/lib/auth';
import { describeFlush, flushQueue, onFlushed, pendingCount, startRetrying } from '@/lib/offline-queue';
import { deviceTimeZone } from '@/lib/rules';
import { api, errorText } from '@/lib/api';
import { Body, Button, Screen, Title } from '@/ui/kit';
import { clearStatus, refreshStatus, useStatus } from '@/lib/status';
import { registerForPush } from '@/lib/notifications';
import { checkTravelNudge } from '@/lib/travel-nudge';
import { colors, fonts } from '@/ui/theme';
import { BugReporter } from '@/ui/BugReporter';
import { LocationGate } from '@/ui/LocationGate';
import { demoMode } from '@/lib/config';
import { setSafeToReload, startUpdateChecks } from '@/lib/build-info';

SplashScreen.preventAutoHideAsync().catch(() => {});
startUpdateChecks();

function Root() {
  const { ready, signedIn, signOut, rehearsing } = useAuth();
  const { status, error } = useStatus();
  const [retrying, setRetrying] = useState(false);

  // Signed out (fresh install on the intro slides): a downloaded update can restart the app now.
  useEffect(() => {
    setSafeToReload(ready && !signedIn && !rehearsing);
  }, [ready, signedIn, rehearsing]);

  // On sign-in and every return to the app: report the time zone (the 1:20 PM ping
  // follows it), upload any logs saved while offline, and refresh the status.
  useEffect(() => {
    // Cleared on both sides of sign-in: nothing loaded while signed out (an error, say)
    // may survive into the signed-in app and flash the error screen.
    clearStatus();
    if (!signedIn) return;
    // With no service these fail or hang; don't let them hold up the (saved) status.
    const soon = <T,>(p: Promise<T>) => Promise.race([p, new Promise((r) => setTimeout(r, 8000))]).catch(() => {});
    const sync = async () => {
      await soon(api.ensureProfile());
      await soon(api.setTimeZone(deviceTimeZone()));
      await flushQueue().catch(() => {});
      await refreshStatus();
      if (await pendingCount()) startRetrying();
      // Keep the tick spots saved on the phone, so a spot can be ticked with no service.
      // In a new area near an unticked Top 100 spot, say so (worked out on the phone).
      api.spots().then((spots) => (demoMode ? undefined : checkTravelNudge(spots))).catch(() => {});
    };
    sync().then(() => registerForPush().catch(() => {}));
    const sub = AppState.addEventListener('change', (s) => s === 'active' && sync());
    // Check-ins saved with no service just went through (or were refused): say so, and refresh.
    const unFlushed = onFlushed((r) => {
      refreshStatus();
      const msg = describeFlush(r);
      if (msg) Alert.alert(msg.title, msg.body);
    });
    return () => { sub.remove(); unFlushed(); };
  }, [signedIn]);

  // Signed in but the status couldn't load (server error, no connection, timeout):
  // show why and offer a retry instead of a blank screen.
  const failed = ready && signedIn && !status && !!error;
  const loading = !ready || (signedIn && !status && !error);
  // Once the screens are up (signing in from the sign-in screen), keep them up while the status
  // loads instead of blanking to yellow: the sign-in screen stays, its button still spinning, and
  // the guards treat you as signed out until the status arrives. Then onboarding slides in over
  // it and the keyboard passes straight from the code field to the name field (bug report #70).
  const stackShown = useRef(false);
  useEffect(() => {
    if (!loading) SplashScreen.hideAsync().catch(() => {});
  }, [loading]);
  if (loading && !stackShown.current) return null;
  stackShown.current = true;
  const authed = signedIn && !!status;
  if (failed) {
    return (
      <>
        <StatusBar style="dark" />
        <Screen scroll={false}>
          <View style={{ flex: 1, justifyContent: 'center', gap: 12 }}>
            <Title>Couldn't load your game</Title>
            <Body>{errorText(error)}</Body>
            <Button title="Try again" busy={retrying} onPress={async () => {
              setRetrying(true);
              await refreshStatus();
              setRetrying(false);
            }} />
            <Button title="Sign out" kind="quiet" onPress={signOut} />
          </View>
        </Screen>
      </>
    );
  }

  const onboarded = !!status?.onboarded;
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{
        headerShown: false, contentStyle: { backgroundColor: colors.bg },
        headerStyle: { backgroundColor: colors.bg }, headerTintColor: colors.ink, headerShadowVisible: false,
        headerTitleStyle: { fontFamily: fonts.condensed.fontFamily, fontWeight: '700', fontSize: 20 },
        headerBackTitleStyle: { fontFamily: fonts.condensed.fontFamily, fontSize: 17 },
      }}>
        <Stack.Protected guard={!authed}>
          <Stack.Screen name="sign-in" />
          <Stack.Screen name="sign-in-email" />
        </Stack.Protected>
        <Stack.Protected guard={authed && !onboarded}>
          <Stack.Screen name="onboarding/[step]" />
        </Stack.Protected>
        <Stack.Protected guard={authed && onboarded}>
          <Stack.Screen name="home" />
          <Stack.Screen name="me" />
          <Stack.Screen name="ticks" />
          <Stack.Screen name="feed" />
          <Stack.Screen name="spot/[id]" />
          <Stack.Screen name="friends" />
          <Stack.Screen name="logs/[zone]" />
        </Stack.Protected>
        <Stack.Screen name="i/[code]" />
        <Stack.Screen name="auth-callback" />
      </Stack>
      {/* In the app without location: nothing but the way to turn it back on. */}
      <LocationGate enabled={authed && onboarded} />
      {/* Rehearsal (DEV reset onboarding) hides the session, and status with it, but only testers can start one. */}
      {(status?.isTester || rehearsing) && !demoMode ? <BugReporter /> : null}
    </>
  );
}

export default function Layout() {
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  );
}
