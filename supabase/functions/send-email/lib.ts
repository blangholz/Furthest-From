// Pure helpers for the send-email auth hook (no Deno or network APIs here, so
// they run under `node --test` too). See index.ts and docs/SETUP.md section 2.
//
// The shared Supabase project has one sender for every app. With the Send Email
// hook turned on, Supabase hands every auth email to this function instead of
// SMTP. McFarthest sign-in emails get McFarthest's sender and template; every
// other email is rendered from the project's own templates (exported into
// packup_templates.json) and sent from the project's existing sender, so the
// other apps' emails stay as they were.

import { MCFARTHEST_HTML, MCFARTHEST_SUBJECT } from './mcfarthest_email.ts';

export type HookUser = {
  email?: string;
  new_email?: string;
  phone?: string;
  user_metadata?: Record<string, unknown>;
};

export type EmailData = {
  token: string;
  token_hash: string;
  redirect_to: string;
  email_action_type: string;
  site_url: string;
  token_new: string;
  token_hash_new: string;
  old_email?: string;
  old_phone?: string;
  provider?: string;
  factor_type?: string;
};

// What export_packup_templates.mjs writes. Blank templates in the dashboard are
// already replaced by Supabase's defaults at export time.
export type ProjectTemplates = {
  sender_name: string;
  sender_email: string;
  site_url: string;
  subjects: Record<string, string>;
  templates: Record<string, string>;
};

export type OutgoingEmail = { from: string; to: string; subject: string; html: string };

// McFarthest asks for sign-in links with this redirect (mobile/src/lib/auth.tsx).
export const MCFARTHEST_REDIRECT_PREFIX = 'farfromfries://';

// The sign-in kinds McFarthest restyles. Anything else from McFarthest (none
// today) keeps the project's shared email.
const MCFARTHEST_ACTIONS = new Set(['magiclink', 'signup', 'email']);

export const isMcFarthest = (d: EmailData) =>
  (d.redirect_to ?? '').startsWith(MCFARTHEST_REDIRECT_PREFIX) && MCFARTHEST_ACTIONS.has(d.email_action_type);

// Hook action type -> Supabase template name (as in the Management API's
// mailer_templates_<name>_content).
export const TEMPLATE_FOR_ACTION: Record<string, string> = {
  signup: 'confirmation',
  invite: 'invite',
  magiclink: 'magic_link',
  email: 'magic_link',
  recovery: 'recovery',
  email_change: 'email_change',
  reauthentication: 'reauthentication',
  password_changed_notification: 'password_changed_notification',
  email_changed_notification: 'email_changed_notification',
  phone_changed_notification: 'phone_changed_notification',
  identity_linked_notification: 'identity_linked_notification',
  identity_unlinked_notification: 'identity_unlinked_notification',
  mfa_factor_enrolled_notification: 'mfa_factor_enrolled_notification',
  mfa_factor_unenrolled_notification: 'mfa_factor_unenrolled_notification',
};

