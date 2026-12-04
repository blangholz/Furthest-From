#!/usr/bin/env node
// Bug reports for cloud agents (Decision #53): same job as scripts/bug-reports.mjs, but through
// the bug-desk Edge Function with its narrow BUG_DESK_TOKEN instead of the service role key.
//
//   node scripts/bug-desk-cloud.mjs                 claim new reports, download screenshots to .bug-reports/
//   node scripts/bug-desk-cloud.mjs peek            list new reports without claiming
//   node scripts/bug-desk-cloud.mjs mark fixed 3 4  set status (seen | fixed | wontfix | new)
//
// Needs BUG_DESK_URL and BUG_DESK_TOKEN in the environment (or the gitignored .env.local).
// Only Node and git: no npm install.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe } from './bug-report-format.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.bug-reports');
const [cmd = 'claim', ...rest] = process.argv.slice(2);

const env = { ...process.env };
const envFile = join(root, '.env.local');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
if (!env.BUG_DESK_URL || !env.BUG_DESK_TOKEN) {
  console.error('Missing BUG_DESK_URL / BUG_DESK_TOKEN.');
  process.exit(1);
}

async function call(body) {
  const res = await fetch(env.BUG_DESK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-bug-desk-token': env.BUG_DESK_TOKEN },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`bug-desk ${res.status}: ${await res.text()}`);
  return res.json();
}

async function download(r) {
  if (!r.screenshot_url) return null;
  const file = join(outDir, `${r.id}.${r.screenshot_ext ?? 'jpg'}`);
  if (existsSync(file)) return file;
  const res = await fetch(r.screenshot_url);
  if (!res.ok) return null;
  mkdirSync(outDir, { recursive: true });
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

try {
  if (cmd === 'mark') {
    const [status, ...ids] = rest;
    if (!status || !ids.length) throw new Error('Usage: mark seen|fixed|wontfix|new <id> [id...]');
    const out = await call({ action: 'mark', status, ids: ids.map(Number) });
    console.log(`Marked ${out.marked.map((id) => `#${id}`).join(', ') || 'nothing'} as ${out.status}.`);
  } else if (cmd === 'claim' || cmd === 'peek') {
    const { reports } = await call({ action: cmd });
    if (!reports.length) console.log('No new bug reports.');
    else {
      const lines = [];
      for (const r of reports) lines.push(describe(r, await download(r)));
      console.log(lines.join('\n\n'));
    }
  } else {
    throw new Error(`Unknown command "${cmd}". Use claim, peek or mark.`);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
