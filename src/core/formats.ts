/** Reads and writes SRT, WebVTT, ASS/SSA and SBV; writes plain text. */
import { byStart, LIMITS, MAX_MS, plain, type Cue } from './cues.ts';
import { Problem } from './problem.ts';

export const FORMATS = ['srt', 'vtt', 'ass', 'sbv', 'txt'] as const;
export type Format = (typeof FORMATS)[number];
export interface Warning { k: 'badTime' | 'stylesLost' | 'skippedEvents' | 'resorted'; line?: number; count?: number }
export interface Parsed { cues: Cue[]; format: Format; warnings: Warning[] }

// ---- time -----------------------------------------------------------------------------------------------

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
export function formatTime(ms: number, mark: ',' | '.' = ','): string {
  const n = Math.min(MAX_MS, Math.max(0, Math.round(ms)));
  return `${pad(Math.floor(n / 3_600_000))}:${pad(Math.floor(n / 60_000) % 60)}:${pad(Math.floor(n / 1000) % 60)}${mark}${pad(n % 1000, 3)}`;
}
/** Reads 1:02:03,5 and 02:03.500 and 02:03. */
export function parseTime(text: string): number | undefined {
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!m || Number(m[2]) > 59 || Number(m[3]) > 59) return undefined;
  return Number(m[1] ?? 0) * 3_600_000 + Number(m[2]) * 60_000 + Number(m[3]) * 1000 + Number((m[4] ?? '0').padEnd(3, '0'));
}

// ---- reading --------------------------------------------------------------------------------------------

type Draft = Omit<Cue, 'id'>;
type Reader = (lines: string[], warnings: Warning[]) => Draft[];
/** Without spaces at the ends and without empty lines, which would end a text too early in SRT, VTT and SBV. */
const tidy = (text: string[]): string => text.map((l) => l.trim()).filter(Boolean).join('\n');
function arrow(line: string): { startMs: number; endMs: number; rest: string } | undefined {
  const m = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)(?:\s+(.*))?$/.exec(line);
  const [startMs, endMs] = [parseTime(m?.[1] ?? ''), parseTime(m?.[2] ?? '')];
  return startMs === undefined || endMs === undefined ? undefined : { startMs, endMs, rest: m?.[3] ?? '' };
}

const readSrt: Reader = (all, warnings) => {
  const marks = all.flatMap((l, i) => (/^\s*-?\d.*-->/.test(l) ? [i] : []));
  return marks.flatMap((at, n) => {
    const time = arrow(all[at]!);
    if (!time) {
      warnings.push({ k: 'badTime', line: at + 1 });
      return [];
    }
    // Empty lines inside a text are common in the wild, so a text ends only where the next number and time begin.
    let end = marks[n + 1] ?? all.length;
    if (n + 1 < marks.length && end - 1 > at && /^\s*\d+\s*$/.test(all[end - 1]!)) end -= 1;
    return [{ startMs: time.startMs, endMs: time.endMs, text: tidy(all.slice(at + 1, end)) }];
  });
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };
const readVtt: Reader = (all, warnings) => {
  const found: Draft[] = [];
  for (let i = 1; i < all.length; i += 1) {
    if (/^(NOTE|STYLE|REGION)(\s|$)/.test(all[i]!) && !all[i]!.includes('-->')) {
      while (i < all.length && all[i]!.trim()) i += 1;
      continue;
    }
    if (!all[i]!.includes('-->')) continue;
    const time = arrow(all[i]!);
    if (!time) warnings.push({ k: 'badTime', line: i + 1 });
    const body: string[] = [];
    while (i + 1 < all.length && all[i + 1]!.trim()) body.push(all[(i += 1)]!);
    if (!time) continue;
    // Text in the upper third becomes {\an8}, the usual way to say "top" in the other formats.
    const line = /(?:^|\s)line:(\d+)(?:\.\d+)?(%?)/.exec(time.rest);
    const top = line && Number(line[1]) <= (line[2] ? 33 : 4) ? '{\\an8}' : '';
    const text = tidy(body).replace(/<(?!\/?[ibu]>)[^<>]*>/g, '').replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name: string) => ENTITIES[name]!);
    found.push({ startMs: time.startMs, endMs: time.endMs, text: top + text });
  }
  return found;
};

const SBV_TIME = /^\s*\d+:\d+:\d+(?:\.\d+)?\s*,\s*\d+:\d+:\d+(?:\.\d+)?\s*$/;
const readSbv: Reader = (all, warnings) => {
  const marks = all.flatMap((l, i) => (SBV_TIME.test(l) ? [i] : []));
  return marks.flatMap((at, n) => {
    const [startMs, endMs] = all[at]!.split(',').map(parseTime);
    if (startMs === undefined || endMs === undefined) {
      warnings.push({ k: 'badTime', line: at + 1 });
      return [];
    }
    return [{ startMs, endMs, text: tidy(all.slice(at + 1, marks[n + 1]).flatMap((l) => l.split('[br]'))) }];
  });
};

