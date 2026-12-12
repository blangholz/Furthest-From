#!/usr/bin/env node
// Hourly bug inbox sync (Decision #53, cloud version). Run by .github/workflows/bug-inbox.yml.
// Moves new phone bug reports out of Supabase into a PRIVATE inbox repo that a Duet routine can
// read, and applies the status requests that routine leaves behind. Reports never go to this
// public repo or to GitHub issues.
//
//   node scripts/bug-inbox-sync.mjs <inbox checkout dir>
//
// Needs BUG_DESK_URL and BUG_DESK_TOKEN (the bug-desk Edge Function). Only Node: no npm install.
//
// Inbox layout (docs/bug-inbox/README.md is copied in as the inbox's README.md):
//   reports/<id>/     waiting for the routine: report.json, report.md, screenshot.<ext>
//   handled/<id>/     the routine moved it here after pushing a "(bug report #N)" fix
//   needs-ben/<id>/   the routine moved it here with question.md
//   requests/*.json   {"status":"fixed|wontfix|new","ids":[3],"why":"..."}: applied, then deleted
//   held.json         ids handed back to Ben's Mac desk: kept "new", never pulled in again
//   log.md            one line per run that changed something
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe } from './bug-report-format.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const inbox = process.argv[2];
if (!inbox || !existsSync(inbox)) {
  console.error('Usage: node scripts/bug-inbox-sync.mjs <inbox checkout dir>');
  process.exit(1);
}
const { BUG_DESK_URL, BUG_DESK_TOKEN } = process.env;
if (!BUG_DESK_URL || !BUG_DESK_TOKEN) {
  console.error('Missing BUG_DESK_URL / BUG_DESK_TOKEN.');
  process.exit(1);
}

const STATUSES = ['fixed', 'wontfix', 'new'];
const FOLDERS = ['reports', 'handled', 'needs-ben'];
const log = [];

async function call(body) {
  const res = await fetch(BUG_DESK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-bug-desk-token': BUG_DESK_TOKEN },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`bug-desk ${res.status}: ${await res.text()}`);
  return res.json();
}

const heldFile = join(inbox, 'held.json');
const readHeld = () => {
  try { return new Set(JSON.parse(readFileSync(heldFile, 'utf8')).map(Number)); } catch { return new Set(); }
};
const held = readHeld();
const saveHeld = () => writeFileSync(heldFile, JSON.stringify([...held].sort((a, b) => a - b), null, 2) + '\n');
const inInbox = (id) => FOLDERS.some((f) => existsSync(join(inbox, f, String(id))));

// 0. Keep the inbox README in step with this repo's copy.
const readmeSrc = join(root, 'docs', 'bug-inbox', 'README.md');
const readmeDst = join(inbox, 'README.md');
if (existsSync(readmeSrc) && (!existsSync(readmeDst) || readFileSync(readmeSrc, 'utf8') !== readFileSync(readmeDst, 'utf8'))) {
  copyFileSync(readmeSrc, readmeDst);
}

// 1. Claim new reports (new -> seen, atomic) and file each one.
const { reports } = await call({ action: 'claim' });
const giveBack = [];
for (const r of reports) {
  if (held.has(r.id)) { giveBack.push(r.id); continue; }
  if (inInbox(r.id)) continue;
  const dir = join(inbox, 'reports', String(r.id));
  mkdirSync(dir, { recursive: true });
  let shot = null;
  if (r.screenshot_url) {
    const res = await fetch(r.screenshot_url);
    if (res.ok) {
      shot = `screenshot.${r.screenshot_ext ?? 'jpg'}`;
      writeFileSync(join(dir, shot), Buffer.from(await res.arrayBuffer()));
    }
  }
  const { screenshot_url, ...rest } = r;
  writeFileSync(join(dir, 'report.json'), JSON.stringify({ ...rest, screenshot: shot }, null, 2) + '\n');
  writeFileSync(join(dir, 'report.md'), describe(r, shot) + '\n');
  log.push(`filed #${r.id}`);
}

// 2. Apply the routine's status requests.
const reqDir = join(inbox, 'requests');
if (existsSync(reqDir)) {
  for (const name of readdirSync(reqDir).filter((n) => n.endsWith('.json')).sort()) {
    const file = join(reqDir, name);
    try {
      const req = JSON.parse(readFileSync(file, 'utf8'));
      const ids = (req.ids ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
      if (!STATUSES.includes(req.status) || !ids.length) throw new Error('needs status fixed|wontfix|new and ids');
      const out = await call({ action: 'mark', status: req.status, ids });
      for (const id of out.marked) req.status === 'new' ? held.add(id) : held.delete(id);
      log.push(`marked ${out.marked.map((id) => `#${id}`).join(', ') || 'nothing'} ${req.status}${req.why ? ` (${String(req.why).slice(0, 120)})` : ''}`);
      rmSync(file);
    } catch (e) {
      log.push(`request ${name} not applied: ${e.message}`);
    }
  }
}

// 3. Reports handed back to Ben stay "new" for his Mac desk.
if (giveBack.length) {
  await call({ action: 'mark', status: 'new', ids: giveBack });
}
if (held.size || existsSync(heldFile)) saveHeld();

if (log.length) {
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  appendFileSync(join(inbox, 'log.md'), `- ${stamp}: ${log.join('; ')}\n`);
}
console.log(log.length ? log.join('\n') : 'Nothing new.');
