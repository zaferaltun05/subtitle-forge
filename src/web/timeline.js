/** The canvas with waveform, speech and lines. It draws only what is visible and changes lines through the tested core. */
import { drag } from '/core/cues.ts';
import { formatTime } from '/core/formats.ts';
import { plain } from '/core/cues.ts';
import { borders, STEP_MS } from '/core/wave.ts';

const RULER = 20;
const LANE = 46;
const GRAB = 7;
const SNAP_PX = 9;

/**
 * `host` gives the data: cues(), selected(), issues() (Map id → level), playhead(), gapMs(), snap().
 * It is told about: select(id), seek(ms), preview(cues), commit(cues), snapped(ms).
 */
export class Timeline {
  constructor(canvas, scroller, track, host) {
    Object.assign(this, { canvas, scroller, track, host, wave: undefined, speech: [], points: [], pxPerMs: 0.08, guide: undefined, action: undefined, queued: false });
    this.context = canvas.getContext('2d');
    new ResizeObserver(() => this.resize()).observe(scroller);
    scroller.addEventListener('scroll', () => this.draw());
    scroller.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', () => this.cancel());
    canvas.addEventListener('focus', () => this.draw());
    canvas.addEventListener('blur', () => this.draw());
  }
  setWave(wave, speech = []) {
    Object.assign(this, { wave, speech, points: borders(speech) });
    this.resize();
  }
  /** Times that attract an edge, in order. */
  attractors() {
    return [...this.points, this.host.playhead()].sort((a, b) => a - b);
  }
  get duration() {
    return Math.max(10_000, this.wave?.durationMs ?? 0, this.host.mediaMs(), (this.host.cues().at(-1)?.endMs ?? 0) + 2000);
  }
  get leastZoom() {
    return Math.min(0.08, this.scroller.clientWidth / this.duration);
  }
  x(ms) {
    return ms * this.pxPerMs - this.scroller.scrollLeft;
  }
  ms(x) {
    return (x + this.scroller.scrollLeft) / this.pxPerMs;
  }

  // ---- size ---------------------------------------------------------------------------------------------

  resize() {
    const ratio = window.devicePixelRatio || 1;
    this.pxPerMs = Math.min(0.5, Math.max(this.leastZoom, this.pxPerMs));
    this.track.style.width = `${Math.max(this.scroller.clientWidth, Math.ceil(this.duration * this.pxPerMs))}px`;
    const [width, height] = [this.scroller.clientWidth, this.scroller.clientHeight];
    if (!width || !height) return;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.draw();
  }
  /** Zooms so that the time below `x` stays where it is. */
  zoom(factor, x = this.scroller.clientWidth / 2) {
    const at = this.ms(x);
    this.pxPerMs = Math.min(0.5, Math.max(this.leastZoom, this.pxPerMs * factor));
    this.resize();
    this.scroller.scrollLeft = at * this.pxPerMs - x;
    this.draw();
  }
  fit() {
    this.pxPerMs = 0;
    this.pxPerMs = this.scroller.clientWidth / this.duration;
    this.resize();
    this.scroller.scrollLeft = 0;
  }
  show(ms, margin = 80) {
    const x = this.x(ms);
    if (x < margin || x > this.scroller.clientWidth - margin) this.scroller.scrollLeft = ms * this.pxPerMs - this.scroller.clientWidth / 3;
  }
  wheel(e) {
    if (!e.ctrlKey && !e.metaKey) {
      if (e.deltaX || !e.deltaY || e.shiftKey) return;
      this.scroller.scrollLeft += e.deltaY;
    } else this.zoom(Math.exp(-e.deltaY / 300), e.offsetX);
    e.preventDefault();
  }

  // ---- mouse, pen and finger ------------------------------------------------------------------------------

