/** Reads WAV files piece by piece, measures loudness in steps of 10 ms and finds where speech begins and ends. */
import { Problem } from './problem.ts';

export const STEP_MS = 10;
export interface Wave {
  durationMs: number;
  /** One value per 10 ms, between -1 and 1. */
  min: Float32Array;
  max: Float32Array;
  rms: Float32Array;
}
/** Anything that can be read in pieces: a File in the browser, bytes in a test. */
export interface Source { size: number; read(from: number, to: number): Promise<ArrayBuffer> }
export interface WavInfo { rate: number; channels: number; bits: number; float: boolean; dataAt: number; dataBytes: number }

const MAX_SECONDS = 12 * 3600;
const wrong = (key: string, params: Record<string, string | number> = {}): never => {
  throw new Problem(key, params);
};

/** Finds the format and the samples. Other chunks, which may be large, are jumped over. */
export async function readHeader(source: Source): Promise<WavInfo> {
  const view = async (from: number, length: number) => new DataView(await source.read(from, Math.min(source.size, from + length)));
  const name = (v: DataView, at: number) => String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
  const head = await view(0, 12);
  if (head.byteLength < 12 || !['RIFF', 'RF64'].includes(name(head, 0)) || name(head, 8) !== 'WAVE') return wrong('notWav');
  let info: Omit<WavInfo, 'dataAt' | 'dataBytes'> | undefined;
  let big = 0; // real size of the samples in files over 4 GB
  for (let at = 12, n = 0; at + 8 <= source.size && n < 1000; n += 1) {
    const v = await view(at, 8 + 40);
    const [id, size] = [name(v, 0), v.getUint32(4, true)];
    if (id === 'ds64' && v.byteLength >= 24) big = Number(v.getBigUint64(16, true));
    if (id === 'fmt ') {
      if (v.byteLength < 24) return wrong('wavDamaged');
      let code = v.getUint16(8, true);
      if (code === 0xfffe && size >= 40 && v.byteLength >= 34) code = v.getUint16(32, true);
      const [channels, rate, align, bits] = [v.getUint16(10, true), v.getUint32(12, true), v.getUint16(20, true), v.getUint16(22, true)];
      if (!((code === 1 && [8, 16, 24, 32].includes(bits)) || (code === 3 && [32, 64].includes(bits)))) return wrong('wavCodec', { code, bits });
      if (channels < 1 || channels > 32 || rate < 1000 || rate > 768_000 || align !== (channels * bits) / 8) return wrong('wavDamaged');
      info = { rate, channels, bits, float: code === 3 };
    }
    if (id === 'data') {
      if (!info) return wrong('wavDamaged');
      // Recorders that were stopped hard, and streams, leave 0 or 0xFFFFFFFF here. Then everything up to the end is sound.
      const rest = source.size - at - 8;
      const said = size === 0xffffffff ? big || rest : size || rest;
      const align = (info.channels * info.bits) / 8;
      const dataBytes = Math.floor(Math.min(said, rest) / align) * align;
      if (!dataBytes) return wrong('wavEmpty');
      if (dataBytes / align / info.rate > MAX_SECONDS) return wrong('wavTooLong', { hours: MAX_SECONDS / 3600 });
      return { ...info, dataAt: at + 8, dataBytes };
    }
    at += 8 + size + (size % 2);
  }
  return wrong(info ? 'wavEmpty' : 'wavDamaged');
}

/** Collects samples into steps of 10 ms. */
class Meter {
  wave: Wave;
  private counts: Uint32Array;
  private rate: number;
  constructor(frames: number, rate: number) {
    const steps = Math.max(1, Math.ceil((frames * 1000) / rate / STEP_MS));
    this.rate = rate;
    this.wave = { durationMs: Math.round((frames * 1000) / rate), min: new Float32Array(steps), max: new Float32Array(steps), rms: new Float32Array(steps) };
    this.counts = new Uint32Array(steps);
  }
  /** `sample(i)` gives sample i of this piece; the channels follow each other. */
  add(firstFrame: number, frames: number, channels: number, sample: (i: number) => number): void {
    const { min, max, rms } = this.wave;
    const perStep = (this.rate * STEP_MS) / 1000;
    let i = 0;
    for (let f = 0; f < frames; ) {
      const step = Math.min(min.length - 1, Math.floor((firstFrame + f) / perStep));
      const end = step === min.length - 1 ? frames : Math.min(frames, Math.max(f + 1, Math.ceil((step + 1) * perStep) - firstFrame));
      let [low, high, sum] = [min[step]!, max[step]!, 0];
      const stop = end * channels;
      const count = stop - i;
      for (; i < stop; i += 1) {
        const s = sample(i);
        if (s < low) low = s;
        if (s > high) high = s;
        sum += s * s;
      }
      min[step] = low;
      max[step] = high;
      rms[step]! += sum;
      this.counts[step]! += count;
      f = end;
    }
  }
  finish(): Wave {
    const { rms } = this.wave;
    for (let i = 0; i < rms.length; i += 1) rms[i] = Math.sqrt(rms[i]! / (this.counts[i] || 1));
    return this.wave;
  }
}

