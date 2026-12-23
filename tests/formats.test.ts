import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decode, detect, encode, type Encoding } from '../src/core/encoding.ts';
import { DEFAULT_STYLE, formatTime, parse, parseTime, readStyle, sniff, write, type Format } from '../src/core/formats.ts';
import { cue, keyOf, random, times } from './help.ts';

const TURKISH = 'Şu ağaçtaki IŞIK, İğne ve çöğür: ÇĞİÖŞÜ çğıöşü';
const SAMPLE = [
  cue(1250, 3750, TURKISH), cue(4000, 6500, 'İki satır\nve <i>eğik</i> söz'), cue(6500, 7000, '{\\an8}Tabela: <b>AÇIK</b>'),
  cue(3_600_000, 3_602_340, 'a < b && c > d, {süslü} C:\\Not'), cue(36_000_000, 36_001_000, '日本語 😀 “tırnak”'),
];

describe('time', () => {
  it('writes and reads times up to 99:59:59,999', () => {
    assert.equal(formatTime(3_723_004), '01:02:03,004');
    assert.equal(formatTime(359_999_999, '.'), '99:59:59.999');
    assert.equal(formatTime(-5), '00:00:00,000');
    for (const ms of [0, 1, 999, 60_000, 3_599_999, 359_999_999]) assert.equal(parseTime(formatTime(ms)), ms);
  });
  it('reads short forms and refuses impossible times', () => {
    assert.equal(parseTime('02:03.5'), 123_500);
    assert.equal(parseTime('1:02:03'), 3_723_000);
    for (const bad of ['', '5', '00:61:00,000', '00:00:75,000', '00:00:01,0000', '1:2:3:4', 'aa:bb:cc']) assert.equal(parseTime(bad), undefined, bad);
  });
});

