// The one-time "Congratulations" pop-up after a player's first scoring check-in: the points
// it earned (miles from the nearest McDonald's), where that puts them on the season board,
// and how the streak strip turns into Extra Fries. Same Field Notes card as RulesSheet.
// Shown once per install; Home decides when (see maybeShowFirstCheckIn).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { api, type LogResult } from '@/lib/api';
import { features } from '@/lib/config';
import { formatMiles } from '@/lib/geo';
import { Button, Label, Rows, brand } from './kit';
import { ordinal } from './format';
import { colors, font, space, stroke } from './theme';

const SEEN_KEY = 'fff.firstCheckInSeen';

export type FirstCheckIn = {
  result: LogResult;
  rank: number | null;
  credits: number;
  per: number;
};

/** For a normal check-in that scored, returns the pop-up's data the first time only. */
export async function maybeShowFirstCheckIn(
  result: LogResult,
  streak: { credits: number; per: number } | null,
): Promise<FirstCheckIn | null> {
  if (result.kind !== 'ping' || result.zone !== 'scoring' || !streak) return null;
  try {
    if (await AsyncStorage.getItem(SEEN_KEY)) return null;
    await AsyncStorage.setItem(SEEN_KEY, '1');
  } catch {
    return null;
  }
  let rank: number | null = null;
  try {
    const rows = await api.leaderboard(features.friends ? 'friends' : 'global', 'season');
    rank = rows.find((r) => r.isMe)?.rank ?? null;
  } catch {
    // No rank line if the board can't load.
  }
  return { result, rank, credits: streak.credits, per: streak.per };
}

/** DEV: let the pop-up show again on the next scoring check-in. */
export const resetFirstCheckIn = () => AsyncStorage.removeItem(SEEN_KEY);

export function FirstCheckInSheet({ data, onClose }: { data: FirstCheckIn | null; onClose: () => void }) {
  if (!data) return null;
  const { result, rank, credits, per } = data;
  const mi = formatMiles(result.distanceMi);
  const items: [string, string, string][] = [
    ['Points', `+${formatMiles(result.points)}`, `You were ${mi} miles from the nearest McDonald's, so you earned ${formatMiles(result.points)} points.`],
    ...(rank ? [['Leaderboard', `#${rank}`, `That puts you ${ordinal(rank)} on the leaderboard this season.`] as [string, string, string]] : []),
    result.extraFriesEarned
      ? ['Streak', `${credits}/${per}`, `You also earned Extra Fries: a bonus check-in you can use any time.`]
      : ['Streak', `${credits}/${per}`, `Every check-in adds to your streak. Get to ${per} and you earn Extra Fries: a bonus check-in you can use any time.`],
  ];
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.dim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={s.card}>
          <Text style={s.title}>{brand('Congratulations!')}</Text>
          <Rows>
            {items.map(([label, value, text]) => (
              <View key={label} style={s.item}>
                <View style={s.head}>
                  <Label>{label}</Label>
                  <Text style={s.value}>{value}</Text>
                </View>
                <Text style={s.text}>{brand(text)}</Text>
              </View>
            ))}
          </Rows>
          <Button title="Got it" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  dim: { flex: 1, backgroundColor: 'rgba(26,26,20,0.55)', justifyContent: 'center', padding: space.lg },
  card: { backgroundColor: colors.bg, borderWidth: stroke, borderColor: colors.ink, padding: space.lg, gap: space.md, maxHeight: '88%' },
  title: { ...font.h2, color: colors.ink },
  item: { paddingVertical: 10, gap: 4 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  value: { ...font.value, color: colors.ink },
  text: { ...font.body, color: colors.ink },
});
