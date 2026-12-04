// node --experimental-strip-types --test supabase/functions/send-email/lib_test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildEmails, confirmationUrl, isMcFarthest, parseTemplate, render } from './lib.ts';
import { MCFARTHEST_HTML } from './mcfarthest_email.ts';
import { DEFAULT_BODIES, DEFAULT_SUBJECTS } from './supabase_defaults.ts';

const SUPA = 'https://abcdefghijklmnop.supabase.co';
const env = { supabaseUrl: SUPA, mcfarthestFrom: 'McFarthest <signin@mcfarthest.example>' };

// Shaped like the shared project's Magic Link template today: a McFarthest branch
// on the redirect, and PackUp's original email in the else branch.
const project = {
  sender_name: 'PackUp',
  sender_email: 'auth@packup.example',
  site_url: 'https://packup.example',
  subjects: {
    ...DEFAULT_SUBJECTS,
    magic_link: '{{ if eq .RedirectTo "farfromfries://auth-callback" }}Your McFarthest sign-in code{{ else }}Your PackUp login link{{ end }}',
  },
  templates: {
    ...DEFAULT_BODIES,
    magic_link:
      '{{ if eq .RedirectTo "farfromfries://auth-callback" }}<b>McFarthest {{ .Token }}</b>{{ else }}<h2>PackUp</h2>\n<p>Code {{ .Token }}</p>\n<a href="{{ .ConfirmationURL }}">Log in</a> {{ .SiteURL }}{{ end }}',
  },
};

const data = (over = {}) => ({
  token: '123456',
  token_hash: 'pkce_abc123',
  redirect_to: 'farfromfries://auth-callback',
  email_action_type: 'magiclink',
  site_url: SUPA + '/auth/v1',
  token_new: '',
  token_hash_new: '',
  ...over,
});
const user = { email: 'player@example.com', user_metadata: { full_name: 'Pat' } };

test('confirmation URL matches what Supabase puts in its own emails', () => {
  assert.equal(
    confirmationUrl(SUPA, 'pkce_abc123', 'magiclink', 'farfromfries://auth-callback'),
    `${SUPA}/auth/v1/verify?token=pkce_abc123&type=magiclink&redirect_to=farfromfries://auth-callback`,
  );
  // A redirect holding & = or # is escaped, as Supabase does.
  assert.equal(
    confirmationUrl(SUPA, 'h', 'signup', 'https://packup.example/cb?x=1'),
    `${SUPA}/auth/v1/verify?token=h&type=signup&redirect_to=https%3A%2F%2Fpackup.example%2Fcb%3Fx%3D1`,
  );
});

test('McFarthest sign-in email: own sender, own template, Supabase-identical markup', () => {
  const [m, ...rest] = buildEmails(user, data(), project, env);
  assert.equal(rest.length, 0);
  assert.equal(m.from, env.mcfarthestFrom);
  assert.equal(m.to, 'player@example.com');
  assert.equal(m.subject, 'Your McFarthest sign-in code');
  const expected = readFileSync(fileURLToPath(new URL('../../templates/mcfarthest_magic_link.html', import.meta.url)), 'utf8')
    .replaceAll('{{ .Token }}', '123456')
    .replaceAll('{{ .Email }}', 'player@example.com')
    .replaceAll('{{ .ConfirmationURL }}', `${SUPA}/auth/v1/verify?token=pkce_abc123&amp;type=magiclink&amp;redirect_to=farfromfries://auth-callback`);
  assert.equal(m.html, expected);
});

test('mcfarthest_email.ts is in sync with the template file', () => {
  const file = readFileSync(fileURLToPath(new URL('../../templates/mcfarthest_magic_link.html', import.meta.url)), 'utf8');
  assert.equal(MCFARTHEST_HTML, file);
});

test('new McFarthest players (signup) also get the McFarthest email', () => {
  const [m] = buildEmails(user, data({ email_action_type: 'signup' }), project, env);
  assert.equal(m.from, env.mcfarthestFrom);
  assert.match(m.html, /type=signup/);
});

test('PackUp magic link: project sender and the else branch, as today', () => {
  const [m] = buildEmails(user, data({ redirect_to: 'https://packup.example/auth' }), project, env);
  assert.equal(m.from, 'PackUp <auth@packup.example>');
  assert.equal(m.subject, 'Your PackUp login link');
  assert.equal(
    m.html,
    `<h2>PackUp</h2>\n<p>Code 123456</p>\n<a href="${SUPA}/auth/v1/verify?token=pkce_abc123&amp;type=magiclink&amp;redirect_to=https://packup.example/auth">Log in</a> https://packup.example`,
  );
});

