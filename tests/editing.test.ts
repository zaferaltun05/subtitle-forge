import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drag, History, mergeNext, nearest, readCues, scale, shift, split } from '../src/core/cues.ts';
import { compile, parseDictionary, readRules, replaceAll, type Rule } from '../src/core/replace.ts';
import { cue, keyOf, times } from './help.ts';

const rule = (find: string, replace = '', more: Partial<Rule> = {}): Rule => ({ find, replace, regex: false, matchCase: false, wholeWord: false, ...more });

describe('lines', () => {
  it('unknown data becomes clean cues or a clear refusal', () => {
    const [a, b] = readCues([{ id: 'x', startMs: 1.4, endMs: 5, text: 'a\r\nb', evil: 1 }, { id: 'x', startMs: 5, endMs: 9, text: '' }]);
    assert.deepEqual(a, { id: 'x', startMs: 1, endMs: 5, text: 'a\nb' });
    assert.notEqual(b!.id, 'x');
    for (const bad of [null, {}, [null], [{ startMs: -1, endMs: 1, text: '' }], [{ startMs: 0, endMs: Infinity, text: '' }], [{ startMs: '0', endMs: 1, text: '' }], [{ startMs: 0, endMs: 1, text: 'x'.repeat(5001) }]]) assert.equal(keyOf(() => readCues(bad)), 'badCues');
    assert.equal(keyOf(() => readCues(Array(20_001).fill({}))), 'tooManyCues');
  });
  it('shift moves all or some lines and stops at zero without changing distances', () => {
    const cues = [cue(500, 1000, 'a', 'a'), cue(2000, 3000, 'b', 'b')];
    assert.deepEqual(times(shift(cues, 250)), [[750, 1250], [2250, 3250]]);
    assert.deepEqual(times(shift(cues, -9999)), [[0, 500], [1500, 2500]]);
    assert.deepEqual(times(shift(cues, 100, new Set(['b']))), [[500, 1000], [2100, 3100]]);
    assert.equal(shift(cues, NaN), cues);
    assert.deepEqual(times(cues), [[500, 1000], [2000, 3000]]);
  });
  it('scale changes the frame rate and refuses senseless factors', () => {
    assert.deepEqual(times(scale([cue(25_000, 50_000)], 24 / 25)), [[24_000, 48_000]]);
    for (const f of [0, -1, 11, NaN]) assert.equal(keyOf(() => scale([], f)), 'badFactor');
  });
  it('split divides at a sentence, in proportion, with the gap and with closed tags', () => {
    const [a, b] = split([cue(0, 4000, '<i>Bir iki üç. Dört beş altı yedi</i>', 'a')], 'a', { newId: 'n', gapMs: 80 });
    assert.deepEqual([a!.text, b!.text], ['<i>Bir iki üç.</i>', '<i>Dört beş altı yedi</i>']);
    assert.equal(b!.startMs - a!.endMs, 80);
    assert.deepEqual([a!.startMs, b!.endMs, b!.id], [0, 4000, 'n']);
    assert.ok(a!.endMs > 1200 && a!.endMs < 2000);
  });
  it('split uses the cursor and the playhead, and refuses a single word', () => {
    const cues = [cue(1000, 3000, '{\\an8}one two three', 'a')];
    const [a, b] = split(cues, 'a', { newId: 'n', at: 9, timeMs: 1500 });
    assert.deepEqual([a!.text, b!.text, a!.endMs], ['{\\an8}one', '{\\an8}two three', 1500]);
    assert.equal(keyOf(() => split([cue(0, 1000, 'word', 'a')], 'a', { newId: 'n' })), 'cannotSplit');
    assert.equal(keyOf(() => split([cue(0, 1, 'two words', 'a')], 'a', { newId: 'n' })), 'cannotSplit');
    assert.equal(split(cues, 'gone', { newId: 'n' }), cues);
  });
  it('merge joins texts, times and formatting; the last line stays alone', () => {
    const cues = [cue(0, 5000, '<i>a</i>', 'a'), cue(1000, 2000, '<i>b</i>', 'b')];
    assert.deepEqual(mergeNext(cues, 'a'), [{ id: 'a', startMs: 0, endMs: 5000, text: '<i>a\nb</i>' }]);
    assert.equal(mergeNext(cues, 'b'), cues);
  });
  it('undo and redo go back exactly; typing in one line is one step', () => {
    const h = new History([cue(0, 1, '', 'a')]);
    const start = h.now;
    for (const text of ['s', 'sö', 'söz']) h.push([{ ...start[0]!, text }], 'text-a');
    h.push(shift(h.now, 10));
    assert.ok(h.undo() && h.now[0]!.text === 'söz' && h.now[0]!.startMs === 0);
    assert.ok(h.undo() && h.now === start && !h.undo());
    assert.ok(h.redo() && h.redo() && !h.redo());
    h.undo();
    h.push([]);
    assert.equal(h.redo(), false);
  });
});

