#!/usr/bin/env node
// Points an installed or unpacked copy of Shipcove at a local update feed, for
// the update tests only: in <resources>/app-update.yml, swaps the GitHub
// Releases lines (provider, owner, repo, releaseType and the like) for
// electron-updater's generic provider at the given URL. Every other line, such
// as updaterCacheDirName or a publisherName the installer is checked against,
// stays as it is. Never used for a build that is shipped.
//
//   node installer/scripts/use-local-update-feed.mjs <resources folder> http://127.0.0.1:47621/

import fs from 'node:fs';
import path from 'node:path';

const [resources, url] = process.argv.slice(2);
if (!resources || !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url ?? '')) {
  console.error('usage: use-local-update-feed.mjs <resources folder> http://127.0.0.1:<port>/');
  process.exit(2);
}
const file = path.join(resources, 'app-update.yml');
const old = fs.readFileSync(file, 'utf8');
const feedKeys = /^(provider|url|owner|repo|host|protocol|releaseType|private|vPrefixedTagName|channel):/;
const kept = old.split(/\r?\n/).filter((line) => line.trim() !== '' && !feedKeys.test(line));
if (!kept.some((line) => line.startsWith('updaterCacheDirName:'))) {
  console.error(`${file} has no updaterCacheDirName line:\n${old}`);
  process.exit(1);
}
fs.writeFileSync(file, ['provider: generic', `url: ${url}`, ...kept, ''].join('\n'));
console.log(`${file} now reads updates from ${url}. It was:\n${old.trim()}`);
