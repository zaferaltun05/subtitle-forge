/** Checks subtitles against broadcast rules and repairs what can be repaired without changing a single word. */
import { byStart, plain, splitTags, type Cue } from './cues.ts';
import { Problem } from './problem.ts';

export interface Profile {
  /** Characters per second, spaces included. 0 turns a rule off, here and below. */
  cps: number;
  /** Words per minute. */
  wpm: number;
  /** Characters per line. */
  cpl: number;
  lines: number;
  minMs: number;
  maxMs: number;
  /** Smallest gap between two lines, in frames. */
  gapFrames: number;
  /** Gaps that are longer than the smallest one but shorter than this should be closed. */
  chainMs: number;
}
/**
 * netflix: published numbers of the Timed Text Style Guides (Turkish: 17 characters per second, English: 20) and of the timing guide.
 * bbc: the usual reading of the BBC guidelines. youtube: YouTube publishes no limits, so these are our own suggestions.
 */
export const PROFILES = {
  'netflix-tr': { cps: 17, wpm: 0, cpl: 42, lines: 2, minMs: 833, maxMs: 7000, gapFrames: 2, chainMs: 500 },
  'netflix-en': { cps: 20, wpm: 0, cpl: 42, lines: 2, minMs: 833, maxMs: 7000, gapFrames: 2, chainMs: 500 },
  bbc: { cps: 0, wpm: 180, cpl: 37, lines: 2, minMs: 1000, maxMs: 0, gapFrames: 0, chainMs: 0 },
  youtube: { cps: 20, wpm: 0, cpl: 42, lines: 2, minMs: 1000, maxMs: 7000, gapFrames: 0, chainMs: 0 },
} satisfies Record<string, Profile>;
export type ProfileName = keyof typeof PROFILES;
export const FRAME_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];

const RANGES: Record<keyof Profile, [number, number]> = { cps: [0, 100], wpm: [0, 1000], cpl: [0, 200], lines: [1, 10], minMs: [0, 10_000], maxMs: [0, 60_000], gapFrames: [0, 60], chainMs: [0, 5000] };
/** A profile by name or with own numbers. */
export function readProfile(input: unknown): Profile {
  if (typeof input === 'string' && Object.hasOwn(PROFILES, input)) return PROFILES[input as ProfileName];
  if (!input || typeof input !== 'object') throw new Problem('badProfile', { field: 'profile' });
  const r = input as Record<string, unknown>;
  const p = {} as Profile;
  for (const [k, [low, high]] of Object.entries(RANGES) as [keyof Profile, [number, number]][]) {
    const v = r[k];
    if (typeof v !== 'number' || !(v >= low && v <= high)) throw new Problem('badProfile', { field: k });
    p[k] = v;
  }
  if (p.maxMs && p.maxMs < p.minMs) throw new Problem('badProfile', { field: 'maxMs' });
  return p;
}
export function readFps(input: unknown): number {
  if (typeof input !== 'number' || !(input >= 1 && input <= 240)) throw new Problem('badProfile', { field: 'fps' });
  return input;
}
/** Rounded down, so that times which were themselves rounded to whole milliseconds are not blamed. */
export const gapOf = (p: Profile, fps: number): number => Math.floor((p.gapFrames * 1000) / fps + 1e-6);

// ---- measuring ------------------------------------------------------------------------------------------

