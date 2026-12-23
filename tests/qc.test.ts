import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { plain, type Cue } from '../src/core/cues.ts';
import { cpsOf, gapOf, lengthOf, lint, PROFILES, readProfile, repair, type Profile, type Rule } from '../src/core/qc.ts';
import { cue, keyOf, random, times } from './help.ts';

const NETFLIX = PROFILES['netflix-tr'];
const rules = (cues: Cue[], p: Profile = NETFLIX, fps = 24): Rule[] => lint(cues, p, fps).map((i) => i.rule);
const letters = (n: number) => 'a'.repeat(n);
const wordsOf = (cues: Cue[]) => cues.flatMap((c) => plain(c.text).split(/\s+/)).filter(Boolean).join(' ');

describe('checks', () => {
  it('reading speed: exactly the limit passes, one letter more does not', () => {
    assert.deepEqual(rules([cue(0, 2000, letters(34))]), []);
    assert.deepEqual(lint([cue(0, 2000, letters(35), 'q')], NETFLIX), [{ id: 'q', index: 0, rule: 'cps', level: 'warning', value: 17.5, limit: 17 }]);
    assert.deepEqual(rules([cue(0, 2000, letters(40))], PROFILES['netflix-en']), []);
  });
  it('counts letters as people do: no formatting, emoji and accents once, line ends never', () => {
    assert.equal(lengthOf('<i>şu</i> {\\an8}'), 3);
    assert.equal(lengthOf('👩‍👩‍👧e\u0301'), 2);
    assert.equal(cpsOf(cue(0, 1000, 'ab\ncd')), 4);
  });
  it('characters per line and number of lines', () => {
    assert.deepEqual(rules([cue(0, 6000, `${letters(42)}\nb`)]), []);
    assert.deepEqual(rules([cue(0, 6000, `${letters(43)}\nb`)]), ['cpl']);
    assert.deepEqual(rules([cue(0, 6000, 'a\nb\nc')]), ['lines']);
  });
  it('shortest and longest time', () => {
    assert.deepEqual(rules([cue(0, 833, 'a')]), []);
    assert.deepEqual(rules([cue(0, 832, 'a')]), ['short']);
    assert.deepEqual(rules([cue(0, 7000, 'a')]), []);
    assert.deepEqual(rules([cue(0, 7001, 'a')]), ['long']);
    assert.deepEqual(rules([cue(500, 500, 'a')]), ['duration']);
  });
  it('overlap, smallest gap in frames and gaps that should be closed', () => {
    const second = (start: number) => rules([cue(0, 1000), cue(start, start + 1000)]);
    assert.deepEqual([second(999), second(1000), second(1083), second(1200), second(1500)], [['overlap'], ['gap'], [], ['chain'], []]);
    assert.deepEqual([gapOf(NETFLIX, 24), gapOf(NETFLIX, 25), gapOf(NETFLIX, 60)], [83, 80, 33]);
  });
  it('an overlap is found even if a short line lies between', () => {
    assert.deepEqual(rules([cue(0, 9000), cue(1000, 2000), cue(5000, 6000)], PROFILES.youtube).filter((r) => r === 'overlap').length, 2);
  });
  it('a sign at the top may be visible together with speech', () => {
    assert.deepEqual(rules([cue(0, 3000), cue(1000, 2500, '{\\an8}OPEN')]), []);
    assert.deepEqual(rules([cue(0, 3000, '{\\an8}a'), cue(1000, 2500, '{\\an9}OPEN')]), ['overlap']);
  });
  it('BBC counts words per minute instead of letters', () => {
    assert.deepEqual(rules([cue(0, 2000, 'bir iki üç dört beş altı')], PROFILES.bbc), []);
    assert.deepEqual(rules([cue(0, 1900, 'bir iki üç dört beş altı')], PROFILES.bbc), ['wpm']);
  });
  it('empty lines and text that was read with a wrong encoding', () => {
    assert.deepEqual(rules([cue(0, 1000, '<i> </i>')]), ['empty']);
    for (const t of ['gÃ¼n', 'ÅŸu', 'kapÄ±', 'x\ufffd']) assert.ok(rules([cue(0, 5000, t)]).includes('damaged'), t);
    assert.deepEqual(rules([cue(0, 5000, 'gün şu kapı Ângela ÄÖ')]), []);
  });
  it('own limits are checked before they are used', () => {
    assert.deepEqual(readProfile('bbc'), PROFILES.bbc);
    assert.deepEqual(readProfile({ ...NETFLIX, cps: 12, extra: 1 }), { ...NETFLIX, cps: 12 });
    for (const bad of ['constructor', null, {}, { ...NETFLIX, cps: -1 }, { ...NETFLIX, lines: 0 }, { ...NETFLIX, cpl: '42' }, { ...NETFLIX, maxMs: 100 }]) assert.equal(keyOf(() => readProfile(bad)), 'badProfile');
  });
});

