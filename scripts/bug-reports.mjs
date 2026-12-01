#!/usr/bin/env node
// Pulls shake-to-report bug reports (Decision #42) from Supabase for Claude to work on.
//
//   node scripts/bug-reports.mjs              claim new reports, download screenshots to .bug-reports/
//   node scripts/bug-reports.mjs --hook       same, phrased for the Claude Code SessionStart hook
//   node scripts/bug-reports.mjs --watch      become the bug desk: poll every 45 s, claim and print new reports
//   node scripts/bug-reports.mjs --watch --take   same, taking the desk over from another window
//   node scripts/bug-reports.mjs --desk       show which watcher (if any) is the bug desk
//   node scripts/bug-reports.mjs --peek       list new reports without claiming them
//   node scripts/bug-reports.mjs --mark seen 3 4   set status (seen | fixed | wontfix | new)
//
// Several Claude Code windows can run at once. Reading a report claims it: one UPDATE flips
// status new -> seen and returns only the rows this call changed, so Postgres hands each report
// to exactly one session. `--mark new <ids>` releases a report for another session to pick up.
//
// Bug desk: only one Claude window handles reports. --watch writes .bug-reports/desk.json with
// the window's CLAUDE_PID. While that window is open, --hook in other windows claims nothing and
// tells them not to start a watcher, and --watch there exits. The desk window can re-arm its
// 30-minute Monitor freely. When it closes, the next window to start becomes the desk.
// `--watch --take` moves the desk on purpose; the old watcher notices and stops.
//
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local (gitignored).
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.bug-reports');
const args = process.argv.slice(2);
const mode = args[0] ?? '';
const deskFile = join(outDir, 'desk.json');
const POLL_MS = 45_000;
const GRACE_MS = 5 * 60_000; // fallback when CLAUDE_PID is missing: lease outlives its watcher this long
// The Claude Code window this process runs under (hooks and Monitor commands inherit it).
const window = Number(process.env.CLAUDE_PID) || null;

function readDesk() {
  try { return JSON.parse(readFileSync(deskFile, 'utf8')); } catch { return null; }
}
function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
// The live desk, if any. A desk belongs to a Claude window and lasts as long as that window
// is open, so it survives Monitor timeouts and re-arms and frees itself when the window closes.
function liveDesk() {
  const d = readDesk();
  if (!d) return null;
  const running = alive(d.pid);
  const live = d.window ? alive(d.window) : running || Date.now() - d.beat < GRACE_MS;
  return live ? { ...d, running, mine: !!window && d.window === window } : null;
}
function writeDesk(started) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(deskFile, JSON.stringify({ window, pid: process.pid, started, beat: Date.now() }));
}
function deskText(d) {
  const mins = Math.round((Date.now() - d.started) / 60_000);
  return `Claude window pid ${d.window ?? '?'}, desk for ${mins} min, watcher ${d.running ? `running (pid ${d.pid})` : 'stopped'}`;
}

function loadEnv() {
  const env = { ...process.env };
  const file = join(root, '.env.local');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return env;
}

const env = loadEnv();
const url = env.SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  if (mode === '--hook') process.exit(0); // stay quiet at session start
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'fff', 'Content-Profile': 'fff' };

async function rest(path, init = {}) {
  const res = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...headers, ...init.headers } });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

async function newReports(claim) {
  const rows = claim
    ? await rest('bug_reports?status=eq.new&select=*', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'seen', seen_at: new Date().toISOString() }),
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      })
    : await rest('bug_reports?status=eq.new&order=created_at.asc&select=*');
  rows.sort((a, b) => a.id - b.id);
  if (rows.length) {
    const ids = [...new Set(rows.map((r) => r.user_id))].join(',');
    const people = await rest(`profiles?id=in.(${ids})&select=id,display_name,username`);
    const byId = Object.fromEntries(people.map((p) => [p.id, p]));
    for (const r of rows) r.who = byId[r.user_id]?.display_name || byId[r.user_id]?.username || r.user_id.slice(0, 8);
  }
  return rows;
}

