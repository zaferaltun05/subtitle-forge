import { byStart, drag, History, mergeNext, nearest, plain, readCues, scale, shift, split } from '/core/cues.ts';
import { ENCODINGS } from '/core/encoding.ts';
import { DEFAULT_STYLE, FORMATS, formatTime, parseTime, readStyle } from '/core/formats.ts';
import { FRAME_RATES, gapOf, lint, PROFILES, readProfile, repair } from '/core/qc.ts';
import { parseDictionary, readRules } from '/core/replace.ts';
import { analyzeSamples, analyzeWav, findSpeech } from '/core/wave.ts';
import { exampleLines, exampleSound } from '/example.js';
import { LineList } from '/list.js';
import { Timeline } from '/timeline.js';
import { $, api, attempt, el, explain, fromBase64, language, loadLanguage, number, recall, remember, save, SETTINGS, t, toast, toBase64, WORK } from '/ui.js';

// ---- state ----------------------------------------------------------------------------------------------

const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const turkish = navigator.language.startsWith('tr');
const settings = {
  language: turkish ? 'tr' : 'en', theme: dark ? 'dark' : 'light', profile: turkish ? 'netflix-tr' : 'netflix-en', fps: 25, custom: PROFILES['netflix-en'], snap: true, turkish,
  rules: [], style: DEFAULT_STYLE, vertical: false, format: 'srt', encoding: 'utf-8', ...recall(SETTINGS),
};
const history = new History([]);
let shown = history.now; // differs from history.now while something is dragged
let file = { name: '', info: '' };
let selected;
let issues = [];
let issueLevels = new Map();
let playhead = 0;
let media = { name: '', ms: 0, stop: undefined };
let source; // bytes of the opened file, to read them again with another encoding
let nextId = Date.now();
const video = $('video');

const newId = () => `n${(nextId += 1).toString(36)}`;
const profile = () => (settings.profile === 'custom' ? settings.custom : PROFILES[settings.profile]);
const chosen = () => shown.find((c) => c.id === selected);
const keep = () => remember(SETTINGS, settings);

// Damaged or old settings must not stop the page.
try {
  settings.custom = readProfile(settings.custom);
  settings.style = readStyle(settings.style);
  settings.rules = readRules(settings.rules);
} catch {
  Object.assign(settings, { custom: PROFILES['netflix-en'], style: DEFAULT_STYLE, rules: [] });
}
if (settings.profile !== 'custom' && !Object.hasOwn(PROFILES, settings.profile)) settings.profile = 'netflix-en';
if (!FRAME_RATES.includes(settings.fps)) settings.fps = 25;
if (!FORMATS.includes(settings.format)) settings.format = 'srt';
if (!ENCODINGS.includes(settings.encoding)) settings.encoding = 'utf-8';
if (!['en', 'tr'].includes(settings.language)) settings.language = 'en';

// ---- the parts of the page --------------------------------------------------------------------------------

const list = new LineList($('list'), {
  cues: () => shown, selected: () => selected, issuesOf: (id) => issues.filter((i) => i.id === id),
  select: (id, focus) => select(id, { seek: focus, focus }),
  text: (id, text) => commit(history.now.map((c) => (c.id === id ? { ...c, text } : c)), `text-${id}`),
  time: setTime,
  split: (id) => attempt(() => splitLine(id)),
  merge: (id) => commit(mergeNext(history.now, id)),
  remove: removeLine,
});
const timeline = new Timeline($('canvas'), $('scroller'), $('track'), {
  cues: () => shown, selected: () => selected, issues: () => issueLevels, playhead: () => playhead, mediaMs: () => media.ms,
  gapMs: () => gapOf(profile(), settings.fps), snap: () => settings.snap,
  select: (id) => select(id), seek,
  preview: (cues) => {
    shown = cues ?? history.now;
    list.render();
    overlay();
  },
  commit: (cues) => {
    commit(cues);
    announce();
  },
});

