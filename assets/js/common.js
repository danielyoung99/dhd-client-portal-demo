// Shared helpers for the client portal and admin.

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/** Tiny element builder. Children may be strings, nodes, arrays, null. Never uses innerHTML for data. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') el.value = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) return c.forEach(add);
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  return el;
}

// ── Icons (decorative; always paired with text) ──
const ICONS = {
  check: 'M5 12.5l4.2 4.2L19 7',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  pen: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
  chat: 'M4 5h16v11H9l-5 4V5z',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  alert: 'M12 8v5M12 16.5v.5M10.3 3.9L2.5 18a2 2 0 001.7 3h15.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
  close: 'M6 6l12 12M18 6L6 18',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5',
  download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  file: 'M14 3H6a1 1 0 00-1 1v16a1 1 0 001 1h12a1 1 0 001-1V8l-5-5zM14 3v5h5',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  play: 'M8 5.5v13l10.5-6.5z',
  hand: 'M8 13V5.5a1.5 1.5 0 013 0V11M11 10V4.5a1.5 1.5 0 013 0V11M14 10.5V6a1.5 1.5 0 013 0v8a7 7 0 01-7 7h-.5a6 6 0 01-5-2.7L2.6 15a1.5 1.5 0 012.4-1.8L8 16',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.append(p);
  return svg;
}

export async function api(url, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const opts = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (body !== undefined) {
    if (raw) opts.body = body;
    else { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  }
  const res = await fetch(url, opts);
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Upload a single file as a raw body, with progress. */
export function upload(url, file, { headers = {}, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    if (onProgress) xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch {}
      xhr.status < 300 ? resolve(data) : reject(new Error(data.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed — check your connection and try again.'));
    xhr.send(file);
  });
}

// ── Dates ──
const DAY = 86400000;
export const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const fmtDay = (s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  s ? new Date(parseDay(s)).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' }) : '';
export const fmtDayShort = (s) => fmtDay(s, { day: 'numeric', month: 'short' });
export const fmtDayLong = (s) => fmtDay(s, { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtRange = (a, b) => {
  if (a === b) return fmtDay(a);
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return `${sameYear ? fmtDayShort(a) : fmtDay(a)} – ${fmtDay(b)}`;
};
export const fmtStamp = (iso) => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
}).format(new Date(iso));
export const daysUntil = (s) => Math.round((parseDay(s) - parseDay(todayStr())) / DAY);
export function relDays(s) {
  const diff = daysUntil(s);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}
export const fmtSize = (b) => !b ? '' : b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`;

// ── Asks & statuses ──
export const ASK = {
  approval: { need: 'Sign-off needed', short: 'Sign-off', cta: 'Review and sign off', icon: 'pen', who: 'Sign-off from' },
  feedback: { need: 'Feedback needed', short: 'Feedback', cta: 'Give feedback', icon: 'chat', who: 'Feedback from' },
  input: { need: 'Input needed', short: 'Input', cta: 'Send this to us', icon: 'upload', who: 'Needed from' },
  info: { need: 'For your information', short: 'For information', cta: 'Take a look', icon: 'eye', who: '' },
};
export function statusText(item, { forClient = true } = {}) {
  switch (item.status) {
    case 'awaiting': return forClient ? ASK[item.ask].need : `Waiting for client · ${ASK[item.ask].short}`;
    case 'changes': return 'Changes requested';
    case 'approved': return 'Signed off';
    case 'received': return item.ask === 'input' ? 'Received' : 'Feedback received';
    case 'info': return 'For your information';
    default: return 'Draft, not shared yet';
  }
}
const STATUS_ICON = { awaiting: null, changes: 'pen', approved: 'check', received: 'check', info: 'eye', draft: 'clock' };
export function statusPill(item, opts) {
  const ic = item.status === 'awaiting' ? ASK[item.ask].icon : STATUS_ICON[item.status];
  return h('span', { class: `pill pill--${item.status}` }, ic ? icon(ic) : null, statusText(item, opts));
}
export function duePill(item) {
  if (!item.dueDate || item.status !== 'awaiting') return null;
  const d = daysUntil(item.dueDate);
  if (d < 0) return h('span', { class: 'pill pill--overdue' }, icon('alert'), `Overdue · was due ${fmtDayShort(item.dueDate)}`);
  return h('span', { class: 'pill' }, icon('clock'), `Due ${d <= 1 ? relDays(item.dueDate) : fmtDayShort(item.dueDate)}`);
}

// ── People ──
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
export function avatar(person, cls = '') {
  return h('span', { class: `avatar ${cls}`, 'aria-hidden': 'true' },
    person?.photoUrl ? h('img', { src: person.photoUrl, alt: '', loading: 'lazy' }) : initials(person?.name));
}

// ── Toast (announced to screen readers) ──
let toastTimer;
export function toast(msg, { error = false } = {}) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: `toast${error ? ' toast--error' : ''}`, role: error ? 'alert' : 'status', 'aria-live': error ? 'assertive' : 'polite' }, msg);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 5000);
}

export const gradBars = (n, cls = '') => Array.from({ length: n }, () => h('div', { class: `grad ${cls}` }));

/** Keep keyboard focus inside an open overlay. */
export function trapFocus(root, e) {
  if (e.key !== 'Tab') return;
  const items = [...root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, iframe, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!items.length) return;
  const first = items[0], last = items.at(-1);
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// ── Version types & previews ──
export function versionKind(v) {
  if (v.kind === 'link') {
    let u; try { u = new URL(v.url); } catch { return { type: 'link', label: 'Link' }; }
    const host = u.hostname.replace(/^www\./, '');
    if (host.endsWith('figma.com') && /^\/(file|design|proto|board|slides|deck)\//.test(u.pathname))
      return { type: 'embed', label: 'Figma', host, src: `https://www.figma.com/embed?embed_host=dhd&url=${encodeURIComponent(v.url)}` };
    const yt = host.endsWith('youtube.com') ? u.searchParams.get('v') : host === 'youtu.be' ? u.pathname.slice(1) : null;
    if (yt) return { type: 'embed', label: 'Video', host, src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt)}` };
    const vm = host.endsWith('vimeo.com') && /^\/(\d+)/.exec(u.pathname);
    if (vm) return { type: 'embed', label: 'Video', host, src: `https://player.vimeo.com/video/${vm[1]}` };
    const lm = host.endsWith('loom.com') && /\/share\/([a-z0-9]+)/i.exec(u.pathname);
    if (lm) return { type: 'embed', label: 'Video', host, src: `https://www.loom.com/embed/${lm[1]}` };
    // Google Drive and Docs: shown inline with Google's own viewer. The file must be shared "Anyone with the link".
    if (host === 'drive.google.com') {
      const folder = /\/folders\/([\w-]{10,})/.exec(u.pathname);
      if (folder) return { type: 'embed', doc: true, label: 'Folder', host, src: `https://drive.google.com/embeddedfolderview?id=${folder[1]}#grid` };
      const fid = /\/file\/d\/([\w-]{10,})/.exec(u.pathname)?.[1] || (/^\/(open|uc)$/.test(u.pathname) ? u.searchParams.get('id') : null);
      if (fid && /^[\w-]{10,}$/.test(fid)) return { type: 'embed', doc: true, label: 'Google Drive', host, src: `https://drive.google.com/file/d/${fid}/preview` };
    }
    const gd = host === 'docs.google.com' && /^\/(document|spreadsheets|presentation)\/d\/([\w-]{10,})/.exec(u.pathname);
    if (gd) return { type: 'embed', doc: true, label: { document: 'Google Doc', spreadsheets: 'Google Sheet', presentation: 'Google Slides' }[gd[1]], host, src: `https://docs.google.com/${gd[1]}/d/${gd[2]}/preview` };
    const label = host.endsWith('figma.com') ? 'Figma' : host.includes('google.') ? 'Google' : host.includes('dropbox') ? 'Dropbox' : 'Link';
    return { type: 'link', label, host };
  }
  const mime = v.mime || '';
  const ext = (v.filename || '').split('.').pop().toUpperCase();
  if (/^image\/(png|jpe?g|gif|webp|avif)$/.test(mime)) return { type: 'image', label: ext || 'Image' };
  if (mime === 'application/pdf') return { type: 'pdf', label: 'PDF' };
  if (/^video\//.test(mime)) return { type: 'video', label: 'Video' };
  if (/^audio\//.test(mime)) return { type: 'audio', label: 'Audio' };
  return { type: 'file', label: ext.length <= 5 ? ext || 'File' : 'File' };
}

export function thumb(item) {
  const v = item.versions.at(-1);
  if (!v) {
    if (item.ask === 'input') return h('div', { class: 'thumb-ask' }, icon('upload'));
    return h('div', { class: 'thumb-type grad' }, h('span', { class: 'label' }, 'Draft'), h('span', { class: 'thumb-type__big' }, 'Nothing yet'));
  }
  const k = versionKind(v);
  if (k.type === 'image') return h('img', { src: v.url, alt: '', loading: 'lazy' });
  return h('div', { class: 'thumb-type grad' },
    h('span', { class: 'label' }, k.host || v.filename || ''),
    h('span', { class: 'thumb-type__big' }, k.label));
}

export function renderPreview(v, title = '') {
  const k = versionKind(v);
  const openBtn = v.kind === 'link'
    ? h('a', { class: 'btn btn--violet', href: v.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open in a new tab', icon('external'), h('span', { class: 'sr-only' }, '(opens in a new tab)'))
    : h('a', { class: 'btn btn--violet', href: `${v.url}?download=1` }, icon('download'), 'Download file');
  switch (k.type) {
    case 'image': return h('img', { src: v.url, alt: `${title}, version ${v.number}` });
    case 'pdf': return h('iframe', { src: v.url, title: `${title} (PDF)` });
    case 'video': return h('video', { src: v.url, controls: true, playsinline: true, 'aria-label': title });
    case 'audio': return h('audio', { src: v.url, controls: true, 'aria-label': title });
    case 'embed': return h('iframe', { src: k.src, class: k.doc ? 'is-doc' : null, title: `${title} (${k.label})`, allow: 'fullscreen; autoplay; clipboard-write', allowfullscreen: true });
    case 'link': return h('div', { class: 'linkcard' },
      h('div', { class: 'linkcard__top', 'aria-hidden': 'true' }, gradBars(3)),
      h('div', { class: 'linkcard__body' },
        h('span', { class: 'label', style: { color: 'var(--paper-muted)' } }, `${k.label}  ·  ${k.host || ''}`),
        h('h3', {}, 'This opens on another site'),
        h('p', { style: { color: 'var(--paper-muted)' } }, 'Have a look, then come back here to respond.'),
        h('div', {}, openBtn)));
    default: return h('div', { class: 'filecard' },
      h('span', { class: 'muted small' }, `${k.label} file · ${fmtSize(v.size)}`),
      h('h3', {}, v.filename),
      h('p', { class: 'muted' }, 'This file type can’t be previewed in the browser. Download it to take a look.'),
      h('div', {}, openBtn));
  }
}

export const PHASE_STATUS = { done: 'Complete', in_progress: 'In progress', upcoming: 'Upcoming' };
/** Friendly status for an entry, using ClickUp's when the entry comes from ClickUp. */
export const phaseLabel = (t) => (t.clickup ? t.clickup.label : PHASE_STATUS[t.status]);
/** A ClickUp status pill: friendly label, with ClickUp's own colour as a dot (text carries the meaning). */
export function cuPill(st, extra = '') {
  return h('span', { class: `pill pill--cu pill--cu-${st.tone}${extra ? ` ${extra}` : ''}` },
    h('i', { class: 'cu-dot', 'aria-hidden': 'true', style: st.color ? { background: st.color } : {} }), st.label);
}

/** When a ClickUp stage happens, in words. */
export function stageDates(s, none = 'No dates yet') {
  if (s.status.tone === 'done' && s.done) return `Done ${fmtDay(s.done)}`;
  if (s.start && s.due && s.start !== s.due) return fmtRange(s.start, s.due);
  if (s.due) return `Due ${fmtDay(s.due)}`;
  if (s.start) return `From ${fmtDay(s.start)}`;
  return none;
}

// ── Timeline: list view ──
export function renderTimelineList(timeline) {
  if (!timeline.length) return h('p', { class: 'muted' }, 'Dates will appear here once the plan is set.');
  return h('ol', { class: 'tl' }, timeline.map((t) => h('li', {},
    h('span', { class: 'tl__date' }, t.kind === 'milestone' ? fmtDay(t.start) : fmtRange(t.start, t.end)),
    h('span', { class: `tl__mark tl__mark--${t.status}${t.kind === 'milestone' ? ' tl__mark--milestone' : ''}`, 'aria-hidden': 'true' }),
    h('div', {}, h('h3', {}, t.title), t.description ? h('p', {}, t.description) : null),
    t.clickup ? cuPill(t.clickup, 'tl__status') : h('span', { class: `pill tl__status ${t.status === 'in_progress' ? 'pill--awaiting' : t.status === 'done' ? 'pill--approved' : ''}` },
      t.kind === 'milestone' ? `Milestone · ${PHASE_STATUS[t.status]}` : PHASE_STATUS[t.status]),
  )));
}

// ── Timeline: Gantt view (visual; a screen-reader list sits alongside it) ──
export function renderGantt(timeline, { onSelect } = {}) {
  if (!timeline.length) return h('p', { class: 'muted' }, 'Dates will appear here once the plan is set.');
  const rows = [...timeline].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const today = parseDay(todayStr());
  let min = Math.min(...rows.map((r) => parseDay(r.start)), today);
  let max = Math.max(...rows.map((r) => parseDay(r.end)), today);
  min -= (((new Date(min).getUTCDay() + 6) % 7) + 7) * DAY;
  max += 14 * DAY;
  const days = Math.round((max - min) / DAY) + 1;
  const dx = (s) => Math.round((parseDay(s) - min) / DAY);

  const labels = h('div', { class: 'gantt__labels' },
    h('div', { class: 'gantt__head label' }, 'Stage'),
    rows.map((r) => h('div', { class: 'gantt__row', title: r.title },
      h('strong', {}, r.title),
      h('span', {}, r.kind === 'milestone' ? `◆ ${fmtDay(r.start)}` : fmtRange(r.start, r.end)))));
  const canvas = h('div', { class: 'gantt__canvas' });
  const scroll = h('div', { class: 'gantt__scroll', tabindex: '0', role: 'region', 'aria-label': 'Gantt chart, use arrow keys to scroll sideways' }, canvas);
  const root = h('div', { class: 'gantt' }, labels, scroll);
  // The chart is visual: screen readers get the list version (srList) instead. The scroll area stays keyboard-scrollable.
  labels.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('aria-hidden', 'true');

  let lastW = 0, first = true;
  function layout() {
    const avail = scroll.clientWidth;
    if (!avail || avail === lastW) return;
    lastW = avail;
    const dayW = Math.max(avail < 600 ? 9 : 7, avail / days);
    const W = Math.ceil(dayW * days);
    canvas.replaceChildren();
    canvas.style.width = `${W}px`;

    const head = h('div', { class: 'gantt__head' });
    const grid = h('div', { class: 'gantt__grid' });
    const weeks = h('div', { class: 'gantt__weeks' });
    for (let i = 0; i < days; i++) {
      const d = new Date(min + i * DAY);
      const x = i * dayW;
      if (d.getUTCDate() === 1 || i === 0) {
        const label = d.toLocaleDateString('en-GB', { month: 'short', year: d.getUTCMonth() === 0 || i === 0 ? 'numeric' : undefined, timeZone: 'UTC' });
        head.append(h('div', { class: 'gantt__month label', style: { left: `${x}px` } }, label));
        if (i) grid.append(h('div', { class: 'gantt__gridline gantt__gridline--month', style: { left: `${x}px` } }));
      } else if (d.getUTCDay() === 1) {
        grid.append(h('div', { class: 'gantt__gridline', style: { left: `${x}px` } }));
      }
      if (d.getUTCDay() === 1 && dayW * 7 >= 34) weeks.append(h('span', { class: 'gantt__week', style: { left: `${x + dayW / 2}px` } }, d.getUTCDate()));
      if (dayW >= 12 && (d.getUTCDay() === 0 || d.getUTCDay() === 6)) grid.append(h('div', { class: 'gantt__weekend', style: { left: `${x}px`, width: `${dayW}px` } }));
    }
    head.append(weeks);
    canvas.append(head, grid);

    for (const r of rows) {
      const row = h('div', { class: 'gantt__row' });
      if (r.kind === 'milestone') {
        const x = (dx(r.start) + 0.5) * dayW;
        row.append(
          h('div', { class: `gantt__ms gantt__ms--${r.status}`, style: { left: `${x}px` }, title: `${r.title} · ${fmtDay(r.start)}` }),
          h('span', { class: 'gantt__ms-label', style: { left: `${x + 18}px` } }, r.title));
      } else {
        const x = dx(r.start) * dayW, w = (dx(r.end) - dx(r.start) + 1) * dayW;
        const fits = w > r.title.length * 7.5 + 28;
        row.append(h('div', {
          class: `gantt__bar gantt__bar--${r.status}${r.status === 'in_progress' ? ' grad' : ''}${fits ? '' : ' gantt__bar--outside'}`,
          style: { left: `${x}px`, width: `${w}px` }, title: `${r.title} · ${fmtRange(r.start, r.end)} · ${phaseLabel(r)}`,
        }, h('span', {}, r.title)));
      }
      if (onSelect) { row.style.cursor = 'pointer'; row.addEventListener('click', () => onSelect(r)); }
      canvas.append(row);
    }
    const tx = (Math.round((today - min) / DAY) + 0.5) * dayW;
    canvas.append(h('div', { class: 'gantt__today', style: { left: `${tx}px` } }, h('span', {}, 'Today')));
    if (first) { scroll.scrollLeft = Math.max(0, tx - avail * 0.3); first = false; }
  }
  new ResizeObserver(layout).observe(scroll);
  const srList = h('div', { class: 'sr-only' }, h('p', {}, 'Timeline as a list:'), renderTimelineList(timeline));
  return h('div', {}, srList, root, h('div', { class: 'gantt__legend', 'aria-hidden': 'true' },
    h('span', {}, h('i', { class: 'lg lg--done' }), 'Complete'),
    h('span', {}, h('i', { class: 'lg lg--prog grad' }), 'In progress'),
    h('span', {}, h('i', { class: 'lg lg--up' }), 'Upcoming'),
    h('span', {}, h('i', { class: 'lg lg--ms' }), 'Milestone')));
}

// ── Activity log ──
export function activityEntries(items) {
  const entries = [];
  for (const it of items) {
    for (const v of it.versions) entries.push({ at: v.createdAt, kind: 'version', item: it, v });
    for (const r of it.responses) entries.push({ at: r.createdAt, kind: 'response', item: it, r });
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}
export const RESPONSE_VERB = {
  approved: 'signed off', changes: 'requested changes to', feedback: 'sent feedback on',
  provided: 'sent input for', comment: 'commented on', reopen: 'asked for more on',
};
export const RESPONSE_SHORT = {
  approved: 'Signed off', changes: 'Requested changes', feedback: 'Feedback', provided: 'Sent input', comment: 'Comment', reopen: 'Asked for more',
};

export function fileLinks(atts) {
  if (!atts?.length) return null;
  return h('ul', { class: 'files' }, atts.map((a) => h('li', {},
    h('a', { href: `${a.url}?download=1` }, icon('file'), a.filename, h('span', { class: 'muted' }, ` · ${fmtSize(a.size)}`)))));
}