  hit(x, y) {
    if (y < this.scroller.clientHeight - LANE) return undefined;
    const cues = this.host.cues();
    const near = cues.filter((c) => this.x(c.endMs) >= x - GRAB && this.x(c.startMs) <= x + GRAB);
    // The chosen line comes first, so that its edges can be reached beside a neighbour.
    near.sort((a, b) => (b.id === this.host.selected()) - (a.id === this.host.selected()));
    for (const c of near) {
      const [from, to] = [this.x(c.startMs), this.x(c.endMs)];
      const grab = Math.min(GRAB, (to - from) / 3);
      if (Math.abs(x - from) <= grab || (x < from && x >= from - GRAB / 2)) return { id: c.id, grip: 'start' };
      if (Math.abs(x - to) <= grab || (x > to && x <= to + GRAB / 2)) return { id: c.id, grip: 'end' };
      if (x > from && x < to) return { id: c.id, grip: 'move' };
    }
    return undefined;
  }
  down(e) {
    if (e.button) return;
    this.canvas.setPointerCapture(e.pointerId);
    const hit = this.hit(e.offsetX, e.offsetY);
    if (hit) {
      this.host.select(hit.id);
      this.action = { ...hit, fromMs: this.ms(e.offsetX), x: e.offsetX, cues: this.host.cues(), points: this.attractors(), moved: false };
    } else {
      this.action = { grip: 'seek' };
      this.host.seek(Math.max(0, this.ms(e.offsetX)));
    }
  }
  move(e) {
    const a = this.action;
    if (!a) {
      const hit = this.hit(e.offsetX, e.offsetY);
      this.canvas.style.cursor = !hit ? 'text' : hit.grip === 'move' ? 'grab' : 'ew-resize';
      return;
    }
    if (a.grip === 'seek') {
      this.host.seek(Math.max(0, this.ms(e.offsetX)));
      return;
    }
    // A click that shakes a little is still a click.
    if (!a.moved && Math.abs(e.offsetX - a.x) < 3) return;
    a.moved = true;
    const free = e.altKey || !this.host.snap();
    const r = drag(a.cues, a.id, a.grip, this.ms(e.offsetX) - a.fromMs, { points: a.points, tolerance: free ? 0 : SNAP_PX / this.pxPerMs, gapMs: this.host.gapMs() });
    a.result = r.cues;
    this.guide = r.snapped;
    this.host.preview(r.cues, a.id, r.snapped);
    this.draw();
  }
  up() {
    const a = this.action;
    this.action = undefined;
    this.guide = undefined;
    if (a?.result) this.host.commit(a.result);
    this.draw();
  }
  cancel() {
    if (!this.action) return false;
    this.action = undefined;
    this.guide = undefined;
    this.host.preview(undefined);
    this.draw();
    return true;
  }

