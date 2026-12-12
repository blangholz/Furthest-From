import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Animated, Easing, Linking, Platform, Pressable, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { formatPhone, phoneEntry, toE164 } from '@/lib/phone';
import { config, demoMode, features, REVIEW_EMAIL } from '@/lib/config';
import { ONBOARDING_STEPS } from '@/onboarding/steps';
import { DigitBoxes } from '@/ui/DigitBoxes';
import { Body, Button, Small, Title } from '@/ui/kit';
import { SIGN_IN_STEPS, StepProgress, StepScreen, stepStyles, useFocusOnEnter } from '@/ui/Steps';
import { colors, font, radius } from '@/ui/theme';

// Step two of sign-in (bug report #38): after the pitch (sign-in.tsx), email then code, drawn
// as the first two steps of onboarding (bug reports #51, #53, #54): same progress ticks, big
// question, bare field, button pinned at the bottom. Email and code sit side by side and slide
// right to left like the screens around them, never a hard swap (bug report #81).
export default function SignInEmail() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  // Text-message codes instead of email (features.phoneSignIn, Twilio Verify via Supabase).
  const byPhone = features.phoneSignIn;
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const codeRef = useRef<ComponentRef<typeof TextInput>>(null);
  useFocusOnEnter(emailRef, !sent);
  const { width } = useWindowDimensions();
  const slide = useRef(new Animated.Value(0)).current; // 0 = email, 1 = code
  // The panels' distance from the top of the screen, for the keyboard spacing (bug report #83).
  const panels = useRef<ComponentRef<typeof View>>(null);
  const [top, setTop] = useState(0);
  // Resend unlocks a minute after each send (bug report #89), Supabase's own resend limit.
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!sent) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sent]);
  const resendIn = Math.max(0, 60 - Math.floor((now - sentAt) / 1000));
  const goTo = (toCode: boolean) => {
    setSent(toCode);
    if (toCode) { setSentAt(Date.now()); setNow(Date.now()); }
    // Focus the next field as the slide starts so the keyboard stays up throughout.
    (toCode ? codeRef : emailRef).current?.focus();
    Animated.timing(slide, { toValue: toCode ? 1 : 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };

  const run = (key: string, fn: () => Promise<void>) => async () => {
    setBusy(key);
    try {
      await fn();
      // Signed in: keep spinning until the next screen slides in over this one (bug report #70).
      // Safety net if a provider returns without actually signing in.
      if (key === 'email' || key === 'resend') setBusy(null); else setTimeout(() => setBusy(null), 8000);
    } catch (e: any) {
      if (e?.code !== 'ERR_REQUEST_CANCELED') Alert.alert('Sign-in problem', String(e?.message ?? e));
      setBusy(null);
    }
  };

  const validEmail = /.+@.+\..+/.test(email);
  const isReview = email.trim().toLowerCase() === REVIEW_EMAIL;
  const sendLink = run('email', async () => {
    await auth.sendMagicLink(email.trim());
    goTo(true);
  });
  const e164 = toE164(phone);
  const sendText = run('email', async () => {
    if (!e164) return;
    await auth.sendPhoneCode(e164);
    goTo(true);
  });

  const rehearsal = auth.rehearsing ? <Small>Dev rehearsal: you're still signed in and nothing gets sent. Use the code 00000.</Small> : null;
  const input = stepStyles.input;

  // Codes are 6 digits (5 in the DEV rehearsal). Once the last one is in, sign in right away
  // (bug report #85); a wrong code clears the boxes so the next try starts fresh.
  const codeLength = auth.rehearsing ? 5 : 6;
  const verify = (c: string) => run('code', async () => {
    try {
      await (byPhone && e164 ? auth.verifyPhoneCode(e164, c) : auth.verifyEmailCode(email, c));
    } catch (e) {
      setCode('');
      throw e;
    }
  })();
  const resend = run('resend', async () => {
    if (byPhone && e164) await auth.sendPhoneCode(e164); else await auth.sendMagicLink(email.trim());
    setCode('');
    setSentAt(Date.now());
    setNow(Date.now());
    codeRef.current?.focus();
  });
  const codeStep = (
    <StepScreen
      keyboardOffset={top}
      primary={{ title: 'Sign in', disabled: code.length < codeLength, busy: busy === 'code', onPress: () => verify(code) }}
      skip={{ title: byPhone ? 'Use a different number' : 'Use a different email', onPress: () => { setCode(''); goTo(false); } }}>
      <Title>Enter the code</Title>
      <DigitBoxes
        inputRef={codeRef}
        groups={[codeLength]}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        value={code}
        // Pasted codes can carry spaces, a newline or surrounding text, and a hard
        // maxLength makes iOS reject the whole paste. Keep the digits only.
        onChangeText={(t) => {
          const c = t.replace(/\D/g, '').slice(0, codeLength);
          setCode(c);
          if (c.length === codeLength && c !== code && !busy) verify(c);
        }}
      />
      <Small>
        {byPhone && e164
          ? `Texted to ${formatPhone(e164)}. Type the code, or tap it above the keyboard.`
          : `Sent to ${email}. Type or paste the code from the email, or tap its link on this phone.`}
      </Small>
      <Pressable onPress={resend} disabled={resendIn > 0 || busy !== null} hitSlop={12} accessibilityRole="button"
        style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Text style={[font.small, { color: resendIn > 0 ? colors.muted : colors.ink, textDecorationLine: resendIn > 0 ? 'none' : 'underline' }]}>
          {busy === 'resend' ? 'Sending…' : resendIn > 0 ? `Resend code in 0:${String(resendIn).padStart(2, '0')}` : 'Resend code'}
        </Text>
      </Pressable>
      {rehearsal}
    </StepScreen>
  );

  let step;
  if (demoMode) {
    step = (
      <StepScreen keyboardOffset={top} primary={{ title: 'Try the demo', busy: busy === 'demo', onPress: run('demo', auth.signInDemo) }}>
        <Title>Demo mode</Title>
        <Body>The app isn't connected to a server yet, so everything runs on this phone with sample players.</Body>
      </StepScreen>
    );
  } else if (byPhone) {
    step = (
      <StepScreen keyboardOffset={top}
        primary={{ title: 'Text me a code', disabled: !e164, busy: busy === 'email', onPress: sendText }}>
        <Title>What's your phone number?</Title>
        {/* A box per digit (bug report #84). US numbers only (bug report #88). */}
        <DigitBoxes
          inputRef={emailRef}
          groups={[3, 3, 4]}
          autoComplete="tel"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          // No returnKeyType: on the phone pad iOS draws it as a floating "Send"
          // pill over the Text me a code button. That button is the only submit.
          autoFocus
          value={phone}
          onChangeText={(t) => setPhone(phoneEntry(t))}
        />
        {/* Wording kept in step with web/sms.html (what the App Store and carriers read). */}
        <Small>We'll text you a 6-digit sign-in code. One text each time you ask. Msg & data rates may apply.</Small>
        <Small>
          Reply STOP to stop texts, HELP for help.{' '}
          <Text style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(`${config.webUrl}/sms`).catch(() => {})}>
            Text message terms
          </Text>
        </Small>
        <Small>Coming back? Use the same number you used before.</Small>
        {rehearsal}
      </StepScreen>
    );
  } else if (isReview) {
    step = (
      <StepScreen keyboardOffset={top} primary={{ title: 'Sign in', disabled: !password, busy: busy === 'password', onPress: run('password', () => auth.signInWithPassword(email, password)) }}>
        <Title>What's your email?</Title>
        <TextInput ref={emailRef} style={input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoFocus />
        <TextInput style={input} placeholder="Password" secureTextEntry autoCapitalize="none" value={password} onChangeText={setPassword} />
      </StepScreen>
    );
  } else {
    step = (
      <StepScreen keyboardOffset={top} primary={{ title: 'Email me a link', disabled: !validEmail, busy: busy === 'email', onPress: sendLink }}>
        <Title>What's your email?</Title>
        <TextInput
          ref={emailRef}
          style={input}
          placeholder="you@example.com"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="send"
          autoFocus
          value={email}
          onChangeText={setEmail}
          onSubmitEditing={() => { if (validEmail) sendLink(); }}
        />
        {/* Your email is your account, so returning players need the same one (bug report #52). */}
        <Small>We'll email you a link and a code.</Small>
        <Small>Coming back? Use the same email you used before. It's your account.</Small>
        {rehearsal}
        {features.socialSignIn && Platform.OS === 'ios' ? (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            cornerRadius={radius.md}
            style={{ height: 52 }}
            onPress={run('apple', auth.signInWithApple)}
          />
        ) : null}
        {features.socialSignIn ? (
          <Button title="Continue with Google" kind="secondary" busy={busy === 'google'} onPress={run('google', auth.signInWithGoogle)} />
        ) : null}
      </StepScreen>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <StepProgress at={sent ? 1 : 0} total={SIGN_IN_STEPS + ONBOARDING_STEPS.length} />
      <View ref={panels} style={{ flex: 1, overflow: 'hidden' }}
        onLayout={() => panels.current?.measureInWindow((_x, y) => setTop(y))}>
        <Animated.View style={{ flex: 1, width: 2 * width, flexDirection: 'row',
          transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [0, -width] }) }] }}>
          <View style={{ width }}>{step}</View>
          <View style={{ width }}>{demoMode ? null : codeStep}</View>
        </Animated.View>
      </View>
    </SafeAreaView>
  );
}
