// The invite box shared by Home and Me (Figma: Combined vicinity and current distance 3;
// bug report #14 asked for Me to match Home).
import { StyleSheet, Text } from 'react-native';
import { shareInvite } from '@/lib/invites';
import { brand, Button, Card } from './kit';
import { colors, font } from './theme';

export function InviteCard() {
  return (
    <Card>
      <Text style={s.title}>{brand('McFarthest is more fun with friends')}</Text>
      <Button title="Invite a friend" kind="secondary" onPress={shareInvite} />
    </Card>
  );
}

const s = StyleSheet.create({
  title: { ...font.h2, color: colors.ink },
});