  // ---- drawing --------------------------------------------------------------------------------------------

  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.paint();
    });
  }
  paint() {
    const c = this.context;
    const ratio = window.devicePixelRatio || 1;
    const [width, height] = [this.canvas.width / ratio, this.canvas.height / ratio];
    const css = getComputedStyle(this.canvas);
    const colors = {};
    const color = (name) => (colors[name] ??= css.getPropertyValue(`--${name}`).trim()); // asked once per picture, not once per line
    const waveBottom = height - LANE - 4;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.fillStyle = color('well');
    c.fillRect(0, 0, width, height);
    const [from, to] = [this.ms(0), this.ms(width)];

    c.fillStyle = color('speech');
    for (const r of this.speech) if (r.endMs > from && r.startMs < to) c.fillRect(this.x(r.startMs), RULER, (r.endMs - r.startMs) * this.pxPerMs, waveBottom - RULER);
    this.paintRuler(c, color, width, from, to);
    if (this.wave) this.paintWave(c, color, width, waveBottom);
    this.paintLines(c, color, width, height, from, to);

    const line = (ms, name, dash = []) => {
      c.strokeStyle = color(name);
      c.lineWidth = 2;
      c.setLineDash(dash);
      c.beginPath();
      c.moveTo(this.x(ms), 0);
      c.lineTo(this.x(ms), height);
      c.stroke();
      c.setLineDash([]);
    };
    if (this.guide !== undefined) line(this.guide, 'accent', [5, 4]);
    line(this.host.playhead(), 'play');
    const head = this.x(this.host.playhead());
    c.fillStyle = color('play');
    c.beginPath();
    c.moveTo(head - 6, 0);
    c.lineTo(head + 6, 0);
    c.lineTo(head, 9);
    c.fill();
  }
  paintRuler(c, color, width, from, to) {
    const step = [100, 200, 500, 1000, 2000, 5000, 10_000, 30_000, 60_000, 300_000, 600_000, 1_800_000, 3_600_000].find((s) => s * this.pxPerMs >= 86) ?? 7_200_000;
    c.fillStyle = color('quiet');
    c.strokeStyle = color('edge');
    c.lineWidth = 1;
    c.font = '11px Consolas, monospace';
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    for (let ms = Math.floor(from / step) * step; ms < to; ms += step) {
      const x = Math.round(this.x(ms)) + 0.5;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, this.canvas.height);
      c.stroke();
      c.fillText(formatTime(ms, '.').slice(step < 1000 ? 3 : 0, step < 1000 ? 11 : 8), x + 4, RULER / 2 + 1);
    }
  }
  paintWave(c, color, width, bottom) {
    const { min, max, rms } = this.wave;
    const middle = (RULER + bottom) / 2;
    const half = (bottom - RULER) / 2 - 2;
    const peaks = new Path2D();
    const body = new Path2D();
    for (let x = 0; x < width; x += 1) {
      const first = Math.floor(this.ms(x) / STEP_MS);
      const last = Math.max(first + 1, Math.ceil(this.ms(x + 1) / STEP_MS));
      if (first >= min.length) break;
      let [low, high, loud] = [0, 0, 0];
      for (let i = Math.max(0, first); i < last && i < min.length; i += 1) {
        if (min[i] < low) low = min[i];
        if (max[i] > high) high = max[i];
        if (rms[i] > loud) loud = rms[i];
      }
      peaks.rect(x, middle - high * half, 1, Math.max(1, (high - low) * half));
      body.rect(x, middle - loud * half, 1, Math.max(1, loud * 2 * half));
    }
    c.fillStyle = color('wave');
    c.fill(peaks);
    c.fillStyle = color('wave-strong');
    c.fill(body);
  }
  paintLines(c, color, width, height, from, to) {
    const top = height - LANE;
    const chosen = this.host.selected();
    const issues = this.host.issues();
    c.font = '12px "Segoe UI", system-ui, sans-serif';
    c.textBaseline = 'middle';
    const left = this.scroller.scrollLeft;
    const columns = new Map();
    const box = (cue) => {
      const [x, w] = [cue.startMs * this.pxPerMs - left, Math.max(2, (cue.endMs - cue.startMs) * this.pxPerMs)];
      const on = cue.id === chosen;
      const level = issues.get(cue.id);
      if (w < 4 && !on) {
        // Hours in one view: lines that fall on the same pixel are drawn once, and again only for a worse problem.
        const rank = level === 'error' ? 3 : level === 'warning' ? 2 : 1;
        if ((columns.get(Math.round(x)) ?? 0) >= rank) return;
        columns.set(Math.round(x), rank);
      }
      c.fillStyle = color(on ? 'line-on' : 'line');
      c.strokeStyle = color(level === 'error' ? 'error' : on ? 'accent' : level === 'warning' ? 'warning' : 'line-edge');
      c.lineWidth = on ? 2.5 : 1.5;
      c.beginPath();
      c.roundRect(x + 1, top + 3, Math.max(1, w - 2), LANE - 8, 5);
      c.fill();
      c.stroke();
      if (w < 14) return;
      c.save();
      c.clip();
      // Problems have a sign, not only a colour.
      const sign = level === 'error' ? '✖ ' : level === 'warning' ? '▲ ' : '';
      c.fillStyle = color('text');
      c.fillText(sign + plain(cue.text).replace(/\s+/g, ' '), Math.max(x, 0) + 8, top + LANE / 2 - 1);
      if (on && w > 24) {
        c.fillStyle = color('accent');
        for (const edge of [x + 3, x + w - 6]) c.fillRect(edge, top + 11, 3, LANE - 24);
      }
      c.restore();
    };
    const visible = this.host.cues().filter((cue) => cue.endMs >= from && cue.startMs <= to);
    for (const cue of visible) if (cue.id !== chosen) box(cue);
    for (const cue of visible) if (cue.id === chosen) box(cue);
    if (document.activeElement !== this.canvas) return;
    c.strokeStyle = color('accent');
    c.lineWidth = 2;
    c.strokeRect(1, 1, width - 2, height - 2);
  }
}
