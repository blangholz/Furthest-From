// The leaderboard, shown as a section at the bottom of Home (scroll down past the check-in).
// Current season only for now (no all-time view). Reloads when Home gains focus, on
// pull-to-refresh (Home bumps refreshKey), when the app comes back to the foreground, and
// live whenever anyone checks in (the "fff-board" broadcast), so a friend who just joined
// shows up without a restart. Anyone without a check-in in the last week is left off
// (fff_private.on_board); you always see your own row, with a note when others can't.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type LeaderRow } from '@/lib/api';
import { features } from '@/lib/config';
import { formatMiles } from '@/lib/geo';
import { useStatus } from '@/lib/status';
import { AppState, View } from 'react-native';
import { Body, Card, H2, IconButton, InfoGlyph, Loading, Row, Rows, Segmented } from '@/ui/kit';
import { RulesSheet } from '@/ui/RulesSheet';
import { space } from '@/ui/theme';

// Today's latest check-in under the name (bug report #95): "Just now · +3.2", "3 hours ago · Home".
export function todayLine(t: LeaderRow['today'], now = Date.now()): string | undefined {
  if (!t) return undefined;
  const min = Math.max(0, Math.floor((now - new Date(t.at).getTime()) / 60_000));
  const when = min < 2 ? 'Just now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} hour${min < 120 ? '' : 's'} ago`;
  const what = t.zone === 'home' ? 'Home' : t.zone === 'passport' ? 'Passport' : `+${formatMiles(t.points)}`;
  return `${when} · ${what}`;
}

export function Leaderboard({ refreshKey = 0 }: { refreshKey?: number }) {
  const { status } = useStatus();
  // With friends off there is only the global board.
  const [scope, setScope] = useState<'friends' | 'global'>(features.friends ? 'friends' : 'global');
  // 'failed': the load errored even after retries. Shown as such, never as an empty board.
  const [rows, setRows] = useState<LeaderRow[] | 'failed' | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  useFocusEffect(useCallback(() => {
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setRows(null);
    // A failed load used to show "No scores yet" (the board looked wiped). Retry a couple of
    // times (a first request can race the session coming back), then say it didn't load.
    const load = (attempt: number) => {
      api.leaderboard(scope, 'season')
        .then((r) => { if (live) setRows(r); })
        .catch((e) => {
          if (!live) return;
          console.warn('leaderboard load failed', attempt, e);
          if (attempt < 3) retry = setTimeout(() => load(attempt + 1), attempt * 2000);
          else setRows('failed');
        });
    };
    load(1);
    return () => { live = false; clearTimeout(retry); };
  }, [scope, refreshKey]));

  // Background reloads keep the current rows on screen (no spinner) and keep them on an error.
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const quietReload = () => {
      const sc = scopeRef.current;
      api.leaderboard(sc, 'season').then((r) => { if (scopeRef.current === sc) setRows(r); }).catch(() => {});
    };
    // At 1:20 PM many check-ins land close together: wait a random 1-4 s and fold any
    // broadcasts in that window into one reload, so phones don't all ask at once.
    const soon = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = null; quietReload(); }, 1000 + Math.random() * 3000);
    };
    const unsubscribe = api.onBoardChange(soon);
    const app = AppState.addEventListener('change', (st) => { if (st === 'active') quietReload(); });
    return () => { unsubscribe(); app.remove(); if (timer) clearTimeout(timer); };
  }, []);

  const needFriends = features.friends && scope === 'global' && status && status.friendCount < status.globalMinFriends;
  return (
    <View style={{ gap: space.md, marginTop: space.md }}>
      {/* A secondary section: a headline outside the box, but at the H2 size (24pt) so it
          sits below the 30pt wordmark in the hierarchy. */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginRight: -10, marginBottom: -8 }}>
        <H2>Leaderboard</H2>
        <IconButton icon="info.circle" android="info" label="How scoring works" onPress={() => setRulesOpen(true)} fallback={<InfoGlyph />} />
      </View>
      {features.friends ? (
        <Segmented value={scope} onChange={setScope} options={[{ value: 'friends', label: 'Friends' }, { value: 'global', label: 'Everyone' }]} />
      ) : null}
      {needFriends ? (
        <Card>
          <Body>Add {status!.globalMinFriends - status!.friendCount} more friend{status!.globalMinFriends - status!.friendCount === 1 ? '' : 's'} to appear on the global board.</Body>
        </Card>
      ) : null}
      {!rows ? <Loading /> : (
        <Card label={status?.season.name ? `Season · ${status.season.name}` : 'This season'}>
          {rows === 'failed' ? <Body muted>Couldn't load the leaderboard. Pull down to try again.</Body>
            : rows.length === 0 ? <Body muted>No scores yet this season.</Body> : (
            <Rows>
              {rows.map((r) => (
                <Row key={r.userId} highlight={r.isMe}
                  left={<Body>{r.rank}. {r.displayName}</Body>}
                  sub={todayLine(r.today)}
                  right={`${formatMiles(r.points)} pts`} />
              ))}
            </Rows>
          )}
          {status && !status.onBoard && rows !== 'failed' ? (
            <Body muted>Only you can see your row. Check in to get back on the board; your points are kept.</Body>
          ) : null}
        </Card>
      )}
      <RulesSheet visible={rulesOpen} onClose={() => setRulesOpen(false)} />
    </View>
  );
}
