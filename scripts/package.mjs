/**
 * Builds the portable ZIP and SHA256SUMS.txt under releases/v<version>/.
 * The same sources always give the same bytes: fixed order, no dates, fixed line ends.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zip } from '../src/server/zip.ts';

const root = join(import.meta.dirname, '..');
const { name, version, license, description, engines, type } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const folder = `SubtitleForge-v${version}`;
const BINARY = /\.(png|ico)$/;

const text = (value) => Buffer.from(value.replaceAll('\r\n', '\n'));
const read = (path) => (BINARY.test(path) ? readFileSync(join(root, path)) : text(readFileSync(join(root, path), 'utf8')));
const walk = (path) => readdirSync(join(root, path), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${path}/${e.name}`) : [`${path}/${e.name}`]));

const COMMAND = 'node --disable-warning=ExperimentalWarning src/server/index.ts --open';
const entries = new Map([
  ['start-subtitleforge.cmd', Buffer.from([
    '@echo off', 'cd /d "%~dp0"', 'where node >nul 2>nul',
    'if errorlevel 1 (', '  echo SubtitleForge needs Node.js 22.18 or newer: https://nodejs.org', '  pause', '  exit /b 1', ')',
    COMMAND, 'if errorlevel 1 pause', '',
  ].join('\r\n'))],
  ['start-subtitleforge.sh', text([
    '#!/bin/sh', 'cd "$(dirname "$0")" || exit 1',
    'command -v node >/dev/null || { echo "SubtitleForge needs Node.js 22.18 or newer: https://nodejs.org"; exit 1; }',
    `exec ${COMMAND}`, '',
  ].join('\n'))],
  // The package runs without the tools of the developers, so it does not name them.
  ['package.json', text(`${JSON.stringify({ name, version, private: true, description, type, license, engines, scripts: { start: COMMAND } }, null, 2)}\n`)],
]);
for (const path of ['LICENSE', 'README.md', 'README.tr.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md', ...walk('src'), ...walk('assets'), ...walk('docs')]) entries.set(path, read(path));

const data = zip([...entries].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, bytes]) => ({ name: `${folder}/${path}`, data: bytes })));
const target = join(root, 'releases', `v${version}`);
mkdirSync(target, { recursive: true });
const hash = createHash('sha256').update(data).digest('hex');
writeFileSync(join(target, `${folder}-portable.zip`), data);
writeFileSync(join(target, 'SHA256SUMS.txt'), `${hash}  ${folder}-portable.zip\n`);
console.log(`releases/v${version}/${folder}-portable.zip  ${entries.size} files, ${(data.length / 1024).toFixed(0)} KB\nSHA-256 ${hash}`);
