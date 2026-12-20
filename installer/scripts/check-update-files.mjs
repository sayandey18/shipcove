#!/usr/bin/env node
// Checks the update files that installed copies of Shipcove read before a
// release is published: latest.yml (Windows) and latest-linux.yml (.deb and
// AppImage). Each must name this version, and every file it lists must sit in
// the same folder with the same size and SHA-512, or electron-updater would
// refuse the download.
//
//   node installer/scripts/check-update-files.mjs <folder> <version>

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [dir, version] = process.argv.slice(2);
if (!dir || !version) {
  console.error('usage: check-update-files.mjs <folder> <version>');
  process.exit(2);
}

/** Reads the few fields electron-builder writes; the files are flat YAML. */
function parseUpdateInfo(text) {
  const info = { version: null, files: [] };
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const top = /^(\w+):\s*(.*)$/.exec(raw);
    if (top) {
      current = null;
      if (top[1] === 'version') info.version = unquote(top[2]);
      continue;
    }
    const item = /^\s+-\s+url:\s*(.+)$/.exec(raw);
    if (item) {
      current = { url: unquote(item[1]) };
      info.files.push(current);
      continue;
    }
    const field = /^\s+(sha512|size):\s*(.+)$/.exec(raw);
    if (field && current) current[field[1]] = field[1] === 'size' ? Number(field[2]) : unquote(field[2]);
  }
  return info;
}

function unquote(v) {
  return v.trim().replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1');
}

const problems = [];
for (const name of ['latest.yml', 'latest-linux.yml']) {
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) {
    problems.push(`${name} is missing`);
    continue;
  }
  const info = parseUpdateInfo(fs.readFileSync(file, 'utf8'));
  if (info.version !== version) problems.push(`${name} is for version ${info.version}, not ${version}`);
  if (info.files.length === 0) problems.push(`${name} lists no files`);
  for (const f of info.files) {
    if (!f.url || f.url.includes('/') || f.url.includes('\\')) {
      problems.push(`${name} lists an unexpected file name: ${f.url}`);
      continue;
    }
    const target = path.join(dir, f.url);
    if (!fs.existsSync(target)) {
      problems.push(`${name} lists ${f.url}, which is not in the release`);
      continue;
    }
    const data = fs.readFileSync(target);
    if (f.size !== data.length) problems.push(`${f.url}: size ${data.length} does not match ${name} (${f.size})`);
    const sha = createHash('sha512').update(data).digest('base64');
    if (f.sha512 !== sha) problems.push(`${f.url}: SHA-512 does not match ${name}`);
    else console.log(`${name}: ${f.url} matches`);
  }
}
if (problems.length) {
  for (const p of problems) console.error(`::error::${p}`);
  process.exit(1);
}
console.log('Update files match the packages.');