describe('formats', () => {
  for (const format of ['srt', 'vtt', 'ass', 'sbv'] as Format[]) {
    it(`${format}: text, places, tags and times survive a round trip`, () => {
      const back = parse(write(SAMPLE, format));
      assert.equal(back.format, format);
      assert.deepEqual(back.warnings, []);
      const expected = SAMPLE.map((c) => (format === 'sbv' ? { ...c, text: c.text.replace(/\{\\an8\}|<\/?[ib]>/g, '') } : c));
      assert.deepEqual(back.cues.map((c) => c.text), expected.map((c) => c.text));
      assert.deepEqual(times(back.cues), times(SAMPLE));
    });
    it(`${format}: 300 random files are read back unchanged`, () => {
      const next = random(7);
      const letters = [...'abcçğıİşŞ ÖÜ.,!?-&<>{}\\/|#1290\'"é😀\n'];
      for (let n = 0; n < 300; n += 1) {
        let at = 0;
        const cues = Array.from({ length: 1 + next(8) }, () => {
          at += 10 * (1 + next(500));
          const startMs = at;
          at += 10 * (1 + next(500));
          const text = Array.from({ length: 1 + next(40) }, () => letters[next(letters.length)]).join('').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
          // A number alone in the last line cannot be told from a counter in SRT; formatting is tested above.
          return cue(startMs, at, `x${text.replace(/<\/?[ibu]>|\{\\/g, '')}y`);
        });
        const back = parse(write(cues, format));
        assert.deepEqual(back.cues.map((c) => c.text), cues.map((c) => c.text));
        assert.deepEqual(times(back.cues), times(cues));
      }
    });
  }

  it('writes exactly what players expect', () => {
    const one = [cue(1250, 3750, 'Merhaba & hoş geldin')];
    assert.equal(write(one, 'srt'), '1\n00:00:01,250 --> 00:00:03,750\nMerhaba & hoş geldin\n');
    assert.equal(write(one, 'vtt'), 'WEBVTT\n\n1\n00:00:01.250 --> 00:00:03.750\nMerhaba &amp; hoş geldin\n');
    assert.equal(write(one, 'sbv'), '0:00:01.250,0:00:03.750\nMerhaba & hoş geldin\n');
    assert.equal(write([cue(0, 500, '<i>Bir</i>\niki')], 'txt', { times: true }), '[00:00:00.000] Bir iki\n');
    assert.match(write(one, 'ass'), /^Dialogue: 0,0:00:01\.25,0:00:03\.75,Default,,0,0,0,,Merhaba & hoş geldin$/m);
  });
  it('SRT: empty lines in the text, missing numbers, CR line ends and a text that is a number', () => {
    const { cues, warnings } = parse('\ufeff1\r00:00:01,000 --> 00:00:02,000\rfirst\r\rstill first\r\r2\r00:00:03,000 --> 00:00:04,000 X1:10 X2:20\r1984\r\r00:00:05,000-->00:00:06,000\r007\r');
    assert.deepEqual(cues.map((c) => c.text), ['first\nstill first', '1984', '007']);
    assert.deepEqual(warnings, []);
  });
  it('SRT: a broken time is reported with its line and does not spoil its neighbours', () => {
    const { cues, warnings } = parse('1\n00:00:01,000 --> 00:00:02,000\nA\n\n2\n00:00:99,000 --> 00:01:44,000\nlost\n\n3\n00:00:05,000 --> 00:00:06,000\nB\n');
    assert.deepEqual(cues.map((c) => c.text), ['A', 'B']);
    assert.deepEqual(warnings, [{ k: 'badTime', line: 6 }]);
  });
  it('VTT: comments, styles, names, settings and marks inside the text', () => {
    const { cues } = parse('WEBVTT - title\nKind: captions\n\nSTYLE\n::cue { color: red }\n\nNOTE a --> b is a comment?\nno\n\nintro\n00:01.000 --> 00:02.000 align:start line:0\n<v Ayşe>Merhaba <c.big>dünya</c> &lt;3\n\n00:03.000 --> 00:04.000 line:90%\nalt <00:03.500>satır\n');
    assert.deepEqual(cues.map((c) => [c.startMs, c.text]), [[1000, '{\\an8}Merhaba dünya <3'], [3000, 'alt satır']]);
  });
  it('ASS: own order of fields, commas in the text, drawings, comments and lost styling', () => {
    const { cues, warnings } = parse('[Script Info]\n[V4+ Styles]\nStyle: A\nStyle: B\n[Events]\nFormat: Start, End, Style, Text\nComment: 0:00:00.00,0:00:01.00,A,no\nDialogue: 0:00:05.00,0:00:06.00,A,{\\fad(100,100)\\b1}late{\\b0}, yes\\Nsecond\\hline\nDialogue: 0:00:01.00,0:00:02.00,A,{\\p1}m 0 0 l 5 5\nDialogue: 0:00:03.00,0:00:04.00,B,early\nDialogue: broken\n');
    assert.deepEqual(cues.map((c) => c.text), ['early', '<b>late</b>, yes\nsecond\u00a0line']);
    assert.deepEqual(warnings.map((w) => w.k), ['badTime', 'skippedEvents', 'stylesLost', 'resorted']);
  });
  it('SBV: reads the example of YouTube', () => {
    const { cues, format } = parse('0:00:00.599,0:00:04.160\n>> ALICE: Hi, my name is Alice Miller and this is John Brown\n\n0:00:04.160,0:00:06.770\n>> JOHN: and we\'re the owners of Miller Bakery.\n');
    assert.equal(format, 'sbv');
    assert.deepEqual(times(cues), [[599, 4160], [4160, 6770]]);
  });
  it('knows the format from the content and refuses what is no subtitle', () => {
    assert.equal(sniff('WEBVTT\n'), 'vtt');
    assert.equal(sniff('[Script Info]\n'), 'ass');
    assert.equal(sniff('hello'), undefined);
    assert.equal(keyOf(() => parse(' \n ')), 'emptyFile');
    assert.equal(keyOf(() => parse('just text')), 'unknownFormat');
    assert.equal(keyOf(() => parse('WEBVTT\n\nno cue')), 'noCues');
    assert.equal(keyOf(() => parse('1\n00:00:01,000 --> soon\nx')), 'noCues');
  });
  it('ASS: colours, size and place of the style, and no way to smuggle fields in', () => {
    const text = write([cue(0, 1000, 'x')], 'ass', { style: readStyle({ font: 'Çelik Sans', color: '#112233', width: 1080, height: 1920 }) });
    assert.match(text, /^Style: Default,Çelik Sans,54,&H00332211,/m);
    assert.match(text, /PlayResX: 1080\nPlayResY: 1920/);
    for (const bad of [{ font: 'A,99' }, { font: 'A\nStyle: x' }, { color: 'red' }, { size: NaN }, { size: '9' }, { marginV: -1 }]) assert.equal(keyOf(() => readStyle(bad)), 'badStyle', JSON.stringify(bad));
    assert.deepEqual(readStyle(undefined), DEFAULT_STYLE);
  });
});