describe('repair', () => {
  it('an overlap shortens the earlier line and keeps the gap', () => {
    const { cues, report } = repair([cue(0, 3500, 'ilk satır'), cue(2500, 4500, 'ikinci')], NETFLIX, 24);
    assert.deepEqual(times(cues), [[0, 2417], [2500, 4500]]);
    assert.equal(report.timed, 1);
  });
  it('if the earlier line would become too short, the later one waits', () => {
    const { cues } = repair([cue(1000, 3000, 'a'), cue(1100, 3000, 'b')], NETFLIX, 25);
    assert.deepEqual(times(cues), [[1000, 1833], [1913, 3000]]);
  });
  it('gives reading time from the pause behind a line, but not from the next line', () => {
    assert.deepEqual(times(repair([cue(0, 1000, letters(34)), cue(5000, 6000)], NETFLIX, 25).cues), [[0, 2000], [5000, 6000]]);
    const tight = repair([cue(0, 1000, letters(34)), cue(1500, 2500)], NETFLIX, 25).cues;
    assert.deepEqual(times(tight), [[0, 1420], [1500, 2500]]);
    assert.deepEqual(rules(tight, NETFLIX, 25), ['cps']);
  });
  it('too long lines are cut, small gaps closed, empty lines removed', () => {
    const { cues, report } = repair([cue(0, 9000, 'a'), cue(9300, 9400, ' '), cue(9500, 10_500, 'b'), cue(10_700, 11_700, 'c')], NETFLIX, 25);
    assert.deepEqual(times(cues), [[0, 7000], [9500, 10_620], [10_700, 11_700]]);
    assert.equal(report.removed, 1);
  });
  it('breaks a long line into two similar ones, after a comma if possible', () => {
    const { cues, report } = repair([cue(0, 6000, 'Bu sabah erkenden kalktım, sonra deniz kenarında uzun uzun yürüdüm.')], NETFLIX);
    assert.equal(cues[0]!.text, 'Bu sabah erkenden kalktım,\nsonra deniz kenarında uzun uzun yürüdüm.');
    assert.equal(report.wrapped, 1);
  });
  it('divides a text that needs more than two lines and keeps every word and its italics', () => {
    const text = `<i>${Array.from({ length: 30 }, (_, i) => `kelime${i}`).join(' ')}</i>`;
    const { cues, report } = repair([cue(0, 20_000, `{\\an8}${text}`, 'long')], NETFLIX, 24);
    assert.equal(report.divided, 1);
    assert.ok(cues.length > 2);
    assert.equal(wordsOf(cues), plain(text));
    assert.ok(cues.every((c) => /^\{\\an8\}<i>[^<]+<\/i>$/.test(c.text)));
    assert.equal(new Set(cues.map((c) => c.id)).size, cues.length);
    assert.ok(!rules(cues).some((r) => ['cpl', 'lines', 'overlap', 'gap'].includes(r)));
  });
  it('two speakers stay on their own lines; a word wider than a line stays whole', () => {
    const talk = '- Nereye gidiyorsun?\n- Eve.';
    assert.equal(repair([cue(0, 5000, talk)], { ...NETFLIX, cpl: 25 }).cues[0]!.text, talk);
    assert.equal(repair([cue(0, 6000, letters(60))], NETFLIX).cues[0]!.text, letters(60));
  });
  it('500 random files: no word is lost, no overlap is left and a second run changes nothing', () => {
    const next = random(42);
    const all = Object.values(PROFILES);
    for (let n = 0; n < 500; n += 1) {
      const cues = Array.from({ length: 1 + next(12) }, (_, i) => {
        const start = next(20_000);
        const place = next(6) ? '' : '{\\an8}';
        return cue(start, Math.max(0, start + next(9000) - 500), place + Array.from({ length: next(30) }, () => 'ş'.repeat(1 + next(12)) + (next(5) ? '' : '.')).join(next(4) ? ' ' : '\n'), `r${i}`);
      });
      const p = all[n % all.length]!;
      const fps = [23.976, 25, 30][n % 3]!;
      const once = repair(cues, p, fps);
      const left = rules(once.cues, p, fps);
      assert.ok(!left.some((r) => ['overlap', 'gap', 'duration', 'long', 'empty', 'cpl', 'lines'].includes(r)), `${n}: ${left}`);
      assert.deepEqual(repair(once.cues, p, fps), { cues: once.cues, report: { removed: 0, wrapped: 0, divided: 0, timed: 0 } }, String(n));
      assert.deepEqual(wordsOf(once.cues).split(' ').sort(), wordsOf(cues).split(' ').sort());
    }
  });
  it('the time for 20,000 lines grows with their number, not with its square', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => cue(i * 1000, i * 1000 + 1100, 'Bu satır biraz uzun ve biraz da hızlı okunuyor, değil mi?', `m${i}`));
    // The fastest of several runs, compared with a smaller file, does not depend on how busy the computer is.
    const fastest = (cues: Cue[]) => Math.min(...Array.from({ length: 3 }, () => {
      const start = performance.now();
      lint(repair(cues, NETFLIX).cues, NETFLIX);
      return performance.now() - start;
    }));
    fastest(lines(2500));
    const [small, large] = [fastest(lines(2500)), fastest(lines(20_000))];
    // Eight times as many lines: about 8 when linear, 64 when quadratic.
    assert.ok(large / small < 24, `${small} ms, ${large} ms`);
  });
});