/** The only way to change lines: remembers the step before, checks the rules and shows the result. */
function commit(cues, tag = '') {
  const sorted = cues.every((c, i) => !i || cues[i - 1].startMs <= c.startMs) ? cues : byStart(cues);
  history.push(sorted, tag);
  refresh();
  saveSoon();
}
function refresh() {
  shown = history.now;
  if (!shown.some((c) => c.id === selected)) selected = undefined;
  issues = lint(shown, profile(), settings.fps);
  issueLevels = new Map();
  for (const i of issues) if (i.level === 'error' || (i.level === 'warning' && !issueLevels.has(i.id))) issueLevels.set(i.id, i.level);
  $('guide').hidden = shown.length > 0;
  $('list').hidden = !shown.length;
  $('undo').disabled = !history.past.length;
  $('redo').disabled = !history.future.length;
  for (const id of ['export', 'clear', 'shift', 'rate', 'repair', 'replace-preview', 'replace-all']) $(id).disabled = !shown.length;
  $('file-name').textContent = file.name || t('list.title');
  $('file-info').textContent = [t('list.count', { n: shown.length }), file.info].filter(Boolean).join(' · ');
  list.render();
  timeline.resize();
  showIssues();
  overlay();
  selectionButtons();
}
function selectionButtons() {
  $('snap-line').disabled = !chosen() || !timeline.points.length;
}
function select(id, { seek: jump = false, focus = false } = {}) {
  const changed = id !== selected;
  selected = id;
  if (jump && chosen()) seek(chosen().startMs);
  if (changed || focus) {
    if (chosen()) timeline.show(chosen().startMs);
    list.show(id, focus);
  }
  timeline.draw();
  selectionButtons();
}
/** Tells people who cannot see the canvas what happened to the chosen line. */
function announce() {
  const c = chosen();
  if (c) $('live').textContent = t('timeline.now', { n: String(shown.indexOf(c) + 1), start: formatTime(c.startMs), end: formatTime(c.endMs) });
}

// ---- saved work and other tabs ------------------------------------------------------------------------------

let saving;
let paused = false;
let warned = false;
function saveNow() {
  clearTimeout(saving);
  saving = undefined;
  if (paused) return;
  const ok = remember(WORK, { cues: history.now, file });
  if (!ok && !warned) toast(t('notice.full'), true);
  warned = !ok;
}
function saveSoon() {
  clearTimeout(saving);
  saving = setTimeout(saveNow, 300);
}
addEventListener('pagehide', () => saving && saveNow());
function loadWork() {
  const work = recall(WORK);
  if (!work) return;
  try {
    history.push(byStart(readCues(work.cues)));
    file = { name: String(work.file?.name ?? '').slice(0, 260), info: String(work.file?.info ?? '').slice(0, 100) };
  } catch {
    // Damaged work is ignored; it is only replaced when something new is edited.
  }
}
addEventListener('storage', (e) => {
  if (e.key !== WORK || !e.newValue || paused) return;
  clearTimeout(saving);
  paused = true;
  $('notice').hidden = false;
});
const resume = (load) => {
  paused = false;
  $('notice').hidden = true;
  if (load) loadWork();
  else saveNow();
  refresh();
};
$('notice-load').onclick = () => resume(true);
$('notice-keep').onclick = () => resume(false);

// ---- opening and saving files ---------------------------------------------------------------------------------

async function openSubtitles(blob, name, encoding = 'auto') {
  const r = await api('parse', { data: await toBase64(blob), encoding });
  source = { blob, name };
  file = { name, info: `${r.format.toUpperCase()} · ${r.encoding.toUpperCase()}` };
  selected = undefined;
  commit(r.cues);
  $('list').scrollTop = 0;
  if (media.name === '') timeline.fit();
  $('source-field').hidden = false;
  $('source-encoding').value = r.encoding;
  const warnings = r.warnings.map((w) => t(`warning.${w.k}`, { line: String(w.line ?? ''), count: w.count ?? 0 }));
  if (!r.certain) warnings.unshift(t('warning.guess', { encoding: r.encoding.toUpperCase() }));
  if (r.damaged) warnings.unshift(t('warning.damaged', { count: r.damaged }));
  const more = warnings.length - 6;
  $('warnings').hidden = !warnings.length;
  $('warnings').replaceChildren(...warnings.slice(0, 6).map((w) => el('li', {}, w)), ...(more > 0 ? [el('li', {}, t('warning.more', { count: more }))] : []));
  if (settings.format === 'txt' || encoding === 'auto') settings.format = r.format;
  $('format').value = settings.format;
}
async function exportFile() {
  const { format, encoding } = settings;
  const r = await api('export', { cues: history.now, format, encoding, style: styleForExport() });
  const name = `${(file.name || t('list.title')).replace(/\.[^.]*$/, '')}.${format}`;
  save(name, fromBase64(r.data));
  toast(t('bar.exported', { name }));
}