const segments = new Intl.Segmenter('und', { granularity: 'grapheme' });
/** Letters as a person counts them: an emoji or a letter with a separate accent is one. */
export function lengthOf(text: string): number {
  const t = plain(text);
  return /^[\0-\u02ff]*$/.test(t) ? t.length : [...segments.segment(t)].length;
}
const wordsOf = (text: string): number => plain(text).match(/[\p{L}\p{N}]+(?:['’.,-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
const charsOf = (text: string): number => lengthOf(text.replaceAll('\n', ''));
export const cpsOf = (c: Cue): number => (c.endMs > c.startMs ? (charsOf(c.text) * 1000) / (c.endMs - c.startMs) : 0);
/** Time that a viewer needs for a text under these rules. */
export const needed = (text: string, p: Profile): number => Math.ceil(Math.max(p.cps ? (charsOf(text) * 1000) / p.cps : 0, p.wpm ? (wordsOf(text) * 60_000) / p.wpm : 0));

/** Lines at different places on the screen, like a sign at the top, may be visible together. */
const laneOf = (c: Cue): string => (/^\s*\{\\an([1-9])\}/.exec(c.text)?.[1] ?? '2') >= '7' ? 'top' : /^\s*\{\\an[456]\}/.test(c.text) ? 'middle' : 'bottom';

// ---- checking -------------------------------------------------------------------------------------------

export type Rule = 'empty' | 'duration' | 'overlap' | 'gap' | 'short' | 'long' | 'cps' | 'wpm' | 'cpl' | 'lines' | 'chain' | 'damaged';
export interface Issue { id: string; index: number; rule: Rule; level: 'error' | 'warning' | 'hint'; value: number; limit: number }
const LEVEL: Record<Rule, Issue['level']> = { empty: 'error', duration: 'error', overlap: 'error', damaged: 'error', gap: 'warning', short: 'warning', long: 'warning', cps: 'warning', wpm: 'warning', cpl: 'warning', lines: 'warning', chain: 'hint' };
/** U+FFFD, or UTF-8 that was once read as Windows text: Ã¼ for ü, ÅŸ for ş, Ä± for ı. */
const DAMAGED = /\ufffd|Ã[\u0080-\u00bf\u0152-\u2122]|Ä[±Ÿ°ž]|Å[Ÿžÿ]|â€/;

/** Lists every broken rule. `cues` must be in the order of time. */
export function lint(cues: Cue[], p: Profile, fps = 25): Issue[] {
  const issues: Issue[] = [];
  const gap = gapOf(p, fps);
  const ends = new Map<string, number>();
  cues.forEach((c, index) => {
    const add = (rule: Rule, value = 0, limit = 0) => issues.push({ id: c.id, index, rule, level: LEVEL[rule], value: Math.round(value * 10) / 10, limit });
    const text = c.text.trim();
    const length = c.endMs - c.startMs;
    if (!plain(text).trim()) add('empty');
    if (DAMAGED.test(text)) add('damaged');
    const before = ends.get(laneOf(c));
    if (before !== undefined) {
      const space = c.startMs - before;
      if (space < 0) add('overlap', -space);
      else if (space < gap) add('gap', space, gap);
      else if (space > gap && space < p.chainMs) add('chain', space, gap);
    }
    ends.set(laneOf(c), Math.max(before ?? 0, c.endMs));
    if (length <= 0) {
      add('duration', length);
      return;
    }
    if (length < p.minMs) add('short', length, p.minMs);
    if (p.maxMs && length > p.maxMs) add('long', length, p.maxMs);
    if (length < needed(text, { ...p, wpm: 0 })) add('cps', cpsOf(c), p.cps);
    if (length < needed(text, { ...p, cps: 0 })) add('wpm', (wordsOf(text) * 60_000) / length, p.wpm);
    const rows = text.split('\n');
    const widest = rows.reduce((m, l) => Math.max(m, lengthOf(l.trim())), 0);
    if (p.cpl && widest > p.cpl) add('cpl', widest, p.cpl);
    if (rows.length > p.lines) add('lines', rows.length, p.lines);
  });
  return issues;
}

// ---- repairing ------------------------------------------------------------------------------------------

/** Words with the tags that touch them. A space inside a tag is no gap between words. */
const pieces = (text: string): string[] => text.match(/(?:<[^<>\n]*>|\S)+/g) ?? [];
const isDialogue = (text: string): boolean => plain(text).split('\n').filter((l) => /^\s*[-–—]/.test(l)).length > 1;

/** Puts words into the fewest lines that fit; two lines get a similar width and break after punctuation if possible. */
function wrap(parts: string[], cpl: number, most: number): string | undefined {
  const width = (from: number, to: number) => lengthOf(parts.slice(from, to).join(' '));
  if (width(0, parts.length) <= cpl) return parts.join(' ');
  if (most >= 2) {
    let best = -1;
    let least = Infinity;
    for (let i = 1; i < parts.length; i += 1) {
      const [a, b] = [width(0, i), width(i, parts.length)];
      if (a > cpl || b > cpl) continue;
      const cost = Math.abs(a - b) + (a > b ? 1 : 0) - (/[,.!?…:;]$/.test(plain(parts[i - 1]!)) ? 14 : 0);
      if (cost < least) [best, least] = [i, cost];
    }
    if (best > 0) return `${parts.slice(0, best).join(' ')}\n${parts.slice(best).join(' ')}`;
  }
  const rows: string[] = [];
  let from = 0;
  for (let i = 1; i <= parts.length; i += 1) {
    if (i < parts.length && width(from, i + 1) <= cpl) continue;
    rows.push(parts.slice(from, i).join(' '));
    from = i;
  }
  return rows.length <= most && rows.every((r) => lengthOf(r) <= cpl) ? rows.join('\n') : undefined;
}
/** Divides words into groups of similar length that each fit on the screen. */
function groups(parts: string[], cpl: number, most: number): string[] | undefined {
  const found: string[] = [];
  let rest = parts;
  while (rest.length) {
    const whole = wrap(rest, cpl, most);
    if (whole !== undefined) return [...found, whole];
    const total = lengthOf(rest.join(' '));
    const target = total / Math.ceil(total / (cpl * most * 0.9));
    let cut = 0;
    let least = Infinity;
    for (let i = 1; i < rest.length; i += 1) {
      const size = lengthOf(rest.slice(0, i).join(' '));
      if (size > cpl * most) break;
      const cost = Math.abs(size - target) - (/[.!?…]$/.test(plain(rest[i - 1]!)) ? 20 : /[,:;]$/.test(plain(rest[i - 1]!)) ? 8 : 0);
      if (cost < least && wrap(rest.slice(0, i), cpl, most) !== undefined) [cut, least] = [i, cost];
    }
    if (!cut) return undefined; // one word is wider than a line
    found.push(wrap(rest.slice(0, cut), cpl, most)!);
    rest = rest.slice(cut);
  }
  return found;
}

export interface Report { removed: number; wrapped: number; divided: number; timed: number }
/**
 * Repairs in one go: removes empty lines, breaks and divides long texts, resolves overlaps, keeps gaps and gives more reading time.
 * What does not fit into the available time stays as it is and is still listed by `lint`. A second run changes nothing.
 */
export function repair(input: Cue[], p: Profile, fps = 25): { cues: Cue[]; report: Report } {
  const report: Report = { removed: 0, wrapped: 0, divided: 0, timed: 0 };
  const gap = gapOf(p, fps);
  const ids = new Set(input.map((c) => c.id));
  const freshId = (id: string): string => {
    let n = 2;
    while (ids.has(`${id.slice(0, 30)}-${n}`)) n += 1;
    ids.add(`${id.slice(0, 30)}-${n}`);
    return `${id.slice(0, 30)}-${n}`;
  };

  // 1. Texts
  const texts = byStart(input).flatMap((c): Cue[] => {
    if (!plain(c.text).trim()) {
      report.removed += 1;
      return [];
    }
    const rows = c.text.trim().split('\n').map((l) => l.trim()).filter(Boolean);
    const tidy = { ...c, text: rows.join('\n') };
    if ((rows.length <= p.lines && (!p.cpl || rows.every((l) => lengthOf(l) <= p.cpl))) || isDialogue(c.text)) return [tidy];
    const place = /^\{\\an[1-9]\}/.exec(tidy.text)?.[0] ?? '';
    const parts = pieces(tidy.text.slice(place.length));
    const cut = groups(parts, p.cpl || 10_000, p.lines);
    if (!cut) return [tidy];
    if (cut.length === 1) {
      report.wrapped += 1;
      return [{ ...c, text: place + cut[0]! }];
    }
    report.divided += 1;
    const length = Math.max(c.endMs - c.startMs, 0);
    const total = cut.reduce((sum, t) => sum + lengthOf(t), 0);
    let [done, rest] = [0, place + cut.join('\0')];
    return cut.map((t, i): Cue => {
      const startMs = c.startMs + Math.round((length * done) / total);
      done += lengthOf(t);
      const at = rest.indexOf('\0');
      const [text, after] = at < 0 ? [rest, ''] : splitTags(rest.slice(0, at), rest.slice(at + 1));
      rest = after;
      return { id: i ? freshId(c.id) : c.id, startMs, endMs: c.startMs + Math.round((length * done) / total), text };
    });
  });

  // 2. Times, separately for each place on the screen
  const lanes = Map.groupBy(texts, laneOf);
  const timed = [...lanes.values()].flatMap((lane) => {
    const cues = lane.map((c) => ({ ...c }));
    const wanted = (c: Cue) => Math.min(p.maxMs || Infinity, Math.max(p.minMs, 1, needed(c.text, p)));
    cues.forEach((c, i) => {
      if (c.endMs <= c.startMs) c.endMs = c.startMs + wanted(c);
      const before = cues[i - 1];
      if (before && c.startMs < before.endMs + gap) {
        // The earlier line ends sooner, but keeps the shortest allowed time. If that is not enough, the later one waits.
        const least = Math.min(before.endMs, before.startMs + Math.max(p.minMs, 1));
        before.endMs = Math.max(least, c.startMs - gap);
        const length = c.endMs - c.startMs;
        c.startMs = before.endMs + gap;
        c.endMs = Math.max(c.endMs, c.startMs + Math.min(length, Math.max(p.minMs, 1)));
      }
    });
    cues.forEach((c, i) => {
      const room = cues[i + 1] ? cues[i + 1]!.startMs - gap : Infinity;
      if (p.maxMs) c.endMs = Math.min(c.endMs, c.startMs + p.maxMs);
      c.endMs = Math.max(c.endMs, Math.min(room, c.startMs + wanted(c)));
      const space = room + gap - c.endMs;
      if (space > gap && space < p.chainMs && (!p.maxMs || room - c.startMs <= p.maxMs)) c.endMs = room;
    });
    return cues;
  });
  const old = new Map(texts.map((c) => [c.id, c]));
  report.timed = timed.filter((c) => old.get(c.id)!.startMs !== c.startMs || old.get(c.id)!.endMs !== c.endMs).length;
  return { cues: byStart(timed), report };
}