describe('encodings', () => {
  for (const encoding of ['utf-8', 'utf-16le', 'utf-16be', 'windows-1254'] as Encoding[]) {
    it(`${encoding}: Turkish is found out and read without a hint`, () => {
      const bytes = encode(write([cue(0, 1000, TURKISH)], 'srt'), encoding);
      const found = decode(bytes);
      assert.equal(found.encoding, encoding);
      assert.equal(found.damaged, 0);
      assert.equal(parse(found.text).cues[0]!.text, TURKISH);
    });
  }
  it('writes the six Turkish letters of Windows-1254 with the right bytes', () => {
    assert.deepEqual([...encode('ĞİŞğış', 'windows-1254')], [0xd0, 0xdd, 0xde, 0xf0, 0xfd, 0xfe]);
    assert.deepEqual([...encode('€“”…', 'windows-1254')], [0x80, 0x93, 0x94, 0x85]);
  });
  it('marks: with and without, and the mark is never part of the text', () => {
    for (const [bytes, encoding] of [[[0xef, 0xbb, 0xbf, 65], 'utf-8'], [[0xff, 0xfe, 65, 0], 'utf-16le'], [[0xfe, 0xff, 0, 65], 'utf-16be']] as const) assert.deepEqual(decode(Uint8Array.from(bytes)), { encoding, bom: true, certain: true, text: 'A', damaged: 0 });
    const bare = encode('1\n00:00:01,000', 'utf-16le').slice(2);
    assert.deepEqual(detect(bare), { encoding: 'utf-16le', bom: false, certain: true });
    assert.deepEqual([...encode('A', 'utf-8', true)], [0xef, 0xbb, 0xbf, 65]);
  });
  it('one damaged or cut off letter does not turn UTF-8 into Windows text', () => {
    const good = new TextEncoder().encode(`${TURKISH} ${TURKISH}`);
    const damaged = Uint8Array.from([...good, 0xff, 65]);
    assert.equal(detect(damaged).encoding, 'utf-8');
    assert.deepEqual([detect(damaged).certain, decode(damaged).damaged], [false, 1]);
    assert.equal(detect(new TextEncoder().encode('ağ').slice(0, 2)).encoding, 'utf-8');
  });
  it('a guess is marked as a guess, and a choice by hand wins', () => {
    const bytes = encode('Þór ğ'.replace('ğ', 'e'), 'windows-1252');
    assert.deepEqual([detect(bytes).encoding, detect(bytes).certain], ['windows-1254', false]);
    assert.equal(decode(bytes, 'windows-1252').text, 'Þór e');
  });
  it('a letter that does not exist in the encoding is named, not replaced', () => {
    assert.equal(keyOf(() => encode('ok 日本', 'windows-1254')), 'cannotEncode');
    assert.throws(() => encode('ok 日本', 'windows-1254'), (e: { params: { chars: string } }) => e.params.chars === '日 本');
  });
});
