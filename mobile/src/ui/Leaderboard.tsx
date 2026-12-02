// The leaderboard, shown as a section at the bottom of Home (scroll down past the check-in).
// Current season only for now (no all-time view). Reloads when Home gains focus, on
// pull-to-refresh (Home bumps refreshKey), when the app comes back to the foreground, and
// live whenever anyone checks in (the "fff-board" broadcast), so a friend who just joined
// shows up without a restart.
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

export function Leaderboard({ refreshKey = 0 }: { refreshKey?: number }) {
  const { status } = useStatus();
  // With friends off there is only the global board.
  const [scope, setScope] = useState<'friends' | 'global'>(features.friends ? 'friends' : 'global');
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  useFocusEffect(useCallback(() => {
    let live = true;
    setRows(null);
    api.leaderboard(scope, 'season')
      .then((r) => { if (live) setRows(r); })
      .catch(() => { if (live) setRows([]); });
    return () => { live = false; };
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
          {rows.length === 0 ? <Body muted>No scores yet this season.</Body> : (
            <Rows>
              {rows.map((r) => (
                <Row key={r.userId} highlight={r.isMe}
                  left={<Body>{r.rank}. {r.displayName}</Body>}
                  right={`${formatMiles(r.points)} pts`} />
              ))}
            </Rows>
          )}
        </Card>
      )}
      <RulesSheet visible={rulesOpen} onClose={() => setRulesOpen(false)} />
    </View>
  );
}