async function openMedia(blob, name) {
  media.stop?.abort();
  const stop = new AbortController();
  if (video.src) URL.revokeObjectURL(video.src);
  media = { name, ms: 0, stop };
  playhead = 0;
  timeline.setWave(undefined);
  video.src = URL.createObjectURL(blob);
  showStage();
  $('wave-info').textContent = t('timeline.reading', { share: 0 });
  try {
    const wave = await measure(blob, stop.signal);
    if (stop.signal.aborted) return;
    const speech = findSpeech(wave);
    media.ms = wave.durationMs;
    timeline.setWave(wave, speech);
    timeline.fit();
    $('wave-info').textContent = speech.length ? t('timeline.speech', { count: speech.length }) : t('timeline.noSpeech');
  } catch (e) {
    if (stop.signal.aborted) return;
    if (!e.key) console.warn(e);
    $('wave-info').textContent = e.key ? explain(e) : t('error.cannotDecode');
  }
  selectionButtons();
}
async function measure(blob, signal) {
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const mark = (at) => String.fromCharCode(...head.slice(at, at + 4));
  if (/^(RIFF|RF64)$/.test(mark(0)) && mark(8) === 'WAVE') {
    try {
      const progress = (share) => ($('wave-info').textContent = t('timeline.reading', { share: Math.round(share * 100) }));
      return await analyzeWav({ size: blob.size, read: (from, to) => blob.slice(from, to).arrayBuffer() }, progress, signal);
    } catch (e) {
      if (e.key !== 'wavCodec') throw e; // the browser may know this kind of compression
    }
  }
  // The browser decodes other files as a whole, so there is a limit.
  if (blob.size > 500 * 2 ** 20) throw { key: 'mediaTooLarge', params: { most: 500 } };
  const sound = await new OfflineAudioContext(1, 1, 16_000).decodeAudioData(await blob.arrayBuffer());
  return analyzeSamples(Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i)), sound.sampleRate);
}

function openAny(files) {
  const all = [...files];
  const subtitles = all.find((f) => /\.(srt|vtt|ass|ssa|sbv|txt)$/i.test(f.name));
  const sound = all.find((f) => f !== subtitles && (/^(audio|video)\//.test(f.type) || /\.(wav|mkv)$/i.test(f.name)));
  if (!subtitles && !sound) return toast(t('error.unknownFormat'), true);
  if (subtitles) attempt(() => openSubtitles(subtitles, subtitles.name));
  if (sound) attempt(() => openMedia(sound, sound.name));
  return undefined;
}
/** Opens the file window. The same file can be chosen twice. */
const picker = (button, input, open) => {
  button.onclick = () => {
    input.value = '';
    input.click();
  };
  input.onchange = () => input.files[0] && open(input.files[0]);
};
picker($('open-subtitles'), $('pick-subtitles'), (f) => attempt(() => openSubtitles(f, f.name)));
picker($('open-media'), $('pick-media'), (f) => attempt(() => openMedia(f, f.name)));
picker($('rules-import'), $('pick-rules'), (f) => attempt(async () => {
  settings.rules = readRules([...settings.rules, ...parseDictionary(await f.text())]);
  keep();
  showRules();
}));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length && !$('studio').hidden) openAny(e.dataTransfer.files);
});
$('source-encoding').onchange = (e) => source && attempt(() => openSubtitles(source.blob, source.name, e.target.value));
$('export').onclick = () => attempt(exportFile);
$('example').onclick = () => attempt(async () => {
  file = { name: t('guide.exampleName'), info: '' };
  commit(exampleLines(language).map((c) => ({ ...c, id: newId() })));
  await openMedia(exampleSound(), t('guide.exampleName'));
});
$('clear').onclick = () => {
  file = { name: '', info: '' };
  source = undefined;
  $('source-field').hidden = true;
  $('warnings').hidden = true;
  commit([]);
  toast(t('list.cleared'));
};

// ---- editing ----------------------------------------------------------------------------------------------------

