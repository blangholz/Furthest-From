import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/lib/api';
import { refreshStatus } from '@/lib/status';
import { ONBOARDING_STEPS } from '@/onboarding/steps';
import { SIGN_IN_STEPS, StepProgress } from '@/ui/Steps';
import { colors } from '@/ui/theme';
import { PENDING_INVITE_KEY } from '@/lib/invites';

export default function OnboardingStep() {
  const { step } = useLocalSearchParams<{ step: string }>();
  const i = Math.max(0, ONBOARDING_STEPS.findIndex((x) => x.key === step));
  const { Component } = ONBOARDING_STEPS[i];

  const next = async () => {
    const following = ONBOARDING_STEPS[i + 1];
    if (following) {
      router.push({ pathname: '/onboarding/[step]', params: { step: following.key } });
      return;
    }
    await api.completeOnboarding();
    const code = await AsyncStorage.getItem(PENDING_INVITE_KEY);
    if (code) {
      await api.acceptInvite(code).catch(() => {});
      await AsyncStorage.removeItem(PENDING_INVITE_KEY);
    }
    await refreshStatus(); // flips the guard in _layout, which shows the tabs
  };

  // Each step lays out its own scrolling body and the pinned bottom button (StepScreen).
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      {/* Counts the sign-in email and code steps too (bug report #54). */}
      <StepProgress at={SIGN_IN_STEPS + i} total={SIGN_IN_STEPS + ONBOARDING_STEPS.length} />
      <Component next={next} />
    </SafeAreaView>
  );
}
