/** The local web server: gives out the page and offers a small API for files. It keeps nothing and writes nothing. */
import fs from 'node:fs';
import http from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { LIMITS, readCues, shift, MAX_MS, type Cue } from '../core/cues.ts';
import { decode, encode, ENCODINGS, type Encoding } from '../core/encoding.ts';
import { FORMATS, parse, readStyle, write, type Format, type Warning } from '../core/formats.ts';
import { Problem } from '../core/problem.ts';
import { lint, readFps, readProfile, repair } from '../core/qc.ts';
import { readRules } from '../core/replace.ts';
import { replaceSafely } from './replacer.ts';
import { findTools } from './tools.ts';
import { zip } from './zip.ts';

const root = path.join(import.meta.dirname, '../..');
export const VERSION: string = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const MB = 1 << 20;
export const MOST = { file: 10 * MB, files: 100, body: 15 * MB, batch: 45 * MB };
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.ts': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; media-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

// ---- the page -------------------------------------------------------------------------------------------

/** Every file that may be given out, by address. Nothing else can be reached, whatever the address looks like. */
function listFiles(): Map<string, string> {
  const files = new Map<string, string>();
  const add = (dir: string, at: string) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (e.isDirectory()) add(`${dir}/${e.name}`, `${at}${e.name}/`);
      else if (e.isFile() && TYPES[path.extname(e.name)]) files.set(at + e.name, path.join(root, dir, e.name));
    }
  };
  add('src/web', '/');
  add('src/core', '/core/');
  add('assets', '/');
  files.set('/', files.get('/index.html')!);
  return files;
}
/** The browser gets the same TypeScript modules as the server, only without the types. */
function readPage(file: string): Buffer | string {
  return file.endsWith('.ts') ? stripTypeScriptTypes(fs.readFileSync(file, 'utf8')) : fs.readFileSync(file);
}

// ---- the API --------------------------------------------------------------------------------------------

type Body = Record<string, unknown>;
const oneOf = <T extends string>(all: readonly T[], v: unknown, key: string): T => all.find((x) => x === v) ?? fail(key, { value: String(v).slice(0, 40) });
function fail(key: string, params: Record<string, string | number> = {}): never {
  throw new Problem(key, params);
}
function bytesOf(v: unknown): Uint8Array {
  if (typeof v !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(v)) return fail('badRequest', { field: 'data' });
  const bytes = Buffer.from(v, 'base64');
  return bytes.length > MOST.file ? fail('tooLarge', { most: MOST.file / MB }) : bytes;
}
const encodingOf = (v: unknown): Encoding | undefined => (v === undefined || v === 'auto' ? undefined : oneOf(ENCODINGS, v, 'badEncoding'));
const base64 = (b: Uint8Array): string => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('base64');

function open(data: unknown, encoding: Encoding | undefined): { cues: Cue[]; format: Format; warnings: Warning[]; encoding: Encoding; bom: boolean; certain: boolean; damaged: number } {
  const { text, ...found } = decode(bytesOf(data), encoding);
  return { ...parse(text), ...found };
}

/** A name that is safe as a file name on every system: no folders, no reserved names or characters. */
export function safeName(name: unknown): string {
  const last = String(name ?? '').split(/[\\/]/).at(-1)!.replace(/[\0-\x1f\x7f<>:"|?*\u202a-\u202e\u2066-\u2069]/g, '_');
  const stem = last.replace(/\.[^.]*$/, '').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120);
  return !stem || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem) ? `_${stem}` : stem;
}

async function convertAll(b: Body): Promise<unknown> {
  if (!Array.isArray(b.files) || !b.files.length) return fail('noFiles');
  if (b.files.length > MOST.files) return fail('tooManyFiles', { most: MOST.files });
  const format = oneOf(FORMATS, b.format, 'badFormat');
  const target = encodingOf(b.target) ?? 'utf-8';
  const source = encodingOf(b.encoding);
  const delta = b.deltaMs === undefined ? 0 : b.deltaMs;
  if (typeof delta !== 'number' || Math.abs(delta) > MAX_MS || Number.isNaN(delta)) return fail('badRequest', { field: 'deltaMs' });
  const profile = b.profile === undefined ? undefined : readProfile(b.profile);
  const fps = readFps(b.fps ?? 25);
  const style = readStyle(b.style);
  const rules = readRules(b.rules ?? []);
  const names = new Set<string>();
  type Row = { name: string; filename: string; cues: number; before: number; after: number; warnings: Warning[]; certain: boolean; encoding: Encoding; data: string } | { name: string; error: string; params: Problem['params'] };
  /** One broken file is named in the list and does not stop the others. */
  const attempt = <T>(name: string, work: () => T): T | Row => {
    try {
      return work();
    } catch (e) {
      if (e instanceof Problem) return { name, error: e.key, params: e.params };
      throw e;
    }
  };
  const read = b.files.map((f: unknown) => {
    const file = (f && typeof f === 'object' ? f : {}) as Body;
    const name = String(file.name ?? '').slice(0, 260);
    return { name, opened: attempt(name, () => open(file.data, source)) };
  });
  const lists = read.map(({ opened }) => ('cues' in opened && Array.isArray(opened.cues) ? opened.cues : []));
  const replaced = rules.length ? (await replaceSafely(lists, rules, b.turkish === true)).map((r) => r.cues) : lists;
  const results = read.map(({ name, opened }, i): Row => {
    if ('error' in opened) return opened;
    const file = opened as ReturnType<typeof open>;
    return attempt(name, (): Row => {
      const moved = shift(replaced[i]!, delta);
      const cues = profile ? repair(moved, profile, fps).cues : moved;
      const data = encode(write(cues, format, { style, times: b.times === true }), target);
      const stem = safeName(name);
      let filename = `${stem}.${format}`;
      for (let n = 2; names.has(filename.toLowerCase()); n += 1) filename = `${stem} (${n}).${format}`;
      names.add(filename.toLowerCase());
      const count = (list: Cue[]) => (profile ? lint(list, profile, fps).filter((x) => x.level !== 'hint').length : 0);
      return { name, filename, cues: cues.length, before: count(file.cues), after: count(cues), warnings: file.warnings, certain: file.certain, encoding: file.encoding, data: base64(data) };
    }) as Row;
  });
  const good = results.flatMap((r) => ('data' in r ? [{ name: r.filename, data: Buffer.from(r.data, 'base64') }] : []));
  return { results, zip: good.length > 1 ? base64(zip(good)) : '' };
}