function setTime(id, edge, text) {
  const ms = parseTime(text);
  const c = history.now.find((x) => x.id === id);
  if (ms === undefined) toast(t('error.badTime'), true);
  else if (c && (edge === 'startMs' ? ms >= c.endMs : ms <= c.startMs)) toast(t('error.timeOrder'), true);
  else if (c && c[edge] !== ms) {
    commit(history.now.map((x) => (x === c ? { ...c, [edge]: ms } : x)));
    list.show(id);
  }
}
function splitLine(id) {
  const fresh = newId();
  const { gapFrames } = profile();
  commit(split(history.now, id, { at: list.cursor(id), timeMs: list.cursor(id) === undefined ? undefined : playhead, gapMs: gapFrames ? gapOf(profile(), settings.fps) : 0, newId: fresh }));
  select(id);
}
function removeLine(id) {
  const i = history.now.findIndex((c) => c.id === id);
  commit(history.now.filter((c) => c.id !== id));
  const next = history.now[Math.min(i, history.now.length - 1)];
  if (next) select(next.id, { focus: true });
}
/** A new line at the playhead, or behind the last line if there is no room. */
function addLine() {
  const cues = history.now;
  const gap = gapOf(profile(), settings.fps);
  const at = Math.round(playhead);
  const before = cues.findLast((c) => c.startMs <= at);
  const after = cues.find((c) => c.startMs > at);
  const room = (before ? before.endMs + gap <= at : true) && (after ? after.startMs - gap - at >= 500 : true);
  const startMs = room ? at : cues.reduce((m, c) => Math.max(m, c.endMs + gap), 0);
  const endMs = Math.min(startMs + 2000, room && after ? after.startMs - gap : Infinity);
  const id = newId();
  commit([...cues, { id, startMs, endMs, text: '' }]);
  select(id, { focus: true });
}
/** Moves both edges of the chosen line to the nearest border of speech. */
function snapLine() {
  const c = chosen();
  if (!c) return;
  const options = { gapMs: gapOf(profile(), settings.fps) };
  let cues = history.now;
  for (const [grip, ms, wanted] of [['start', c.startMs, (r) => r.startMs], ['end', c.endMs, (r) => r.endMs]]) {
    const to = nearest(timeline.speech.map(wanted), ms, 1000);
    if (to !== undefined) cues = drag(cues, c.id, grip, to - ms, options).cues;
  }
  const now = cues.find((x) => x.id === c.id);
  if (now.startMs === c.startMs && now.endMs === c.endMs) return toast(t('timeline.nothingNear'));
  commit(cues);
  announce();
  return undefined;
}
const step = (forward) => {
  if (!(forward ? history.redo() : history.undo())) return;
  refresh();
  saveSoon();
};
$('undo').onclick = () => step(false);
$('redo').onclick = () => step(true);
$('add').onclick = addLine;
$('snap-line').onclick = snapLine;
$('shift').onclick = () => {
  const ms = $('shift-ms').valueAsNumber;
  if (Number.isFinite(ms)) commit(shift(history.now, ms));
  else toast(t('error.badNumber'), true);
};
$('rate').onchange = (e) => {
  const [from, to] = e.target.value.split('>').map(Number);
  e.target.selectedIndex = 0;
  if (from) commit(scale(history.now, from / to));
};

// ---- checks and repair ----------------------------------------------------------------------------------------------

function showIssues() {
  const count = issues.filter((i) => i.level !== 'hint').length;
  $('issue-count').textContent = !shown.length ? '' : issues.length ? t('quality.count', { count, hints: issues.length - count }) : t('quality.none');
  $('issue-count').className = count ? 'bad' : 'good';
  const rank = { error: 0, warning: 1, hint: 2 };
  const sorted = [...issues].sort((a, b) => rank[a.level] - rank[b.level] || a.index - b.index);
  const sign = { error: '✖', warning: '▲', hint: '•' };
  $('issues').replaceChildren(
    ...sorted.slice(0, 200).map((i) => el('li', {}, el('button', { type: 'button', className: i.level, onclick: () => select(i.id, { seek: true, focus: true }) }, el('span', { className: 'sign' }, sign[i.level]), el('strong', {}, `#${i.index + 1}`), ` ${t(`rule.${i.rule}`, { value: i.value, limit: i.limit })}`))),
    ...(sorted.length > 200 ? [el('li', { className: 'quiet' }, t('quality.more', { count: sorted.length - 200 }))] : []),
  );
}
function showProfile() {
  $('profile').value = settings.profile;
  $('fps').value = settings.fps;
  $('profile-note').textContent = t(`profile.${settings.profile}.note`);
  const p = profile();
  $('limit-fields').replaceChildren(...Object.keys(p).map((k) => el('label', {}, el('span', {}, t(`limit.${k}`)), el('input', { type: 'number', min: 0, step: 'any', value: p[k], onchange: (e) => setLimit(k, e.target) }))));
}
function setLimit(key, input) {
  attempt(() => {
    settings.custom = readProfile({ ...profile(), [key]: input.valueAsNumber });
    settings.profile = 'custom';
    keep();
    $('profile').value = 'custom';
    $('profile-note').textContent = t('profile.custom.note');
    refresh();
  });
}
$('profile').onchange = (e) => {
  // Own limits start with the numbers that were just visible.
  if (e.target.value === 'custom') settings.custom = profile();
  settings.profile = e.target.value;
  keep();
  showProfile();
  refresh();
};
$('fps').onchange = (e) => {
  settings.fps = Number(e.target.value);
  keep();
  refresh();
};
$('repair').onclick = () => {
  const { cues, report } = repair(history.now, profile(), settings.fps);
  if (!Object.values(report).some(Boolean)) return toast(t(issues.length ? 'quality.cannot' : 'quality.none'));
  commit(cues);
  toast(t('quality.done', { ...report, left: issues.filter((i) => i.level !== 'hint').length }));
  return undefined;
};