function sampler(bytes: ArrayBuffer, { bits, float }: WavInfo): (i: number) => number {
  const v = new DataView(bytes);
  if (float) {
    const get = bits === 32 ? (i: number) => v.getFloat32(i * 4, true) : (i: number) => v.getFloat64(i * 8, true);
    return (i) => {
      const s = get(i);
      return s >= -1 && s <= 1 ? s : s > 1 ? 1 : s < -1 ? -1 : 0; // the last case is NaN
    };
  }
  if (bits === 8) return (i) => (v.getUint8(i) - 128) / 128;
  if (bits === 16) return (i) => v.getInt16(i * 2, true) / 32768;
  if (bits === 24) return (i) => (v.getUint8(i * 3) + v.getInt16(i * 3 + 1, true) * 256) / 8_388_608;
  return (i) => v.getInt32(i * 4, true) / 2_147_483_648;
}

/** Measures a WAV file. Only a few MB are in memory at a time, so hours of sound are no problem. */
export async function analyzeWav(source: Source, onProgress: (share: number) => void = () => {}, signal?: AbortSignal): Promise<Wave> {
  const info = await readHeader(source);
  const align = (info.channels * info.bits) / 8;
  const frames = info.dataBytes / align;
  const meter = new Meter(frames, info.rate);
  const piece = Math.floor((4 << 20) / align);
  for (let f = 0; f < frames; f += piece) {
    signal?.throwIfAborted();
    const count = Math.min(piece, frames - f);
    const bytes = await source.read(info.dataAt + f * align, info.dataAt + (f + count) * align);
    if (bytes.byteLength < count * align) return wrong('wavDamaged');
    meter.add(f, count, info.channels, sampler(bytes, info));
    onProgress((f + count) / frames);
  }
  return meter.finish();
}
/** Measures sound that the browser has decoded, for example from MP3 or MP4. */
export function analyzeSamples(channels: Float32Array[], rate: number): Wave {
  const frames = channels[0]?.length ?? 0;
  if (!frames) return wrong('wavEmpty');
  const meter = new Meter(frames, rate);
  for (const c of channels) meter.add(0, frames, 1, (i) => c[i]!);
  return meter.finish();
}

// ---- speech ---------------------------------------------------------------------------------------------

export interface Region { startMs: number; endMs: number }
/**
 * Finds the loud parts between pauses. It compares with the quiet of this recording, so steady noise does not disturb.
 * It only knows loudness: music and speech look the same. Sound without clear pauses gives an empty list.
 */
export function findSpeech({ rms, durationMs }: Wave, { minPauseMs = 200, minSpeechMs = 100 } = {}): Region[] {
  const level = new Float32Array(rms.length);
  const counts = new Uint32Array(71);
  for (let i = 0; i < rms.length; i += 1) {
    const mean = (rms[Math.max(0, i - 1)]! + rms[i]! + rms[Math.min(rms.length - 1, i + 1)]!) / 3;
    level[i] = Math.max(-70, 20 * Math.log10(mean + 1e-9));
    counts[Math.min(70, Math.round(level[i]! + 70))]! += 1;
  }
  const quantile = (share: number): number => {
    let left = share * rms.length;
    const at = counts.findIndex((n) => (left -= n) <= 0);
    return (at < 0 ? 70 : at) - 70;
  };
  const [quiet, loud] = [quantile(0.1), quantile(0.98)];
  if (loud - quiet < 10) return [];
  const limit = quiet + Math.min(20, Math.max(6, (loud - quiet) * 0.3));
  const found: Region[] = [];
  let from = -1;
  for (let i = 0; i <= level.length; i += 1) {
    const on = i < level.length && level[i]! >= limit;
    if (on && from < 0) from = i;
    if (on || from < 0) continue;
    const region = { startMs: from * STEP_MS, endMs: Math.min(durationMs, i * STEP_MS) };
    const last = found.at(-1);
    if (last && region.startMs - last.endMs < minPauseMs) last.endMs = region.endMs;
    else found.push(region);
    from = -1;
  }
  return found.filter((r) => r.endMs - r.startMs >= minSpeechMs);
}
/** All borders between speech and silence, in order. */
export const borders = (regions: Region[]): number[] => regions.flatMap((r) => [r.startMs, r.endMs]);
