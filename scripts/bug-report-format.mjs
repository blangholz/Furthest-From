// Shared by scripts/bug-reports.mjs (Mac, service role) and scripts/bug-desk-cloud.mjs
// (cloud agents, bug-desk token): prints a bug report the same way in both.
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// "build 3f2a9c1 (ota), 4 mobile commits behind HEAD": tells whether the report is about
// code that has changed since. Reports from before the build stamp have no `build`.
export function buildText(b) {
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

export function describe(r, file) {
  const c = r.context ?? {};
  const where = [c.route, c.platform && `${c.platform} ${c.osVersion ?? ''}`.trim(), c.device, c.appVersion && `v${c.appVersion}`, c.runtime, buildText(c.build)]
    .filter(Boolean).join(' · ');
  const when = new Date(r.created_at).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' });
  return `#${r.id} · ${when} PT · ${r.who}${where ? ` · ${where}` : ''}\n  Note: ${r.note ? JSON.stringify(r.note) : '(none)'}\n  Screenshot: ${file ?? '(none)'}`;
}