/** Formatting that every format knows is kept, the rest of ASS is dropped and reported. */
function assText(raw: string): { text: string; drawing: boolean; lost: boolean } {
  const open = new Set<string>();
  let [out, place, drawing, lost] = ['', '', false, false];
  for (let i = 0; i < raw.length; ) {
    const two = raw.slice(i, i + 2);
    const plainText = { '\\{': '{', '\\}': '}', '\\N': '\n', '\\n': ' ', '\\h': '\u00a0' }[two];
    if (plainText) {
      out += plainText;
      i += 2;
      continue;
    }
    const end = raw[i] === '{' ? raw.indexOf('}', i) : -1;
    if (end < 0) {
      out += raw[i];
      i += 1;
      continue;
    }
    for (const [found] of raw.slice(i + 1, end).matchAll(/\\[^\\]+/g)) {
      const tag = found.trim();
      const [, letter, weight] = /^\\([ibu])(\d*)$/.exec(tag) ?? [];
      const an = /^\\an([1-9])$/.exec(tag)?.[1];
      if (letter) {
        const on = Number(weight || 0) > 0;
        if (on !== open.has(letter)) out += `<${on ? '' : '/'}${letter}>`;
        if (on) open.add(letter);
        else open.delete(letter);
      } else if (an) place = an === '2' ? '' : `{\\an${an}}`;
      else if (/^\\p[1-9]/.test(tag)) drawing = true;
      else lost = true;
    }
    i = end + 1;
  }
  return { text: place + tidy(out.replaceAll('\u2060', '').split('\n')) + [...open].reverse().map((t) => `</${t}>`).join(''), drawing, lost };
}
const readAss: Reader = (all, warnings) => {
  const found: Draft[] = [];
  let [section, skipped, lost, styles] = ['', 0, false, 0];
  let fields = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
  all.forEach((line, i) => {
    const head = /^\s*\[(.+)\]\s*$/.exec(line);
    if (head) section = head[1]!.toLowerCase();
    if (section.endsWith('styles') && /^\s*Style:/i.test(line)) styles += 1;
    const m = section === 'events' ? /^\s*(Format|Dialogue):\s*(.*)$/i.exec(line) : null;
    if (!m) return;
    const parts = m[2]!.split(',');
    if (m[1]!.toLowerCase() === 'format') {
      const names = parts.map((f) => f.trim().toLowerCase());
      if (names.includes('start') && names.includes('end') && names.at(-1) === 'text') fields = names;
      return;
    }
    const [startMs, endMs] = ['start', 'end'].map((name) => parseTime(parts[fields.indexOf(name)] ?? ''));
    if (startMs === undefined || endMs === undefined || parts.length < fields.length) {
      warnings.push({ k: 'badTime', line: i + 1 });
      return;
    }
    const body = assText(parts.slice(fields.length - 1).join(','));
    lost ||= body.lost;
    if (body.drawing) skipped += 1;
    else found.push({ startMs, endMs, text: body.text });
  });
  if (skipped) warnings.push({ k: 'skippedEvents', count: skipped });
  if (lost || styles > 1) warnings.push({ k: 'stylesLost' });
  return found;
};

export function sniff(text: string): Exclude<Format, 'txt'> | undefined {
  const start = text.replace(/^\ufeff/, '').trimStart();
  if (/^WEBVTT(\s|$)/.test(start)) return 'vtt';
  if (/^\s*\[(Script Info|Events)\]/im.test(start)) return 'ass';
  if (start.split(/\r\n|\n|\r/, 20).some((l) => SBV_TIME.test(l))) return 'sbv';
  return start.includes('-->') ? 'srt' : undefined;
}
/** Reads a subtitle file. The content decides about the format, not the name. Broken parts are skipped and listed. */
export function parse(input: string): Parsed {
  const text = input.replace(/^\ufeff/, '');
  if (!text.trim()) throw new Problem('emptyFile');
  const format = sniff(text);
  if (!format) throw new Problem('unknownFormat');
  const warnings: Warning[] = [];
  const read = { srt: readSrt, vtt: readVtt, sbv: readSbv, ass: readAss }[format];
  const drafts = read((format === 'vtt' ? text.trimStart() : text).split(/\r\n|\n|\r/), warnings);
  if (!drafts.length) throw new Problem('noCues');
  if (drafts.length > LIMITS.cues) throw new Problem('tooManyCues', { most: LIMITS.cues });
  const cues = drafts.map((d, i): Cue => {
    if (d.text.length > LIMITS.text) throw new Problem('badCues', { number: i + 1 });
    return { id: `c${i + 1}`, ...d };
  });
  const sorted = byStart(cues);
  if (sorted.some((c, i) => c !== cues[i])) warnings.push({ k: 'resorted' });
  return { cues: sorted, format, warnings };
}

