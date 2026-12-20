// Writes the commit being deployed to <assets>/__build, so a check can tell which version is live.
'use strict';
const { execSync } = require('child_process');
const { mkdirSync, writeFileSync } = require('fs');
const { join, resolve } = require('path');

const here = __dirname;
const out = resolve(process.argv[2] || join(here, '..', 'public'));
let sha = process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA;
if (!sha) {
  try {
    sha = execSync('git rev-parse HEAD', { cwd: here, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    sha = 'unknown';
  }
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '__build'), sha + '\n');
