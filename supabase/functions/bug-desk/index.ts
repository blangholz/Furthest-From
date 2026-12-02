// bug-desk: a narrow door to phone bug reports (Decision #53) for cloud agents that must not
// hold the service role key. Callers send the BUG_DESK_TOKEN secret in `x-bug-desk-token` and
// can only list, claim and re-mark reports. Screenshots come back as signed links (1 hour).
//
//   POST { "action": "peek" }                          new reports, not claimed
//   POST { "action": "claim" }                         claim new reports (new -> seen, atomic)
//   POST { "action": "mark", "status": "fixed", "ids": [3, 4] }   seen | fixed | wontfix | new
import { createClient } from 'npm:@supabase/supabase-js@2';

const STATUSES = ['seen', 'fixed', 'wontfix', 'new'];
const BUCKET = 'fff-bug-reports';
const SIGNED_SECONDS = 3600;

function sameSecret(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  const expected = Deno.env.get('BUG_DESK_TOKEN') ?? '';
  const given = req.headers.get('x-bug-desk-token') ?? '';
  if (!expected || !sameSecret(given, expected)) return new Response('forbidden', { status: 403 });
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });

  let body: { action?: string; status?: string; ids?: unknown[] };
  try { body = await req.json(); } catch { return Response.json({ error: 'bad_json' }, { status: 400 }); }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
    db: { schema: 'fff' },
  });
  const cols = 'id, user_id, created_at, note, context, screenshot_path, status';

  if (body.action === 'mark') {
    const ids = (body.ids ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!STATUSES.includes(body.status ?? '') || !ids.length) return Response.json({ error: 'bad_mark' }, { status: 400 });
    const patch = { status: body.status, ...(body.status === 'seen' ? { seen_at: new Date().toISOString() } : {}) };
    const { data, error } = await db.from('bug_reports').update(patch).in('id', ids).select('id');
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ marked: (data ?? []).map((r) => r.id), status: body.status });
  }

  if (body.action !== 'peek' && body.action !== 'claim') return Response.json({ error: 'bad_action' }, { status: 400 });
  // Claiming is one UPDATE ... RETURNING, so each report goes to exactly one caller
  // (this function, the Mac's /bug-desk, or another cloud run).
  const { data, error } = body.action === 'claim'
    ? await db.from('bug_reports').update({ status: 'seen', seen_at: new Date().toISOString() }).eq('status', 'new').select(cols)
    : await db.from('bug_reports').select(cols).eq('status', 'new').order('created_at');
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const rows = (data ?? []).sort((a, b) => a.id - b.id);

  const userIds = [...new Set(rows.map((r) => r.user_id))];
  const people = userIds.length
    ? (await db.from('profiles').select('id, display_name, username, is_tester').in('id', userIds)).data ?? []
    : [];
  const byId = Object.fromEntries(people.map((p) => [p.id, p]));

  const reports = await Promise.all(rows.map(async (r) => {
    let screenshot_url: string | null = null;
    if (r.screenshot_path) {
      const { data: signed } = await db.storage.from(BUCKET).createSignedUrl(r.screenshot_path, SIGNED_SECONDS);
      screenshot_url = signed?.signedUrl ?? null;
    }
    const p = byId[r.user_id];
    return {
      id: r.id, created_at: r.created_at, note: r.note, context: r.context,
      who: p?.display_name || p?.username || String(r.user_id).slice(0, 8),
      tester: p?.is_tester === true,
      screenshot_ext: r.screenshot_path ? r.screenshot_path.split('.').pop() : null,
      screenshot_url,
    };
  }));
  return Response.json({ reports });
});
