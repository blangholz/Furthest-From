// Which button to tap on the iOS location alert, drawn in the app's own print style (not a copy
// of the alert, so it can't pass for the system one): the alert's three choices in the order
// iOS shows them, "Allow While Using App" boxed in a heavy rule with a hand pointing at it, the
// other two faded. Not filled in, so it never looks like a second button to tap here.
// "Allow Once" brings the location-off screen back on every launch.
import { StyleSheet, Text, View } from 'react-native';
import { Card } from './kit';
import { capsNudge, colors, fonts, space, stroke } from './theme';

const CHOICES = ['Allow Once', 'Allow While Using App', "Don't Allow"] as const;
const PICK = 'Allow While Using App';

export function AllowWhileUsingHint() {
  return (
    <Card label="On the pop-up, tap">
      <View accessible accessibilityLabel="On the pop-up, tap Allow While Using App" style={s.list}>
        {CHOICES.map((c) => {
          const on = c === PICK;
          return (
            <View key={c} style={s.row}>
              <View style={[s.choice, on ? s.choiceOn : s.choiceOff]}>
                <Text style={[s.text, on ? s.textOn : s.textOff]}>{c}</Text>
              </View>
              <Text style={[s.hand, !on && { opacity: 0 }]}>👈</Text>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const SIZE = 20;
const s = StyleSheet.create({
  list: { gap: space.sm, paddingVertical: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  choice: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: stroke, borderColor: colors.ink },
  choiceOn: { borderWidth: 3 },
  choiceOff: { opacity: 0.35 },
  text: { ...fonts.condensed, fontSize: SIZE, letterSpacing: 1, ...capsNudge(SIZE) },
  textOn: { color: colors.ink },
  textOff: { color: colors.ink },
  hand: { fontSize: 30, width: 36, textAlign: 'center' },
});