// ---- search and replace -------------------------------------------------------------------------------------------------

function showRules() {
  const change = (i, more) => {
    settings.rules[i] = { ...settings.rules[i], ...more };
    keep();
  };
  const check = (r, i, key, label) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: r[key], onchange: (e) => change(i, { [key]: e.target.checked }) }), el('span', {}, label));
  const field = (r, i, key, label) => el('input', { value: r[key], maxLength: 500, placeholder: label, ariaLabel: label, spellcheck: false, oninput: (e) => change(i, { [key]: e.target.value }) });
  $('rules').replaceChildren(...settings.rules.map((r, i) => el('fieldset', { className: 'rule' },
    field(r, i, 'find', t('replace.find')), el('span', { ariaHidden: 'true' }, '→'), field(r, i, 'replace', t('replace.with')),
    el('button', { type: 'button', className: 'icon', ariaLabel: t('replace.remove'), title: t('replace.remove'), onclick: () => { settings.rules.splice(i, 1); keep(); showRules(); } }, '✕'),
    el('div', { className: 'row' }, check(r, i, 'wholeWord', t('replace.word')), check(r, i, 'matchCase', t('replace.case')), check(r, i, 'regex', t('replace.regex'))))));
  $('rules-export').disabled = !settings.rules.length;
  $('batch-rules-text').textContent = t('batch.rules', { count: settings.rules.length });
}
const usedRules = () => settings.rules.filter((r) => r.find);
async function searchAll(apply) {
  if (!usedRules().length) throw { key: 'noRules' };
  const before = history.now;
  const r = await api('replace', { cues: before, rules: usedRules(), turkish: settings.turkish });
  // Somebody may have typed while the server was searching. That work must not be lost.
  if (history.now !== before) throw { key: 'changedMeanwhile' };
  $('hit-count').textContent = r.total ? t(apply ? 'replace.done' : 'replace.found', { total: r.total, lines: r.hits.length }) : t('replace.nothing');
  $('hits').replaceChildren(...(apply ? [] : r.hits.slice(0, 100)).map((h) => el('li', {}, el('button', { type: 'button', onclick: () => select(h.id, { seek: true, focus: true }) }, el('strong', {}, `#${h.index + 1}`), el('del', {}, plain(h.before)), el('ins', {}, plain(h.after) || t('replace.empty'))))));
  if (apply && r.total) commit(r.cues);
}
$('rule-add').onclick = () => {
  settings.rules.push({ find: '', replace: '', regex: false, matchCase: false, wholeWord: false });
  showRules();
  $('rules').lastElementChild.querySelector('input').focus();
};
$('rules-export').onclick = () => save('subtitleforge-dictionary.json', JSON.stringify(settings.rules, null, 2));
$('turkish').onchange = (e) => {
  settings.turkish = e.target.checked;
  keep();
};
$('replace-preview').onclick = () => attempt(() => searchAll(false));
$('replace-all').onclick = () => attempt(() => searchAll(true));

// ---- style and preview ------------------------------------------------------------------------------------------------------

