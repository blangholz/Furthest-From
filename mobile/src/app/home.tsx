// Home, the app's only screen (Decision #40): burger + wordmark + person icon (Me), "You are
// currently" with the big live distance, the edge compass (a dot + N in the margin pointing
// at McDonald's within 5 mi and north, plus an arrow pointing the way to get farther away; the full-size radar is parked in ui/FullSizeRadar), the next check-in countdown, today's check-in
// rows (the result becomes a register entry), and the leaderboard below. The map of nearby
// McDonald's (ui/MiniMap) sits right under the unboxed live distance.
// The live number is computed on the phone from the bundled store list; watching it
// never sends anything. Only "Check in" sends one point, once.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { Alert, Animated, LayoutAnimation, RefreshControl, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { api, errorText, type LogResult } from '@/lib/api';
import { demoMode } from '@/lib/config';
import { checkCheckInNudge } from '@/lib/travel-nudge';
import { bearingDeg, escapeBearing, formatMiles, haversineMi } from '@/lib/geo';
import { nextCheckInOpensAt, RULES, todaysPingWindow } from '@/lib/rules';
import { useHomePin } from '@/lib/home-pin';
import { currentFix, useHeading, useLiveLocation } from '@/lib/location';
import { submitOrQueue, usePending, type Pending } from '@/lib/offline-queue';
import { useStatus, refreshStatus, statusSnapshot } from '@/lib/status';
import { storeIndex } from '@/lib/stores';
import { countdown, resultHeadline } from '@/ui/format';
import { brand, BurgerMark, Button, Card, IconButton, Label, Row, Rows, Screen, Small, Title } from '@/ui/kit';
import { FirstCheckInSheet, maybeShowFirstCheckIn, type FirstCheckIn } from '@/ui/FirstCheckInSheet';
import { CountUpMiles } from '@/ui/CountUpMiles';
import { InviteCard } from '@/ui/InviteCard';
import { Leaderboard } from '@/ui/Leaderboard';
import { MiniMap } from '@/ui/MiniMap';
import { EdgeCompass, RADIUS_MI, type EdgeStore } from '@/ui/EdgeCompass';

// Screen-edge compass (dots + N + escape arrow). Off for now; flip to true to bring it back.
const SHOW_EDGE_COMPASS = false;
import { colors, font, space, stroke } from '@/ui/theme';

