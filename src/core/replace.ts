/** Replaces words in all lines at once, with a dictionary of normal and regular expressions. */
import { LIMITS, type Cue } from './cues.ts';
import { Problem } from './problem.ts';

export interface Rule {
  find: string;
  replace: string;
  regex: boolean;
  matchCase: boolean;
  wholeWord: boolean;
}
export interface Hit { id: string; index: number; before: string; after: string; count: number }
export const MAX_RULES = 500;

/** Rules from unknown data. */
export function readRules(input: unknown): Rule[] {
  if (!Array.isArray(input) || input.length > MAX_RULES) throw new Problem('badRules', { most: MAX_RULES });
  return input.map((v: unknown, i): Rule => {
    const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    if (typeof r.find !== 'string' || !r.find || r.find.length > 500 || typeof (r.replace ?? '') !== 'string' || ((r.replace as string) ?? '').length > 500) throw new Problem('badRule', { number: i + 1 });
    return { find: r.find, replace: (r.replace as string) ?? '', regex: r.regex === true, matchCase: r.matchCase === true, wholeWord: r.wholeWord === true };
  });
}

/** Small and capital form of a letter. In Turkish i belongs to İ and ı to I. */
function forms(letter: string, turkish: boolean): string {
  const locale = turkish ? 'tr' : 'en';
  const all = [...new Set([letter, letter.toLocaleLowerCase(locale), letter.toLocaleUpperCase(locale)])].filter((c) => [...c].length === 1);
  const safe = all.map((c) => c.replace(/[\\^$.*+?()[\]{}|/-]/, '\\$&'));
  return safe.length > 1 ? `[${safe.join('')}]` : safe[0]!;
}
export function compile(rule: Rule, turkish = false, number = 1): RegExp {
  const source = rule.regex ? rule.find : [...rule.find].map((c) => (rule.matchCase ? c.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&') : forms(c, turkish))).join('');
  try {
    // \b only knows English letters, so the borders of a word are written out.
    return new RegExp(rule.wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])` : source, `gmu${rule.regex && !rule.matchCase ? 'i' : ''}`);
  } catch (e) {
    throw new Problem('badRegex', { number, reason: (e as Error).message.slice(0, 160) });
  }
}

/** Applies the rules one after the other to every line and lists what changed. */
export function replaceAll(cues: Cue[], rules: Rule[], turkish = false): { cues: Cue[]; hits: Hit[]; total: number } {
  const ready = rules.map((r, i) => ({ regex: compile(r, turkish, i + 1), by: r.regex ? r.replace.replaceAll('\\n', '\n') : r.replace, plain: !r.regex }));
  const hits: Hit[] = [];
  const next = cues.map((c, index) => {
    let [text, count] = [c.text, 0];
    for (const { regex, by, plain } of ready) {
      const found = text.match(regex)?.length ?? 0;
      if (!found) continue;
      // As text a dollar sign is only a dollar sign; $1 is for regular expressions.
      text = plain ? text.replace(regex, () => by) : text.replace(regex, by);
      count += found;
      if (text.length > LIMITS.text) throw new Problem('resultTooLong', { number: index + 1 });
    }
    if (text === c.text) return c;
    hits.push({ id: c.id, index, before: c.text, after: text, count });
    return { ...c, text };
  });
  return { cues: next, hits, total: hits.reduce((sum, h) => sum + h.count, 0) };
}

/** Reads a dictionary: a JSON list, or lines like `teh => the` and `/colou?r/ => color`. Lines with # are comments. */
export function parseDictionary(text: string): Rule[] {
  const clean = text.replace(/^\ufeff/, '').trim();
  if (clean.startsWith('[')) {
    try {
      return readRules(JSON.parse(clean));
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem('badDictionary', { line: 1 });
    }
  }
  const rules = clean.split(/\r\n|\n|\r/).flatMap((line, i) => {
    if (!line.trim() || line.trim().startsWith('#')) return [];
    const at = line.indexOf('=>');
    const find = line.slice(0, Math.max(0, at)).trim();
    if (!find) throw new Problem('badDictionary', { line: i + 1 });
    const pattern = /^\/(.+)\/(c?)$/.exec(find);
    return [{ find: pattern?.[1] ?? find, replace: line.slice(at + 2).trim(), regex: !!pattern, matchCase: pattern?.[2] === 'c', wholeWord: !pattern }];
  });
  if (!rules.length) throw new Problem('badDictionary', { line: 1 });
  return readRules(rules);
}
