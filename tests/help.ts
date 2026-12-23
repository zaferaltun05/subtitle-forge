import type { Cue } from '../src/core/cues.ts';
import { Problem } from '../src/core/problem.ts';

let count = 0;
export const cue = (startMs: number, endMs: number, text = 'text', id = `t${(count += 1)}`): Cue => ({ id, startMs, endMs, text });
export const times = (cues: Cue[]): [number, number][] => cues.map((c) => [c.startMs, c.endMs]);

/** The key of the problem that a call ends with. */
export function keyOf(run: () => unknown): string {
  try {
    run();
  } catch (e) {
    if (e instanceof Problem) return e.key;
    throw e;
  }
  return 'no problem';
}
/** Random whole numbers below n, the same ones in every run. */
export function random(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * n);
  };
}

export interface WavOptions { bits?: number; float?: boolean; channels?: number; rate?: number; before?: [string, number][]; dataSize?: number; extensible?: boolean }
/** Builds a WAV file from a function of the time in seconds. */
export function wav(seconds: number, wave: (t: number, channel: number) => number, { bits = 16, float = false, channels = 1, rate = 8000, before = [], dataSize, extensible = false }: WavOptions = {}): Uint8Array<ArrayBuffer> {
  const frames = Math.round(seconds * rate);
  const align = (channels * bits) / 8;
  const extra = before.reduce((n, [, size]) => n + 8 + size + (size % 2), 0);
  const fmt = extensible ? 40 : 16;
  const dataAt = 12 + extra + 8 + fmt + 8;
  const v = new DataView(new ArrayBuffer(dataAt + frames * align));
  const name = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  name(0, 'RIFF');
  v.setUint32(4, v.byteLength - 8, true);
  name(8, 'WAVE');
  let at = 12;
  for (const [id, size] of before) {
    name(at, id);
    v.setUint32(at + 4, size, true);
    at += 8 + size + (size % 2);
  }
  name(at, 'fmt ');
  v.setUint32(at + 4, fmt, true);
  v.setUint16(at + 8, extensible ? 0xfffe : float ? 3 : 1, true);
  v.setUint16(at + 10, channels, true);
  v.setUint32(at + 12, rate, true);
  v.setUint32(at + 16, rate * align, true);
  v.setUint16(at + 20, align, true);
  v.setUint16(at + 22, bits, true);
  if (extensible) v.setUint16(at + 32, float ? 3 : 1, true);
  name(dataAt - 8, 'data');
  v.setUint32(dataAt - 4, dataSize ?? frames * align, true);
  for (let i = 0; i < frames * channels; i += 1) {
    const s = wave(Math.floor(i / channels) / rate, i % channels);
    const p = dataAt + (i * bits) / 8;
    if (float) bits === 32 ? v.setFloat32(p, s, true) : v.setFloat64(p, s, true);
    else if (bits === 8) v.setUint8(p, Math.round(s * 127) + 128);
    else if (bits === 16) v.setInt16(p, Math.round(s * 32767), true);
    else if (bits === 24) {
      const n = Math.round(s * 8_388_607);
      v.setUint8(p, n & 255);
      v.setInt16(p + 1, n >> 8, true);
    } else v.setInt32(p, Math.round(s * 2_147_483_647), true);
  }
  return new Uint8Array(v.buffer);
}
export const source = (bytes: Uint8Array<ArrayBuffer>) => ({ size: bytes.length, read: async (from: number, to: number) => bytes.buffer.slice(from, to) });