test('PackUp email with no redirect still goes out from PackUp', () => {
  const [m] = buildEmails(user, data({ redirect_to: '' }), project, env);
  assert.equal(m.from, 'PackUp <auth@packup.example>');
});

test('a McFarthest redirect on a non-sign-in email keeps the shared email', () => {
  const [m] = buildEmails(user, data({ email_action_type: 'recovery' }), project, env);
  assert.equal(m.from, 'PackUp <auth@packup.example>');
  assert.equal(m.subject, 'Reset your password');
  assert.match(m.html, /type=recovery/);
});

test('secure email change sends two emails with the swapped hashes', () => {
  const ms = buildEmails(
    { ...user, new_email: 'new@example.com' },
    data({ email_action_type: 'email_change', redirect_to: '', token: '111111', token_hash_new: 'hash_current', token_new: '222222', token_hash: 'hash_new' }),
    project,
    env,
  );
  assert.equal(ms.length, 2);
  assert.equal(ms[0].to, 'player@example.com');
  assert.match(ms[0].html, /token=hash_current/);
  assert.equal(ms[1].to, 'new@example.com');
  assert.match(ms[1].html, /token=hash_new/);
  assert.match(ms[1].html, /new@example.com as your new email/);
});

test('reauthentication subject carries the code', () => {
  const [m] = buildEmails(user, data({ email_action_type: 'reauthentication', redirect_to: '' }), project, env);
  assert.equal(m.subject, '123456 is your verification code');
});

test('email changed notification goes to the old address', () => {
  const [m] = buildEmails(user, data({ email_action_type: 'email_changed_notification', redirect_to: '', old_email: 'old@example.com' }), project, env);
  assert.equal(m.to, 'old@example.com');
  assert.match(m.html, /from old@example.com to player@example.com/);
});

test('unknown action types fail loudly instead of sending something odd', () => {
  assert.throws(() => buildEmails(user, data({ email_action_type: 'brand_new_kind', redirect_to: '' }), project, env));
});

test('template subset: values are HTML-escaped in bodies, not subjects', () => {
  assert.equal(render('<p>{{ .Email }}</p>', { Email: 'a&b<c>"\'' }, { html: true }), '<p>a&amp;b&lt;c&gt;&#34;&#39;</p>');
  assert.equal(render('{{ .Email }}', { Email: 'a&b' }, { html: false }), 'a&b');
});

test('template subset: if/else if/else, not, ne, nested fields, trim markers', () => {
  const t = '{{ if eq .A "x" }}X{{ else if ne .B "y" }}notY{{ else if not .C }}noC{{ else }}{{ .Data.name }}{{ end }} {{- " " }}';
  assert.throws(() => parseTemplate(t)); // string literal action is not supported
  const ok = '{{ if eq .A "x" }}X{{ else if ne .B "y" }}notY{{ else if not .C }}noC{{ else }}{{ .Data.name }}{{ end }}  {{- .A -}}  !';
  assert.equal(render(ok, { A: 'x', B: 'y', C: 1, Data: {} }, { html: false }), 'Xx!');
  assert.equal(render(ok, { A: 'z', B: 'q', C: 1, Data: {} }, { html: false }), 'notYz!');
  assert.equal(render(ok, { A: 'z', B: 'y', C: '', Data: {} }, { html: false }), 'noCz!');
  assert.equal(render(ok, { A: 'z', B: 'y', C: 1, Data: { name: 'Pat' } }, { html: false }), 'Patz!');
  assert.equal(render('{{ if .A }}{{ if .B }}AB{{ else }}A{{ end }}{{ end }}', { A: 1, B: 0 }, { html: false }), 'A');
});

test('template subset: unsupported syntax throws so the export catches it', () => {
  assert.throws(() => parseTemplate('{{ .Email | upper }}'));
  assert.throws(() => parseTemplate('{{ range .X }}{{ end }}'));
  assert.throws(() => parseTemplate('{{ if .A }}no end'));
});

test('every Supabase default template renders', () => {
  for (const [k, v] of Object.entries(DEFAULT_BODIES)) assert.doesNotThrow(() => parseTemplate(v), k);
  for (const [k, v] of Object.entries(DEFAULT_SUBJECTS)) assert.doesNotThrow(() => parseTemplate(v), k);
});

test('routing only claims McFarthest sign-ins', () => {
  assert.equal(isMcFarthest(data()), true);
  assert.equal(isMcFarthest(data({ redirect_to: 'exp://192.168.1.2:8081' })), false);
  assert.equal(isMcFarthest(data({ email_action_type: 'invite' })), false);
});
