// Uses SubtitleForge like a person in a real browser, then checks layout, contrast and language of every page.
// Usage: npm install, then node scripts/ui-check.mjs [--screenshots]
// BROWSER_CHANNEL chooses the installed browser: chrome (default) or msedge. PLAYWRIGHT_CORE may point to another copy of playwright-core.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { encode } from '../src/core/encoding.ts';
import { parse } from '../src/core/formats.ts';

const root = path.join(import.meta.dirname, '..');
const custom = process.env.PLAYWRIGHT_CORE;
const { chromium } = await import(custom ? pathToFileURL(path.join(custom, 'index.mjs')).href : 'playwright-core');
const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
const shots = process.argv.includes('--screenshots') ? path.join(root, 'docs/screenshots') : null;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'subtitleforge-ui-'));
const file = (name, content) => {
  fs.writeFileSync(path.join(work, name), content);
  return path.join(work, name);
};

const start = (port = 0) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server/index.ts'], { cwd: root, env: { ...process.env, SUBTITLEFORGE_PORT: String(port) } });
  child.stderr.pipe(process.stderr);
  child.stdout.on('data', (chunk) => {
    const match = /(http:\S+)/.exec(String(chunk));
    if (match) resolve({ child, url: match[1] });
  });
  child.once('exit', () => reject(new Error('The server stopped.')));
});
const stop = ({ child }) => new Promise((resolve) => {
  child.once('exit', resolve);
  child.kill();
});

const server = await start();
const browser = await chromium.launch({ channel });
const problems = [];
let steps = 0;
const step = async (name, action) => {
  await action();
  steps += 1;
  console.log(`ok   ${name}`);
};

/** Finds text that is hard to read, cut off, outside the window or not translated, and controls without a name. */
const inspect = (page) => page.evaluate(() => {
  const found = [];
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (color) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, below) => [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3]));
  const background = (element) => {
    const layers = [];
    for (let e = element; e; e = e.parentElement) {
      layers.push(rgba(getComputedStyle(e).backgroundColor));
      if (layers.at(-1)[3] === 1) break;
    }
    return layers.reverse().reduce((below, top) => over(top, below), [255, 255, 255]);
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const element of document.body.querySelectorAll('*')) {
    const box = element.getBoundingClientRect();
    if (!box.width || element.tagName === 'OPTION' || element.closest('#overlay, .hidden')) continue;
    if (/^(BUTTON|INPUT|SELECT|TEXTAREA|CANVAS)$/.test(element.tagName) && !(element.getAttribute('aria-label') || element.labels?.[0]?.textContent || element.textContent).trim()) found.push(`no name: ${element.outerHTML.slice(0, 80)}`);
    if (box.right > innerWidth + 1 && !element.closest('.table, .scroller')) found.push(`outside: ${element.id || element.className || element.tagName}`);
    const text = [...element.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    if (/^(INPUT|SELECT)$/.test(element.tagName) && element.type !== 'checkbox' && element.type !== 'color' && element.type !== 'file' && element.tagName === 'INPUT' && element.scrollWidth > element.clientWidth + 1) found.push(`cut off value: ${element.getAttribute('aria-label') ?? element.name}`);
    if (!text || element.matches(':disabled')) continue;
    if ((/^[a-z]+(\.[\w-]+)+$/i.test(text) && !/\.(srt|vtt|ass|wav|mp4|cpp)$/.test(text)) || /undefined|NaN|\[object|\{\w+\}/.test(text)) found.push(`not translated: ${text}`);
    const below = background(element);
    const style = getComputedStyle(element);
    const [a, b] = [luminance(over(rgba(style.color), below)), luminance(below)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) found.push(`contrast ${ratio.toFixed(2)}: ${text.slice(0, 40)}`);
    const hides = element.tagName === 'BUTTON' || style.overflowX !== 'visible';
    if (hides && element.clientWidth && element.scrollWidth > element.clientWidth + 1) found.push(`cut off: ${text.slice(0, 40)}`);
    if (hides && element.tagName !== 'TEXTAREA' && element.clientHeight && !element.closest('.scroll, .guide') && element.scrollHeight > element.clientHeight + 2) found.push(`cut off below: ${text.slice(0, 40)}`);
  }
  if (document.documentElement.scrollWidth > innerWidth) found.push('page scrolls sideways');
  return found;
});

