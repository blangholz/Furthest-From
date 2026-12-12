#!/usr/bin/env node
// App Store Connect API helper (no dependencies).
//   node scripts/asc.mjs status     builds, beta review, groups, testers
//   node scripts/asc.mjs feedback   TestFlight screenshot feedback + crash reports
//   node scripts/asc.mjs get <path> raw GET, e.g. /v1/apps
//   node scripts/asc.mjs submit-beta "What to test"   newest build -> external group with
//                                  public link, sets What to Test, submits for beta review
// Key: ~/.appstoreconnect/private_keys/AuthKey_<ASC_KEY_ID>.p8 (never in git).
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const KEY_ID = process.env.ASC_KEY_ID ?? 'D9K62585MP';
const ISSUER = process.env.ASC_ISSUER_ID ?? '69a6de81-99a0-47e3-e053-5b8c7c11a4d1';
const BUNDLE = 'app.farfromfries';

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function token() {
  const key = createPrivateKey(readFileSync(`${homedir()}/.appstoreconnect/private_keys/AuthKey_${KEY_ID}.p8`));
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' });
  const body = b64({ iss: ISSUER, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' });
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
}
const jwt = token();
async function api(method, path, body) {
  const res = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method, headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return {};
  const json = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${path}: ${JSON.stringify(json.errors?.map((e) => e.detail ?? e.title))}`);
  return json;
}
const get = (path) => api('GET', path);
const day = (s) => (s ? new Date(s).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'short', timeStyle: 'short' }) : '');

const [cmd = 'status', arg] = process.argv.slice(2);
if (cmd === 'get') {
  console.log(JSON.stringify(await get(arg), null, 2));
  process.exit(0);
}
const app = (await get(`/v1/apps?filter[bundleId]=${BUNDLE}`)).data[0];
if (!app) throw new Error(`No app with bundle id ${BUNDLE}`);

if (cmd === 'status') {
  console.log(`App: ${app.attributes.name} (${app.id})`);
  const builds = await get(`/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5&include=buildBetaDetail,preReleaseVersion`);
  const details = Object.fromEntries((builds.included ?? []).filter((i) => i.type === 'buildBetaDetails').map((i) => [i.id, i.attributes]));
  const versions = Object.fromEntries((builds.included ?? []).filter((i) => i.type === 'preReleaseVersions').map((i) => [i.id, i.attributes.version]));
  console.log('\nBuilds:');
  if (!builds.data.length) console.log('  none yet');
  for (const b of builds.data) {
    const d = details[b.relationships.buildBetaDetail.data?.id] ?? {};
    const v = versions[b.relationships.preReleaseVersion.data?.id] ?? '?';
    const review = await get(`/v1/betaAppReviewSubmissions?filter[build]=${b.id}`).catch(() => ({ data: [] }));
    console.log(`  ${v} (${b.attributes.version})  uploaded ${day(b.attributes.uploadedDate)}  processing=${b.attributes.processingState}` +
      `  internal=${d.internalBuildState ?? '-'}  external=${d.externalBuildState ?? '-'}` +
      `  betaReview=${review.data[0]?.attributes.betaReviewState ?? 'not submitted'}` +
      `${b.attributes.usesNonExemptEncryption == null ? '  (encryption question unanswered)' : ''}`);
  }
  const groups = await get(`/v1/apps/${app.id}/betaGroups?limit=20`);
  console.log('\nGroups:');
  for (const g of groups.data) {
    const t = await get(`/v1/betaGroups/${g.id}/betaTesters?limit=200`);
    const a = g.attributes;
    console.log(`  ${a.name}  ${a.isInternalGroup ? 'internal' : 'external'}  testers=${t.data.length}` +
      `${a.publicLinkEnabled ? `  public link: ${a.publicLink} (limit ${a.publicLinkLimit ?? 'none'})` : ''}`);
  }
}

if (cmd === 'feedback') {
  const shots = await get(`/v1/apps/${app.id}/betaFeedbackScreenshotSubmissions?limit=50`).catch((e) => ({ error: e.message, data: [] }));
  const crashes = await get(`/v1/apps/${app.id}/betaFeedbackCrashSubmissions?limit=50`).catch((e) => ({ error: e.message, data: [] }));
  console.log(`Screenshot feedback: ${shots.data.length}${shots.error ? ` (${shots.error})` : ''}`);
  for (const f of shots.data) {
    const a = f.attributes;
    console.log(`- ${day(a.createdDate)} ${a.email ?? ''} [${a.deviceModel ?? ''} iOS ${a.osVersion ?? ''}]\n  "${a.comment ?? ''}"`);
    for (const s of a.screenshots ?? []) console.log(`  screenshot: ${s.url}`);
  }
  console.log(`\nCrash reports: ${crashes.data.length}${crashes.error ? ` (${crashes.error})` : ''}`);
  for (const f of crashes.data) {
    const a = f.attributes;
    console.log(`- ${day(a.createdDate)} ${a.email ?? ''} [${a.deviceModel ?? ''} iOS ${a.osVersion ?? ''}] "${a.comment ?? ''}"`);
  }
}

if (cmd === 'submit-beta') {
  const GROUP = 'Public testers';
  const build = (await get(`/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=1`)).data[0];
  if (!build) throw new Error('No build uploaded yet');
  // What to Test (en-US)
  const locs = (await get(`/v1/builds/${build.id}/betaBuildLocalizations`)).data;
  const en = locs.find((l) => l.attributes.locale === 'en-US');
  if (arg) {
    if (en) await api('PATCH', `/v1/betaBuildLocalizations/${en.id}`, { data: { type: 'betaBuildLocalizations', id: en.id, attributes: { whatsNew: arg } } });
    else await api('POST', '/v1/betaBuildLocalizations', { data: { type: 'betaBuildLocalizations', attributes: { locale: 'en-US', whatsNew: arg },
      relationships: { build: { data: { type: 'builds', id: build.id } } } } });
    console.log('What to Test set');
  }
  // External group with a public link
  let group = (await get(`/v1/apps/${app.id}/betaGroups?limit=50`)).data.find((g) => !g.attributes.isInternalGroup && g.attributes.name === GROUP);
  if (!group) {
    group = (await api('POST', '/v1/betaGroups', { data: { type: 'betaGroups',
      attributes: { name: GROUP, publicLinkEnabled: true, publicLinkLimitEnabled: false, feedbackEnabled: true },
      relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data;
    console.log(`Created external group "${GROUP}"`);
  }
  await api('POST', `/v1/betaGroups/${group.id}/relationships/builds`, { data: [{ type: 'builds', id: build.id }] });
  console.log(`Build ${build.attributes.version} added to "${GROUP}"`);
  const existing = (await get(`/v1/betaAppReviewSubmissions?filter[build]=${build.id}`)).data[0];
  if (existing) console.log(`Already submitted: ${existing.attributes.betaReviewState}`);
  else {
    const sub = await api('POST', '/v1/betaAppReviewSubmissions', { data: { type: 'betaAppReviewSubmissions',
      relationships: { build: { data: { type: 'builds', id: build.id } } } } });
    console.log(`Submitted for beta review: ${sub.data.attributes.betaReviewState}`);
  }
  const g = (await get(`/v1/betaGroups/${group.id}`)).data.attributes;
  console.log(`Public link: ${g.publicLinkEnabled ? g.publicLink ?? '(appears after approval)' : 'off'}`);
}
