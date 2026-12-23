/** Subtitle lines and everything that changes them. All functions return new lists; the given one stays as it is. */
import { Problem } from './problem.ts';

export interface Cue {
  id: string;
  startMs: number;
  endMs: number;
  /** May contain <i>, <b>, <u> and a leading {\an1}–{\an9} for the place on the screen. */
  text: string;
}
/** 99:59:59,999 – the longest time that every format can write. */
export const MAX_MS = 359_999_999;
export const LIMITS = { cues: 20_000, text: 5_000 };

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));
export const byStart = (cues: Cue[]): Cue[] => [...cues].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

/** The text as a viewer sees it, without formatting. */
export const plain = (text: string): string => text.replace(/\{\\[^}]*\}|<\/?(?:i|b|u|font)(?:\s[^<>]*)?>/gi, '');

/** Builds clean cues from unknown data, for example from a request or from saved work. */
export function readCues(input: unknown): Cue[] {
  if (!Array.isArray(input)) throw new Problem('badCues', { number: 0 });
  if (input.length > LIMITS.cues) throw new Problem('tooManyCues', { most: LIMITS.cues });
  const ids = new Set<string>();
  return input.map((v: unknown, i): Cue => {
    const c = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const time = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && t >= 0 && t <= MAX_MS;
    if (typeof c.text !== 'string' || c.text.length > LIMITS.text || !time(c.startMs) || !time(c.endMs)) throw new Problem('badCues', { number: i + 1 });
    let id = typeof c.id === 'string' && /^[\w-]{1,40}$/.test(c.id) ? c.id : `c${i + 1}`;
    while (ids.has(id)) id = `${id.slice(0, 30)}-${ids.size}`;
    ids.add(id);
    return { id, startMs: Math.round(c.startMs), endMs: Math.round(c.endMs), text: c.text.replace(/\r\n?/g, '\n') };
  });
}

// ---- timing of many lines -------------------------------------------------------------------------------

/** Moves the chosen lines (all without `ids`). At zero the whole group stops together, so distances stay the same. */
export function shift(cues: Cue[], deltaMs: number, ids?: Set<string>): Cue[] {
  const chosen = cues.filter((c) => !ids || ids.has(c.id));
  if (!Number.isFinite(deltaMs) || !chosen.length) return cues;
  const first = chosen.reduce((m, c) => Math.min(m, c.startMs), MAX_MS);
  const last = chosen.reduce((m, c) => Math.max(m, c.endMs), 0);
  const delta = clamp(Math.round(deltaMs), -first, MAX_MS - last);
  return cues.map((c) => (!ids || ids.has(c.id) ? { ...c, startMs: c.startMs + delta, endMs: c.endMs + delta } : c));
}
/** Stretches all times, for example by 25 / 23.976 after a change of the frame rate. */
export function scale(cues: Cue[], factor: number): Cue[] {
  if (!Number.isFinite(factor) || factor < 0.1 || factor > 10) throw new Problem('badFactor');
  const time = (ms: number) => Math.min(MAX_MS, Math.round(ms * factor));
  return cues.map((c) => ({ ...c, startMs: time(c.startMs), endMs: time(c.endMs) }));
}

// ---- one line -------------------------------------------------------------------------------------------

/** Closes tags that are still open at the end of the first part and opens them again in the second. */
export function splitTags(before: string, after: string): [string, string] {
  const open: string[] = [];
  for (const [, close, name] of before.matchAll(/<(\/?)([ibu])>/gi)) {
    const tag = name!.toLowerCase();
    if (!close) open.push(tag);
    else if (open.includes(tag)) open.splice(open.lastIndexOf(tag), 1);
  }
  const place = /^\{\\an[1-9]\}/.exec(before)?.[0] ?? '';
  return [before + [...open].reverse().map((t) => `</${t}>`).join(''), place + open.map((t) => `<${t}>`).join('') + after];
}

/** The gap between two words that is nearest to the middle, with a preference for ends of sentences and lines. */
function middle(text: string): number {
  let best = -1;
  let least = Infinity;
  const total = plain(text).length;
  for (const m of text.matchAll(/\s+/g)) {
    const before = plain(text.slice(0, m.index)).trim();
    if (!before || !plain(text.slice(m.index)).trim()) continue;
    const cost = Math.abs(before.length * 2 - total) - (/[.!?…:;]$/.test(before) ? 16 : m[0].includes('\n') ? 8 : 0);
    if (cost < least) [best, least] = [m.index, cost];
  }
  return best;
}
export interface SplitOptions { at?: number; timeMs?: number; gapMs?: number; newId: string }
/** Divides a line at a place in the text and at a time. Without them it finds the best place itself. */
export function split(cues: Cue[], id: string, { at, timeMs, gapMs = 0, newId }: SplitOptions): Cue[] {
  const i = cues.findIndex((c) => c.id === id);
  const c = cues[i];
  if (!c) return cues;
  const place = at !== undefined && at > 0 && at < c.text.length ? at : middle(c.text);
  const [a, b] = [c.text.slice(0, Math.max(0, place)).trim(), c.text.slice(place).trim()];
  const [na, nb] = [plain(a).trim().length, plain(b).trim().length];
  const length = c.endMs - c.startMs;
  if (place < 0 || !na || !nb || length < gapMs + 2) throw new Problem('cannotSplit');
  const inside = timeMs !== undefined && timeMs > c.startMs && timeMs < c.endMs - gapMs;
  const cut = inside ? Math.round(timeMs) : c.startMs + clamp(Math.round(((length - gapMs) * na) / (na + nb)), 1, length - gapMs - 1);
  const [first, second] = splitTags(a, b);
  return [...cues.slice(0, i), { ...c, endMs: cut, text: first }, { id: newId, startMs: cut + gapMs, endMs: c.endMs, text: second }, ...cues.slice(i + 1)];
}
export function mergeNext(cues: Cue[], id: string): Cue[] {
  const i = cues.findIndex((c) => c.id === id);
  const [a, b] = [cues[i], cues[i + 1]];
  if (!a || !b) return cues;
  const text = [a.text.trim(), b.text.trim().replace(/^\{\\an[1-9]\}/, '')].filter(Boolean).join('\n').replace(/<\/([ibu])>\n<\1>/g, '\n');
  return [...cues.slice(0, i), { ...a, startMs: Math.min(a.startMs, b.startMs), endMs: Math.max(a.endMs, b.endMs), text }, ...cues.slice(i + 2)];
}