// Same rules as Supabase Auth's own mailer (internal/mailer/templatemailer):
// token and type are query-escaped; redirect_to is escaped only if it holds & = #.
const queryEscape = (s: string) => encodeURIComponent(s).replace(/%20/g, '+').replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encodeRedirect = (r: string) => (/[&=#]/.test(r) ? queryEscape(r) : r);

export function confirmationUrl(supabaseUrl: string, tokenHash: string, type: string, redirectTo: string): string {
  const base = supabaseUrl.replace(/\/+$/, '') + '/auth/v1/verify';
  return `${base}?token=${queryEscape(tokenHash)}&type=${queryEscape(type)}&redirect_to=${encodeRedirect(redirectTo ?? '')}`;
}

// ---- A small subset of Go templates, enough for Supabase email templates ----
// Supported: {{ .Field }}, {{ .Data.key }}, {{ if <cond> }} / {{ else if <cond> }} /
// {{ else }} / {{ end }}, where <cond> is `.Field`, `not .Field`, `eq .Field "x"`
// or `ne .Field "x"`, and the {{- / -}} trim markers. Anything else throws, so
// the export script catches a template this can't render before the hook is on.

type Node =
  | { t: 'text'; v: string }
  | { t: 'var'; path: string[] }
  | { t: 'if'; branches: { cond: string | null; body: Node[] }[] };

const ACTION = /\{\{(-?)\s*([\s\S]*?)\s*(-?)\}\}/g;

function tokenize(src: string): ({ k: 'text'; v: string } | { k: 'act'; v: string })[] {
  const out: ({ k: 'text'; v: string } | { k: 'act'; v: string })[] = [];
  let last = 0;
  let trimNext = false;
  for (const m of src.matchAll(ACTION)) {
    let text = src.slice(last, m.index);
    if (trimNext) text = text.replace(/^\s+/, '');
    if (m[1] === '-') text = text.replace(/\s+$/, '');
    if (text) out.push({ k: 'text', v: text });
    out.push({ k: 'act', v: m[2].trim() });
    trimNext = m[3] === '-';
    last = m.index! + m[0].length;
  }
  let tail = src.slice(last);
  if (trimNext) tail = tail.replace(/^\s+/, '');
  if (tail) out.push({ k: 'text', v: tail });
  return out;
}

const FIELD = /^\.[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const COND = /^(?:(not)\s+(\.[\w.]+)|(eq|ne)\s+(\.[\w.]+)\s+"((?:[^"\\]|\\.)*)"|(\.[\w.]+))$/;

export function parseTemplate(src: string): Node[] {
  const toks = tokenize(src);
  let i = 0;
  function block(stopAt: Set<string>): { nodes: Node[]; stop: string | null } {
    const nodes: Node[] = [];
    while (i < toks.length) {
      const tk = toks[i++];
      if (tk.k === 'text') { nodes.push({ t: 'text', v: tk.v }); continue; }
      const a = tk.v;
      if (a.startsWith('/*')) continue; // comment
      const head = a === 'else' || a === 'end' ? a : a.startsWith('else if ') ? 'else if' : null;
      if (head && stopAt.has(head)) { i--; return { nodes, stop: head }; }
      if (FIELD.test(a)) { nodes.push({ t: 'var', path: a.slice(1).split('.') }); continue; }
      if (a.startsWith('if ')) {
        const branches: { cond: string | null; body: Node[] }[] = [];
        let cond: string | null = checkCond(a.slice(3).trim());
        for (;;) {
          const r = block(new Set(['else', 'else if', 'end']));
          branches.push({ cond, body: r.nodes });
          if (r.stop === null) throw new Error('template: {{ if }} without {{ end }}');
          const t = toks[i++].v;
          if (t === 'end') break;
          if (t === 'else') { cond = null; const r2 = block(new Set(['end'])); branches.push({ cond, body: r2.nodes }); if (r2.stop !== 'end') throw new Error('template: {{ else }} without {{ end }}'); i++; break; }
          cond = checkCond(t.slice('else if '.length).trim());
        }
        nodes.push({ t: 'if', branches });
        continue;
      }
      throw new Error(`template: unsupported action {{ ${a} }}`);
    }
    return { nodes, stop: null };
  }
  const r = block(new Set());
  return r.nodes;
}

function checkCond(c: string): string {
  if (!COND.test(c)) throw new Error(`template: unsupported condition "${c}"`);
  return c;
}

function lookup(data: Record<string, unknown>, path: string[]): unknown {
  let v: unknown = data;
  for (const p of path) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[p] : undefined;
  return v;
}

const truthy = (v: unknown) => !(v === undefined || v === null || v === '' || v === false || v === 0 || (typeof v === 'object' && Object.keys(v as object).length === 0));

function evalCond(c: string, data: Record<string, unknown>): boolean {
  const m = c.match(COND)!;
  if (m[1]) return !truthy(lookup(data, m[2].slice(1).split('.')));
  if (m[3]) {
    const v = String(lookup(data, m[4].slice(1).split('.')) ?? '');
    const lit = m[5].replace(/\\(.)/g, '$1');
    return m[3] === 'eq' ? v === lit : v !== lit;
  }
  return truthy(lookup(data, m[6].slice(1).split('.')));
}

// Supabase renders bodies with html/template, which escapes inserted values.
export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&#34;').replace(/'/g, '&#39;');

export function render(src: string, data: Record<string, unknown>, opts: { html: boolean }): string {
  const walk = (nodes: Node[]): string =>
    nodes
      .map((n) => {
        if (n.t === 'text') return n.v;
        if (n.t === 'var') {
          const v = lookup(data, n.path);
          const s = v === undefined || v === null ? '' : String(v);
          return opts.html ? escapeHtml(s) : s;
        }
        for (const b of n.branches) if (b.cond === null || evalCond(b.cond, data)) return walk(b.body);
        return '';
      })
      .join('');
  return walk(parseTemplate(src));
}

// ---- Building the emails ----

export function buildEmails(
  user: HookUser,
  d: EmailData,
  project: ProjectTemplates,
  env: { supabaseUrl: string; mcfarthestFrom: string },
): OutgoingEmail[] {
  const to = user.email ?? '';
  if (isMcFarthest(d)) {
    const data = {
      Token: d.token,
      TokenHash: d.token_hash,
      ConfirmationURL: confirmationUrl(env.supabaseUrl, d.token_hash, d.email_action_type, d.redirect_to),
      RedirectTo: d.redirect_to,
      Email: to,
    };
    return [{ from: env.mcfarthestFrom, to, subject: render(MCFARTHEST_SUBJECT, data, { html: false }), html: render(MCFARTHEST_HTML, data, { html: true }) }];
  }

  const name = TEMPLATE_FOR_ACTION[d.email_action_type];
  if (!name) throw new Error(`unknown email_action_type ${d.email_action_type}`);
  const body = project.templates[name];
  const subject = project.subjects[name];
  if (body === undefined || subject === undefined) throw new Error(`no exported template for ${name}`);
  const from = project.sender_name ? `${project.sender_name} <${project.sender_email}>` : project.sender_email;
  const base = {
    SiteURL: project.site_url,
    Email: to,
    Data: user.user_metadata ?? {},
    RedirectTo: d.redirect_to,
  };
  const one = (recipient: string, data: Record<string, unknown>): OutgoingEmail => ({
    from,
    to: recipient,
    subject: render(subject, data, { html: false }),
    html: render(body, data, { html: true }),
  });
  const withLink = (tok: string, hash: string) => ({
    ...base,
    Token: tok,
    TokenHash: hash,
    ConfirmationURL: confirmationUrl(env.supabaseUrl, hash, d.email_action_type, d.redirect_to),
  });

  switch (d.email_action_type) {
    case 'email_change': {
      const newEmail = user.new_email ?? '';
      // Hook field names are swapped for backward compatibility (see Supabase docs):
      // token + token_hash_new go to the current address, token_new + token_hash to the new one.
      if (d.token_hash_new) {
        return [
          one(to, { ...withLink(d.token, d.token_hash_new), NewEmail: newEmail }),
          one(newEmail, { ...withLink(d.token_new, d.token_hash), NewEmail: newEmail }),
        ];
      }
      return [one(newEmail, { ...withLink(d.token || d.token_new, d.token_hash), NewEmail: newEmail })];
    }
    case 'reauthentication':
      return [one(to, { ...base, Token: d.token })];
    case 'email_changed_notification':
      // Sent to the old address, like Supabase does.
      return [one(d.old_email || to, { ...base, OldEmail: d.old_email ?? '' })];
    case 'phone_changed_notification':
      return [one(to, { ...base, Phone: user.phone ?? '', OldPhone: d.old_phone ?? '' })];
    case 'identity_linked_notification':
    case 'identity_unlinked_notification':
      return [one(to, { ...base, Provider: d.provider ?? '' })];
    case 'mfa_factor_enrolled_notification':
    case 'mfa_factor_unenrolled_notification':
      return [one(to, { ...base, FactorType: d.factor_type ?? '' })];
    case 'password_changed_notification':
      return [one(to, base)];
    default:
      return [one(to, withLink(d.token, d.token_hash))];
  }
}