describe('dragging and snapping', () => {
  const cues = [cue(1000, 2000, 'a', 'a'), cue(3000, 4000, 'b', 'b'), cue(6000, 7000, 'c', 'c')];
  const at = (r: ReturnType<typeof drag>) => times(r.cues)[1];
  it('finds the nearest point only within the tolerance', () => {
    assert.equal(nearest([100, 200, 300], 240, 50), 200);
    assert.equal(nearest([100, 200, 300], 260, 50), 300);
    assert.equal(nearest([100, 200, 300], 250, 40), undefined);
    assert.equal(nearest([], 1, 50), undefined);
  });
  it('moves a line; its length stays and neighbours are a border with a gap', () => {
    assert.deepEqual(at(drag(cues, 'b', 'move', 500)), [3500, 4500]);
    assert.deepEqual(at(drag(cues, 'b', 'move', 99_999, { gapMs: 80 })), [4920, 5920]);
    assert.deepEqual(at(drag(cues, 'b', 'move', -99_999, { gapMs: 80 })), [2080, 3080]);
  });
  it('moves one edge; the line never becomes shorter than allowed', () => {
    assert.deepEqual(at(drag(cues, 'b', 'start', -400)), [2600, 4000]);
    assert.deepEqual(at(drag(cues, 'b', 'start', 5000, { minMs: 300 })), [3700, 4000]);
    assert.deepEqual(at(drag(cues, 'b', 'end', -5000, { minMs: 300 })), [3000, 3300]);
    assert.deepEqual(at(drag(cues, 'b', 'end', 9000)), [3000, 6000]);
  });
  it('snaps an edge to the border of speech and says where', () => {
    const r = drag(cues, 'b', 'end', 460, { points: [4500], tolerance: 60 });
    assert.deepEqual([at(r), r.snapped], [[3000, 4500], 4500]);
    const off = drag(cues, 'b', 'end', 460, { points: [4500], tolerance: 0 });
    assert.deepEqual([at(off), off.snapped], [[3000, 4460], undefined]);
  });
  it('a moved line snaps with whichever edge is nearer', () => {
    assert.deepEqual(at(drag(cues, 'b', 'move', 270, { points: [3240, 4280], tolerance: 50 })), [3280, 4280]);
    assert.deepEqual(at(drag(cues, 'b', 'move', 245, { points: [3240, 4280], tolerance: 50 })), [3240, 4240]);
  });
  it('snaps to a neighbour, but never past it', () => {
    const r = drag(cues, 'b', 'end', 1950, { tolerance: 60, gapMs: 80, points: [5990] });
    assert.deepEqual([at(r), r.snapped], [[3000, 5920], 5920]);
  });
  it('an overlap that was already there can be reduced, not made worse', () => {
    const bad = [cue(0, 2000, 'a', 'a'), cue(1500, 3000, 'b', 'b')];
    assert.deepEqual(at(drag(bad, 'b', 'start', -500)), [1500, 3000]);
    assert.deepEqual(at(drag(bad, 'b', 'start', 600)), [2100, 3000]);
  });
});

describe('search and replace', () => {
  const text = (t: string, rules: Rule[], turkish = false) => replaceAll([cue(0, 1, t)], rules, turkish).cues[0]!.text;
  it('Turkish letters: i belongs to İ, ı to I', () => {
    assert.equal(text('İSTANBUL Istanbul istanbul', [rule('istanbul', 'x')], true), 'x Istanbul x');
    assert.equal(text('ISIL ışıl IŞIL', [rule('ışıl', 'x')], true), 'ISIL x x');
    assert.equal(text('TITLE title', [rule('title', 'x')]), 'x x');
  });
  it('whole words with letters that \\b does not know', () => {
    assert.equal(text('şu şurada kuşu şu', [rule('şu', 'bu', { wholeWord: true })]), 'bu şurada kuşu bu');
  });
  it('signs and dollars are plain text without a regular expression', () => {
    assert.equal(text('a.b (c) $5', [rule('a.b (c)', '$1$&')]), '$1$& $5');
    assert.equal(text('axb', [rule('a.b', 'no')]), 'axb');
  });
  it('regular expressions with groups, line borders and new lines', () => {
    assert.equal(text('Ali: git\nVeli: gel', [rule('^(\\p{L}+): ', '[$1] ', { regex: true })]), '[Ali] git\n[Veli] gel');
    assert.equal(text('a - b', [rule('\\s*-\\s*', '\\n', { regex: true })]), 'a\nb');
  });
  it('rules work one after the other, hits are counted and untouched lines stay the same object', () => {
    const cues = [cue(0, 1, 'kedi kedi'), cue(1, 2, 'fare')];
    const r = replaceAll(cues, [rule('kedi', 'köpek'), rule('köpek', 'at')]);
    assert.deepEqual([r.cues[0]!.text, r.total, r.hits.length, r.hits[0]!.before], ['at at', 4, 1, 'kedi kedi']);
    assert.equal(r.cues[1], cues[1]);
  });
  it('wrong expressions, empty rules and explosions of text are refused', () => {
    assert.equal(keyOf(() => compile(rule('(', '', { regex: true }))), 'badRegex');
    assert.equal(keyOf(() => readRules([{ find: '' }])), 'badRule');
    assert.equal(keyOf(() => readRules({})), 'badRules');
    assert.equal(keyOf(() => text('a'.repeat(100), [rule('a', 'b'.repeat(100))])), 'resultTooLong');
  });
  it('dictionaries: lines, comments, expressions and JSON', () => {
    const rules = parseDictionary('\ufeff# names\r\nyanlız => yalnız\r\n/colou?r/c => renk\r\nsil =>\r\n');
    assert.deepEqual(rules, [rule('yanlız', 'yalnız', { wholeWord: true }), rule('colou?r', 'renk', { regex: true, matchCase: true }), rule('sil', '', { wholeWord: true })]);
    assert.deepEqual(parseDictionary(JSON.stringify(rules)), rules);
    for (const bad of ['', 'no arrow', '=> x', '[broken']) assert.equal(keyOf(() => parseDictionary(bad)), 'badDictionary', bad);
  });
});