async function download(r) {
  if (!r.screenshot_path) return null;
  const ext = r.screenshot_path.split('.').pop();
  const file = join(outDir, `${r.id}.${ext}`);
  if (existsSync(file)) return file;
  const res = await fetch(`${url}/storage/v1/object/fff-bug-reports/${r.screenshot_path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!res.ok) return null;
  mkdirSync(outDir, { recursive: true });
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

// "build 3f2a9c1 (ota), 4 mobile commits behind HEAD": tells whether the report is about
// code that has changed since. Reports from before the build stamp have no `build`.
function buildText(b) {
  if (!b?.gitSha) return null;
  const sha = b.gitSha.replace('+dirty', '');
  let behind = '';
  try {
    const n = Number(execSync(`git rev-list --count ${sha}..HEAD -- mobile`, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim());
    behind = n ? `, ${n} mobile commit${n === 1 ? '' : 's'} behind HEAD` : ', current';
  } catch {
    behind = ', commit not in this checkout';
  }
  return `build ${b.gitSha} (${b.source})${behind}`;
}

function describe(r, file) {
  const c = r.context ?? {};
  const where = [c.route, c.platform && `${c.platform} ${c.osVersion ?? ''}`.trim(), c.device, c.appVersion && `v${c.appVersion}`, c.runtime, buildText(c.build)]
    .filter(Boolean).join(' · ');
  const when = new Date(r.created_at).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' });
  return `#${r.id} · ${when} PT · ${r.who}${where ? ` · ${where}` : ''}\n  Note: ${r.note ? JSON.stringify(r.note) : '(none)'}\n  Screenshot: ${file ?? '(none)'}`;
}

async function list(hook, claim) {
  if (hook) {
    const d = liveDesk();
    if (d && !d.mine) {
      const waiting = (await newReports(false)).length;
      console.log(`McFarthest bug reports: another Claude window is the bug desk (${deskText(d)}). ` +
        'Do not start a bug-report watcher or claim reports in this session; leave them to that window' +
        (waiting ? ` (${waiting} new report${waiting === 1 ? '' : 's'} waiting for it).` : '.') +
        ' Only if Ben asks this window to take over: Monitor `node scripts/bug-reports.mjs --watch --take`.');
      return;
    }
  }
  const rows = await newReports(claim);
  if (!rows.length) {
    if (hook) console.log('McFarthest bug reports: none new. No other window is the bug desk, so this one is: start the live watcher (Monitor: `node scripts/bug-reports.mjs --watch`, 30 min timeout, re-arm on expiry).');
    else console.log('No new bug reports.');
    return;
  }
  const lines = [];
  for (const r of rows) lines.push(describe(r, await download(r)));
  if (hook) {
    console.log(`McFarthest: ${rows.length} new shake-to-report bug report${rows.length === 1 ? '' : 's'} from the app. ` +
      'They are claimed for this session (marked seen, so other Claude windows skip them). ' +
      'Before anything else this session: Read each screenshot, then tell Ben what each report is about and ask any questions you have. ' +
      'Mark them `--mark fixed <ids>` when done. No other window is the bug desk, so this one is: start the live watcher (Monitor: ' +
      '`node scripts/bug-reports.mjs --watch`, 30 min timeout, re-arm on expiry).\n');
  }
  console.log(lines.join('\n\n'));
}

async function watch(take) {
  const d = liveDesk();
  if (d && !d.mine && (d.window || d.running) && !take) {
    console.log(`Not watching: another Claude window is the bug desk (${deskText(d)}). Leave bug reports to it, or run --watch --take to move the desk here.`);
    return;
  }
  const started = d?.mine ? d.started : Date.now(); // a re-arm keeps the desk's age
  // Overwriting the lease also stops any older watcher (same window or the previous desk).
  writeDesk(started);
  process.on('SIGINT', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
  console.log(`This window is now the McFarthest bug desk (pid ${process.pid}). Watching for reports every ${POLL_MS / 1000} s.`);
  for (;;) {
    const cur = readDesk();
    if (cur && cur.pid !== process.pid) {
      console.log(cur.window && cur.window === window
        ? 'A newer watcher in this window took over; this one is stopping.'
        : `Bug desk moved to another Claude window (pid ${cur.window ?? cur.pid}); this watcher is stopping. Stop re-arming it here.`);
      return;
    }
    writeDesk(started);
    try {
      // Claimed rows are no longer new, so each report prints once, in one session only.
      for (const r of await newReports(true)) {
        console.log(`New bug report (claimed for this session) ${describe(r, await download(r)).replace(/\n\s*/g, ' | ')}`);
      }
    } catch (e) {
      console.log(`bug-report watcher error (will retry): ${String(e.message).slice(0, 200)}`);
    }
    await new Promise((res) => setTimeout(res, POLL_MS));
  }
}

async function mark(status, ids) {
  if (!['seen', 'fixed', 'wontfix', 'new'].includes(status) || !ids.length) {
    console.error('Usage: --mark seen|fixed|wontfix|new <id> [id...]');
    process.exit(1);
  }
  const body = { status, ...(status === 'seen' ? { seen_at: new Date().toISOString() } : {}) };
  const rows = await rest(`bug_reports?id=in.(${ids.join(',')})`, {
    method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
  });
  console.log(`Marked ${rows.map((r) => `#${r.id}`).join(', ') || 'nothing'} as ${status}.`);
}

try {
  if (mode === '--watch') await watch(args.includes('--take'));
  else if (mode === '--desk') { const d = liveDesk(); console.log(d ? `Bug desk: ${deskText(d)}.` : 'No window is the bug desk.'); }
  else if (mode === '--mark') await mark(args[1], args.slice(2));
  else await list(mode === '--hook', mode !== '--peek');
} catch (e) {
  if (mode === '--hook') console.log(`McFarthest bug reports: could not check (${String(e.message).slice(0, 200)}).`);
  else { console.error(e.message); process.exit(1); }
}