try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true, locale: 'en-US', colorScheme: 'light' });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const watch = (p) => {
    p.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    p.on('console', (message) => message.type() === 'error' && !/status of 400/.test(message.text()) && problems.push(message.text()));
    p.on('request', (request) => !request.url().startsWith(server.url) && !/^(blob|data):/.test(request.url()) && problems.push(`foreign address: ${request.url()}`));
  };
  watch(page);

  const ready = () => page.locator('body[data-ready=yes]').waitFor();
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
  const toast = async (text) => {
    await page.locator('#toast:popover-open', { hasText: text }).waitFor();
    await page.evaluate(() => document.getElementById('toast').hidePopover());
  };
  /** Times of line n as the list shows them. */
  const times = async (n) => [await page.getByLabel(`Start of line ${n}`, { exact: true }).inputValue(), await page.getByLabel(`End of line ${n}`, { exact: true }).inputValue()];
  const text = (n) => page.getByLabel(`Text of line ${n}`, { exact: true });
  const near = (time, ms, by = 25) => assert.ok(Math.abs(Date.parse(`1970-01-01T${time.replace(',', '.')}Z`) - ms) <= by, `${time} is not near ${ms}`);
  const download = async (action) => {
    const [found] = await Promise.all([page.waitForEvent('download'), action()]);
    return { name: found.suggestedFilename(), data: fs.readFileSync(await found.path()) };
  };
  const open = async (name, content) => {
    await page.locator('#pick-subtitles').setInputFiles(file(name, content));
    await page.locator('#file-name', { hasText: name }).waitFor();
  };
  const undoAll = async () => {
    while (await page.locator('#undo').isEnabled()) await page.locator('#undo').click();
  };

  // The example is 26.5 s long and "Show all" fits it into the canvas, so times can be turned into places.
  const DURATION = 26_500;
  const place = async (ms, lane = true) => {
    const box = await page.locator('#canvas').boundingBox();
    return [box.x + (ms / DURATION) * box.width, box.y + (lane ? box.height - 20 : 60)];
  };
  const dragLine = async (from, to, { hold, drop = true } = {}) => {
    await page.mouse.move(...(await place(from)));
    await page.mouse.down();
    if (hold) await page.keyboard.down(hold);
    await page.mouse.move(...(await place((from + to) / 2)), { steps: 4 });
    await page.mouse.move(...(await place(to)), { steps: 4 });
    if (!drop) return;
    await page.mouse.up();
    if (hold) await page.keyboard.up(hold);
  };

  await page.goto(server.url);
  await ready();
  await step('the guide explains the start; the example brings lines, a waveform and speech', async () => {
    await page.getByText('Start in three steps').waitFor();
    problems.push(...(await inspect(page)).map((p) => `guide: ${p}`));
    await click('Try an example');
    await page.getByText('8 passages of speech found').waitFor();
    assert.equal(await page.locator('.line').count() >= 3, true);
    // Background, speech, peaks and body of the wave are four colours in one row of the canvas; it is drawn with the next frame.
    await page.waitForFunction(() => {
      const c = document.getElementById('canvas');
      const { data } = c.getContext('2d').getImageData(0, Math.round(c.height * 0.4), c.width, 1);
      return new Set(Array.from({ length: data.length / 4 }, (_, i) => data.slice(i * 4, i * 4 + 3).join())).size >= 4;
    });
  });

  await step('dragging an edge snaps to the speech, Alt switches that off, Escape cancels', async () => {
    const before = await times(2);
    assert.deepEqual(before, ['00:00:03,300', '00:00:05,000']);
    await dragLine(3300, 3180);
    near((await times(2))[0], 3100);
    assert.equal((await times(2))[1], before[1]);
    await click('Undo');
    assert.deepEqual(await times(2), before);
    await dragLine(3300, 3180, { hold: 'Alt' });
    near((await times(2))[0], 3180, 30);
    await click('Undo');
    await dragLine(3300, 2800, { drop: false });
    assert.notDeepEqual(await times(2), before);
    await page.locator('#canvas').focus();
    await page.keyboard.press('Escape');
    assert.deepEqual(await times(2), before);
    await page.mouse.up();
    assert.deepEqual(await times(2), before);
    assert.ok(await page.locator('#undo').isEnabled());
  });

  await step('a line is moved with its length and stops at its neighbour', async () => {
    await dragLine(4200, 5100, { hold: 'Alt' });
    const [from, to] = await times(2);
    assert.equal(to, '00:00:05,820'); // 5.9 s minus two frames at 25 per second
    assert.equal(from, '00:00:04,120');
    await click('Undo');
  });

  await step('the timeline works with the keyboard and says what happened', async () => {
    await page.locator('#canvas').focus();
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await times(2), ['00:00:03,340', '00:00:05,040']);
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Control+ArrowLeft');
    assert.deepEqual(await times(2), ['00:00:03,300', '00:00:05,080']);
    assert.match(await page.locator('#live').textContent(), /Line 2: 00:00:03,300 to 00:00:05,080/);
    await page.keyboard.press('s');
    near((await times(2))[0], 3100);
    near((await times(2))[1], 5200);
    await page.keyboard.press('ArrowDown');
    assert.match(await page.locator('#live').textContent(), /Line 3/);
  });

  await step('checks lead to the line, repair leaves no problem and undo brings everything back', async () => {
    const issues = page.locator('#issues button');
    const count = await issues.count();
    assert.ok(count >= 4);
    await issues.filter({ hasText: 'Overlaps the line before by 600 ms' }).click();
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Text of line 5');
    const old = await text(3).inputValue();
    await click('Repair');
    await toast('Repaired');
    await page.getByText('No problems found').waitFor();
    assert.equal((await text(3).inputValue()).replace(/\s+/g, ' '), old);
    assert.match(await text(3).inputValue(), /\n/);
    await click('Repair');
    await toast('No problems found');
    await click('Undo');
    assert.equal(await issues.count(), count);
    await page.locator('#profile').selectOption('netflix-tr');
    await page.getByText(/at most 17/).first().waitFor();
    await page.locator('#limits summary').click();
    await page.getByLabel('Characters per line').fill('0');
    await page.getByLabel('Characters per line').press('Tab');
    assert.equal(await page.locator('#profile').inputValue(), 'custom');
    assert.equal(await issues.filter({ hasText: 'in one line' }).count(), 0);
    await page.locator('#profile').selectOption('netflix-en');
    await page.locator('#limits summary').click();
  });

  await step('lines are typed, split, merged, added and deleted; wrong times are refused', async () => {
    await undoAll();
    await click('Try an example').catch(() => {});
    await page.getByText('8 passages of speech found').waitFor();
    await text(1).fill('Hello world <b>and</b> <img src=x onerror=alert(1)>');
    await page.locator('#stage').scrollIntoViewIfNeeded();
    await click('Go to line 1');
    assert.equal(await page.locator('#overlay b').innerText(), 'and');
    assert.ok((await page.locator('#overlay').innerText()).includes('<img src=x onerror=alert(1)>'));
    assert.equal(await page.locator('#overlay img, .line img').count(), 0);
    await text(1).fill('One two');
    await text(1).press('Home');
    for (let i = 0; i < 3; i += 1) await text(1).press('ArrowRight');
    await page.keyboard.press('Control+Shift+S');
    assert.deepEqual([await text(1).inputValue(), await text(2).inputValue()], ['One', 'two']);
    await click('Merge line 1 with the next one');
    assert.equal(await text(1).inputValue(), 'One\ntwo');
    await page.getByLabel('End of line 1', { exact: true }).fill('0:0');
    await page.keyboard.press('Tab');
    await toast('must end after');
    await page.getByLabel('End of line 1', { exact: true }).fill('abc');
    await page.keyboard.press('Tab');
    await toast('00:01:02,500');
    assert.equal((await times(1))[1], '00:00:02,500');
    await page.getByLabel('End of line 1', { exact: true }).fill('0:02.4');
    await page.keyboard.press('Tab');
    assert.equal((await times(1))[1], '00:00:02,400');
    await click('Delete line 1');
    await page.locator('#file-info', { hasText: '7 lines' }).waitFor();
    await click('+ Line');
    await page.keyboard.type('new');
    await page.locator('#file-info', { hasText: '8 lines' }).waitFor();
    assert.equal(await text(1).inputValue(), 'new');
  });

  await step('the dictionary shows a preview first, knows Turkish letters and stops endless expressions', async () => {
    await open('söz.srt', '1\n00:00:01,000 --> 00:00:03,000\nIŞIK ışık ışıklar\n\n2\n00:00:04,000 --> 00:00:06,000\naaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!\n');
    await page.getByRole('tab', { name: 'Replace' }).click();
    await click('Preview');
    await toast('Add a rule');
    await page.getByLabel('Turkish letters (i–İ, ı–I)').check();
    await click('+ Rule');
    await page.getByLabel('Find').fill('ışık');
    await page.getByLabel('Replace with').fill('<i>lamba</i>');
    await page.getByLabel('Whole word').check();
    await click('Preview');
    await page.getByText('2 places in 1 lines would change.').waitFor();
    assert.equal(await page.locator('#hits ins').innerText(), 'lamba lamba ışıklar');
    assert.equal(await text(1).inputValue(), 'IŞIK ışık ışıklar');
    problems.push(...(await inspect(page)).map((p) => `replace: ${p}`));
    await click('Replace all');
    await page.getByText('lines were changed.').waitFor();
    assert.equal(await text(1).inputValue(), '<i>lamba</i> <i>lamba</i> ışıklar');
    await click('Remove rule');
    await page.locator('#pick-rules').setInputFiles(file('rules.txt', '# test\nlamba => ışık\n/(a+)+$/ => x\n'));
    await page.locator('.rule').nth(1).waitFor();
    assert.equal(await page.locator('.rule').count(), 2);
    await click('Replace all');
    await toast('stopped after 3 seconds');
    assert.equal(await text(1).inputValue(), '<i>lamba</i> <i>lamba</i> ışıklar');
    const saved = await download(() => click('Export dictionary'));
    assert.equal(JSON.parse(saved.data).length, 2);
    await page.getByLabel('Find').nth(1).fill('(');
    await click('Preview');
    await toast('Rule 2 is not a valid regular expression');
    await click('Remove rule');
    await click('Remove rule');
    await page.getByRole('tab', { name: 'Check' }).click();
  });

  const SRT = '1\r\n00:00:01,000 --> 00:00:02,500\r\nŞu ışık söndü, İğne ağacı\r\n\r\n2\r\n00:00:03,000 --> 00:00:05,000\r\n{\\an8}<i>Çığ & düşüş</i>\r\n';
  await step('Windows-1254 is recognised, can be read differently and is exported in every format', async () => {
    await open('eski.srt', encode(SRT, 'windows-1254'));
    await page.getByText('The encoding was guessed: WINDOWS-1254').waitFor();
    assert.equal(await text(1).inputValue(), 'Şu ışık söndü, İğne ağacı');
    await page.getByLabel('Read as').selectOption('windows-1252');
    await page.waitForFunction(() => document.querySelector('.line textarea').value.startsWith('Þu ýþýk'));
    await page.getByLabel('Read as').selectOption('windows-1254');
    await page.waitForFunction(() => document.querySelector('.line textarea').value.startsWith('Şu ışık'));
    const expected = parse(SRT).cues.map((c) => c.text);
    for (const format of ['srt', 'vtt', 'ass', 'sbv', 'txt']) {
      await page.locator('#format').selectOption(format);
      const found = await download(() => click('Export'));
      assert.equal(found.name, `eski.${format}`);
      const content = found.data.toString('utf8');
      if (format === 'txt') assert.equal(content, 'Şu ışık söndü, İğne ağacı\nÇığ & düşüş\n');
      else assert.deepEqual(parse(content).cues.map((c) => c.text), format === 'sbv' ? [expected[0], 'Çığ & düşüş'] : expected);
    }
    await page.locator('#format').selectOption('srt');
    for (const [encoding, first] of [['utf-16le', [0xff, 0xfe]], ['windows-1254', [0x31, 0x0a]]]) {
      await page.locator('#encoding').selectOption(encoding);
      assert.deepEqual([...(await download(() => click('Export'))).data.subarray(0, 2)], first);
    }
    await text(1).fill('日本');
    await click('Export');
    await toast('does not have these letters: 日 本');
    await page.locator('#encoding').selectOption('utf-8');
  });

  await step('broken files are explained and do not touch the open work', async () => {
    const before = await text(1).inputValue();
    for (const [name, content, message] of [['empty.srt', '', 'The file is empty'], ['photo.srt', Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10]), 'not a subtitle file'], ['none.vtt', 'WEBVTT\n', 'No line with a valid time']]) {
      await page.locator('#pick-subtitles').setInputFiles(file(name, content));
      await toast(message);
    }
    assert.equal(await text(1).inputValue(), before);
    await open('half.srt', '1\n00:00:01,000 --> 00:00:02,000\nA\n\n2\n00:00:0x,000 --> 00:00:04,000\nB\n');
    await page.getByText('Line 6 of the file has no valid time').waitFor();
    await page.locator('#pick-media').setInputFiles(file('broken.wav', 'RIFF1234WAVEfmt '));
    await page.getByText('The WAV file is damaged').waitFor();
  });

  await step('video: the picture plays, the waveform comes from its sound', async () => {
    let made = '';
    try {
      made = path.join(work, 'film.mp4');
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=6', '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(880*PI*t)*between(t,1,2.5)+0.4*sin(660*PI*t)*between(t,4,5)':d=6", '-pix_fmt', 'yuv420p', '-c:a', 'aac', made]);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      console.log('     not tested: there is no FFmpeg on this computer to make a video');
      return;
    }
    await page.locator('#pick-media').setInputFiles(made);
    await page.getByText('2 passages of speech found').waitFor();
    await click('▶ Play');
    await page.waitForFunction(() => document.getElementById('clock').textContent > '00:00:00.400');
    await click('❚❚ Pause');
    assert.ok(await page.evaluate(() => document.getElementById('video').videoWidth === 320));
    await page.locator('body').press('Space');
    await page.getByRole('button', { name: '❚❚ Pause' }).waitFor();
    await page.locator('body').press('Escape');
    await click('❚❚ Pause');
  });

  await step('many files: one broken file does not stop the others, equal names stay apart', async () => {
    await page.getByRole('button', { name: 'Many files' }).click();
    await click('Convert');
    await toast('Choose at least one file');
    fs.mkdirSync(path.join(work, 'b'), { recursive: true });
    await page.locator('#batch-files').setInputFiles([file('a.srt', encode(SRT, 'windows-1254')), file('a.vtt', 'WEBVTT\n\n00:01.000 --> 00:01.100\n<b>x</b>\n'), file('bad.srt', '?')]);
    await page.locator('#batch-format').selectOption('ass');
    await page.locator('#batch-shift').fill('1000');
    await click('Convert');
    await page.getByText('not a subtitle file').waitFor();
    problems.push(...(await inspect(page)).map((p) => `batch: ${p}`));
    const one = await download(() => page.getByRole('button', { name: 'Download', exact: true }).nth(1).click());
    assert.equal(one.name, 'a (2).ass');
    assert.match(one.data.toString(), /Dialogue: 0,0:00:02\.00,0:00:02\.83,Default,,0,0,0,,\{\\b1\}x\{\\b0\}/);
    const zip = await download(() => click('Download all as ZIP'));
    assert.equal(zip.data.subarray(0, 2).toString(), 'PK');
    assert.ok(zip.data.includes('a (2).ass'));
    await page.getByRole('button', { name: 'Studio' }).click();
  });

  await step('work, language and theme are there after a reload; a second tab does not overwrite silently', async () => {
    await open('film.srt', SRT);
    await text(1).fill('saved');
    await click('Dark');
    await page.reload();
    await ready();
    assert.equal(await text(1).inputValue(), 'saved');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    const other = await context.newPage();
    watch(other);
    await other.goto(server.url);
    await other.locator('body[data-ready=yes]').waitFor();
    await other.getByLabel('Text of line 1', { exact: true }).fill('from the other tab');
    await page.getByText('changed in another tab').waitFor();
    await text(2).fill('mine');
    await page.waitForTimeout(500);
    assert.match(await other.evaluate(() => localStorage.getItem('subtitleforge.work')), /from the other tab/);
    await click('Load the other version');
    assert.equal(await text(1).inputValue(), 'from the other tab');
    await other.close();
    await page.evaluate(() => localStorage.setItem('subtitleforge.settings', '{"theme":5,"rules":"x","style":{"font":1},"profile":"constructor","language":"xx"}'));
    await page.reload();
    await ready();
    await text(1).waitFor();
  });

  await step('20,000 lines open and scroll with only a few rows in the page', async () => {
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    const time = (ms) => `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
    const begin = Date.now();
    await open('big.srt', Array.from({ length: 20_000 }, (_, i) => `${i + 1}\n${time(i * 3000)} --> ${time(i * 3000 + 2500)}\nSatır ${i + 1}\n`).join('\n'));
    await page.locator('#file-info', { hasText: '20,000 lines' }).waitFor();
    const opened = Date.now() - begin;
    await page.locator('#list').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await text('20000').waitFor();
    assert.ok(await page.locator('.line').count() < 30);
    await text('20000').click();
    const typed = await page.evaluate(async () => {
      const box = document.activeElement;
      const from = performance.now();
      for (let i = 0; i < 10; i += 1) {
        box.value += 'x';
        box.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => requestAnimationFrame(r));
      }
      return (performance.now() - from) / 10;
    });
    console.log(`     opened in ${opened} ms, ${Math.round(typed)} ms per letter`);
    assert.ok(opened < 5000 && typed < 120);
    await click('Clear');
  });

  const settings = (more) => page.evaluate((m) => localStorage.setItem('subtitleforge.settings', JSON.stringify({ fps: 25, snap: true, profile: 'netflix-tr', turkish: true, rules: [{ find: 'yanlız', replace: 'yalnız', regex: false, matchCase: false, wholeWord: true }], ...m })), more);
  const example = async (language) => {
    await page.evaluate(() => localStorage.removeItem('subtitleforge.work'));
    await page.reload();
    await ready();
    await click(language === 'tr' ? 'Bir örnek dene' : 'Try an example');
    await page.getByText(language === 'tr' ? '8 konuşma bölümü' : '8 passages').waitFor();
  };
  await step('nothing is unreadable, cut off or untranslated: 5 views × 2 languages × 2 themes × 4 sizes', async () => {
    for (const language of ['en', 'tr']) {
      for (const theme of ['light', 'dark']) {
        await settings({ language, theme });
        await example(language);
        for (const [width, height] of [[1366, 900], [1920, 1080], [1000, 640], [390, 800]]) {
          await page.setViewportSize({ width, height });
          for (const view of ['quality', 'replace', 'style', 'batch', 'help']) {
            if (view === 'batch' || view === 'help') await page.locator(`nav [data-view=${view}]`).click();
            else {
              await page.locator('nav [data-view=studio]').click();
              await page.locator(`#tab-${view}`).click();
            }
            await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
            problems.push(...(await inspect(page)).map((p) => `${view} ${width} ${language} ${theme}: ${p}`));
          }
        }
      }
    }
    await page.setViewportSize({ width: 1366, height: 900 });
  });

  if (shots) {
    fs.mkdirSync(shots, { recursive: true });
    const shoot = async (name) => {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(shots, `${name}.png`) });
    };
    await settings({ language: 'en', theme: 'dark' });
    await example('en');
    await page.locator('#issues button', { hasText: 'Overlaps' }).click();
    await shoot('studio-dark-en');
    await settings({ language: 'tr', theme: 'light' });
    await example('tr');
    await page.locator('#repair').click();
    await page.locator('#list').evaluate((e) => { e.scrollTop = 0; });
    await page.getByRole('button', { name: '3. satıra git' }).click();
    await page.locator('#tab-replace').click();
    await page.waitForTimeout(5200);
    await shoot('studio-light-tr');
    await settings({ language: 'en', theme: 'light', vertical: true, style: { font: 'Arial', size: 84, color: '#FFFFFF', outlineColor: '#000000', outline: 7, marginV: 420, width: 1080, height: 1920 } });
    await example('en');
    await page.locator('#tab-style').click();
    await page.getByRole('button', { name: 'Go to line 2' }).click();
    await shoot('vertical-light-en');
    await settings({ language: 'tr', theme: 'dark' });
    await page.reload();
    await ready();
    await page.locator('nav [data-view=batch]').click();
    await page.locator('#batch-files').setInputFiles([file('bölüm-1.srt', encode(SRT, 'windows-1254')), file('bölüm-2.vtt', 'WEBVTT\n\n00:01.000 --> 00:01.400\nBu satır bu kadar kısa sürede okunamaz.\n'), file('notlar.srt', 'altyazı değil')]);
    await page.locator('#batch-run').click();
    await page.locator('table .bad').waitFor();
    await shoot('batch-dark-tr');
  }
  const all = [...new Set(problems)];
  assert.equal(all.length, 0, `\n${all.slice(0, 40).join('\n')}`);
  console.log(`All ${steps} interface checks passed in ${channel} ${browser.version()}.`);
} finally {
    await browser.close();
  await stop(server);
  fs.rmSync(work, { recursive: true, force: true });
}
