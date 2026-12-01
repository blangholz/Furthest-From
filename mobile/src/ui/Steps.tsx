// The step-by-step look shared by sign-in (email, code) and onboarding (bug reports #53, #54):
// progress ticks across the top, a big question, a bare field, a small note, and the primary
// button pinned to the same spot at the bottom of every step.
import { useFocusEffect } from 'expo-router';
import { useCallback, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View, TextInput } from 'react-native';
import { Button } from './kit';
import { colors, font, fonts, radius, space } from './theme';

/** Email and code come before onboarding, so the progress bar counts them too. */
export const SIGN_IN_STEPS = 2;

/** One tick per step: done and current ones are thick, the rest thin. */
export function StepProgress({ at, total }: { at: number; total: number }) {
  return (
    <View style={s.progress}>
      {Array.from({ length: total }, (_, j) => (
        <View key={j} style={{ flex: 1, height: j <= at ? 4 : 1, alignSelf: 'center', backgroundColor: colors.ink }} />
      ))}
    </View>
  );
}

export type Primary = { title: string; onPress: () => void; busy?: boolean; disabled?: boolean };

/** `keyboardOffset`: how far below the top of the screen this sits when its parent isn't the
 *  page (sign-in's sliding panels), so the button clears the keyboard (bug report #83). */
export function StepScreen({ children, primary, skip, scroll = true, keyboardOffset = 0 }: {
  children: ReactNode; primary: Primary; skip?: { title: string; onPress: () => void }; scroll?: boolean; keyboardOffset?: number;
}) {
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={keyboardOffset}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive" scrollEnabled={scroll}>
        {children}
      </ScrollView>
      <View style={s.footer}>
        <Button {...primary} />
        <View style={s.skipSlot}>
          {skip ? (
            <Pressable onPress={skip.onPress} hitSlop={12} accessibilityRole="button">
              <Text style={s.skip}>{skip.title}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

/** Focus a field as the screen arrives. Right away, so a keyboard that's already up (coming
 *  from the code step) hands straight over and never drops (bug report #82); then again once
 *  the slide-in is done, since a focus mid-transition can be lost (bug report #54). */
export function useFocusOnEnter(ref: RefObject<ComponentRef<typeof TextInput> | null>, when: unknown = true) {
  useFocusEffect(useCallback(() => {
    if (!when) return;
    ref.current?.focus();
    const t = setTimeout(() => { if (!ref.current?.isFocused()) ref.current?.focus(); }, 450);
    return () => clearTimeout(t);
  }, [ref, when]));
}

export const stepStyles = StyleSheet.create({
  input: { borderWidth: 1, borderColor: colors.ink, borderRadius: radius.sm, padding: space.md, fontSize: 17, ...fonts.input },
});

const s = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  body: { padding: space.lg, paddingTop: space.sm, gap: space.md },
  footer: { paddingHorizontal: space.lg, paddingTop: space.sm },
  // Always reserved, so the primary button sits in the same place with or without a skip link.
  skipSlot: { height: 44, alignItems: 'center', justifyContent: 'center' },
  skip: { ...font.small, color: colors.muted },
});
