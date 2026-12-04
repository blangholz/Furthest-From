// Exports the shared project's own auth email settings (sender, subjects, bodies)
// into packup_templates.json, so the send-email hook can send every non-McFarthest
// email exactly as Supabase does today. Read-only: it changes nothing in Supabase.
//
//   SUPABASE_ACCESS_TOKEN=<personal access token> SUPABASE_PROJECT_REF=<ref> \
//     node --experimental-strip-types supabase/functions/send-email/export_packup_templates.mjs
//
// It also writes a preview of each email to /tmp/send-email-preview/ so you can
// open them side by side with real ones before turning the hook on.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_BODIES, DEFAULT_SUBJECTS } from './supabase_defaults.ts';
import { parseTemplate, render, confirmationUrl } from './lib.ts';

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.SUPABASE_PROJECT_REF;
if (!token || !ref) {
  console.error('Set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF.');
  process.exit(1);
}

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
  headers: { Authorization: `Bearer ${token}` },
});
if (!res.ok) {
  console.error('Management API said', res.status, await res.text());
  process.exit(1);
}
const cfg = await res.json();

const names = Object.keys(DEFAULT_BODIES);
const out = {
  exported_at: new Date().toISOString(),
  sender_name: cfg.smtp_sender_name ?? '',
  sender_email: cfg.smtp_admin_email ?? '',
  site_url: cfg.site_url ?? '',
  subjects: {},
  templates: {},
  defaults_used: [],
  notifications_enabled: {},
};
if (!out.sender_email) {
  console.error('No SMTP sender in the project settings; nothing to copy. Stopping.');
  process.exit(1);
}

const problems = [];
for (const n of names) {
  const subject = cfg[`mailer_subjects_${n}`];
  const body = cfg[`mailer_templates_${n}_content`];
  out.subjects[n] = subject ? subject : DEFAULT_SUBJECTS[n];
  out.templates[n] = body ? body : DEFAULT_BODIES[n];
  if (!subject || !body) out.defaults_used.push(n);
  if (n.endsWith('_notification')) {
    out.notifications_enabled[n] = Boolean(cfg[`mailer_notifications_${n.replace(/_notification$/, '')}_enabled`]);
  }
  for (const [what, src] of [['subject', out.subjects[n]], ['body', out.templates[n]]]) {
    try {
      parseTemplate(src);
    } catch (e) {
      problems.push(`${n} ${what}: ${e.message}`);
    }
  }
}

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
writeFileSync(here('./packup_templates.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`Wrote packup_templates.json (sender: ${out.sender_name} <${out.sender_email}>)`);
if (out.defaults_used.length) console.log('Blank in the dashboard, so Supabase defaults are used:', out.defaults_used.join(', '));

// Previews with made-up values, for a side-by-side look.
const dir = '/tmp/send-email-preview';
mkdirSync(dir, { recursive: true });
const sample = {
  SiteURL: out.site_url,
  Email: 'someone@example.com',
  NewEmail: 'new@example.com',
  OldEmail: 'old@example.com',
  Token: '123456',
  TokenHash: 'pkce_sample',
  RedirectTo: out.site_url,
  ConfirmationURL: confirmationUrl(`https://${ref}.supabase.co`, 'pkce_sample', 'magiclink', out.site_url),
  Data: {},
  Provider: 'google',
  FactorType: 'totp',
  Phone: '+15555550100',
  OldPhone: '+15555550199',
};
for (const n of names) {
  try {
    const html = render(out.templates[n], sample, { html: true });
    const subject = render(out.subjects[n], sample, { html: false });
    writeFileSync(`${dir}/${n}.html`, `<!-- Subject: ${subject} -->\n${html}`);
  } catch {
    /* already listed in problems */
  }
}
console.log(`Previews in ${dir}/`);

if (problems.length) {
  console.error('\nThese templates use syntax the hook cannot render yet. Do NOT turn the hook on:');
  for (const p of problems) console.error(' -', p);
  process.exit(2);
}
console.log('All templates render. Next: docs/SETUP.md section 2.');
