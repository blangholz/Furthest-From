import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Platform, StyleSheet, TextInput, type ScrollViewInstance } from 'react-native';
import { useAuth } from '@/lib/auth';
import { demoMode, features, REVIEW_EMAIL } from '@/lib/config';
import { BackTitle, Body, Button, Card, Gap, Screen, Small } from '@/ui/kit';
import { colors, fonts, radius, space } from '@/ui/theme';

// Step two of sign-in (bug report #38): the sign-in options on their own screen, the email
// field focused with the keyboard up. Step one (sign-in.tsx) is the pitch.
export default function SignInEmail() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);

  // The email card is the last thing on the screen, so when the keyboard opens,
  // scroll to the end: the field and its submit button then sit right above it.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
    });
    return () => sub.remove();
  }, []);

  const run = (key: string, fn: () => Promise<void>) => async () => {
    setBusy(key);
    try {
      await fn();
    } catch (e: any) {
      if (e?.code !== 'ERR_REQUEST_CANCELED') Alert.alert('Sign-in problem', String(e?.message ?? e));
    } finally {
      setBusy(null);
    }
  };

  const validEmail = /.+@.+\..+/.test(email);
  const isReview = email.trim().toLowerCase() === REVIEW_EMAIL;
  const sendLink = run('email', async () => {
    await auth.sendMagicLink(email.trim());
    setSent(true);
  });

  return (
    <Screen scrollRef={scrollRef}>
      <BackTitle onBack={() => router.back()}>Sign in</BackTitle>
      {auth.rehearsing ? (
        <Card label="Dev rehearsal">
          <Small>You're still signed in. Nothing gets sent: tap any option, and for email use the code 00000.</Small>
        </Card>
      ) : null}

      {demoMode ? (
        <Card>
          <Body>Demo mode: the app isn't connected to a server yet, so everything runs on this phone with sample players.</Body>
          <Button title="Try the demo" busy={busy === 'demo'} onPress={run('demo', auth.signInDemo)} />
        </Card>
      ) : (
        <>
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
            <>
              <Button title="Continue with Google" kind="secondary" busy={busy === 'google'} onPress={run('google', auth.signInWithGoogle)} />
              <Gap />
            </>
          ) : null}
          <Card label={sent ? 'Check your email' : features.socialSignIn ? 'Or sign in by email' : 'Sign in by email'}>
            {isReview && !sent ? (
              <>
                <TextInput style={s.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoFocus />
                <TextInput style={s.input} placeholder="Password" secureTextEntry autoCapitalize="none" value={password} onChangeText={setPassword} />
                <Button title="Sign in" disabled={!password} busy={busy === 'password'} onPress={run('password', () => auth.signInWithPassword(email, password))} />
              </>
            ) : !sent ? (
              <>
                <TextInput
                  style={s.input}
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
                <Button
                  title="Email me a link"
                  disabled={!validEmail}
                  busy={busy === 'email'}
                  onPress={sendLink}
                />
              </>
            ) : (
              <>
                <Body>Check {email}. Tap the link on this phone, or type or paste the code from the email.</Body>
                <TextInput
                  style={s.input}
                  placeholder={auth.rehearsing ? '00000' : '123456'}
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  value={code}
                  // Pasted codes can carry spaces, a newline or surrounding text,
                  // and a hard maxLength makes iOS reject the whole paste. Keep the
                  // digits only, up to Supabase's longest code length (10).
                  onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 10))}
                />
                <Button title="Sign in with code" disabled={code.length < (auth.rehearsing ? 5 : 6)} busy={busy === 'code'} onPress={run('code', () => auth.verifyEmailCode(email, code))} />
                <Button title="Use a different email" kind="quiet" onPress={() => setSent(false)} />
              </>
            )}
          </Card>
          {/* Your email is your account, so returning players need the same one (bug report #52). */}
          <Small>Coming back? Sign in with the same email you used before. It's your account.</Small>
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  input: { borderWidth: 1, borderColor: colors.ink, borderRadius: radius.sm, padding: space.md, fontSize: 17, ...fonts.input },
});
