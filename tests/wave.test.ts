import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeSamples, analyzeWav, borders, findSpeech, readHeader, type Wave } from '../src/core/wave.ts';
import { random, source, wav } from './help.ts';

const tone = (t: number) => Math.sin(2 * Math.PI * 440 * t);
/** Speech from 1.0 to 2.0 s and from 3.5 to 4.2 s in quiet noise. */
const noise = random(3);
const talk = (t: number) => ((t >= 1 && t < 2) || (t >= 3.5 && t < 4.2) ? 0.5 * tone(t) : 0) + (noise(1000) / 1000 - 0.5) * 0.004;
const refused = (key: string) => (e: { key?: string }) => e.key === key;
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

describe('WAV files', () => {
  for (const [bits, float] of [[8, false], [16, false], [24, false], [32, false], [32, true], [64, true]] as const) {
    it(`reads ${bits} bit ${float ? 'float' : 'whole numbers'}`, async () => {
      const w = await analyzeWav(source(wav(1, (t) => 0.5 * tone(t), { bits, float })));
      assert.equal(w.durationMs, 1000);
      assert.equal(w.rms.length, 100);
      near(w.max[50]!, 0.5);
      near(w.min[50]!, -0.5);
      near(w.rms[50]!, 0.5 / Math.SQRT2);
    });
  }
  it('jumps over large and odd chunks and knows the extended format', async () => {
    const bytes = wav(0.5, tone, { before: [['LIST', 90_001], ['JUNK', 3]], extensible: true, channels: 2, rate: 44_100 });
    const info = await readHeader(source(bytes));
    assert.deepEqual([info.rate, info.channels, info.dataBytes], [44_100, 2, 22_050 * 4]);
  });
  it('sees a sound in only one of two channels', async () => {
    const w = await analyzeWav(source(wav(0.1, (t, channel) => (channel ? tone(t) : 0), { channels: 2 })));
    near(w.max[5]!, 1, 0.05);
  });
  it('reads recordings that were not closed properly or are cut off', async () => {
    const full = wav(1, tone);
    for (const dataSize of [0, 0xffffffff, 0x7ffffff0]) assert.equal((await analyzeWav(source(wav(1, tone, { dataSize })))).durationMs, 1000);
    assert.equal((await analyzeWav(source(full.slice(0, full.length - 8001)))).durationMs, 500);
  });
  it('gives the same result however the file is cut into pieces', async () => {
    // 4 MB are read at a time, so this file needs three pieces. 11,025 Hz does not fit into steps of 10 ms.
    const bytes = wav(200, (t) => tone(t) * ((t * 10) % 1), { rate: 11_025, channels: 2, bits: 24 });
    const pieces: number[] = [];
    const a = await analyzeWav(source(bytes), (share) => pieces.push(share));
    const samples = new Float32Array(200 * 11_025).map((_, i) => tone(i / 11_025) * (((i / 11_025) * 10) % 1));
    const b = analyzeSamples([samples, samples], 11_025);
    assert.equal(pieces.length, 4);
    assert.equal(pieces.at(-1), 1);
    for (let i = 0; i < a.rms.length; i += 97) {
      near(a.rms[i]!, b.rms[i]!, 1e-4);
      near(a.max[i]!, b.max[i]!, 1e-4);
    }
  });
  it('reads an RF64 file over 4 GB in small pieces, without holding it in memory', async () => {
    const head = new DataView(new ArrayBuffer(80));
    const name = (at: number, text: string) => [...text].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
    const dataBytes = 6 * 3600 * 48_000 * 6; // 6 hours, 48 kHz, stereo, 24 bit: 6.2 GB
    name(0, 'RF64'); head.setUint32(4, 0xffffffff, true); name(8, 'WAVE');
    name(12, 'ds64'); head.setUint32(16, 28, true); head.setBigUint64(28, BigInt(dataBytes), true);
    name(48, 'fmt '); head.setUint32(52, 16, true); head.setUint16(56, 1, true); head.setUint16(58, 2, true); head.setUint32(60, 48_000, true);
    head.setUint32(64, 288_000, true); head.setUint16(68, 6, true); head.setUint16(70, 24, true);
    name(72, 'data'); head.setUint32(76, 0xffffffff, true);
    let largest = 0;
    // Another chunk follows the sound and must not be read as sound.
    const huge = { size: 80 + dataBytes + 1000, read: async (from: number, to: number) => {
      largest = Math.max(largest, to - from);
      if (from < 80) return head.buffer.slice(from, to);
      return new ArrayBuffer(to - from);
    } };
    assert.deepEqual(await readHeader(huge), { rate: 48_000, channels: 2, bits: 24, float: false, dataAt: 80, dataBytes });
    const stop = new AbortController();
    let share = 0;
    await assert.rejects(analyzeWav(huge, (s) => { share = s; if (s > 0.005) stop.abort(); }, stop.signal), { name: 'AbortError' });
    assert.ok(share > 0.005 && share < 0.01);
    assert.ok(largest <= 4 << 20);
  });
  it('measures three hours of sound', async () => {
    const seconds = 3 * 3600;
    const head = wav(0.001, () => 0, { bits: 8, dataSize: seconds * 8000 }).slice(0, 44);
    const size = 44 + seconds * 8000;
    const [from, to] = [44 + (seconds - 60) * 8000, 44 + (seconds - 58) * 8000]; // two loud seconds in the last minute
    const long = { size, read: async (a: number, b: number) => {
      const piece = new Uint8Array(b - a).fill(128);
      if (a < 44) piece.set(head.subarray(a, Math.min(44, b)));
      if (from < b && to > a) for (let i = Math.max(a, from); i < Math.min(b, to); i += 1) piece[i - a] = i % 2 ? 228 : 28;
      return piece.buffer;
    } };
    const wave = await analyzeWav(long);
    assert.equal(wave.durationMs, seconds * 1000);
    assert.equal(wave.rms.length, seconds * 100);
    assert.ok(wave.rms[(seconds - 59) * 100]! > 0.7);
    assert.equal(wave.rms[(seconds - 61) * 100], 0);
  });
  it('refuses other files with a reason', async () => {
    const bytes = wav(0.1, tone);
    const change = (at: number, value: number) => source(bytes.slice().fill(value, at, at + 1));
    await assert.rejects(analyzeWav(source(new Uint8Array(5))), refused('notWav'));
    await assert.rejects(analyzeWav(change(0, 65)), refused('notWav'));
    await assert.rejects(analyzeWav(change(20, 2)), refused('wavCodec'));
    await assert.rejects(analyzeWav(change(22, 0)), refused('wavDamaged'));
    await assert.rejects(analyzeWav(source(bytes.slice(0, 44))), refused('wavEmpty'));
    await assert.rejects(analyzeWav(source(bytes.slice(0, 30))), refused('wavDamaged'));
  });
  it('stops when asked to', async () => {
    const stop = new AbortController();
    stop.abort();
    await assert.rejects(analyzeWav(source(wav(1, tone)), undefined, stop.signal), { name: 'AbortError' });
  });
  it('a broken number in a float file does not spoil the measurement', async () => {
    const w = await analyzeWav(source(wav(0.1, (t) => (t < 0.01 ? NaN : 0.25), { bits: 32, float: true })));
    assert.ok(w.rms.every(Number.isFinite));
    near(w.rms[5]!, 0.25);
  });
});

describe('speech', () => {
  it('finds the borders to 20 ms, also in noise', async () => {
    const found = findSpeech(await analyzeWav(source(wav(5, talk))));
    assert.equal(found.length, 2);
    borders(found).forEach((ms, i) => near(ms, [1000, 2000, 3500, 4200][i]!, 20));
  });
  it('short pauses belong to the speech, clicks do not count', () => {
    const rms = new Float32Array(300).fill(0.001).fill(0.3, 50, 100).fill(0.3, 110, 150).fill(0.3, 200, 203);
    const w: Wave = { durationMs: 3000, min: rms, max: rms, rms };
    const found = findSpeech(w);
    assert.equal(found.length, 1);
    near(found[0]!.startMs, 500, 20);
    near(found[0]!.endMs, 1500, 20);
  });
  it('silence and a steady tone give no borders instead of wrong ones', async () => {
    assert.deepEqual(findSpeech(await analyzeWav(source(wav(2, () => 0)))), []);
    assert.deepEqual(findSpeech(await analyzeWav(source(wav(2, tone)))), []);
  });
});
