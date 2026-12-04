// The pop-up look shared by "How scoring works" (RulesSheet) and the first check-in
// Congratulations (FirstCheckInSheet): a Field Notes card (outlined box on the page yellow)
// over a dimmed screen, a title, one labeled item per ruled row, and a "Got it" button.
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Label, Rows, brand } from './kit';
import { colors, font, space, stroke } from './theme';

export function InfoSheet({ visible, title, items, onClose }: {
  visible: boolean;
  title: string;
  items: [string, string][];
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.dim}>
        {/* The backdrop is a sibling behind the card, not a wrapper around it: a Pressable
            wrapping a ScrollView takes the touch on iOS and the items won't scroll. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={s.card}>
          <Text style={s.title}>{brand(title)}</Text>
          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator>
            <Rows>
              {items.map(([label, text]) => (
                <View key={label} style={s.item}>
                  <Label>{label}</Label>
                  <Text style={s.text}>{brand(text)}</Text>
                </View>
              ))}
            </Rows>
          </ScrollView>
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
  text: { ...font.body, color: colors.ink },
});