/** Own starting points for the two shapes of a video. */
const TEMPLATES = {
  clear: { font: 'Segoe UI', size: 54, color: '#FFFFFF', outlineColor: '#0B0D12', outline: 3, marginV: 60 },
  yellow: { font: 'Arial', size: 60, color: '#FFE14D', outlineColor: '#000000', outline: 4, marginV: 60 },
  short: { font: 'Arial', size: 84, color: '#FFFFFF', outlineColor: '#000000', outline: 7, marginV: 420 },
};
const styleForExport = () => ({ ...settings.style, ...(settings.vertical ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }) });
function showStyle() {
  const form = $('style-form');
  for (const k of Object.keys(TEMPLATES.clear)) form.elements[k].value = k.endsWith('olor') ? settings.style[k].toLowerCase() : settings.style[k];
  form.elements.template.value = Object.keys(TEMPLATES).find((k) => Object.entries(TEMPLATES[k]).every(([f, v]) => String(settings.style[f]).toLowerCase() === String(v).toLowerCase())) ?? '';
}
$('style-form').onsubmit = (e) => e.preventDefault();
$('style-form').onchange = (e) => attempt(() => {
  const { name, value, type } = e.target;
  try {
    if (name === 'template') {
      if (value) settings.style = { ...settings.style, ...TEMPLATES[value] };
      if (value === 'short') settings.vertical = true;
    } else settings.style = readStyle({ ...settings.style, [name]: type === 'number' ? e.target.valueAsNumber : value });
    keep();
  } finally {
    showStyle();
    showStage();
  }
});
$('aspect').onclick = () => {
  settings.vertical = !settings.vertical;
  keep();
  showStage();
};
function showStage() {
  $('stage').classList.toggle('vertical', settings.vertical);
  $('aspect').textContent = t(settings.vertical ? 'preview.vertical' : 'preview.wide');
  $('stage-text').textContent = video.src ? (video.videoWidth ? '' : t('preview.sound', { name: media.name })) : t('preview.empty');
  overlay();
}
/** The text of a line as elements; only <i>, <b> and <u> are understood. */
function formatted(text) {
  const root = el('span');
  let at = root;
  for (const part of text.replace(/\{\\[^}]*\}/g, '').split(/(<\/?[ibu]>)/i)) {
    const tag = /^<(\/?)([ibu])>$/i.exec(part);
    if (!tag) at.append(plain(part));
    else if (!tag[1]) at = at.appendChild(el(tag[2].toLowerCase()));
    else if (at !== root) at = at.parentNode;
  }
  return root;
}
function overlay() {
  const box = $('overlay');
  const visible = shown.filter((c) => c.startMs <= playhead && c.endMs > playhead);
  const { style } = settings;
  const share = $('stage').clientHeight / (settings.vertical ? 1920 : 1080);
  const top = (c) => /^\s*\{\\an[789]\}/.test(c.text);
  Object.assign(box.style, { fontFamily: `"${style.font}", sans-serif`, fontSize: `${style.size * share}px`, color: style.color, webkitTextStroke: `${style.outline * 2 * share}px ${style.outlineColor}`, padding: `${style.marginV * share}px 2%` });
  box.replaceChildren(el('div', {}, ...visible.filter(top).map((c) => formatted(c.text))), el('div', {}, ...visible.filter((c) => !top(c)).map((c) => formatted(c.text))));
}

// ---- playing ---------------------------------------------------------------------------------------------------------------------

function seek(ms) {
  playhead = ms;
  if (video.src) video.currentTime = ms / 1000;
  tick();
}
function tick() {
  $('clock').textContent = formatTime(playhead, '.');
  timeline.draw();
  overlay();
}
function follow() {
  if (video.paused) return;
  playhead = video.currentTime * 1000;
  timeline.show(playhead, 30);
  tick();
  requestAnimationFrame(follow);
}
const playing = () => {
  $('play').textContent = t(video.paused ? 'timeline.play' : 'timeline.pause');
  $('play').disabled = !video.src;
};
const toggle = () => {
  if (!video.src) return toast(t('timeline.noMedia'));
  if (video.paused) attempt(() => video.play().catch(() => { throw { key: 'cannotPlay' }; }));
  else video.pause();
  return undefined;
};
video.onplay = () => {
  playing();
  follow();
};
video.onpause = playing;
video.onloadedmetadata = () => {
  if (Number.isFinite(video.duration)) media.ms = Math.max(media.ms, video.duration * 1000);
  playing();
  showStage();
  timeline.resize();
};
video.onerror = () => video.getAttribute('src') && ($('stage-text').textContent = t('error.cannotPlay'));
$('play').onclick = toggle;
$('zoom-in').onclick = () => timeline.zoom(1.5);
$('zoom-out').onclick = () => timeline.zoom(1 / 1.5);
$('zoom-fit').onclick = () => timeline.fit();
$('snap').onchange = (e) => {
  settings.snap = e.target.checked;
  keep();
};

// ---- keyboard ----------------------------------------------------------------------------------------------------------------------

