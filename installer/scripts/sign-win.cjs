'use strict';
// Code-signing hook for electron-builder (win.signtoolOptions.sign).
//
// Off unless SHIPCOVE_SIGN_COMMAND is set: installer/build-win.mjs only passes
// this hook to electron-builder when it is. See docs/CODE-SIGNING.md.
//
// SHIPCOVE_SIGN_COMMAND is a command line run once for every file electron-builder
// signs (Shipcove.exe, the uninstaller, the installer). "{file}" in it is
// replaced by the file's full path, in double quotes. Keep passwords and keys
// in environment variables that the command reads (for example
// %SIGN_PASSWORD%), never in the command itself: this script never prints the
// command, only the name of the file it signs.

const { spawnSync } = require('node:child_process');
const path = require('node:path');

function signCommand(template, file) {
  if (!template.includes('{file}')) throw new Error('SHIPCOVE_SIGN_COMMAND must contain {file} where the file path goes.');
  if (file.includes('"')) throw new Error(`Refusing to sign a file whose path contains a quote: ${path.basename(file)}`);
  return template.split('{file}').join(`"${file}"`);
}

async function sign(configuration) {
  const template = process.env.SHIPCOVE_SIGN_COMMAND ?? process.env.WPSHIP_SIGN_COMMAND;
  if (!template) throw new Error('SHIPCOVE_SIGN_COMMAND is not set, so there is nothing to sign with.');
  const file = configuration.path;
  console.log(`  signing ${path.basename(file)}`);
  const res = spawnSync(signCommand(template, file), { shell: true, stdio: 'inherit', windowsHide: true });
  if (res.error) throw new Error(`Signing ${path.basename(file)} could not start: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`Signing ${path.basename(file)} failed (exit ${res.status}).`);
}

module.exports = sign;
module.exports.default = sign;
module.exports.sign = sign;
module.exports.signCommand = signCommand;
