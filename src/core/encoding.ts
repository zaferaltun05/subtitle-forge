/** Finds out how the bytes of a subtitle file are written, and writes them again. */
import { Problem } from './problem.ts';

export const ENCODINGS = ['utf-8', 'utf-16le', 'utf-16be', 'windows-1254', 'windows-1252'] as const;
export type Encoding = (typeof ENCODINGS)[number];
export interface Found {
  encoding: Encoding;
  bom: boolean;
  /** False if the bytes allow several answers, so that a person should have a look. */
  certain: boolean;
}
export interface Decoded extends Found {
  text: string;
  /** Characters that could not be read and became U+FFFD. */
  damaged: number;
}

/** Counts complete UTF-8 sequences of several bytes and bytes that do not fit. A sequence cut off at the very end is no mistake. */
function utf8Shape(b: Uint8Array): { good: number; bad: number } {
  let [good, bad, i] = [0, 0, 0];
  while (i < b.length) {
    const x = b[i]!;
    const more = x < 0x80 ? 0 : x >= 0xc2 && x < 0xe0 ? 1 : x >= 0xe0 && x < 0xf0 ? 2 : x >= 0xf0 && x < 0xf5 ? 3 : -1;
    let n = 1;
    while (n <= more && i + n < b.length && (b[i + n]! & 0xc0) === 0x80) n += 1;
    if (more > 0 && n > more) good += 1;
    else if (more < 0 || (more > 0 && i + n < b.length)) bad += 1;
    i += n;
  }
  return { good, bad };
}
/** UTF-16 without a mark gives itself away: the zero bytes of Latin letters, digits and line ends are all on one side. */
function utf16Side(b: Uint8Array): Encoding | undefined {
  const n = Math.min(b.length, 4096) & ~1;
  let [even, odd] = [0, 0];
  for (let i = 0; i < n; i += 2) {
    if (!b[i]) even += 1;
    if (!b[i + 1]) odd += 1;
  }
  if (n < 4 || Math.max(even, odd) < n * 0.15 || Math.min(even, odd) > n * 0.02) return undefined;
  return odd > even ? 'utf-16le' : 'utf-16be';
}

export function detect(b: Uint8Array): Found {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { encoding: 'utf-8', bom: true, certain: true };
  if (b[0] === 0xff && b[1] === 0xfe) return { encoding: 'utf-16le', bom: true, certain: true };
  if (b[0] === 0xfe && b[1] === 0xff) return { encoding: 'utf-16be', bom: true, certain: true };
  const wide = utf16Side(b);
  if (wide) return { encoding: wide, bom: false, certain: true };
  const { good, bad } = utf8Shape(b);
  if (!bad) return { encoding: 'utf-8', bom: false, certain: true };
  // A few damaged bytes do not turn a UTF-8 file into something else.
  if (good > bad * 4) return { encoding: 'utf-8', bom: false, certain: false };
  // Windows-1254 differs from 1252 in six letters only: Ğ İ Ş ğ ı ş. In 1252 these are rare Icelandic ones, so 1254 reads both.
  return { encoding: 'windows-1254', bom: false, certain: false };
}
export function decode(bytes: Uint8Array, wanted?: Encoding): Decoded {
  const found = wanted ? { encoding: wanted, bom: false, certain: true } : detect(bytes);
  const text = new TextDecoder(found.encoding).decode(bytes);
  return { ...found, text, damaged: text.split('\ufffd').length - 1 };
}

const tables = new Map<Encoding, Map<string, number>>();
function table(encoding: Encoding): Map<string, number> {
  let t = tables.get(encoding);
  if (!t) {
    const all = new TextDecoder(encoding).decode(Uint8Array.from({ length: 256 }, (_, i) => i));
    t = new Map([...all].map((c, i) => [c, i]));
    tables.set(encoding, t);
  }
  return t;
}
/** Writes text. A letter that the encoding does not have is refused by name instead of silently becoming a question mark. */
export function encode(text: string, encoding: Encoding = 'utf-8', bom = false): Uint8Array {
  if (encoding === 'utf-8') return new TextEncoder().encode((bom ? '\ufeff' : '') + text);
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    const view = new DataView(new ArrayBuffer(text.length * 2 + 2));
    const little = encoding === 'utf-16le';
    view.setUint16(0, 0xfeff, little); // always with a mark: many players need it
    for (let i = 0; i < text.length; i += 1) view.setUint16(i * 2 + 2, text.charCodeAt(i), little);
    return new Uint8Array(view.buffer);
  }
  const map = table(encoding);
  const chars = [...text];
  const missing = [...new Set(chars.filter((c) => !map.has(c)))];
  if (missing.length) throw new Problem('cannotEncode', { encoding, chars: missing.slice(0, 10).join(' ') });
  return Uint8Array.from(chars, (c) => map.get(c)!);
}