// ---- writing --------------------------------------------------------------------------------------------

export interface Style { font: string; size: number; color: string; outlineColor: string; outline: number; marginV: number; width: number; height: number }
export const DEFAULT_STYLE: Style = { font: 'Segoe UI', size: 54, color: '#FFFFFF', outlineColor: '#0B0D12', outline: 3, marginV: 60, width: 1920, height: 1080 };
/** A style from unknown data. Wrong values are refused; a comma in a font name would break the whole ASS file. */
export function readStyle(input: unknown): Style {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const s = { ...DEFAULT_STYLE } as Record<string, unknown>;
  for (const k of Object.keys(DEFAULT_STYLE)) if (r[k] !== undefined) s[k] = r[k];
  const number = (low: number, high: number) => (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= low && n <= high;
  const color = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  const rules: Record<keyof Style, (v: unknown) => boolean> = {
    font: (f) => typeof f === 'string' && /^[\p{L}\p{N} ._-]{1,60}$/u.test(f), size: number(8, 400), color, outlineColor: color, outline: number(0, 20), marginV: number(0, 2000), width: number(16, 8192), height: number(16, 8192),
  };
  for (const [field, ok] of Object.entries(rules)) if (!ok(s[field])) throw new Problem('badStyle', { field });
  return s as unknown as Style;
}

/** The place on the screen ('' for the normal one) and the tidy text behind it. */
function placeOf(text: string): [string, string] {
  const m = /^\s*\{\\an([1-9])\}/.exec(text);
  return [m?.[1] ?? '', tidy((m ? text.slice(m[0].length) : text).split('\n'))];
}
/** Changes the text around tags. <i>, <b> and <u> go through `tag`, other tags are left out. */
const around = (text: string, change: (t: string) => string, tag: (t: string) => string): string =>
  text.split(/(<\/?(?:[ibu]|font(?:\s[^<>]*)?)>)/i).map((part, i) => (i % 2 === 0 ? change(part) : /font/i.test(part) ? '' : tag(part.toLowerCase()))).join('');

function assTime(ms: number): string {
  const cs = Math.round(Math.min(MAX_MS - 9, Math.max(0, ms)) / 10);
  return `${Math.floor(cs / 360_000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
}
const assColor = (hex: string): string => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();
function writeAss(cues: Cue[], s: Style): string {
  // A backslash in normal text could be read as a command. An invisible word joiner behind it prevents that.
  const text = (t: string) => t.replaceAll('\\', '\\\u2060').replace(/[{}]/g, '\\$&').replaceAll('\u00a0', '\\h').replaceAll('\n', '\\N');
  const tag = (t: string) => (t[1] === '/' ? `{\\${t[2]}0}` : `{\\${t[1]}1}`);
  return `${[
    '[Script Info]', '; Written by SubtitleForge', 'ScriptType: v4.00+', 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', `PlayResX: ${s.width}`, `PlayResY: ${s.height}`, '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${s.font},${s.size},${assColor(s.color)},&H000000FF,${assColor(s.outlineColor)},&H80000000,0,0,0,0,100,100,0,0,1,${s.outline},0,2,40,40,${s.marginV},1`, '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...cues.map((c) => {
      const [place, rest] = placeOf(c.text);
      return `Dialogue: 0,${assTime(c.startMs)},${assTime(c.endMs)},Default,,0,0,0,,${place ? `{\\an${place}}` : ''}${around(rest, text, tag)}`;
    }),
  ].join('\n')}\n`;
}

export interface WriteOptions { style?: Style; times?: boolean }
export function write(cues: Cue[], format: Format, { style = DEFAULT_STYLE, times = false }: WriteOptions = {}): string {
  const sorted = byStart(cues);
  const blocks = (make: (c: Cue, number: number) => string) => sorted.map((c, i) => `${make(c, i + 1)}\n`).join('\n');
  const escape = (t: string) => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  switch (format) {
    case 'srt': return blocks((c, n) => `${n}\n${formatTime(c.startMs)} --> ${formatTime(c.endMs)}\n${tidy(c.text.split('\n'))}`);
    case 'vtt': return `WEBVTT\n\n${blocks((c, n) => {
      const [place, rest] = placeOf(c.text);
      return `${n}\n${formatTime(c.startMs, '.')} --> ${formatTime(c.endMs, '.')}${Number(place) >= 7 ? ' line:5%' : ''}\n${around(rest, escape, (t) => t)}`;
    })}`;
    case 'sbv': return blocks((c) => `${[c.startMs, c.endMs].map((ms) => formatTime(ms, '.').replace(/^0/, '')).join(',')}\n${tidy(plain(c.text).split('\n'))}`);
    case 'ass': return writeAss(sorted, style);
    case 'txt': return sorted.map((c) => `${times ? `[${formatTime(c.startMs, '.')}] ` : ''}${plain(c.text).replace(/\s+/g, ' ').trim()}\n`).join('');
  }
}
