/** Small helpers for the page: elements, texts, requests, messages and what is remembered in this browser. */
export const $ = (id) => document.getElementById(id);

/** Builds an element. Text is always set as text, so a subtitle can never become part of the page. */
export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...children.filter((c) => c !== undefined && c !== null));
  return e;
}

// ---- texts ----------------------------------------------------------------------------------------------

let texts = {};
export let language = 'en';
export async function loadLanguage(wanted) {
  texts = await (await fetch(`/locales/${wanted}.json`)).json();
  language = wanted;
  document.documentElement.lang = wanted;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  for (const e of document.querySelectorAll('[data-label]')) {
    e.setAttribute('aria-label', t(e.dataset.label));
    if (e.tagName === 'BUTTON') e.title = t(e.dataset.label);
  }
}
export const t = (key, params = {}) => (texts[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => (typeof params[name] === 'number' ? number(params[name]) : (params[name] ?? '')));
export const number = (n, digits = 1) => n.toLocaleString(language, { maximumFractionDigits: digits });
export const seconds = (ms) => t('unit.seconds', { n: (ms / 1000).toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) });
/** The text for a problem of the core or of the server. */
export const explain = (e) => (e?.key ? t(`error.${e.key}`, e.params) : t('error.internal'));

// ---- messages -------------------------------------------------------------------------------------------

let timer;
export function toast(text, bad = false) {
  const box = $('toast');
  box.textContent = text;
  box.classList.toggle('bad', bad);
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  clearTimeout(timer);
  timer = setTimeout(() => box.matches(':popover-open') && box.hidePopover(), bad ? 9000 : 5000);
}
/** Runs an action of the user. A known problem is explained, everything else also reaches the console. */
export async function attempt(action) {
  try {
    return await action();
  } catch (e) {
    if (e?.name === 'AbortError') return undefined;
    if (!e?.key) console.error(e);
    toast(explain(e), true);
    return undefined;
  }
}

// ---- server and files -----------------------------------------------------------------------------------

export async function api(name, body) {
  let r;
  try {
    r = await fetch(`/api/${name}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw { key: 'offline' };
  }
  const answer = await r.json();
  if (!r.ok) throw { key: answer.error, params: answer.params };
  return answer;
}
export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject({ key: 'cannotRead' });
    reader.readAsDataURL(blob);
  });
}
export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export function save(name, data) {
  const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ---- memory of this browser -----------------------------------------------------------------------------

export const WORK = 'subtitleforge.work';
export const SETTINGS = 'subtitleforge.settings';
export function remember(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
/** Damaged memory is the same as no memory. */
export function recall(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === 'object' ? value : undefined;
  } catch {
    return undefined;
  }
}