function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export default function Home() {
  const { status } = useStatus();
  const { pos, error } = useLiveLocation(true);
  const heading = useHeading(pos != null);
  const [busy, setBusy] = useState<'ping' | 'fries' | null>(null);
  const [result, setResult] = useState<LogResult | null>(null);
  // A check-in made with no service: saved on the phone, sent when service returns.
  const [saved, setSaved] = useState<Pending | null>(null);
  const pending = usePending();
  const [firstCheckIn, setFirstCheckIn] = useState<FirstCheckIn | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [boardKey, setBoardKey] = useState(0);
  const { width } = useWindowDimensions();
  useTick(1000);

  const nearest = useMemo(() => (pos ? storeIndex().nearest(pos) : null), [pos]);
  // Your home pin: drawn as a light circle on the map; inside it the button says "Home check-in".
  const home = useHomePin();
  const atHome = !!(pos && home && haversineMi(pos, home) <= RULES.homeRadiusMi);
  // Margin dots: every McDonald's within RADIUS_MI (capped at 60 for dense downtowns), plus the nearest even if it's farther. Farthest first so the nearest draws on top.
  const edgeStores = useMemo<EdgeStore[]>(() => {
    if (!SHOW_EDGE_COMPASS || !pos) return [];
    const pts = storeIndex().within(pos, RADIUS_MI, 60);
    if (nearest && !pts.length) pts.push(nearest.store);
    return pts
      .map((p) => ({ key: `${p.lat},${p.lon}`, bearing: bearingDeg(pos, p), mi: haversineMi(pos, p) }))
      .sort((a, b) => b.mi - a.mi);
  }, [pos, nearest]);
  // Arrow: the way to walk to get farther from the surrounding McDonald's.
  const escape = useMemo(() => (SHOW_EDGE_COMPASS && pos ? escapeBearing(storeIndex(), pos) : null), [pos]);

  const log = useCallback(async (kind: 'ping' | 'extra_fries') => {
    setBusy(kind === 'ping' ? 'ping' : 'fries');
    const wasFirst = kind === 'ping' && (statusSnapshot().status?.firstCheckInDue ?? false);
    try {
      const fix = await currentFix();
      const out = await submitOrQueue({ lat: fix.lat, lon: fix.lon, kind });
      // Near an unticked tick spot? Say so in a moment (worked out on the phone).
      if (!demoMode) checkCheckInNudge(fix).catch(() => {});
      if (out.queued) {
        setSaved(out.item);
        return;
      }
      const r = out.result;
      setResult(r);
      const st = await refreshStatus();
      setBoardKey((k) => k + 1); // the new points show on the leaderboard right away (bug report #28)
      // The first check-in after onboarding: a one-time pop-up on points, rank, Extra Fries and the 1:20 PM schedule.
      maybeShowFirstCheckIn(r, st ? { credits: st.friesCredits, per: st.friesPer } : null, wasFirst).then((d) => d && setFirstCheckIn(d));
    } catch (e) {
      Alert.alert(kind === 'ping' ? 'Check-in failed' : 'Extra Fries not used', errorText(e));
    } finally {
      setBusy(null);
    }
  }, []);

  const useFries = () =>
    Alert.alert('Check in now?', `This spends one of your Extra Fries (you have ${fries}).`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Use it', onPress: () => log('extra_fries') },
    ]);

  // No service: the status is the last one saved (cachedAt), so today's window comes from
  // the phone's clock, and a check-in saved today counts as done.
  const offline = !!status?.cachedAt;
  const today = new Date().toDateString();
  const savedToday = pending.some((p) => p.kind === 'ping' && new Date(p.loggedAt).toDateString() === today);
  const checkedInToday = savedToday || (!!status?.todayLogged && (!offline || new Date(status.cachedAt!).toDateString() === today));
  const win = todaysPingWindow(new Date());
  const localOpen = Date.now() >= win.opensAt.getTime() && Date.now() < win.closesAt.getTime();
  const serverOpen = status?.openPing && new Date(status.openPing.closesAt).getTime() > Date.now() ? status.openPing : null;
  const open = savedToday ? null
    : serverOpen ?? (offline && localOpen && !checkedInToday ? { id: 0, opensAt: win.opensAt.toISOString(), closesAt: win.closesAt.toISOString() } : null);
  const fries = Math.max(0, (status?.extraFries.length ?? 0) - pending.filter((p) => p.kind === 'extra_fries').length);
  const nextOpens = nextCheckInOpensAt(new Date(), checkedInToday);

  // First visit after onboarding (Decisions #47, #50): open a one-minute extra check-in right now,
  // whatever the time. It's apart from the daily 1:20 PM one, which still comes either way.
  const firstDue = !!status?.firstCheckInDue;
  // The first check-in's window is the one-minute one; a 1:20 PM window open at the same time is an hour.
  const firstOpen = open && new Date(open.closesAt).getTime() - new Date(open.opensAt).getTime() <= 2 * 60_000 ? open : null;
  const openingFirst = useRef(false);
  useEffect(() => {
    if (!firstDue || firstOpen || openingFirst.current) return;
    openingFirst.current = true;
    api.openFirstCheckIn().then(() => refreshStatus()).catch(() => {}).finally(() => { openingFirst.current = false; });
  }, [firstDue, firstOpen, status]); // status: a pull-to-refresh retries if the first try failed
  // When an open window runs out (the first check-in's minute, say), re-read the status so the
  // card swaps to the countdown to the next check-in (bug report #80).
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => refreshStatus(), Math.max(0, new Date(open.closesAt).getTime() - Date.now()) + 500);
    return () => clearTimeout(t);
  }, [open?.closesAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // The check-in card comes in as the miles land (bug report #79): on the last quarter of the
  // count-up, the Streak / Extra Fries strip slides down to make room, then the card fades in.
  // Falls back after 4 s if there's no location yet to count.
  const firstGlow = useRef(new Animated.Value(0)).current;
  const [introDone, setIntroDone] = useState(false);
  const introDoneRef = useRef(false);
  const revealCheckIn = useCallback(() => {
    if (introDoneRef.current) return;
    introDoneRef.current = true;
    LayoutAnimation.configureNext(LayoutAnimation.create(320, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    setIntroDone(true);
  }, []);
  useEffect(() => {
    const t = setTimeout(revealCheckIn, 4000);
    return () => clearTimeout(t);
  }, [revealCheckIn]);
  const showCard = !result && !saved && !!open && introDone;
  const showFirst = firstDue && !!firstOpen && showCard;
  useEffect(() => {
    if (showCard) Animated.timing(firstGlow, { toValue: 1, duration: 450, delay: 200, useNativeDriver: true }).start();
  }, [showCard, firstGlow]);

  // The window just opened by the clock but status hasn't caught up: re-check every 15 s.
  const lastPoll = useRef(0);
  useEffect(() => {
    if (open || nextOpens || Date.now() - lastPoll.current < 15_000) return;
    lastPoll.current = Date.now();
    refreshStatus();
  });

  return (
    <View style={s.root}>
    <Screen refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.ink} onRefresh={async () => {
      setRefreshing(true);
      setBoardKey((k) => k + 1);
      await refreshStatus();
      setRefreshing(false);
    }} />}>
      <View style={s.header}>
        <View style={s.brandRow}>
          <BurgerMark />
          <Text style={s.wordmark} adjustsFontSizeToFit numberOfLines={1}>{brand('McFarthest')}</Text>
        </View>
        <IconButton icon="person" android="person" label="Me" onPress={() => router.push('/me')} />
      </View>

      {/* The live distance stands on the page, unboxed, with the vicinity map right under it
          (Figma: Combined vicinity and current distance 3). The map is 285pt tall on a
          390pt-wide phone and scales with width. */}
      <View style={s.distance}>
        {/* Counts up from 0 whenever the app opens, then lands (bug report #57). */}
        <CountUpMiles mi={nearest?.mi} style={s.big} onLastQuarter={revealCheckIn} />
        {error ? <Small>{error}</Small> : null}
        <Label>Miles from the nearest McDonald's</Label>
      </View>
      <MiniMap pos={pos} nearest={nearest} heading={heading} home={home} height={Math.round((width - 2 * space.lg) * 0.796)} />

      {!result && !saved && open && firstDue ? (
        showFirst ? (
          <Animated.View style={{ opacity: firstGlow, transform: [{ translateY: firstGlow.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
            <Card>
              {/* No clock here; the button counts down a minute instead (bug report #73). */}
              <Text style={s.nextTitle}>Your first check-in</Text>
              <Small>Check in right now to start your streak. Your exact spot is used for the score and then thrown away.</Small>
              <MinuteButton closesAt={firstOpen!.closesAt} busy={busy === 'ping'} onPress={() => log('ping')} />
            </Card>
          </Animated.View>
        ) : null
      ) : showCard && open ? (
        <Animated.View style={{ opacity: firstGlow, transform: [{ translateY: firstGlow.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
          {/* No border or sub line; the closing clock rides in the button. */}
          <Card style={s.openCard}>
            <Text style={s.nextTitle}>Check-in now</Text>
            <Button title={`${atHome ? 'Home check-in' : 'Check in'} ${countdown(open.closesAt)}`} busy={busy === 'ping'} onPress={() => log('ping')} />
          </Card>
        </Animated.View>
      ) : null}
      {/* Between check-ins: a disabled button that counts down to the next one (bug report #3). */}
      {!result && !saved && !open && !firstDue ? (
        <>
          <Button title={`Next check-in ${nextOpens ? countdown(nextOpens) : '…'}`} disabled onPress={() => {}} />
          {demoMode ? <Small>Demo mode: open a practice check-in from Me.</Small> : null}
        </>
      ) : null}
      {/* Extra Fries in hand, and progress toward the next one (every RULES.friesPerCredits check-ins). */}
      {!result && !saved && status ? (
        <Card style={s.friesCard}>
          <View style={s.friesCell}><Row left="Streak" right={String(status.streak)} /></View>
          <View style={s.friesDivider} />
          <View style={s.friesCell}><Row left="Extra Fries" right={`${fries} · ${status.friesCredits}/${status.friesPer}`} /></View>
        </Card>
      ) : null}

      {saved ? (
        <Card label="Saved · no service">
          <Title>Saved on your phone</Title>
          <Rows>
            <Row left="Time" right={new Date(saved.loggedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} />
            {saved.estimateMi != null ? <Row left="Distance" right={`${formatMiles(saved.estimateMi)} mi`} /> : null}
          </Rows>
          <Small>No service here. It goes in when you're back in service, scored for the time you checked in. Keep McFarthest on this phone until then.</Small>
          <Button title="Done" onPress={() => setSaved(null)} />
        </Card>
      ) : result ? (
        <Card label={`Signed · ${new Date().toLocaleDateString(undefined, { month: '2-digit', day: '2-digit', year: '2-digit' })}`}>
          <Title>{resultHeadline(result)}</Title>
          <Rows>
            <Row left="Time" right={new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} />
            <Row left="Place" right={result.regionName ?? '—'} />
            <Row left="Distance" right={`${formatMiles(result.distanceMi)} mi`} />
            <Row left="Points" right={result.zone === 'scoring' ? `+${formatMiles(result.points)}` : '0'} />
            <Row left="Streak" right={String(result.streak)} />
            {result.extraFriesEarned ? <Row left="Extra Fries earned" right={`+${result.extraFriesEarned}`} /> : null}
          </Rows>
          {result.zone === 'home' ? <Small>Home check-ins score zero and pause your streak.</Small> : null}
          <Button title="Done" onPress={() => setResult(null)} />
        </Card>
      ) : fries > 0 && !open ? (
        <Button title="Check in now with Extra Fries" kind="secondary" busy={busy === 'fries'} onPress={useFries} />
      ) : null}

      {pending.length && !saved ? (
        <Small center>{pending.length === 1 ? '1 check-in is' : `${pending.length} check-ins are`} saved on your phone, waiting for service.</Small>
      ) : offline ? <Small center>No service. Check-ins still work and go in when you're back.</Small> : null}
      <Leaderboard refreshKey={boardKey} />
      <InviteCard />
      <Small center>McFarthest is not affiliated with McDonald's.</Small>
    </Screen>
    <FirstCheckInSheet data={firstCheckIn} onClose={() => setFirstCheckIn(null)} />
    {SHOW_EDGE_COMPASS ? <EdgeCompass stores={edgeStores} escape={escape} heading={heading} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginRight: -10 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  // DIN Condensed keeps a tall descender area, so its caps sit high in the line box;
  // nudge the wordmark down so the caps center on the burger and the person icon.
  wordmark: { ...font.title, fontSize: 30, lineHeight: 34, marginTop: 6, color: colors.ink },
  distance: { gap: space.sm },
  big: { ...font.huge, lineHeight: 104, marginBottom: -6, color: colors.ink },
  nextTitle: { ...font.h2, color: colors.ink },
  // Countdown in clock digits (think the TV show 24): fixed-width so it doesn't jitter.
  openCard: { borderWidth: 0, paddingHorizontal: 0 },
  // One ruled strip, two leaderboard-style cells side by side.
  friesCard: { flexDirection: 'row', paddingVertical: 0, gap: 0 },
  friesCell: { flex: 1 },
  friesDivider: { width: stroke, backgroundColor: colors.ink, marginHorizontal: space.md },
});

/** "Check in now 1:00", ticking down to 0:00 from when it appears: a nudge, not a limit
 *  (bug report #73). The button keeps working at 0:00. */
/** Counts down the first check-in's one-minute window, to the server's close time. */
function MinuteButton({ closesAt, busy, onPress }: { closesAt: string; busy: boolean; onPress: () => void }) {
  const secsLeft = () => Math.max(0, Math.ceil((new Date(closesAt).getTime() - Date.now()) / 1000));
  const [left, setLeft] = useState(secsLeft);
  useEffect(() => {
    const id = setInterval(() => {
      const s = secsLeft();
      setLeft(s);
      if (s === 0) clearInterval(id);
    }, 250);
    return () => clearInterval(id);
  }, [closesAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Button title={`Check in now ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`} busy={busy} onPress={onPress} />;
}
