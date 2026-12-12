// send-email: the shared Supabase project's Send Email auth hook.
// Once turned on (Dashboard > Authentication > Hooks), Supabase sends every auth
// email through here instead of SMTP:
//   - McFarthest sign-in emails go out from MCFARTHEST_FROM with McFarthest's template.
//   - Every other email (PackUp and any other app) is rendered from the project's own
//     templates, exported into packup_templates.json, and sent from the project's
//     existing sender, so it reads exactly as before.
// Turning the hook off in the dashboard puts SMTP back in charge at once.
//
// Secrets (supabase secrets set ...):
//   SEND_EMAIL_HOOK_SECRET  "v1,whsec_..." from the hook's settings page
//   MCFARTHEST_RESEND_API_KEY  a Resend key that can send from both domains (its own
//                              name, so the shared project's RESEND_API_KEY stays PackUp's)
//   MCFARTHEST_FROM         e.g. "McFarthest <signin@getmcfarthest.com>"
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0';
import project from './packup_templates.json' with { type: 'json' };
import { buildEmails, type EmailData, type HookUser, type ProjectTemplates } from './lib.ts';

const fail = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return fail(405, 'method not allowed');

  const payload = await req.text();
  let user: HookUser;
  let email_data: EmailData;
  try {
    const secret = (Deno.env.get('SEND_EMAIL_HOOK_SECRET') ?? '').replace('v1,whsec_', '');
    ({ user, email_data } = new Webhook(secret).verify(payload, Object.fromEntries(req.headers)) as {
      user: HookUser;
      email_data: EmailData;
    });
  } catch {
    return fail(401, 'invalid signature');
  }

  let emails;
  try {
    emails = buildEmails(user, email_data, project as ProjectTemplates, {
      supabaseUrl: Deno.env.get('SUPABASE_URL')!,
      mcfarthestFrom: Deno.env.get('MCFARTHEST_FROM')!,
    });
  } catch (e) {
    console.error('send-email: could not build', email_data.email_action_type, String(e));
    return fail(500, 'could not build email');
  }

  for (const m of emails) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${Deno.env.get('MCFARTHEST_RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, html: m.html }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error('send-email: Resend refused', res.status, body.slice(0, 300));
      return fail(502, `email provider error ${res.status}`);
    }
  }
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
});
