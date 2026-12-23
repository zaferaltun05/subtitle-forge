/** Unpacks the finished ZIP with a program of the system and uses it like a new user would, in an empty folder. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { request } from 'node:http';

const root = join(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const release = join(root, 'releases', `v${version}`);
const [expected, file] = readFileSync(join(release, 'SHA256SUMS.txt'), 'utf8').trim().split(/\s+/);
assert.equal(createHash('sha256').update(readFileSync(join(release, file))).digest('hex'), expected, 'SHA256SUMS.txt does not belong to the ZIP');

mkdirSync(join(root, 'releases'), { recursive: true });
const temporary = mkdtempSync(join(root, 'releases', 'smoke Ğüş-')); // a space and Turkish letters, as in many real paths
let server;
try {
  const windows = process.platform === 'win32';
  if (windows) execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', join(release, file)], { cwd: temporary });
  else execFileSync('unzip', ['-q', join(release, file), '-d', temporary]);
  const app = join(temporary, `SubtitleForge-v${version}`);
  for (const f of ['start-subtitleforge.cmd', 'start-subtitleforge.sh', 'LICENSE', 'README.md', 'docs/USER_GUIDE.md']) assert.ok(existsSync(join(app, f)), `${f} is missing`);
  assert.match(readFileSync(join(app, 'start-subtitleforge.cmd'), 'latin1'), /^(?:[^\r\n]*\r\n)+$/, 'the .cmd file needs CRLF');
  assert.ok(!readFileSync(join(app, 'start-subtitleforge.sh'), 'latin1').includes('\r'), 'the .sh file must not have CR');

  // The command of the start files, without opening a browser.
  const command = /^node (.+) --open$/m.exec(readFileSync(join(app, 'start-subtitleforge.sh'), 'utf8').replace('exec ', ''));
  assert.ok(command, 'the start command was not found');
  server = spawn(process.execPath, command[1].split(' '), { cwd: app, env: { ...process.env, SUBTITLEFORGE_PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no start within 20 s: ${output}`)), 20_000);
    const listen = (chunk) => {
      output += chunk;
      const found = /http:\/\/127\.0\.0\.1:\d+\//.exec(output);
      if (found) { clearTimeout(timer); resolve(found[0]); }
    };
    server.stdout.on('data', listen);
    server.stderr.on('data', listen);
    server.on('exit', (code) => { clearTimeout(timer); reject(new Error(`stopped with ${code}: ${output}`)); });
  });
  assert.ok(!output.includes('Warning'), output);

  const meta = await (await fetch(`${url}api/meta`)).json();
  assert.equal(meta.version, version);
  const post = (path, body, headers = {}) => fetch(`${url}api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const turkish = Buffer.from('1\r\n00:00:01,000 --> 00:00:03,000\r\nI\xfe\xfdk \xe7ok g\xfczel\r\n', 'latin1').toString('base64');
  const answer = await post('parse', { name: 'bölüm.srt', data: turkish });
  assert.equal(answer.status, 200);
  assert.ok((await answer.text()).includes('Işık çok güzel'), 'Windows-1254 was not read');
  assert.equal((await post('parse', {}, { Origin: 'https://evil.example' })).status, 403);
  const foreignHost = await new Promise((resolve, reject) => request(`${url}api/meta`, { headers: { Host: 'evil.example' } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject).end());
  assert.equal(foreignHost, 403);
  for (const [path, kind] of [['', 'text/html'], ['app.js', 'text/javascript'], ['core/qc.ts', 'text/javascript'], ['locales/tr.json', 'application/json']]) {
    const r = await fetch(url + path);
    assert.equal(r.status, 200, path);
    assert.ok(r.headers.get('content-type').startsWith(kind), path);
  }
  assert.equal((await fetch(`${url}package.json`)).status, 404);
  console.log(`The package ${file} starts in an empty folder, reads Windows-1254, serves the page and refuses foreign sites.`);
} finally {
  if (server && server.exitCode === null) {
    const gone = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await gone;
  }
  rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