// ---- dragging on the timeline ---------------------------------------------------------------------------

export type Grip = 'move' | 'start' | 'end';
export interface DragOptions {
  /** Times that attract an edge, in order: speech borders, the playhead. */
  points?: number[];
  /** How near an edge must be to jump, in ms. 0 turns snapping off. */
  tolerance?: number;
  gapMs?: number;
  minMs?: number;
}
/** The nearest point within the tolerance. `points` must be in order. */
export function nearest(points: number[], ms: number, tolerance: number): number | undefined {
  let [low, high] = [0, points.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (points[mid]! < ms) low = mid + 1;
    else high = mid;
  }
  return [points[low - 1], points[low]]
    .filter((p): p is number => p !== undefined && Math.abs(p - ms) <= tolerance)
    .sort((a, b) => Math.abs(a - ms) - Math.abs(b - ms))[0];
}
/**
 * Moves a line or one of its edges by `deltaMs` from where it was when the drag began.
 * The neighbours are a border with the wanted gap; a line that overlapped before may stay so, but does not get worse.
 */
export function drag(cues: Cue[], id: string, grip: Grip, deltaMs: number, { points = [], tolerance = 0, gapMs = 0, minMs = 100 }: DragOptions = {}): { cues: Cue[]; snapped?: number } {
  const i = cues.findIndex((c) => c.id === id);
  const c = cues[i];
  if (!c || !Number.isFinite(deltaMs)) return { cues };
  let before = 0;
  for (let n = 0; n < i; n += 1) before = Math.max(before, cues[n]!.endMs + gapMs);
  const after = cues[i + 1] ? cues[i + 1]!.startMs - gapMs : MAX_MS;
  const [low, high] = [Math.min(before, c.startMs), Math.max(after, c.endMs)];
  const all = tolerance > 0 ? [...points, ...(before ? [before] : []), ...(after < MAX_MS ? [after] : [])].sort((a, b) => a - b) : [];
  let { startMs, endMs } = c;
  let snapped: number | undefined;
  if (grip === 'move') {
    const length = endMs - startMs;
    const wanted = Math.round(startMs + deltaMs);
    const [s, e] = [nearest(all, wanted, tolerance), nearest(all, wanted + length, tolerance)];
    const useEnd = e !== undefined && (s === undefined || Math.abs(e - length - wanted) < Math.abs(s - wanted));
    const to = useEnd ? e - length : (s ?? wanted);
    startMs = clamp(to, low, high - length);
    endMs = startMs + length;
    if (startMs === to) snapped = useEnd ? e : s;
  } else {
    const wanted = Math.round((grip === 'start' ? startMs : endMs) + deltaMs);
    const point = nearest(all, wanted, tolerance);
    const to = grip === 'start' ? clamp(point ?? wanted, low, Math.max(low, endMs - minMs)) : clamp(point ?? wanted, Math.min(high, startMs + minMs), high);
    if (grip === 'start') startMs = to;
    else endMs = to;
    if (point === to) snapped = point;
  }
  return { cues: cues.map((x) => (x === c ? { ...c, startMs, endMs } : x)), ...(snapped === undefined ? {} : { snapped }) };
}

// ---- undo -----------------------------------------------------------------------------------------------

/** Steps back and forward. Changes with the same `tag` in a row, like typing in one line, are one step. */
export class History {
  past: Cue[][] = [];
  future: Cue[][] = [];
  now: Cue[];
  tag = '';
  constructor(cues: Cue[]) {
    this.now = cues;
  }
  push(cues: Cue[], tag = ''): void {
    if (cues === this.now) return;
    if (!tag || tag !== this.tag) this.past = [...this.past, this.now].slice(-200);
    this.tag = tag;
    this.future = [];
    this.now = cues;
  }
  private step(from: Cue[][], to: Cue[][]): boolean {
    const next = from.pop();
    if (!next) return false;
    to.push(this.now);
    this.now = next;
    this.tag = '';
    return true;
  }
  undo(): boolean {
    return this.step(this.past, this.future);
  }
  redo(): boolean {
    return this.step(this.future, this.past);
  }
}
