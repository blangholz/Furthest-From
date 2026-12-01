import { useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, fonts, space, stroke } from './theme';
import { stepStyles } from './Steps';

// One outlined box per character when we know how long the answer is (bug reports #84, #85):
// the phone number's ten digits and the sign-in code. A single real TextInput sits invisibly on
// top, so typing, paste, iOS code autofill and the phone-number suggestion all still work. The
// box waiting for the next digit gets a heavier outline. With `free` the same input shows as a
// plain field instead (numbers from outside the US, which have no fixed length).
export function DigitBoxes({ value, groups, free, inputRef, onFocus, onBlur, ...input }: {
  value: string;
  /** Box counts per group, e.g. [3, 3, 4] for a US number or [6] for a code. */
  groups: number[];
  free?: boolean;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
} & Omit<TextInputProps, 'value'>) {
  const [focused, setFocused] = useState(false);
  const total = groups.reduce((a, b) => a + b, 0);
  const next = Math.min(value.length, total - 1);
  let i = 0;
  return (
    <View>
      {free ? null : (
        <View style={s.row} pointerEvents="none">
          {groups.map((n, g) => (
            <View key={g} style={[s.group, { flex: n }]}>
              {Array.from({ length: n }, () => {
                const at = i++;
                return (
                  <View key={at} style={[s.box, focused && at === next && s.active]}>
                    <Text style={s.digit}>{value[at] ?? ''}</Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      )}
      <TextInput
        ref={inputRef}
        {...input}
        value={value}
        style={free ? stepStyles.input : s.overlay}
        caretHidden={!free}
        selectionColor={free ? undefined : 'transparent'}
        onFocus={(e) => { setFocused(true); onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); onBlur?.(e); }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.md },
  group: { flexDirection: 'row', gap: space.xs },
  box: { flex: 1, height: 56, borderWidth: stroke, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  active: { borderWidth: 3 },
  digit: { ...fonts.alternate, fontSize: 24, color: colors.ink, fontVariant: ['tabular-nums'] },
  // Covers the boxes so a tap anywhere focuses it; its own text is invisible.
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', fontSize: 24 },
});
