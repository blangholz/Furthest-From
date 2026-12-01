// The invite box shared by Home and Me (Figma: Combined vicinity and current distance 3;
// bug report #14 asked for Me to match Home). Unboxed: the line floats, the button sits below (bug report #16).
import { StyleSheet, Text, View } from 'react-native';
import { shareInvite } from '@/lib/invites';
import { brand, Button } from './kit';
import { colors, font, space } from './theme';

export function InviteCard() {
  return (
    <View style={s.wrap}>
      <Text style={s.title}>{brand('McFarthest is more fun with friends')}</Text>
      <Button title="Invite a friend" kind="secondary" onPress={shareInvite} />
    </View>
  );
}

const s = StyleSheet.create({
  // Same break above as the Leaderboard heading gets (screen gap + space.md).
  wrap: { gap: space.md, marginTop: space.md },
  title: { ...font.h2, color: colors.ink },
});