const KEYS = [['Space', 'play'], ['Ctrl+Space', 'playText'], ['Ctrl+Z / Ctrl+Y', 'undo'], ['Alt+↑ / Alt+↓', 'next'], ['Ctrl+M', 'merge'], ['Ctrl+Shift+S', 'split'], ['Ctrl+Enter', 'add'], ['← / →', 'move'], ['Shift+← / →', 'end'], ['Ctrl+← / →', 'start'], ['S', 'snap'], ['+ / −', 'zoom'], ['Alt', 'free'], ['Esc', 'cancel']];
function neighbour(by) {
  const i = shown.findIndex((c) => c.id === selected);
  const next = shown[i < 0 ? 0 : Math.min(shown.length - 1, Math.max(0, i + by))];
  if (next) select(next.id, { seek: true, focus: $('list').contains(document.activeElement) });
}
$('canvas').onkeydown = (e) => {
  const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (side && chosen()) {
    const grip = e.shiftKey ? 'end' : e.ctrlKey ? 'start' : 'move';
    commit(drag(history.now, selected, grip, side * Math.round(1000 / settings.fps), { gapMs: gapOf(profile(), settings.fps) }).cues, `keys-${grip}-${selected}`);
    announce();
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    neighbour(e.key === 'ArrowUp' ? -1 : 1);
    announce();
  } else if (e.key === '+' || e.key === '-') timeline.zoom(e.key === '+' ? 1.5 : 1 / 1.5);
  else if (e.key.toLowerCase() === 's' && !e.ctrlKey) snapLine();
  else if (e.key !== 'Escape' || !timeline.cancel()) return;
  e.preventDefault();
  e.stopPropagation();
};
addEventListener('keydown', (e) => {
  if ($('studio').hidden) return;
  const typing = e.target.matches('input:not([type=checkbox]), textarea, select');
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (e.key === ' ' && (ctrl || (!typing && !e.target.matches('button, summary, input')))) toggle();
  else if (ctrl && key === 'z') step(e.shiftKey);
  else if (ctrl && key === 'y') step(true);
  else if (ctrl && key === 'm' && selected) commit(mergeNext(history.now, selected));
  else if (ctrl && e.shiftKey && key === 's' && selected) attempt(() => splitLine(selected));
  else if (ctrl && e.key === 'Enter') addLine();
  else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) neighbour(e.key === 'ArrowUp' ? -1 : 1);
  else return;
  e.preventDefault();
});

// ---- many files -------------------------------------------------------------------------------------------------------------------

let packed = '';
$('batch-run').onclick = () => attempt(async () => {
  const chosenFiles = [...$('batch-files').files];
  if (!chosenFiles.length) throw { key: 'noFiles' };
  const button = $('batch-run');
  button.disabled = true;
  $('batch-zip').hidden = true;
  $('batch-results').replaceChildren(el('p', {}, t('batch.working')));
  try {
    const files = await Promise.all(chosenFiles.map(async (f) => ({ name: f.name, data: await toBase64(f) })));
    const r = await api('batch', {
      files, format: $('batch-format').value, target: $('batch-encoding').value, deltaMs: $('batch-shift').valueAsNumber || 0, fps: settings.fps, style: styleForExport(), turkish: settings.turkish,
      ...($('batch-repair').checked ? { profile: profile() } : {}), rules: $('batch-rules').checked ? usedRules() : [],
    });
    packed = r.zip;
    $('batch-zip').hidden = !packed;
    const cell = (...c) => el('td', {}, ...c);
    const rows = r.results.map((x) => (x.error
      ? el('tr', {}, cell(x.name), el('td', { colSpan: 4, className: 'bad' }, `✖ ${explain({ key: x.error, params: x.params })}`))
      : el('tr', {}, cell(x.name), cell(x.encoding.toUpperCase(), x.certain ? '' : ` ${t('batch.guess')}`), cell(number(x.cues)), cell($('batch-repair').checked ? `${number(x.before)} → ${number(x.after)}` : '–'),
        cell(el('button', { type: 'button', title: x.filename, onclick: () => save(x.filename, fromBase64(x.data)) }, t('batch.download'))))));
    $('batch-results').replaceChildren(el('div', { className: 'table' }, el('table', {}, el('thead', {}, el('tr', {}, ...['file', 'encoding', 'lines', 'problems', 'result'].map((k) => el('th', { scope: 'col' }, t(`batch.col.${k}`))))), el('tbody', {}, ...rows))));
  } catch (e) {
    $('batch-results').replaceChildren();
    throw e;
  } finally {
    button.disabled = false;
  }
});
$('batch-zip').onclick = () => save('subtitleforge.zip', fromBase64(packed));

// ---- frame of the page ---------------------------------------------------------------------------------------------------------------

