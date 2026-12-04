// Ticks as a list (Decisions #39, #43): the furthest point from any McDonald's in each
// state, and the Top 100, on accessible public land. Tick one by standing within
// 150 ft. Opened from the States or Top 100 row on Me, landing on that tab.
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { api, type Spot } from '@/lib/api';
import { formatMiles, haversineMi } from '@/lib/geo';
import { useLiveLocation } from '@/lib/location';
import { RULES } from '@/lib/rules';
import { SymbolView } from 'expo-symbols';
import { StyleSheet, Text, View } from 'react-native';
import { BackTitle, Body, Card, Loading, Pill, Row, Rows, Screen, Segmented, Small } from '@/ui/kit';
import { colors, font, space } from '@/ui/theme';

export default function Ticks() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'state' | 'top100'>(params.tab === 'top100' ? 'top100' : 'state');
  const [spots, setSpots] = useState<Spot[] | null>(null);
  const { pos } = useLiveLocation(true);

  useFocusEffect(useCallback(() => {
    api.spots().then(setSpots).catch(() => setSpots([]));
  }, []));

  const list = useMemo(() => {
    const l = (spots ?? []).filter((s) => s.kind === tab);
    return tab === 'state' ? l.sort((a, b) => a.stateName.localeCompare(b.stateName)) : l.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  }, [spots, tab]);

  const claimed = list.filter((s) => s.claimed).length;
  const nearestOpen = useMemo(() => {
    if (!pos) return null;
    let best: { spot: Spot; mi: number } | null = null;
    for (const s of list) if (!s.claimed) {
      const mi = haversineMi(pos, s);
      if (!best || mi < best.mi) best = { spot: s, mi };
    }
    return best;
  }, [pos, list]);

  return (
    <Screen>
      <BackTitle label="Back to Me" onBack={() => router.back()}>Ticks</BackTitle>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'state', label: 'States' }, { value: 'top100', label: 'Top 100' }]} />
      {spots ? <Text style={st.count}>{claimed} of {list.length} ticked</Text> : null}
      <Body muted>
        {tab === 'state'
          ? "The furthest point from any McDonald's in each state, on public land you can visit."
          : "The 100 furthest points in the lower 48, each at least 50 miles from the others, on public land."}
        {` Stand within ${RULES.claimRadiusFt} ft to tick one.`}
      </Body>
      {!spots ? <Loading /> : (
        <>
          {nearestOpen ? (
            <Card>
              <Row
                onPress={() => router.push({ pathname: '/spot/[id]', params: { id: String(nearestOpen.spot.id) } })}
                left={(
                  <View style={st.nearest}>
                    <SymbolView name="location.fill" size={18} tintColor={colors.ink} fallback={<Text style={st.pin}>➤</Text>} />
                    <View style={{ flex: 1 }}>
                      <Body>Nearest unticked: {label(nearestOpen.spot)}</Body>
                      <Small>{formatMiles(nearestOpen.mi)} miles from you</Small>
                    </View>
                  </View>
                )}
                right="›"
              />
            </Card>
          ) : null}
          <Card>
            <Rows>
            {list.map((s) => (
              <Row
                key={s.id}
                onPress={() => router.push({ pathname: '/spot/[id]', params: { id: String(s.id) } })}
                left={label(s)}
                sub={`${formatMiles(s.distanceMi)} mi from fries${pos ? ` · ${formatMiles(haversineMi(pos, s))} mi from you` : ''}`}
                right={s.claimed ? <Pill text="Ticked" /> : '›'}
              />
            ))}
            </Rows>
          </Card>
          <Small>Points are refreshed monthly as McDonald's open and close. Your ticks are permanent.</Small>
        </>
      )}
    </Screen>
  );
}

const label = (s: Spot) => (s.kind === 'top100' ? `#${s.rank} · ${s.stateName}` : s.stateName);

const st = StyleSheet.create({
  // Big, but a step below the 40pt TICKS title (bug report #10).
  count: { ...font.title, fontSize: 30, color: colors.ink },
  nearest: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  pin: { fontSize: 16, color: colors.ink },
});
