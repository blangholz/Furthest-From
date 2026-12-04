// Me: your stats, Ticks (Decision #43: States and Top 100 rows into the Ticks list),
// logs, home pin and account (Extra Fries live on Home, bug report #17). Opened from the person icon on Home.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { api, demoApi, errorText, type Spot } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { demoMode, features } from '@/lib/config';
import { formatMiles } from '@/lib/geo';
import { scheduleLocalPing } from '@/lib/notifications';
import * as Updates from 'expo-updates';
import { requestReport, useShakeToReport } from '@/lib/bug-report';
import { buildLabel } from '@/lib/build-info';
import { pendingCount } from '@/lib/offline-queue';
import { averageMiles, RULES } from '@/lib/rules';
import { refreshStatus, useStatus } from '@/lib/status';
import { InviteCard } from '@/ui/InviteCard';
import { BackTitle, Body, Button, Card, H2, Loading, Row, Rows, Screen, Segmented, Small } from '@/ui/kit';
import { FirstCheckInSheet, type FirstCheckIn } from '@/ui/FirstCheckInSheet';
import { previewLocationGate } from '@/ui/LocationGate';
import { colors, font } from '@/ui/theme';

export default function Me() {
  const { status } = useStatus();
  const { signOut, startRehearsal } = useAuth();
  const [pending, setPending] = useState(0);
  const [spots, setSpots] = useState<Spot[] | null>(null);

  useFocusEffect(useCallback(() => {
    refreshStatus();
    pendingCount().then(setPending);
    api.spots().then(setSpots).catch(() => setSpots([]));
  }, []));

  const states = useMemo(() => (spots ?? []).filter((s) => s.kind === 'state'), [spots]);
  const top100 = useMemo(() => (spots ?? []).filter((s) => s.kind === 'top100'), [spots]);

  if (!status) return <Screen><Loading /></Screen>;

  const del = () =>
    Alert.alert('Delete your account?', `This removes your profile, scores, ticks${features.friends ? ' and friends' : ''} for good.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await api.deleteAccount();
          await signOut();
        } catch (e) {
          Alert.alert('Hmm', errorText(e));
        }
      } },
    ]);

  const ticked = states.filter((s) => s.claimed).length;
  return (
    <Screen>
      <BackTitle label="Back to Home" onBack={() => router.back()}>{status.displayName || 'Me'}</BackTitle>
      {status.username ? <Body muted>@{status.username}</Body> : null}

      <InviteCard />

      <Card>
        <Rows>
          <Row left="Season points" sub={status.season.name} right={formatMiles(status.seasonPoints)} />
          <Row left="All-time points" right={formatMiles(status.allTimePoints)} />
          {status.seasonCheckIns != null ? (
            <Row left="Season average" sub={averageSub(status.seasonCheckIns)} right={formatMiles(averageMiles(status.seasonPoints, status.seasonCheckIns))} />
          ) : null}
          {status.allTimeCheckIns != null ? (
            <Row left="All-time average" sub={averageSub(status.allTimeCheckIns)} right={formatMiles(averageMiles(status.allTimePoints, status.allTimeCheckIns))} />
          ) : null}
          <Row left="Streak" right={`${status.streak} · best ${status.bestStreak}`} />
        </Rows>
      </Card>

      <Card label="Ticks">
        <Rows>
          <Row left="States" sub="The furthest point from fries in each state" right={spots ? `${ticked} / ${states.length} ›` : '›'}
            onPress={() => router.push({ pathname: '/ticks', params: { tab: 'state' } })} />
          <Row left="Top 100" sub="The 100 furthest points in the lower 48" right={spots ? `${top100.filter((s) => s.claimed).length} / ${top100.length} ›` : '›'}
            onPress={() => router.push({ pathname: '/ticks', params: { tab: 'top100' } })} />
        </Rows>
      </Card>


      <Card>
        <Rows>
          {features.friends ? (
            <Row left="Friends" sub={`${status.friendCount} friend${status.friendCount === 1 ? '' : 's'}`} right="›" onPress={() => router.push('/friends')} />
          ) : null}
          {features.friends ? <Row left="Friends feed" right="›" onPress={() => router.push('/feed')} /> : null}
          <Row left="Passport" sub="Check-ins outside the lower 48" right="›" onPress={() => router.push({ pathname: '/logs/[zone]', params: { zone: 'passport' } })} />
          <Row left="Home check-ins" sub="Check-ins from your home zone" right="›" onPress={() => router.push({ pathname: '/logs/[zone]', params: { zone: 'home' } })} />
        </Rows>
      </Card>


      <Card label="Home pin">
        <Body>{status.hasHome ? `Your home pin is locked until ${status.homeLockedUntil ? new Date(status.homeLockedUntil).toLocaleDateString() : 'next season'}. You can move it when the next season starts.` : 'No home pin set.'}</Body>
        <Small>Only you can see your home pin. Check-ins within {RULES.homeRadiusMi} miles of it score zero.</Small>
      </Card>

      {pending > 0 ? <Card><Body>{pending} check-in{pending === 1 ? '' : 's'} waiting to upload. They'll go when you're back online.</Body></Card> : null}

      {demoMode ? (
        <Card>
          <H2>Demo mode</H2>
          <Body>No server is connected, so this runs on your phone with sample players.</Body>
          <Button title="Open a practice check-in now" onPress={async () => {
            await demoApi.openDemoPing();
            await refreshStatus();
            router.navigate('/home');
          }} />
          <Button title="Reset demo" kind="quiet" onPress={async () => {
            await demoApi.reset();
            await signOut();
          }} />
        </Card>
      ) : null}


      <Button title="Sign out" kind="quiet" onPress={signOut} />
      <Button title="Delete account" kind="danger" onPress={del} />
      <Small center>McFarthest is not affiliated with or endorsed by McDonald's. Store locations come from the open AllThePlaces dataset and are used only to measure distance.</Small>

      {status.isTester && !demoMode ? <DevTools onReset={async () => {
        await api.devResetOnboarding();
        await startRehearsal();
      }} /> : null}
    </Screen>
  );
}

// Only for tester accounts (profiles.is_tester), set apart under a DEV rule.
function DevTools({ onReset }: { onReset: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [shakeOn, setShakeOn] = useShakeToReport();
  const { isUpdatePending } = Updates.useUpdates();
  const { status } = useStatus();
  // Sample data so the first check-in pop-up can be looked at any time.
  const [preview, setPreview] = useState<FirstCheckIn | null>(null);
  const testPing = async () => {
    setBusy('ping');
    try {
      await api.openTestPing(5);
      await scheduleLocalPing(5);
      setTimeout(() => {
        refreshStatus();
        router.navigate('/home');
      }, 5500);
    } catch (e) {
      Alert.alert('Test check-in failed', errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const giveFries = async () => {
    setBusy('fries');
    try {
      await api.devGrantExtraFries();
      await refreshStatus();
      router.navigate('/home');
    } catch (e) {
      Alert.alert('Extra Fries not added', errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const reset = () =>
    Alert.alert('Reset onboarding?', 'You go back to the sign-in screen and run onboarding from the start. Your home pin is cleared so you can set it again. Scores and ticks stay.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: async () => {
        setBusy('reset');
        try {
          await onReset();
        } catch (e) {
          setBusy(null);
          Alert.alert('Reset failed', errorText(e));
        }
      } },
    ]);
  return (
    <>
      <FirstCheckInSheet data={preview} onClose={() => setPreview(null)} />
      <View style={s.devRule}>
        <View style={s.devLine} />
        <Text style={s.devText}>DEV</Text>
        <View style={s.devLine} />
      </View>
      <Card label="Shake to report">
        <Small>Shake the phone on any screen to screenshot it, draw on it and add a note. It goes to Claude to look at.</Small>
        <Segmented value={shakeOn ? 'on' : 'off'} onChange={(v) => setShakeOn(v === 'on')}
          options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]} />
        <Button title="Report a bug now" kind="secondary" onPress={requestReport} />
      </Card>
      <Card label="Build">
        <Small>{buildLabel()}</Small>
        {isUpdatePending ? (
          <Button title="Restart to update" kind="secondary" onPress={() => Updates.reloadAsync().catch((e) => Alert.alert('Update failed', errorText(e)))} />
        ) : (
          <Small>New fixes download in the background and apply the next time you open the app.</Small>
        )}
      </Card>
      <Card label="Test check-in">
        <Small>Opens a check-in in 5 seconds. It scores like a real one but never touches your streak.</Small>
        <Button title="Ping me in 5 seconds" kind="secondary" busy={busy === 'ping'} onPress={testPing} />
        <Button title="Show first check-in pop-up" kind="secondary" onPress={() => setPreview({
          result: { logId: 0, kind: 'ping', zone: 'scoring', distanceMi: 42.7, points: 42.7, regionName: 'Oregon', season: '', streak: 1, extraFriesEarned: 0 },
          rank: 3,
          credits: status?.friesCredits ?? 1,
          per: status?.friesPer ?? RULES.friesPerCredits,
        })} />
      </Card>
      <Card label="Extra Fries">
        <Small>Adds one Extra Fries to your account (lasts 2 weeks) and takes you Home to see the button.</Small>
        <Button title="Give me Extra Fries" kind="secondary" busy={busy === 'fries'} onPress={giveFries} />
      </Card>
      <Card label="Location off">
        <Small>What players see when location is off for McFarthest. It covers every screen until they fix it in Settings.</Small>
        <Button title="Show location-off screen" kind="secondary" onPress={() => previewLocationGate(true)} />
      </Card>
      <Card label="Onboarding">
        <Small>Run sign-in and onboarding from the beginning. Nothing is emailed or texted: use the code 00000.</Small>
        <Button title="Reset onboarding" kind="secondary" busy={busy === 'reset'} onPress={reset} />
      </Card>
    </>
  );
}

const s = StyleSheet.create({
  devRule: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 24 },
  devLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.ink },
  devText: { ...font.label, color: colors.ink },
});

/** "Miles per check-in · 14 check-ins": what the average is over. */
function averageSub(checkIns: number): string {
  return `Miles per check-in · ${checkIns} check-in${checkIns === 1 ? '' : 's'}`;
}
