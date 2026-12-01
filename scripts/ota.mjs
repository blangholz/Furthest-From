#!/usr/bin/env node
// Ships the committed mobile JS to testers over the air (EAS Update), no TestFlight build.
//
//   node scripts/ota.mjs            typecheck + tests, then publish to the production channel
//   node scripts/ota.mjs --skip-checks
//
// Phones pick it up the next time the app comes to the front and apply it on the next cold
// start (or right away from DEV > Build > "Restart to update"). Only JS and assets travel
// this way: native changes (new native modules, app.json plugins, permissions, version bump)
// still need `eas build` + TestFlight. runtimeVersion follows the app version, so an update
// only reaches builds of the same version.
//
// Refuses to publish uncommitted changes, so every update maps to a commit, and bug reports
// from it carry that commit (mobile/app.config.js).
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = join(dirname(fileURLToPath(import.meta.url)), '..', 'mobile');
const run = (cmd) => execSync(cmd, { cwd: mobile, stdio: 'inherit' });
const out = (cmd) => execSync(cmd, { cwd: mobile }).toString().trim();

if (out('git status --porcelain -- .')) {
  console.error('mobile/ has uncommitted changes. Commit first so the update maps to a commit.');
  process.exit(1);
}
if (!process.argv.includes('--skip-checks')) {
  run('npx tsc --noEmit');
  run('npx jest --silent');
}
const sha = out('git rev-parse --short=7 HEAD');
const subject = out('git log -1 --pretty=%s').replace(/"/g, "'");
run(`npx eas-cli update --channel production --environment production --non-interactive --message "${sha} ${subject}"`);
console.log(`\nPublished ${sha} to the production channel.`);