function show(view) {
  for (const main of document.querySelectorAll('main')) main.hidden = main.id !== view;
  for (const b of document.querySelectorAll('nav button')) b.toggleAttribute('aria-current', b.dataset.view === view);
  document.querySelector(`nav [data-view=${view}]`).setAttribute('aria-current', 'page');
  if (view !== 'studio') video.pause();
  else refresh();
  $('batch-repair-text').textContent = t('batch.repair', { profile: t(`profile.${settings.profile}`) });
}
for (const b of document.querySelectorAll('nav button')) b.onclick = () => show(b.dataset.view);
const tabs = [...document.querySelectorAll('[role=tab]')];
function openTab(tab, focus = false) {
  for (const x of tabs) {
    x.setAttribute('aria-selected', x === tab);
    x.tabIndex = x === tab ? 0 : -1;
    $(x.getAttribute('aria-controls')).hidden = x !== tab;
  }
  if (focus) tab.focus();
}
tabs.forEach((tab, i) => {
  tab.onclick = () => openTab(tab);
  tab.onkeydown = (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by) openTab(tabs[(i + by + tabs.length) % tabs.length], true);
  };
});

const options = (select, entries) => {
  const { value } = select;
  select.replaceChildren(...entries.map(([v, text]) => el('option', { value: v }, text)));
  if (entries.some(([v]) => String(v) === value)) select.value = value;
};
let meta;
async function translate() {
  await loadLanguage(settings.language);
  $('language').textContent = language === 'en' ? 'Türkçe' : 'English';
  $('theme').textContent = t(settings.theme === 'dark' ? 'top.light' : 'top.dark');
  const formats = FORMATS.map((f) => [f, t(`format.${f}`)]);
  const encodings = ENCODINGS.map((e) => [e, e === 'windows-1254' ? `Windows-1254 (${t('encoding.turkish')})` : e.replace('windows', 'Windows').replace('utf', 'UTF').replace(/le$/, ' LE').replace(/be$/, ' BE')]);
  for (const id of ['format', 'batch-format']) options($(id), formats);
  for (const id of ['encoding', 'batch-encoding', 'source-encoding']) options($(id), encodings);
  options($('profile'), [...Object.keys(PROFILES), 'custom'].map((p) => [p, t(`profile.${p}`)]));
  options($('fps'), FRAME_RATES.map((f) => [f, number(f, 3)]));
  options($('rate'), [['', t('bar.rateChoose')], ...[[23.976, 25], [25, 23.976], [24, 25], [25, 24], [23.976, 24], [29.97, 30]].map(([a, b]) => [`${a}>${b}`, `${number(a, 3)} → ${number(b, 3)}`])]);
  options($('style-form').elements.template, [['', t('style.own')], ...Object.keys(TEMPLATES).map((k) => [k, t(`style.${k}`)])]);
  $('keys').tBodies[0].replaceChildren(...KEYS.map(([keys, k]) => el('tr', {}, el('td', {}, el('kbd', {}, keys)), el('td', {}, t(`key.${k}`)))));
  $('tools').replaceChildren(...(meta?.tools ?? []).map((x) => el('div', { className: 'tool' }, el('p', {}, el('strong', {}, x.id === 'ffmpeg' ? 'FFmpeg' : 'whisper.cpp'), ` – ${x.found ? `✔ ${t('help.found')}` : `✖ ${t('help.notFound')}`}`), el('p', { className: 'quiet' }, t(`tool.${x.id}`)), ...(x.id === 'ffmpeg' ? ['ffmpeg -i film.mkv -vn -ac 1 film.wav', 'ffmpeg -i film.mp4 -vf ass=film.ass film-subtitled.mp4'] : ['whisper-cli -m model.bin -l tr -osrt film.wav']).map((c) => el('code', {}, c)))));
  $('version').textContent = t('help.version', { version: meta?.version ?? '?' });
  showProfile();
  showRules();
  showStyle();
  showStage();
  playing();
  list.rebuild();
  refresh();
  tick();
}
$('language').onclick = () => attempt(async () => {
  settings.language = language === 'en' ? 'tr' : 'en';
  keep();
  await translate();
  show(document.querySelector('main:not([hidden])').id);
});
$('theme').onclick = () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  keep();
  document.documentElement.dataset.theme = settings.theme;
  $('theme').textContent = t(settings.theme === 'dark' ? 'top.light' : 'top.dark');
  timeline.draw();
};
for (const key of ['format', 'encoding']) $(key).onchange = (e) => {
  settings[key] = e.target.value;
  keep();
};
new ResizeObserver(overlay).observe($('stage'));

document.documentElement.dataset.theme = settings.theme;
$('snap').checked = settings.snap;
$('turkish').checked = settings.turkish;
loadWork();
history.past = [];
await attempt(async () => {
  meta = await api('meta');
});
await translate();
$('format').value = settings.format;
$('encoding').value = settings.encoding;
openTab(tabs[0]);
show('studio');
timeline.fit();
document.body.dataset.ready = 'yes';
