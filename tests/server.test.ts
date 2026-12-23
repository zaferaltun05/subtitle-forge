import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { encode } from '../src/core/encoding.ts';
import { parse, write } from '../src/core/formats.ts';
import { PROFILES } from '../src/core/qc.ts';
import { safeName, startServer, type Running } from '../src/server/http.ts';
import { replaceSafely } from '../src/server/replacer.ts';
import { findTools } from '../src/server/tools.ts';
import { zip } from '../src/server/zip.ts';
import { cue } from './help.ts';

const root = path.join(import.meta.dirname, '..');
let server: Running;
before(async () => { server = await startServer(0); });
after(() => server.close());

const post = async (name: string, body: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(`${server.url}api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
/** fetch does not allow every header and address, so these requests are written by hand. */
const raw = (options: http.RequestOptions, body = '') => new Promise<{ status: number; text: string }>((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: server.port, ...options }, (res) => {
    let text = '';
    res.on('data', (d) => (text += d)).on('end', () => resolve({ status: res.statusCode!, text }));
  });
  req.on('error', reject).end(body);
});
const b64 = (data: Uint8Array | string) => Buffer.from(data as string).toString('base64');
const SRT = write([cue(1000, 2000, 'Işık söndü'), cue(1500, 3000, 'Şimdi')], 'srt');

describe('protection of the server', () => {
  it('only listens to its own name', async () => {
    for (const host of ['evil.example', `evil.example:${server.port}`, '127.0.0.1', `127.0.0.1.evil.example:${server.port}`]) assert.equal((await raw({ path: '/', headers: { host } })).status, 403, host);
    assert.equal((await raw({ path: '/', headers: { host: `localhost:${server.port}` } })).status, 200);
  });
  it('refuses a request without a Host', async () => {
    const answer = await new Promise<string>((resolve) => {
      const s = net.connect(server.port, '127.0.0.1', () => s.write('GET /api/meta HTTP/1.0\r\n\r\n'));
      s.once('data', (d) => { resolve(String(d)); s.destroy(); });
    });
    assert.match(answer, /^HTTP\/1\.1 403/);
  });
  it('refuses other websites, also those that hide behind null', async () => {
    for (const origin of ['https://evil.example', 'null', `https://127.0.0.1:${server.port}`, 'http://127.0.0.1:1']) assert.deepEqual(await post('parse', {}, { Origin: origin }), { status: 403, body: { error: 'foreignOrigin', params: {} } }, origin);
    for (const site of ['cross-site', 'same-site']) assert.equal((await raw({ path: '/api/meta', headers: { host: `127.0.0.1:${server.port}`, 'Sec-Fetch-Site': site } })).status, 403);
    assert.equal((await post('parse', { data: b64(SRT) }, { Origin: `http://127.0.0.1:${server.port}` })).status, 200);
  });
  it('only takes JSON objects', async () => {
    assert.equal((await post('parse', '{}', { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await post('parse', '{}', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
    for (const bad of ['', '{', '[]', 'null', '"x"']) assert.equal((await post('parse', bad)).status, 400, bad);
  });
  it('gives out only known files, whatever the address looks like', async () => {
    for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/..\\package.json', '/core/../server/http.ts', '/server/http.ts', '/C:/Windows/win.ini', '//etc/passwd', '/%', '/%00', '/api/', '/__proto__']) {
      const r = await raw({ path: p, headers: { host: `127.0.0.1:${server.port}` } });
      assert.equal(r.status, 404, p);
      assert.ok(!r.text.includes('subtitleforge"'));
    }
  });
  it('answers wrong methods and unknown calls clearly', async () => {
    assert.equal((await fetch(`${server.url}api/parse`)).status, 405);
    assert.equal((await fetch(server.url, { method: 'POST' })).status, 405);
    assert.equal((await post('unknown', {})).status, 404);
    assert.equal((await post('constructor', {})).status, 404);
  });
  it('reads a body that is too large to its end and then refuses it', async () => {
    assert.deepEqual(await post('parse', `{"data":"${'A'.repeat(16 << 20)}"}`), { status: 413, body: { error: 'tooLarge', params: { most: 15 } } });
    assert.deepEqual((await post('parse', { data: b64(Buffer.alloc((10 << 20) + 1)) })).body.error, 'tooLarge');
  });
  it('sends strict headers and the page needs nothing they forbid', async () => {
    const r = await fetch(server.url);
    assert.match(r.headers.get('content-security-policy')!, /default-src 'none'; script-src 'self'; style-src 'self'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.doesNotMatch(await r.text(), /<script(?![^>]*src=)|\sstyle=|\son\w+=|https?:\/\//);
  });
  it('gives the browser the same core without types', async () => {
    const r = await fetch(`${server.url}core/qc.ts`);
    assert.match(r.headers.get('content-type')!, /^text\/javascript/);
    assert.doesNotMatch(await r.text(), /export interface|cues: Cue\[\]/);
  });
  it('tells which programs exist, but not where', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subtitleforge-test-'));
    fs.writeFileSync(path.join(dir, 'ffmpeg.exe'), '');
    fs.mkdirSync(path.join(dir, 'whisper.exe'));
    assert.deepEqual(findTools([dir, ''], true), [{ id: 'ffmpeg', found: true }, { id: 'whisper', found: false }]);
    fs.rmSync(dir, { recursive: true });
    const meta = await (await fetch(`${server.url}api/meta`)).json() as { tools: object[]; version: string };
    assert.deepEqual(meta.tools.map((t) => Object.keys(t).join()), ['id,found', 'id,found']);
    assert.equal(meta.version, JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
  });
});

describe('API', () => {
  it('reads Windows-1254 bytes and says that it is a guess', async () => {
    const { body } = await post('parse', { data: b64(encode(SRT, 'windows-1254')) });
    assert.deepEqual([body.encoding, body.certain, body.format, body.cues[0].text], ['windows-1254', false, 'srt', 'Işık söndü']);
  });
  it('exports bytes in the wanted encoding, or names the letters that do not fit', async () => {
    const { body } = await post('export', { cues: [cue(0, 1000, 'ş')], format: 'srt', encoding: 'windows-1254' });
    assert.ok(Buffer.from(body.data, 'base64').includes(0xfe));
    assert.deepEqual(await post('export', { cues: [cue(0, 1000, '日')], format: 'srt', encoding: 'windows-1254' }), { status: 400, body: { error: 'cannotEncode', params: { encoding: 'windows-1254', chars: '日' } } });
  });
  it('wrong values get a reason, never a crash', async () => {
    const good = { cues: [cue(0, 1, 'x')], format: 'srt' };
    for (const [name, body, error] of [
      ['parse', {}, 'badRequest'], ['parse', { data: '§' }, 'badRequest'], ['parse', { data: '' }, 'emptyFile'], ['parse', { data: b64(SRT), encoding: 'klingon' }, 'badEncoding'],
      ['export', { ...good, format: '../x' }, 'badFormat'], ['export', { ...good, cues: 5 }, 'badCues'], ['export', { ...good, style: { font: 'a,b' } }, 'badStyle'],
      ['replace', { cues: [], rules: 'x' }, 'badRules'], ['batch', { files: [] }, 'noFiles'], ['batch', { files: Array(101).fill({}), format: 'srt' }, 'tooManyFiles'], ['batch', { files: [{}], format: 'srt', deltaMs: '5' }, 'badRequest'],
    ] as const) assert.deepEqual([(await post(name, body)).status, (await post(name, body)).body.error], [400, error], `${name} ${error}`);
  });
  it('batch: shifts, replaces, repairs, renames equal names and goes on after a broken file', async () => {
    const files = [{ name: 'film.srt', data: b64(SRT) }, { name: '..\\..\\film.vtt', data: b64(write(parse(SRT).cues, 'vtt')) }, { name: 'broken.srt', data: b64('nothing') }];
    const { body } = await post('batch', { files, format: 'vtt', deltaMs: 500, profile: 'netflix-tr', turkish: true, rules: [{ find: 'IŞIK', replace: 'Lamba' }] });
    assert.deepEqual(body.results.map((r: any) => r.filename ?? r.error), ['film.vtt', 'film (2).vtt', 'unknownFormat']);
    const [first] = body.results;
    assert.ok(first.before > 0 && first.after === 0);
    const text = Buffer.from(first.data, 'base64').toString();
    assert.match(text, /00:00:01\.500 -->[^\n]*\nLamba söndü/);
    assert.ok(body.zip.length > 100);
  });
  it('20 requests at the same time do not mix', async () => {
    const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => post('parse', { data: b64(write([cue(i, i + 1000, `satır ${i}`)], i % 2 ? 'srt' : 'vtt')) })));
    answers.forEach((a, i) => assert.equal(a.body.cues[0].text, `satır ${i}`));
  });
  it('an expression that never ends is stopped, and the server goes on answering meanwhile', async () => {
    const slow = replaceSafely([[cue(0, 1, `${'a'.repeat(60)}!`)]], [{ find: '(a+)+$', replace: '', regex: true, matchCase: true, wholeWord: false }], false, 500);
    const start = performance.now();
    assert.equal((await fetch(`${server.url}api/meta`)).status, 200);
    assert.ok(performance.now() - start < 400);
    await assert.rejects(slow, (e: { key?: string }) => e.key === 'regexTimeout');
    assert.equal((await post('replace', { cues: [cue(0, 1, 'a')], rules: [{ find: 'a', replace: 'b' }] })).body.cues[0].text, 'b');
  });
  it('file names are safe on every system', () => {
    assert.deepEqual(['../../etc/passwd', 'C:\\x\\Bölüm 1.final.srt', 'con.srt', '', '.srt', 'a<b>:"|?*\u0000.srt', ' x. .srt', undefined].map(safeName), ['passwd', 'Bölüm 1.final', '_con', '_', '_', 'a_b_______', 'x', '_']);
  });
  it('ZIP files hold every byte and are the same every time', () => {
    const files = [{ name: 'Işık.srt', data: Buffer.from('ş'.repeat(500)) }, { name: 'b.txt', data: Buffer.alloc(0) }];
    const bytes = zip(files);
    assert.deepEqual(bytes, zip(files));
    const nameLength = bytes.readUInt16LE(26);
    assert.equal(bytes.subarray(30, 30 + nameLength).toString(), 'Işık.srt');
    assert.deepEqual(inflateRawSync(bytes.subarray(30 + nameLength, 30 + nameLength + bytes.readUInt32LE(18))), files[0]!.data);
    assert.equal(bytes.readUInt16LE(bytes.length - 12), 2);
  });
});

describe('texts of the page', () => {
  const read = (name: string) => fs.readFileSync(path.join(root, 'src/web', name), 'utf8');
  const [en, tr] = ['en', 'tr'].map((l) => JSON.parse(read(`locales/${l}.json`)) as Record<string, string>) as [Record<string, string>, Record<string, string>];
  it('English and Turkish have the same keys and the same gaps', () => {
    assert.deepEqual(Object.keys(tr), Object.keys(en));
    const gaps = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort();
    for (const k of Object.keys(en)) {
      assert.ok(en[k]!.trim() && tr[k]!.trim(), k);
      assert.deepEqual(gaps(tr[k]!), gaps(en[k]!), k);
    }
  });
  it('every text that the page asks for exists, and no text is left over', () => {
    const code = fs.readdirSync(path.join(root, 'src/web')).filter((f) => /\.(js|html)$/.test(f)).map(read).join('\n');
    const core = ['core', 'server'].flatMap((d) => fs.readdirSync(path.join(root, 'src', d)).map((f) => fs.readFileSync(path.join(root, 'src', d, f), 'utf8'))).join('\n');
    // A quoted word like 'bar.open' in the page is a text key if its first part is one.
    const groups = new Set(Object.keys(en).map((k) => k.split('.')[0]));
    const used = new Set([...code.matchAll(/['"]([a-z]+)\.([\w.-]+)['"]/gi)].filter((m) => groups.has(m[1]!) && !/^(js|css|svg)$/.test(m[2]!)).map((m) => `${m[1]}.${m[2]}`));
    for (const m of core.matchAll(/(?:new Problem|fail|wrong|refuse)\((?:\d+, )?'(\w+)'/g)) used.add(`error.${m[1]}`);
    for (const m of core.matchAll(/, '(bad(?:Format|Encoding))'\)/g)) used.add(`error.${m[1]}`);
    for (const k of ['badTime', 'stylesLost', 'skippedEvents', 'resorted']) used.add(`warning.${k}`);
    for (const k of ['empty', 'duration', 'overlap', 'gap', 'short', 'long', 'cps', 'wpm', 'cpl', 'lines', 'chain', 'damaged']) used.add(`rule.${k}`);
    for (const k of [...Object.keys(PROFILES), 'custom']) for (const end of ['', '.note']) used.add(`profile.${k}${end}`);
    for (const k of Object.keys(PROFILES.bbc)) used.add(`limit.${k}`);
    for (const k of ['ffmpeg', 'whisper']) used.add(`tool.${k}`);
    used.add('error.internal');
    for (const m of code.matchAll(/throw \{ key: '(\w+)'|reject\(\{ key: '(\w+)'/g)) used.add(`error.${m[1] ?? m[2]}`);
    for (const k of ['srt', 'vtt', 'ass', 'sbv', 'txt']) used.add(`format.${k}`);
    for (const m of code.match(/const KEYS = .*/)![0].matchAll(/, '(\w+)'\]/g)) used.add(`key.${m[1]}`);
    for (const m of code.match(/const TEMPLATES = \{[^;]*/)![0].matchAll(/^  (\w+):/gm)) used.add(`style.${m[1]}`);
    for (const k of ['file', 'encoding', 'lines', 'problems', 'result']) used.add(`batch.col.${k}`);
    assert.deepEqual([...used].filter((k) => !(k in en)), [], 'missing');
    assert.deepEqual(Object.keys(en).filter((k) => !used.has(k)), [], 'left over');
  });
});
