/** The list of lines. Only the visible rows exist, so 20,000 lines are as quick as twenty. */
import { formatTime } from '/core/formats.ts';
import { cpsOf, lengthOf } from '/core/qc.ts';
import { el, number, seconds, t } from '/ui.js';

export class LineList {
  /** `host`: cues(), selected(), issuesOf(id); told about: select(id), text(id, text), time(id, edge, text), split/merge/remove(id). */
  constructor(box, host) {
    Object.assign(this, { box, host, rows: new Map() });
    this.space = el('div', { className: 'space' });
    box.append(this.space);
    box.addEventListener('scroll', () => this.render());
    new ResizeObserver(() => this.render()).observe(box);
  }
  get rowHeight() {
    return parseFloat(getComputedStyle(this.box).getPropertyValue('--row')) || 108;
  }
  /** Everything new, for example after a change of the language. */
  rebuild() {
    for (const row of this.rows.values()) row.element.remove();
    this.rows.clear();
    this.render();
  }
  render() {
    const cues = this.host.cues();
    const height = this.rowHeight;
    this.space.style.height = `${cues.length * height}px`;
    const first = Math.max(0, Math.floor(this.box.scrollTop / height) - 3);
    const last = Math.min(cues.length, Math.ceil((this.box.scrollTop + this.box.clientHeight) / height) + 3);
    const wanted = new Set(cues.slice(first, last).map((c) => c.id));
    for (const [id, row] of this.rows) {
      // The row that is being edited stays, even if somebody scrolls it out of view.
      if (wanted.has(id) || (row.element.contains(document.activeElement) && cues.some((c) => c.id === id))) continue;
      row.element.remove();
      this.rows.delete(id);
    }
    cues.forEach((c, i) => {
      if (!wanted.has(c.id) && !this.rows.has(c.id)) return;
      const row = this.rows.get(c.id) ?? this.make(c.id);
      row.element.style.transform = `translateY(${i * height}px)`;
      this.fill(row, c, i, cues.length);
    });
    // Tab goes through the rows in the order of the elements.
    const order = [...this.rows.values()].sort((a, b) => a.index - b.index);
    order.forEach((row, i) => {
      if (this.space.children[i] !== row.element && !row.element.contains(document.activeElement)) this.space.insertBefore(row.element, this.space.children[i] ?? null);
    });
  }
  make(id) {
    const { host } = this;
    const time = (edge) => el('input', { className: 'mono time', maxLength: 12, spellcheck: false, autocomplete: 'off', onchange: (e) => {
      host.time(id, edge, e.target.value);
      const c = host.cues().find((x) => x.id === id);
      if (c) e.target.value = formatTime(c[edge]); // a refused time goes back, 1:02 becomes 00:01:02,000
    } });
    const button = (sign, action, className = '') => el('button', { type: 'button', textContent: sign, className: `icon ${className}`, onclick: action });
    const row = {
      number: el('button', { type: 'button', className: 'number', onclick: () => host.select(id, true) }), start: time('startMs'), end: time('endMs'), info: el('span', { className: 'info' }, el('span'), el('span'), el('span')),
      split: button('✂', () => host.split(id)), merge: button('⤓', () => host.merge(id)), remove: button('✕', () => host.remove(id)),
      text: el('textarea', { rows: 2, spellcheck: true, oninput: (e) => host.text(id, e.target.value) }),
    };
    row.element = el('div', { className: 'line', role: 'listitem', onfocusin: () => host.select(id) }, el('div', { className: 'line-head' }, row.number, row.start, row.end, row.info, el('span', { className: 'buttons' }, row.split, row.merge, row.remove)), row.text);
    row.element.dataset.id = id;
    this.space.append(row.element);
    this.rows.set(id, row);
    return row;
  }
  fill(row, c, i, count) {
    row.index = i;
    const issues = this.host.issuesOf(c.id);
    const level = ['error', 'warning'].find((l) => issues.some((x) => x.level === l)) ?? '';
    const set = (e, name, value) => e[name] !== value && (e[name] = value);
    const label = (e, key) => {
      const text = t(key, { n: String(i + 1) });
      if (e.getAttribute('aria-label') !== text) e.setAttribute('aria-label', text);
      if (e.tagName === 'BUTTON') set(e, 'title', text);
    };
    set(row.element, 'className', `line ${level} ${c.id === this.host.selected() ? 'on' : ''}`);
    set(row.number, 'textContent', `${level === 'error' ? '✖ ' : level === 'warning' ? '▲ ' : ''}${i + 1}`);
    label(row.number, 'line.show');
    for (const [e, ms, key] of [[row.start, c.startMs, 'line.start'], [row.end, c.endMs, 'line.end']]) {
      if (document.activeElement !== e || row.shown?.[key] !== ms) set(e, 'value', formatTime(ms));
      row.shown = { ...row.shown, [key]: ms };
      label(e, key);
    }
    const facts = [seconds(c.endMs - c.startMs), t('unit.cps', { n: number(cpsOf(c)) }), t('unit.cpl', { n: Math.max(...c.text.split('\n').map(lengthOf)) })];
    facts.forEach((f, n) => set(row.info.children[n], 'textContent', f));
    set(row.info, 'title', issues.map((x) => t(`rule.${x.rule}`, { value: x.value, limit: x.limit })).join('\n'));
    for (const [e, key] of [[row.split, 'line.split'], [row.merge, 'line.merge'], [row.remove, 'line.remove'], [row.text, 'line.text']]) label(e, key);
    set(row.merge, 'disabled', i === count - 1);
    set(row.text, 'value', c.text);
  }
  show(id, focus = false) {
    const i = this.host.cues().findIndex((c) => c.id === id);
    if (i < 0) return;
    const [top, height] = [i * this.rowHeight, this.rowHeight];
    if (top < this.box.scrollTop) this.box.scrollTop = top;
    else if (top + height > this.box.scrollTop + this.box.clientHeight) this.box.scrollTop = top + height - this.box.clientHeight;
    this.render();
    if (focus) this.rows.get(id)?.text.focus({ preventScroll: true });
  }
  cursor(id) {
    const text = this.rows.get(id)?.text;
    return text && document.activeElement === text ? text.selectionStart : undefined;
  }
}
