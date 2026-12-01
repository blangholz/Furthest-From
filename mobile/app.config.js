// Adds a build stamp to app.json's config: the git commit the JS bundle was made from.
// Bug reports send it (src/lib/build-info.ts), so Claude can tell whether a report is about
// code that has since changed. EAS cloud builds set EAS_BUILD_GIT_COMMIT_HASH; local runs
// (expo start, eas update) ask git. "+dirty" means uncommitted changes were bundled.
const { execSync } = require('node:child_process');

function gitSha() {
  const fromEas = process.env.EAS_BUILD_GIT_COMMIT_HASH;
  if (fromEas) return fromEas.slice(0, 7);
  try {
    const sha = execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = execSync('git status --porcelain -- .', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return dirty ? `${sha}+dirty` : sha;
  } catch {
    return undefined;
  }
}

module.exports = ({ config }) => ({
  ...config,
  extra: { ...config.extra, gitSha: gitSha() },
});