const API: Record<string, { most: number; run(b: Body): unknown }> = {
  '/api/parse': { most: MOST.body, run: (b) => open(b.data, encodingOf(b.encoding)) },
  '/api/export': {
    most: MOST.body,
    run: (b) => {
      const text = write(readCues(b.cues), oneOf(FORMATS, b.format, 'badFormat'), { style: readStyle(b.style), times: b.times === true });
      return { data: base64(encode(text, encodingOf(b.encoding) ?? 'utf-8', b.bom === true)) };
    },
  },
  '/api/replace': { most: MOST.body, run: async (b) => (await replaceSafely([readCues(b.cues)], readRules(b.rules), b.turkish === true))[0] },
  '/api/batch': { most: MOST.batch, run: convertAll },
};

// ---- requests -------------------------------------------------------------------------------------------

function readBody(req: http.IncomingMessage, most: number): Promise<Buffer | undefined> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    // A body that is too large is still read to its end, otherwise Windows cuts the connection before the answer arrives.
    req.on('data', (part: Buffer) => {
      size += part.length;
      if (size <= most) parts.push(part);
      else parts.length = 0;
    });
    req.on('end', () => resolve(size <= most ? Buffer.concat(parts) : undefined));
    req.on('error', reject);
  });
}

export interface Running { url: string; port: number; close(): Promise<void> }
export function startServer(port = 47870): Promise<Running> {
  const files = listFiles();
  const cache = new Map<string, Buffer | string>();
  let hosts: string[] = [];

  const handle = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    const send = (status: number, body: Buffer | string, type = 'application/json', more = {}) => {
      res.writeHead(status, { ...HEADERS, 'Content-Type': `${type}; charset=utf-8`, 'Content-Length': Buffer.byteLength(body), ...more });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const refuse = (status: number, error: string, params: Problem['params'] = {}, more = {}) => {
      req.resume();
      send(status, JSON.stringify({ error, params }), undefined, more);
    };
    // Another website must neither read nor use this server, also not under a name that points to 127.0.0.1.
    if (!hosts.includes(req.headers.host ?? '')) return refuse(403, 'foreignHost');
    const { origin } = req.headers;
    const site = req.headers['sec-fetch-site'];
    if (origin !== undefined && !hosts.some((h) => origin === `http://${h}`)) return refuse(403, 'foreignOrigin');
    const address = (req.url ?? '/').split('?')[0]!;
    if (site && site !== 'same-origin' && site !== 'none' && !(address === '/' && req.headers['sec-fetch-mode'] === 'navigate')) return refuse(403, 'foreignOrigin');

    if (address === '/api/meta' && req.method === 'GET') return send(200, JSON.stringify({ app: 'SubtitleForge', version: VERSION, limits: { ...LIMITS, fileMb: MOST.file / MB, files: MOST.files }, tools: findTools() }));
    const api = Object.hasOwn(API, address) ? API[address]! : undefined;
    if (!api) {
      const file = files.get(address);
      if (!file) return refuse(404, 'notFound');
      if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(405, 'badMethod', {}, { Allow: 'GET, HEAD' });
      const body = cache.get(file) ?? readPage(file);
      cache.set(file, body);
      return send(200, body, TYPES[path.extname(file)]);
    }
    if (req.method !== 'POST') return refuse(405, 'badMethod', {}, { Allow: 'POST' });
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) return refuse(415, 'notJson');
    const raw = await readBody(req, api.most);
    if (!raw) return refuse(413, 'tooLarge', { most: api.most / MB });
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    } catch {
      return refuse(400, 'notJson');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return refuse(400, 'notJson');
    send(200, JSON.stringify(await api.run(body as Body)));
  };

  const server = http.createServer({ requestTimeout: 60_000 }, (req, res) => {
    handle(req, res).catch((e: unknown) => {
      const known = e instanceof Problem;
      if (!known) console.error(e);
      if (res.headersSent) return res.destroy();
      res.writeHead(known ? 400 : 500, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(known ? { error: e.key, params: e.params } : { error: 'internal', params: {} }));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const real = (server.address() as { port: number }).port;
      hosts = [`127.0.0.1:${real}`, `localhost:${real}`];
      resolve({
        url: `http://127.0.0.1:${real}/`, port: real,
        close: () => new Promise((done) => {
          server.close(() => done());
          server.closeAllConnections();
        }),
      });
    });
  });
}
