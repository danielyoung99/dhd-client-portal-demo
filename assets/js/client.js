import {
  $, h, api, upload, toast, icon, gradBars, thumb, renderPreview, renderGantt, renderTimelineList,
  statusPill, duePill, statusText, ASK, avatar, fmtDay, fmtDayLong, fmtStamp, relDays, daysUntil, versionKind, fmtSize,
  activityEntries, RESPONSE_VERB, RESPONSE_SHORT, fileLinks, trapFocus, cuPill, stageDates, initials, parseDay, todayStr,
} from './common.js';

const slug = location.pathname.split('/')[2];
const base = `/p/${slug}`;
const app = $('#app');
const NAME_KEY = 'dhd-portal-name';
const VIEW_KEY = 'dhd-portal-stage-view';

let state = null;
let setView = null;
let filter = 'all';

async function load() {
  try {
    state = await api(`${base}/api/state`);
    document.title = `${state.portal.project} · ${state.portal.client} · DHD`;
    renderApp();
    route();
  } catch (e) {
    if (e.status === 401) renderGate();
    else app.replaceChildren(h('main', { class: 'section' }, h('p', { class: 'error', role: 'alert' }, e.message)));
  }
}

const person = (id) => state.team.find((m) => m.id === id);
const needsYou = (i) => i.status === 'awaiting';
const sortAsks = (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');

// ───────────────────────── Password gate ─────────────────────────
function renderGate() {
  document.title = 'Client portal · DHD';
  const err = h('p', { class: 'error', id: 'pw-error', role: 'alert' });
  const input = h('input', { class: 'input', id: 'pw', type: 'password', name: 'password', autocomplete: 'current-password', required: true, placeholder: 'Password', 'aria-describedby': 'pw-error' });
  const btn = h('button', { class: 'btn btn--violet', type: 'submit' }, 'Open my project');
  const form = h('form', { class: 'gate__form', onsubmit: async (ev) => {
    ev.preventDefault();
    err.textContent = ''; input.removeAttribute('aria-invalid'); btn.disabled = true;
    try {
      await api(`${base}/api/login`, { method: 'POST', body: { password: input.value } });
      await load();
      $('#main')?.focus();
    } catch (e) { err.textContent = e.message; input.setAttribute('aria-invalid', 'true'); btn.disabled = false; input.select(); }
  } },
  h('label', { for: 'pw', class: 'sr-only' }, 'Password'),
  h('div', { class: 'gate__row' }, input, btn), err);

  app.replaceChildren(h('main', { class: 'gate on-ink', id: 'main' },
    h('div', { class: 'gate__gridlines', 'aria-hidden': 'true' }),
    h('div', { class: 'gate__top' }, h('img', { class: 'gate__logo', src: 'assets/img/dhd-logo-light-rgb.svg', alt: 'DHD' })),
    h('div', { class: 'gate__body reveal' },
      h('span', { class: 'label', style: { color: 'var(--paper-muted)' } }, 'Your project space'),
      h('h1', {}, 'Welcome. Enter your password to see your project.'),
      h('p', {}, 'You’ll find it in the email we sent with this link. Once you’re in, this browser will remember you.'),
      form),
    h('div', { class: 'gate__bars', 'aria-hidden': 'true' }, gradBars(2, 'grad--vignette'))));
  input.focus();
}

// ───────────────────────── Main app: one page, one row per stage ─────────────────────────
const openDone = new Set();   // completed stages the client has expanded, kept across refreshes

const isApproval = (r) => r.author === 'client' && ['approved', 'changes', 'feedback', 'provided'].includes(r.decision);
const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');

/** Status words the client sees, from ClickUp's or the tracker's tone. */
function stageStatus(st) {
  const t = st.status.tone;
  const blocked = t === 'paused' || /block/i.test(st.status.label || '');
  if (t === 'done') return { cls: 'done', text: st.done ? `Completed ${fmtDay(st.done)}` : 'Completed', ic: 'check' };
  if (blocked) return { cls: 'blocked', text: 'Blocked', ic: 'alert' };
  if (t === 'client') return { cls: 'you', text: 'Waiting on you', ic: 'hand' };
  if (t === 'progress') return { cls: 'progress', text: 'In progress', ic: 'clock' };
  return { cls: 'upcoming', text: 'Not started', ic: null };
}

/**
 * Every portal ends up with the same list of stages, whichever plan it runs from:
 * ClickUp stages first, then the project tracker's stage column, then timeline phases.
 */
function buildStages(tracker) {
  if (state.stages?.length) return state.stages;
  const rows = [...(tracker?.outstanding || []), ...(tracker?.completed || [])].filter((r) => r.stage);
  if (rows.length) {
    const names = [...new Set(rows.map((r) => r.stage))];
    const firstDue = (n) => rows.filter((r) => r.stage === n).map((r) => r.due || r.completedOn || '9999').sort()[0];
    names.sort((a, b) => firstDue(a).localeCompare(firstDue(b)));
    let current = false;
    return names.map((n) => {
      const mine = rows.filter((r) => r.stage === n);
      const allDone = mine.every((r) => r.done);
      const tone = allDone ? 'done' : current ? 'upcoming' : (current = true, 'progress');
      return { id: `tr-${n}`, title: n, explanation: '', deliverables: [], tracker: true,
        done: allDone ? mine.map((r) => r.completedOn).filter(Boolean).sort().at(-1) : null,
        status: { tone, label: tone } };
    });
  }
  const phases = state.timeline.filter((t) => t.kind === 'phase');
  return phases.map((p) => ({ ...p, explanation: p.description || '', deliverables: [],
    status: { tone: p.status === 'done' ? 'done' : p.status === 'in_progress' ? 'progress' : 'upcoming', label: p.status } }));
}

function renderApp() {
  const { portal, items, team } = state;
  const tracker = state.tracker?.ok || state.tracker?.outstanding?.length ? state.tracker : null;
  const stages = buildStages(tracker);
  const ids = new Set(stages.map((s) => s.id));
  const dhd = team.filter((m) => m.side === 'dhd');
  const theirs = team.filter((m) => m.side === 'client');
  const contact = dhd[0];
  const contactName = contact?.name || portal.contactName;
  const contactEmail = contact?.email || portal.contactEmail;
  const cuTasks = state.clickup?.tasks || [];
  const trackRows = [...(tracker?.outstanding || []), ...(tracker?.completed || [])];

  // What belongs to each stage: our files, what we need from the client, and what's been signed off.
  const contents = (st) => {
    const mine = items.filter((it) => (st ? it.phaseId === st.id : !ids.has(it.phaseId)));
    const files = mine.filter((it) => it.versions.length);
    const uploads = mine.filter((it) => !it.versions.length && it.ask === 'input');
    const tasks = st ? cuTasks.filter((t) => t.status.tone === 'client' && `cu-${t.parent}` === st.id) : [];
    const rows = st ? trackRows.filter((r) => r.stage === st.title) : trackRows.filter((r) => !r.stage || !stages.some((s) => s.title === r.stage));
    const asks = rows.filter((r) => !r.done && r.side === 'client').sort(byDue);
    const record = [
      ...mine.flatMap((it) => it.responses.filter(isApproval).map((r) => ({ at: r.createdAt, it, r }))),
      ...rows.filter((r) => r.done).map((r) => ({ at: r.completedOn || '', row: r })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    return { files, uploads, tasks, asks, record };
  };

  const done = stages.filter((s) => s.status.tone === 'done').length;
  const liveIdx = stages.findIndex((x) => ['progress', 'client', 'paused'].includes(x.status.tone));
  const here = liveIdx >= 0 ? liveIdx : stages.findIndex((x) => x.status.tone !== 'done');
  const needCount = items.filter(needsYou).length
    + cuTasks.filter((t) => t.status.tone === 'client').length
    + trackRows.filter((r) => !r.done && r.side === 'client').length;

  const top = h('header', { class: 'adm-top on-ink' },
    h('span', { class: 'adm-top__home' }, h('img', { src: 'assets/img/dhd-logo-light-rgb.svg', alt: 'DHD' }), h('span', {}, portal.client)),
    state.preview ? null : h('button', { class: 'btn btn--ghost btn--sm', onclick: logout }, 'Sign out'));

  const peopleGroup = (label, people) => !people.length ? null : h('a', { class: 'dash-team__group', href: '#team' },
    h('span', { class: 'label' }, label),
    people.length ? h('span', { class: 'avatars' }, people.slice(0, 5).map((m) => avatar(m, 'avatar--sm')),
      people.length > 5 ? h('span', { class: 'avatar avatar--sm avatar--more' }, `+${people.length - 5}`) : null) : null,
    h('span', { class: 'sr-only' }, `: ${people.map((m) => m.name).join(', ') || 'to be added'}. See the team.`));

  const pct = stages.length ? Math.round((done / stages.length) * 100) : 0;
  const progressWords = !stages.length ? null
    : here < 0 ? `All ${stages.length} stages complete` : `Stage ${here + 1} of ${stages.length}`;
  const head = h('div', { class: 'dash-head' },
    h('h1', { class: 'dash-head__title' }, portal.project),
    team.length ? h('div', { class: 'dash-team' }, peopleGroup('DHD', dhd), peopleGroup(portal.client, theirs)) : null,
    stages.length ? h('div', { class: 'dash-prog' },
      h('div', { class: 'dash-prog__bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(stages.length), 'aria-valuenow': String(done),
        'aria-valuetext': `${done} of ${stages.length} stages complete`, 'aria-label': 'Project progress' },
        h('span', { class: 'dash-prog__fill', style: { width: `${pct}%` } })),
      h('p', { class: 'dash-prog__text' }, h('strong', {}, progressWords),
        h('span', { class: 'muted' }, ` · ${done} of ${stages.length} complete`))) : null,
    h('div', { class: 'dash-head__meta' },
      needCount ? h('a', { class: 'pill pill--awaiting', href: '#needs-you', onclick: () => setView?.('list') }, icon('hand'), needCount === 1 ? '1 thing needs you' : `${needCount} things need you`)
        : h('span', { class: 'pill pill--approved' }, icon('check'), 'You’re all up to date'),
      tracker?.onTrack ? onTrackPill(tracker.onTrack) : null,
      tracker?.timelineDoc?.url ? h('a', { class: 'pill pill--link', href: '#doc/timeline' }, icon('file'), 'Project timeline') : null,
      contactName ? h('span', { class: 'muted small' }, 'Questions? ', contactEmail ? h('a', { href: `mailto:${contactEmail}` }, `Talk to ${contactName}`) : `Talk to ${contactName}`) : null),
    state.clickup ? syncNote(state.clickup) : null);

  const ask = { contactName, contactEmail };
  let firstAskMarked = false;
  const markFirst = (node, has) => { if (has && !firstAskMarked) { node.id = 'needs-you'; firstAskMarked = true; } return node; };

  // Invoices sit between stages: each says only when it was, or will be, sent.
  const invoices = state.invoices || [];
  const invoicesAt = (where, id) => invoices.filter((v) => v[where] === id).map(invoiceRow);
  const list = h('ol', { class: 'srows', 'aria-label': 'Project stages' }, stages.map((st, i) => {
    const c = contents(st);
    const hasAsk = c.uploads.some(needsYou) || c.files.some(needsYou) || c.tasks.length || c.asks.length;
    return [invoicesAt('before', st.id), markFirst(stageRow(st, i, c, { here: i === here, ask }), hasAsk), invoicesAt('after', st.id)];
  }));

  // List or timeline: the timeline only appears once the stages have dates.
  const spans = stageSpans(stages);
  const hasDates = spans.some(Boolean);
  const viewHost = h('div', { class: 'dash-view' });
  const seg = hasDates ? h('div', { class: 'segmented dash-seg', role: 'group', 'aria-label': 'Show the stages as' },
    [['list', 'List'], ['timeline', 'Timeline']].map(([v, l]) => h('button', { type: 'button', dataset: { v }, onclick: () => setView(v) }, l))) : null;
  const pick = (st) => {
    setView('list');
    if (st.status?.tone === 'done') openDone.add(st.id);
    const row = document.getElementById(`st-${st.id}`)?.closest('.srow');
    if (row?.tagName === 'DETAILS') row.open = true;
    row?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  setView = (v) => {
    if (!hasDates) v = 'list';
    localStorage.setItem(VIEW_KEY, v);
    seg?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    viewHost.replaceChildren(v === 'timeline' ? stageGantt(stages, spans, here, pick, invoices) : list);
  };
  setView(localStorage.getItem(VIEW_KEY) === 'timeline' ? 'timeline' : 'list');
  const other = contents(null);
  const otherHas = other.files.length || other.uploads.length || other.asks.length || other.record.length;
  const otherRow = otherHas ? markFirst(stageRow({ id: 'other', title: stages.length ? 'Other files and requests' : 'Files and requests', explanation: stages.length ? 'Shared with you outside a particular stage.' : '', deliverables: [], status: null }, -1, other, { ask }),
    other.uploads.some(needsYou) || other.files.some(needsYou) || other.asks.length) : null;

  const teamSec = h('section', { class: 'dash-teamsec', id: 'team', 'aria-labelledby': 'team-title', tabindex: '-1' },
    h('h2', { id: 'team-title', class: 'srow__h' }, 'The people on this project'),
    team.length ? h('div', { class: 'team' },
      dhd.length ? teamGroup('From DHD', dhd, 'dhd') : null,
      theirs.length ? teamGroup(`From ${portal.client}`, theirs, 'client') : null)
      : h('p', { class: 'muted' }, 'We’ll add the team here soon.'));

  const main = h('main', { class: 'adm-main dash', id: 'main', tabindex: '-1' },
    portal.intro ? h('p', { class: 'dash-intro' }, portal.intro) : null,
    stages.length ? [seg, viewHost] : null,
    otherRow ? h('div', { class: 'srows' }, otherRow) : null,
    !stages.length && !otherRow ? h('div', { class: 'empty' }, h('p', { class: 'muted' }, 'Your project plan will appear here soon.')) : null,
    teamSec);

  const footer = h('footer', { class: 'foot' },
    h('img', { src: 'assets/img/dhd-logo-full-color-rgb.svg', alt: 'DHD' }),
    h('p', { class: 'small' }, 'Real people shape real brands.'));

  app.replaceChildren(...[
    h('a', { class: 'skip', href: '#main', onclick: (e) => { e.preventDefault(); main.focus(); } }, 'Skip to content'),
    state.preview ? h('div', { class: 'banner', role: 'note' }, 'Preview: you’re viewing this as DHD, so responses are switched off.') : null,
    top, head, main, footer].filter(Boolean));
}

/** One stage: number, title, what it is, its status, then the files, requests and sign-offs inside it. */
function stageRow(st, i, c, { here, ask }) {
  const s = st.status ? stageStatus(st) : null;
  if (here && s?.cls === 'upcoming') s.text = 'Up next';
  const isDone = st.status?.tone === 'done';
  const hid = `st-${st.id}`;
  const bits = [
    c.files.length && `${c.files.length} file${c.files.length > 1 ? 's' : ''}`,
    c.record.length && `${c.record.length} sign-off${c.record.length > 1 ? 's' : ''}`,
  ].filter(Boolean).join(' · ');

  const header = [
    h('span', { class: `srow__n${isDone ? ' is-done' : ''}`, 'aria-hidden': 'true' }, i < 0 ? icon('file') : String(i + 1)),
    h('div', { class: 'srow__titles' },
      h('h2', { class: 'srow__title', id: hid }, i >= 0 ? h('span', { class: 'sr-only' }, `Stage ${i + 1}: `) : null, st.title),
      st.explanation ? h('p', { class: 'srow__desc' }, st.explanation) : null,
      isDone && bits ? h('p', { class: 'srow__count muted small' }, bits) : null),
    h('div', { class: 'srow__side' },
      here ? h('span', { class: 'pill pill--here' }, 'We’re here') : null,
      s ? h('span', { class: `spill spill--${s.cls}` }, s.ic ? icon(s.ic) : null, s.text) : null,
      isDone ? h('span', { class: 'srow__chev', 'aria-hidden': 'true' }, icon('arrow')) : null),
  ];

  const requests = [
    ...c.uploads.map((it) => requestCard({ title: it.title, text: it.description, due: it.dueDate, href: `#item/${it.id}`,
      cta: it.status === 'awaiting' ? 'Upload' : 'View what you sent', done: it.status !== 'awaiting' })),
    ...c.tasks.map((t) => requestCard({ title: t.title, text: t.description, due: t.due, ...ask })),
    ...c.asks.map((r) => requestCard({ title: r.title, text: r.notes, due: r.due, href: r.link, external: !!r.link, cta: r.link ? 'Open' : null, ...ask })),
  ];

  const body = h('div', { class: 'srow__body' },
    st.deliverables?.length && !isDone ? h('p', { class: 'srow__get muted small' }, 'What you’ll get: ', st.deliverables.join(', ')) : null,
    c.files.length ? h('div', { class: 'srow__block' },
      h('h3', { class: 'srow__h label' }, 'From us'),
      h('ul', { class: 'sfiles' }, c.files.map((it) => h('li', {}, fileTile(it))))) : null,
    requests.length ? h('div', { class: 'srow__block' },
      h('h3', { class: 'srow__h label' }, 'From you'),
      h('ul', { class: 'sreqs' }, requests.map((r) => h('li', {}, r)))) : null,
    c.record.length ? h('div', { class: 'srow__block' },
      h('h3', { class: 'srow__h label' }, 'Signed off'),
      h('ol', { class: 'srec' }, c.record.map(recordLine))) : null,
    st.video ? h('a', { class: 'srow__more', href: `#stage/${st.id}` }, icon('play'), 'Watch the video about this stage') : null);
  const hasBody = body.children.length > 0;

  if (isDone) {
    const d = h('details', { class: 'srow srow--done', open: openDone.has(st.id) || null, 'aria-labelledby': hid },
      h('summary', { class: 'srow__head' }, header), hasBody ? body : h('div', { class: 'srow__body' }, h('p', { class: 'muted small' }, 'Nothing was shared in this stage.')));
    d.addEventListener('toggle', () => (d.open ? openDone.add(st.id) : openDone.delete(st.id)));
    return h('li', { class: 'srow-li' }, d);
  }
  const tone = s?.cls || 'other';
  return h(i < 0 ? 'section' : 'li', { class: `srow-li` },
    h('section', { class: `srow srow--${tone}${here ? ' is-current' : ''}`, 'aria-labelledby': hid, 'aria-current': here ? 'step' : null },
      h('div', { class: 'srow__head' }, header), hasBody ? body : null));
}

/** A deliverable: a small preview and what it needs. Opens the full view inside the portal. */
function fileTile(it) {
  const v = it.versions.at(-1);
  const k = versionKind(v);
  const needs = needsYou(it);
  return h('a', { class: `sfile${needs ? ' is-needed' : ''}`, href: `#item/${it.id}` },
    h('span', { class: 'sfile__thumb', 'aria-hidden': 'true' }, thumb(it)),
    h('span', { class: 'sfile__body' },
      h('span', { class: 'sfile__name' }, it.title),
      h('span', { class: 'sfile__meta' }, `${k.label} · version ${v.number}`),
      needs ? h('span', { class: 'sfile__cta' }, ASK[it.ask].cta, icon('arrow')) : it.ask === 'info' ? null : statusPill(it)));
}

/** Something we need from the client: what, by when, and where to send it. */
function requestCard({ title, text, due, href, external, cta, done, contactName, contactEmail }) {
  const late = !done && due && daysUntil(due) < 0;
  const link = href || (contactEmail ? `mailto:${contactEmail}?subject=${encodeURIComponent(title)}` : null);
  const label = cta || (href ? 'Upload' : contactName ? `Send to ${contactName.split(' ')[0]}` : 'Send to us');
  const foot = link ? h('a', { class: 'sreq__go', href: link, ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) },
    h('span', {}, label), external ? h('span', { class: 'sr-only' }, ' (opens in a new tab)') : null, icon(external ? 'external' : 'arrow')) : null;
  return h('div', { class: `sreq${done ? ' is-done' : ''}` },
    h('div', { class: 'sreq__top' },
      h('span', { class: 'sreq__icon', 'aria-hidden': 'true' }, icon(done ? 'check' : 'upload')),
      h('div', {},
        h('h4', { class: 'sreq__title' }, title),
        text ? h('p', { class: 'sreq__text' }, text) : null,
        due && !done ? h('p', { class: `sreq__due${late ? ' is-late' : ''}` }, icon(late ? 'alert' : 'clock'), late ? `Overdue · was due ${fmtDay(due)}` : `By ${fmtDay(due)} (${relDays(due)})`) : null)),
    foot);
}

/** One line in a stage's sign-off record: who, what, when, with the reference for approvals. */
function recordLine(e) {
  if (e.row) {
    return h('li', {}, h('span', { class: 'srec__mark', 'aria-hidden': 'true' }, icon('check')),
      h('span', {}, h('strong', {}, e.row.title), h('span', { class: 'muted' }, ` · done${e.row.owner ? ` by ${ownerText(e.row, state.portal.client)}` : ''}`)),
      e.row.completedOn ? h('time', { datetime: e.row.completedOn }, fmtDay(e.row.completedOn)) : h('span', {}));
  }
  const { r, it } = e;
  return h('li', {}, h('span', { class: `srec__mark${r.decision === 'changes' ? ' is-changes' : ''}`, 'aria-hidden': 'true' }, icon(r.decision === 'changes' ? 'pen' : 'check')),
    h('span', {},
      h('strong', {}, r.name), ` ${RESPONSE_VERB[r.decision]} `, h('a', { href: `#item/${it.id}` }, it.title),
      r.versionNumber ? h('span', { class: 'muted' }, ` (version ${r.versionNumber})`) : null,
      r.comment ? h('q', { class: 'srec__quote' }, r.comment) : null,
      r.decision === 'approved' ? h('span', { class: 'ref' }, `Reference ${r.id}`) : null),
    h('time', { datetime: r.createdAt }, fmtStamp(r.createdAt)));
}

function onTrackPill(v) {
  const yes = /^(yes|y|on track|true)$/i.test(v), no = /^(no|n|behind|off track|false)$/i.test(v);
  return h('span', { class: `pill ${yes ? 'pill--approved' : no ? 'pill--overdue' : ''}` }, icon(yes ? 'check' : 'alert'),
    yes ? 'On track' : no ? 'Running behind' : `On track: ${v}`);
}

/** Who has a tracker row, in plain words. */
const ownerText = (t, client) => (t.side === 'client' ? client : t.owner ? `DHD (${t.owner})` : 'DHD');

// ───────────────────────── Timeline view: the stages laid out week by week ─────────────────────────
const addDays = (s, n) => new Date(parseDay(s) + n * DAY_MS).toISOString().slice(0, 10);
const DAY_MS = 86400000;

/**
 * Each stage's start and end. ClickUp often only has a due or done date, so a stage
 * without a start begins the day after the one before it ends.
 */
function stageSpans(stages) {
  let prev = null;
  return stages.map((st) => {
    const end = st.due || st.done || null;
    let start = st.start || (prev ? addDays(prev, 1) : null) || (end ? addDays(end, -13) : null);
    if (end && start && start > end) start = end;
    if (end) prev = end;
    return start && end ? { start, end } : null;
  });
}

/** The dates in a stage the client should see on the chart: sign-offs, feedback and uploads. */
function stageMarks(st) {
  return state.items.filter((it) => it.phaseId === st.id && it.ask !== 'info').map((it) => {
    const doneAt = ['approved', 'received', 'changes'].includes(it.status) ? it.decidedAt?.slice(0, 10) : null;
    const date = doneAt || it.dueDate;
    if (!date) return null;
    const word = { approval: doneAt ? 'signed off' : 'sign-off due', feedback: doneAt ? 'feedback in' : 'feedback due', input: doneAt ? 'received' : 'due from you' }[it.ask];
    return { date, it, done: !!doneAt, label: `${it.title} ${word}` };
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
}

function stageGantt(stages, spans, here, onPick, invoices = []) {
  const today = todayStr();
  const dated = spans.filter(Boolean);
  const marks = stages.map(stageMarks);
  const all = [...dated.flatMap((s) => [s.start, s.end]), ...marks.flat().map((m) => m.date), ...invoices.map((v) => v.date), today].sort();
  // Start on the Monday of the first week, end on the Sunday of the last.
  const first = parseDay(all[0]), last = parseDay(all.at(-1));
  const min = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY_MS;
  const weeks = Math.ceil((last - min) / DAY_MS / 7) + 1;
  // Fit as much of the project as the page allows; narrower weeks get shorter labels.
  const narrow = innerWidth <= 700;
  const avail = Math.min(innerWidth - 2 * Math.min(96, Math.max(20, innerWidth * 0.05)), 1040) - (narrow ? 128 : 210) - 2;
  const WEEK_W = Math.max(narrow ? 64 : 54, Math.min(92, Math.floor(avail / weeks)));
  const compact = WEEK_W < 80;
  const x = (s) => ((parseDay(s) - min) / DAY_MS) * (WEEK_W / 7);
  const wd = (s, n) => new Date(min + (s * 7 + n) * DAY_MS);
  const short = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  const head = h('div', { class: 'sg__row sg__row--head' },
    h('div', { class: 'sg__label label' }, 'Stage'),
    h('div', { class: 'sg__weeks', style: { width: `${weeks * WEEK_W}px` } }, Array.from({ length: weeks }, (_, i) => {
      const mon = wd(i, 0), fri = wd(i, 4);
      const range = mon.getUTCMonth() === fri.getUTCMonth() ? `${mon.getUTCDate()}–${short(fri)}` : `${short(mon)}–${short(fri)}`;
      return h('div', { class: 'sg__week' }, h('span', {}, compact ? `Wk ${i + 1}` : `Week ${i + 1}`), h('span', {}, compact ? short(mon) : range));
    })));

  const rows = stages.map((st, i) => {
    const sp = spans[i];
    const s = stageStatus(st);
    const tone = st.status.tone === 'done' ? 'done' : s.cls;
    const bar = sp ? h('button', { type: 'button', class: `sg__bar sg__bar--${tone}${i === here ? ' is-current' : ''}`,
      style: { left: `${x(sp.start)}px`, width: `${Math.max(x(sp.end) - x(sp.start) + WEEK_W / 7, 18)}px` },
      onclick: () => onPick(st), 'aria-label': `${st.title}: ${fmtDay(sp.start)} to ${fmtDay(sp.end)}, ${s.text}. Show this stage.` },
      h('span', { class: 'sg__bar-title', 'aria-hidden': 'true' }, st.title),
      h('span', { class: 'sg__bar-dates', 'aria-hidden': 'true' }, `${short(new Date(parseDay(sp.start)))} – ${short(new Date(parseDay(sp.end)))}`)) : null;
    const ms = marks[i].map((m) => h('a', { class: `sg__mark${m.done ? ' is-done' : ''}`, href: `#item/${m.it.id}`, style: { left: `${x(m.date) + WEEK_W / 14}px` } },
      h('span', { class: `sg__dot sg__dot--${m.it.ask}`, 'aria-hidden': 'true' }),
      h('span', {}, m.label, h('span', { class: 'sg__mark-date' }, ` · ${fmtDay(m.date, { day: 'numeric', month: 'short' })}`))));
    return h('div', { class: `sg__row${i === here ? ' is-current' : ''}` },
      h('div', { class: 'sg__label' },
        h('span', { class: `srow__n${st.status.tone === 'done' ? ' is-done' : ''}`, 'aria-hidden': 'true' }, String(i + 1)),
        h('span', {}, h('strong', {}, st.title), h('span', { class: 'sg__status' }, s.text))),
      h('div', { class: 'sg__track', style: { width: `${weeks * WEEK_W}px` } },
        bar || h('span', { class: 'sg__nodates muted small', style: { left: '12px' } }, 'Dates to be confirmed'),
        ms.length ? h('div', { class: 'sg__marks' }, ms) : null));
  });

  if (invoices.length) {
    rows.push(h('div', { class: 'sg__row sg__row--inv' },
      h('div', { class: 'sg__label' }, h('span', { class: 'srow__n sg__inv-n', 'aria-hidden': 'true' }, icon('file')), h('span', {}, h('strong', {}, 'Invoices'))),
      h('div', { class: 'sg__track', style: { width: `${weeks * WEEK_W}px` } },
        h('div', { class: 'sg__marks' }, invoices.map((v) => {
          const sent = v.date <= today;
          return h('span', { class: `sg__mark${sent ? ' is-done' : ''}`, style: { left: `${x(v.date) + WEEK_W / 14}px` } },
            h('span', { class: 'sg__dot sg__dot--invoice', 'aria-hidden': 'true' }),
            h('span', {}, v.label || 'Invoice', h('span', { class: 'sg__mark-date' }, ` · ${sent ? 'sent' : 'to be sent'} ${fmtDay(v.date, { day: 'numeric', month: 'short' })}`)));
        })))));
  }
  const todayLine = h('div', { class: 'sg__today', style: { left: `${x(today) + WEEK_W / 14}px` }, 'aria-hidden': 'true' }, h('span', {}, 'Today'));
  const scroller = h('div', { class: 'sg__scroll', tabindex: '0', role: 'region', 'aria-label': 'Project timeline, scrolls sideways' },
    h('div', { class: 'sg__inner' }, head, rows, h('div', { class: 'sg__today-wrap' }, todayLine)));
  // Open at the start of the project, unless that would leave today out of view.
  requestAnimationFrame(() => { scroller.scrollLeft = Math.max(0, x(today) - (scroller.clientWidth - (narrow ? 128 : 210)) * 0.85); });

  const key = h('ul', { class: 'sg__key', 'aria-label': 'Key' },
    h('li', {}, h('i', { class: 'sg__sw sg__bar--done' }), 'Completed'),
    h('li', {}, h('i', { class: 'sg__sw sg__bar--progress' }), 'In progress'),
    h('li', {}, h('i', { class: 'sg__sw sg__bar--upcoming' }), 'Not started'),
    h('li', {}, h('i', { class: 'sg__dot sg__dot--approval' }), 'Sign-off due'),
    h('li', {}, h('i', { class: 'sg__dot sg__dot--approval is-done-key' }), 'Signed off'),
    h('li', {}, h('i', { class: 'sg__dot sg__dot--input' }), 'Something from you'),
    invoices.length ? h('li', {}, h('i', { class: 'sg__dot sg__dot--invoice' }), 'Invoice') : null,
    h('li', {}, h('i', { class: 'sg__key-today' }), 'Today'));
  const wrap = h('div', { class: 'sg' }, scroller, key);
  wrap.style.setProperty('--wk', `${WEEK_W}px`);
  return wrap;
}

/** An invoice between stages: just when it was, or will be, sent. */
function invoiceRow(v) {
  const sent = v.date <= todayStr();
  return h('li', { class: `srow-li sinv${sent ? ' is-sent' : ''}` },
    h('span', { class: 'sinv__mark', 'aria-hidden': 'true' }, icon('file')),
    h('span', { class: 'sinv__title' }, v.label || 'Invoice'),
    h('span', { class: 'sinv__date' }, sent ? `Sent ${fmtDay(v.date)}` : `To be sent ${fmtDay(v.date)}`));
}


/** A document shown full-size inside the portal, e.g. the tracker's latest timeline PDF. */
function openDoc(title, url, sub) {
  if (!overlay) lastFocus = document.activeElement;
  const closeBtn = h('button', { class: 'iconbtn', onclick: goBack }, icon('close'), h('span', { class: 'sr-only' }, 'Close and go back'));
  const heading = h('h2', { id: 'doc-title', tabindex: '-1', class: 'review__doc-title' }, title);
  const v = { kind: 'link', url, number: 1 };
  const k = versionKind(v);
  const node = h('div', { class: 'review', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'doc-title', dataset: { palette: state.portal.palette } },
    h('div', { class: 'review__bar' },
      h('div', { class: 'review__bar-title' }, closeBtn, heading, sub ? h('span', { class: 'muted small' }, sub) : null)),
    h('div', { class: 'review__body review__body--full' },
      h('div', { class: `review__stage${k.doc ? ' review__stage--doc' : ''}` }, renderPreview(v, title))));
  node.addEventListener('keydown', (e) => { if (e.key === 'Escape') goBack(); else trapFocus(node, e); });
  if (overlay) { node.style.animation = 'none'; overlay.replaceWith(node); } else document.body.append(node);
  overlay = node;
  document.body.style.overflow = 'hidden';
  app.inert = true;
  heading.focus({ preventScroll: true });
}

function teamGroup(title, people, side) {
  return h('section', { class: 'panel', 'aria-labelledby': `team-${side}` },
    h('h3', { id: `team-${side}`, class: 'panel__title' }, title),
    h('ul', { class: 'people' }, people.map((m) => h('li', { class: 'person' },
      avatar(m),
      h('div', { class: 'person__body' },
        h('span', { class: 'person__name' }, m.name),
        m.role ? h('span', { class: 'person__role' }, m.role) : null,
        m.approver ? h('span', { class: 'pill pill--ask', style: { marginTop: '4px' } }, icon('pen'), 'Signs off work') : null,
        m.email || m.phone ? h('span', { class: 'person__links' },
          m.email ? h('a', { href: `mailto:${m.email}` }, m.email) : null,
          m.phone ? h('a', { href: `tel:${m.phone.replace(/\s/g, '')}` }, m.phone) : null) : null)))));
}

const fmtAgo = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} hr ago` : fmtStamp(iso);
};
/** Reassures the client that the plan they're looking at is the one we work from. */
function syncNote(cu) {
  if (!cu) return null;
  return h('p', { class: 'synced', style: { marginBottom: '18px' } }, h('i', { class: 'live-dot', 'aria-hidden': 'true' }),
    cu.ok === false ? 'Showing our plan as it was last time we could reach it.' : 'Live from our project plan',
    cu.fetchedAt ? ` · updated ${fmtAgo(cu.fetchedAt)}` : '');
}

const stepsText = (st) => {
  if (!st.steps?.length) return null;
  const n = st.steps.filter((x) => x.status.tone === 'done').length;
  return `${n} of ${st.steps.length} step${st.steps.length > 1 ? 's' : ''} done`;
};

const nFiles = (st) => state.items.filter((it) => it.phaseId === st.id && it.versions.length).length;

function openStage(st) {
  const stages = state.stages;
  const i = stages.indexOf(st);
  const fresh = !overlay;
  if (fresh) lastFocus = document.activeElement;
  const closeBtn = h('button', { class: 'iconbtn', onclick: goBack }, icon('close'), h('span', { class: 'sr-only' }, 'Close and go back'));
  const step = (d) => {
    const to = stages[i + d];
    return to ? h('a', { class: 'btn btn--ghost btn--sm', href: `#stage/${to.id}` },
      d < 0 ? 'Previous' : 'Next', h('span', { class: 'sr-only' }, ` stage: ${to.title}`), d > 0 ? icon('arrow') : null) : null;
  };
  const heading = h('h2', { id: 'stage-title', tabindex: '-1', class: 'stage-detail__title' }, st.title);
  const video = st.video
    ? renderPreview(st.video.kind === 'file' ? { ...st.video, kind: 'file', number: 1 } : { kind: 'link', url: st.video.url, number: 1 }, `${st.title}: video`)
    : h('div', { class: 'stage-video-empty grad' },
      h('span', { class: 'label' }, `Stage ${String(i + 1).padStart(2, '0')}`),
      h('p', {}, 'A short video about this stage is on its way.'));
  // Files DHD has shared for this stage open here, in place of the video, so clients never leave the portal.
  const files = state.items.filter((it) => it.phaseId === st.id && it.versions.length);
  const stageEl = h('div', { class: 'review__stage review__stage--video' }, video);
  const fileBtns = [];
  const show = (it) => {
    const v = it?.versions.at(-1);
    const k = v && versionKind(v);
    stageEl.className = `review__stage ${k && (k.doc || k.type === 'pdf') ? 'review__stage--doc' : 'review__stage--video'}`;
    stageEl.replaceChildren(v ? renderPreview(v, it.title) : video);
    fileBtns.forEach((b) => b.setAttribute('aria-pressed', String(b._item === it)));
    if (videoBtn) videoBtn.setAttribute('aria-pressed', String(!it));
  };
  const fileRow = (it) => {
    const k = versionKind(it.versions.at(-1));
    const b = h('button', { class: 'stage-file', type: 'button', 'aria-pressed': 'false', onclick: () => show(it) },
      h('span', { class: 'stage-file__icon', 'aria-hidden': 'true' }, icon('file')),
      h('span', {}, h('span', { class: 'stage-file__name' }, it.title), h('span', { class: 'stage-file__meta' }, k.label)),
      h('span', { class: 'stage-file__go' }, 'View'));
    b._item = it;
    fileBtns.push(b);
    return h('li', {}, b);
  };
  const videoBtn = files.length ? h('button', { class: 'stage-file', type: 'button', 'aria-pressed': 'true', onclick: () => show(null) },
    h('span', { class: 'stage-file__icon', 'aria-hidden': 'true' }, icon('play')),
    h('span', {}, h('span', { class: 'stage-file__name' }, st.video ? 'Stage video' : 'About this stage'), h('span', { class: 'stage-file__meta' }, st.video ? 'Video' : 'Overview')),
    h('span', { class: 'stage-file__go' }, 'View')) : null;
  const empty = !st.explanation && !st.deliverables.length && !files.length && !st.steps?.length;
  const panel = h('div', { class: 'review__panel' },
    h('div', { class: 'stack' },
      h('div', { class: 'ask__pills' }, cuPill(st.status), h('span', { class: 'stage__date' }, stageDates(st, 'Dates to be confirmed'))),
      heading),
    st.explanation ? h('section', { class: 'stack', 'aria-labelledby': 'st-what' },
      h('h3', { id: 'st-what', class: 'stage-detail__h' }, 'What happens'),
      h('p', { style: { whiteSpace: 'pre-wrap' } }, st.explanation)) : null,
    st.steps?.length ? h('section', { class: 'stack', 'aria-labelledby': 'st-steps' },
      h('h3', { id: 'st-steps', class: 'stage-detail__h' }, `Steps · ${stepsText(st)}`),
      h('ul', { class: 'steps' }, st.steps.map((x) => h('li', { class: x.status.tone === 'done' ? 'is-done' : '' },
        h('span', { class: 'todo__mark', 'aria-hidden': 'true' }, x.status.tone === 'done' ? icon('check') : null),
        h('span', { class: 'steps__title' }, x.title),
        h('span', { class: 'steps__side' }, cuPill(x.status), stageDates(x, '') ? h('span', { class: 'muted small' }, stageDates(x, '')) : null))))) : null,
    st.deliverables.length ? h('section', { class: 'stack', 'aria-labelledby': 'st-get' },
      h('h3', { id: 'st-get', class: 'stage-detail__h' }, 'What you’ll get'),
      h('ul', { class: 'deliverables' }, st.deliverables.map((d) => h('li', {}, icon('check'), h('span', {}, d))))) : null,
    files.length ? h('section', { class: 'stack', 'aria-labelledby': 'st-files' },
      h('h3', { id: 'st-files', class: 'stage-detail__h' }, 'Files from this stage'),
      h('ul', { class: 'stage-files' }, h('li', {}, videoBtn), files.map(fileRow)),
      h('p', { class: 'muted small' }, 'Choose a file to view it here. To give feedback or sign off, open it from the stage on your project page.')) : null,
    empty ? h('p', { class: 'muted' }, 'We’ll add more about this stage soon. In the meantime, ask us anything.') : null,
    st.presenter ? h('div', { class: 'presenter' },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(st.presenter.name)),
      h('div', {}, h('div', { class: 'muted small' }, st.video ? 'In the video' : 'Your guide for this stage'),
        h('strong', { style: { fontWeight: 500 } }, st.presenter.name), st.presenter.role ? h('span', { class: 'muted' }, `, ${st.presenter.role}`) : null)) : null,
    st.status.tone === 'client' ? h('div', { class: 'callout' }, icon('hand'), h('p', {}, 'This stage needs something from you. You’ll find it under the stage on your project page, or get in touch.')) : null,
    h('div', { class: 'row-actions stage-detail__nav' }, step(-1), step(1)));

  const node = h('div', { class: 'review', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'stage-title', dataset: { palette: state.portal.palette } },
    h('div', { class: 'review__bar' },
      h('div', { class: 'review__bar-title' }, closeBtn, h('span', { class: 'muted small' }, `Stage ${i + 1} of ${stages.length}`))),
    h('div', { class: 'review__body' }, stageEl, panel));
  node.addEventListener('keydown', (e) => { if (e.key === 'Escape') goBack(); else trapFocus(node, e); });
  if (overlay) { node.style.animation = 'none'; overlay.replaceWith(node); } else document.body.append(node);
  overlay = node;
  document.body.style.overflow = 'hidden';
  app.inert = true;
  heading.focus({ preventScroll: true });
}

async function logout() {
  await api(`${base}/api/logout`, { method: 'POST' }).catch(() => {});
  history.replaceState(null, '', location.pathname);
  renderGate();
}

// ───────────────────────── Item overlay ─────────────────────────
let overlay = null;
let lastFocus = null;

function route() {
  if (!state) return;
  const m = /^#item\/(.+)$/.exec(location.hash);
  if (m) {
    const item = state.items.find((i) => i.id === m[1]);
    if (item) return openItem(item);
  }
  if (location.hash === '#doc/timeline' && state.tracker?.timelineDoc?.url) {
    const d = state.tracker.timelineDoc;
    return openDoc(d.title, d.url, d.version);
  }
  const sm = /^#stage\/(.+)$/.exec(location.hash);
  if (sm) {
    const st = state.stages?.find((x) => x.id === sm[1]);
    if (st) return openStage(st);
  }
  const t = location.hash.slice(1);
  closeOverlay();
  // Links inside the page (#team, #needs-you) still need to land when an overlay was open.
  if (t) document.getElementById(t)?.scrollIntoView({ block: 'start' });
}
window.addEventListener('hashchange', route);
const goBack = () => { history.pushState('', '', location.pathname); route(); };

function closeOverlay() {
  if (!overlay) return;
  overlay.remove(); overlay = null;
  document.body.style.overflow = '';
  app.inert = false;
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}

function openItem(item, versionId) {
  const latest = item.versions.at(-1);
  const v = item.versions.find((x) => x.id === versionId) || latest;
  const isLatest = !v || v.id === latest.id;
  const fresh = !overlay;
  if (fresh) lastFocus = document.activeElement;
  const phase = (state.stages || state.timeline).find((t) => t.id === item.phaseId);
  const who = person(item.approverId);
  const k = v ? versionKind(v) : null;

  const closeBtn = h('button', { class: 'iconbtn', onclick: goBack }, icon('close'), h('span', { class: 'sr-only' }, 'Close and go back'));
  const action = !v ? null : v.kind === 'link'
    ? h('a', { class: 'btn btn--ghost btn--sm', href: v.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open', icon('external'), h('span', { class: 'sr-only' }, '(opens in a new tab)'))
    : h('a', { class: 'btn btn--ghost btn--sm', href: `${v.url}?download=1` }, icon('download'), 'Download');

  const heading = h('h2', { id: 'item-title', tabindex: '-1', style: { fontSize: 'clamp(1.7rem, 2.4vw, 2.3rem)' } }, item.title);
  const panel = h('div', { class: 'review__panel' },
    h('div', { class: 'stack' },
      h('div', { class: 'ask__pills' }, statusPill(item), duePill(item)),
      heading,
      item.description ? h('p', { style: { whiteSpace: 'pre-wrap' } }, item.description) : null),
    item.ask !== 'info' && item.status === 'awaiting' ? h('div', { class: 'callout' }, icon(ASK[item.ask].icon),
      h('p', {}, h('strong', { style: { fontWeight: 500 } }, ASK[item.ask].need), '. ',
        who ? `We need this from ${who.name}${who.role ? ` (${who.role})` : ''}` : 'We need this from you',
        item.dueDate ? ` by ${fmtDayLong(item.dueDate)}.` : '.')) : null,
    h('dl', { class: 'meta-list' },
      phase ? [h('dt', {}, 'Stage'), h('dd', {}, phase.title)] : null,
      v ? [h('dt', {}, 'Version'), h('dd', {}, `${v.number} of ${item.versions.length}${isLatest ? ' (latest)' : ''}`)] : null,
      v ? [h('dt', {}, 'Shared'), h('dd', {}, fmtStamp(v.createdAt))] : null,
      v?.kind === 'file' ? [h('dt', {}, 'File'), h('dd', {}, `${v.filename} · ${fmtSize(v.size)}`)] : null),
    v?.note ? h('div', { class: 'msg msg--dhd', style: { borderBottom: 0, paddingTop: 0 } }, h('span', { class: 'muted small' }, `A note from DHD on version ${v.number}`), h('p', { class: 'msg__body' }, v.note)) : null,
    item.versions.length > 1 ? h('div', { class: 'stack', role: 'group', 'aria-label': 'Versions' }, h('span', { class: 'legend' }, 'Versions'),
      h('div', { class: 'versions' }, item.versions.map((x) => h('button', { 'aria-pressed': String(x.id === v.id), onclick: () => openItem(item, x.id) }, `Version ${x.number}`)))) : null,
    responseBlock(item, v, isLatest),
    historyBlock(item));

  const node = h('div', { class: 'review', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'item-title', dataset: { palette: state.portal.palette } },
    h('div', { class: 'review__bar' },
      h('div', { class: 'review__bar-title' }, closeBtn, k ? h('span', { class: 'muted small' }, `${k.label} · version ${v.number}`) : h('span', { class: 'muted small' }, ASK[item.ask].need)),
      action),
    h('div', { class: `review__body${v ? '' : ' review__body--solo'}` },
      v ? h('div', { class: `review__stage${k.doc || k.type === 'pdf' ? ' review__stage--doc' : ''}` }, renderPreview(v, item.title)) : null,
      panel));
  node.addEventListener('keydown', (e) => { if (e.key === 'Escape') goBack(); else trapFocus(node, e); });

  if (overlay) { node.style.animation = 'none'; overlay.replaceWith(node); } else document.body.append(node);
  overlay = node;
  document.body.style.overflow = 'hidden';
  app.inert = true;
  if (fresh) heading.focus();
}

/** The response area changes with what we've asked for. */
function responseBlock(item, v, isLatest) {
  if (item.ask === 'approval' && !isLatest) {
    return h('div', { class: 'callout callout--soft' }, icon('clock'),
      h('div', { class: 'stack' }, h('p', {}, `You’re looking at an earlier version (${v.number}). Sign-off and feedback apply to the latest version.`),
        h('div', {}, h('button', { class: 'btn btn--sm', onclick: () => openItem(item) }, `Go to version ${item.versions.at(-1).number}`))));
  }
  const decided = item.responses.filter((r) => r.author === 'client' && ['approved', 'changes', 'feedback', 'provided'].includes(r.decision)).at(-1);

  if (item.ask === 'info') return commentForm(item, v, 'Questions or comments?', 'If anything here raises a question, ask away. The team will see it straight away.');

  if (item.status === 'approved') {
    return h('div', { class: 'stack', style: { gap: '20px' } }, receipt(decided), commentForm(item, v, 'Add a comment'));
  }
  if (item.status === 'received') {
    const again = item.ask === 'input' ? 'Send something else' : 'Add more feedback';
    return h('div', { class: 'stack', style: { gap: '20px' } },
      h('div', { class: 'callout', style: { background: 'var(--tint-green)' } }, icon('check'),
        h('p', {}, h('strong', { style: { fontWeight: 500 } }, item.ask === 'input' ? 'Thank you, we’ve got it.' : 'Thank you for your feedback.'),
          ` Sent by ${decided.name}, ${fmtStamp(decided.createdAt)}.`)),
      responseForm(item, v, { collapsed: again }));
  }
  return h('div', { class: 'stack', style: { gap: '16px' } },
    item.status === 'changes' ? h('div', { class: 'callout callout--pink' }, icon('pen'),
      h('p', {}, `${decided.name} asked for changes on ${fmtStamp(decided.createdAt)}. We’ll share an updated version here. You can still sign off this version or add more notes.`)) : null,
    responseForm(item, v));
}

function receipt(r) {
  return h('div', { class: 'receipt', dataset: { palette: state.portal.palette } },
    h('div', { class: 'receipt__stripe grad', 'aria-hidden': 'true' }),
    h('span', { class: 'label' }, `Signed off · version ${r.versionNumber}`),
    h('h3', {}, `Signed off by ${r.name}`),
    h('p', {}, fmtStamp(r.createdAt)),
    r.comment ? h('p', { class: 'muted', style: { whiteSpace: 'pre-wrap' } }, `“${r.comment}”`) : null,
    h('span', { class: 'label' }, `Reference ${r.id}`));
}

/** "Who's responding?" — pick from the client team, or type a name. */
function responderField(item, uid) {
  const theirs = state.team.filter((m) => m.side === 'client');
  const remembered = localStorage.getItem(NAME_KEY) || '';
  const approver = person(item.approverId);
  const nameInput = h('input', { class: 'input', id: `${uid}-name`, name: 'name', autocomplete: 'name', value: remembered });
  if (!theirs.length) {
    return { el: h('div', { class: 'field' }, h('label', { for: `${uid}-name`, class: 'legend' }, 'Your name'), nameInput), value: () => nameInput.value.trim() };
  }
  const known = theirs.find((m) => m.name === remembered) || (!remembered && approver) || null;
  const select = h('select', { class: 'select', id: `${uid}-who`, name: 'who' },
    theirs.map((m) => h('option', { value: m.name }, `${m.name}${m.role ? `, ${m.role}` : ''}`)),
    h('option', { value: '__other' }, 'Someone else'));
  select.value = known ? known.name : remembered ? '__other' : theirs[0].name;
  if (select.value !== '__other') nameInput.value = '';
  const otherWrap = h('div', { class: 'field' }, h('label', { for: `${uid}-name`, class: 'legend' }, 'Your name'), nameInput);
  const note = h('p', { class: 'hint', 'aria-live': 'polite' });
  const sync = () => {
    otherWrap.hidden = select.value !== '__other';
    note.textContent = item.ask === 'approval' && approver && select.value !== approver.name
      ? `${approver.name} is listed as signing this off. You can still respond, and we’ll record your name.` : '';
  };
  select.addEventListener('change', () => { sync(); if (select.value === '__other') nameInput.focus(); });
  sync();
  return {
    el: h('div', { class: 'stack' }, h('div', { class: 'field' }, h('label', { for: `${uid}-who`, class: 'legend' }, 'Who’s responding?'), select), otherWrap, note),
    value: () => (select.value === '__other' ? nameInput.value.trim() : select.value),
  };
}

let formSeq = 0;
function responseForm(item, v, { collapsed } = {}) {
  const uid = `f${++formSeq}`;
  const ask = item.ask;
  let choice = ask === 'approval' ? null : { feedback: 'feedback', input: 'provided' }[ask];
  const err = h('p', { class: 'error', id: `${uid}-err`, role: 'alert' });
  const commentLabel = h('label', { for: `${uid}-comment`, class: 'legend' },
    { approval: 'Comments', feedback: 'Your feedback', input: 'Anything you’d like to tell us?' }[ask]);
  const comment = h('textarea', { class: 'textarea', id: `${uid}-comment`, name: 'comment', 'aria-describedby': `${uid}-err` });
  const responder = responderField(item, uid);
  const submit = h('button', { class: 'btn btn--block', type: 'submit' }, { approval: 'Choose an option above', feedback: 'Send feedback', input: 'Send to DHD' }[ask]);
  const confirmNote = h('p', { class: 'hint' }, { feedback: 'Your feedback is time-stamped and goes to the team straight away.', input: 'Your note and files go to the team straight away.' }[ask] || '');
  if (ask === 'approval' || state.preview) submit.disabled = true;

  // Sign-off: real radio buttons inside a fieldset
  let choices = null;
  if (ask === 'approval') {
    choices = h('fieldset', {}, h('legend', { class: 'legend' }, 'Your decision'),
      h('div', { class: 'choices' }, [
        ['approved', 'Sign off', 'I’m happy to approve this version', 'check', 'choice--approve'],
        ['changes', 'Request changes', 'Something needs another look', 'pen', ''],
      ].map(([val, t, s, ic, cls]) => h('label', { class: `choice ${cls}` },
        h('input', { type: 'radio', name: `${uid}-decision`, value: val, onchange: () => pick(val) }),
        h('span', { class: 'choice__box' }, h('strong', {}, icon(ic), t), h('small', {}, s))))));
  }
  function pick(val) {
    choice = val;
    commentLabel.textContent = val === 'approved' ? 'Anything to add? (optional)' : 'What would you like changed?';
    submit.disabled = state.preview;
    submit.textContent = val === 'approved' ? `Sign off version ${v.number}` : 'Send change request';
    submit.className = `btn btn--block${val === 'approved' ? ' btn--violet' : ''}`;
    confirmNote.textContent = val === 'approved'
      ? `Signing off confirms version ${v.number} is approved. Your name and the time will be recorded.`
      : 'Your request is time-stamped and goes to the team straight away.';
  }

  // Input: file attachments
  let files = [];
  let filesBlock = null;
  if (ask === 'input') {
    const picked = h('ul', { class: 'picked', 'aria-live': 'polite' });
    const fileInput = h('input', { type: 'file', multiple: true, id: `${uid}-files`, 'aria-describedby': `${uid}-fhint` });
    const renderPicked = () => picked.replaceChildren(...files.map((f, i) => h('li', {},
      h('span', {}, f.name, h('span', { class: 'muted' }, ` · ${fmtSize(f.size)}`)),
      h('button', { type: 'button', class: 'linkbtn', onclick: () => { files.splice(i, 1); renderPicked(); fileInput.focus(); } }, 'Remove', h('span', { class: 'sr-only' }, ` ${f.name}`)))));
    const add = (list) => { files = [...files, ...list].slice(0, 10); renderPicked(); };
    fileInput.addEventListener('change', () => { add([...fileInput.files]); fileInput.value = ''; });
    const zone = h('div', { class: 'dropzone' },
      icon('upload'),
      h('label', { for: `${uid}-files`, style: { fontWeight: 500 } }, 'Add files'),
      h('span', { class: 'hint', id: `${uid}-fhint` }, 'Drop them here or choose from your device. Up to 10 files.'),
      fileInput);
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('is-over'); add([...e.dataTransfer.files]); });
    filesBlock = h('div', { class: 'stack' }, zone, picked);
  }

  const form = h('form', { class: 'decide', 'aria-labelledby': `${uid}-title`, novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault();
    err.textContent = ''; comment.removeAttribute('aria-invalid');
    const name = responder.value();
    const text = comment.value.trim();
    if (!choice) return (err.textContent = 'Choose whether to sign off or request changes.');
    if (!name) return (err.textContent = 'Please tell us who’s responding.');
    if ((choice === 'changes' || choice === 'feedback') && !text) { comment.setAttribute('aria-invalid', 'true'); comment.focus(); return (err.textContent = choice === 'changes' ? 'Tell us what you’d like changed.' : 'Add your feedback first.'); }
    if (choice === 'provided' && !text && !files.length) return (err.textContent = 'Add a note or attach a file.');
    submit.disabled = true;
    try {
      localStorage.setItem(NAME_KEY, name);
      const { response } = await api(`${base}/api/items/${item.id}/respond`, {
        method: 'POST', body: { decision: choice, comment: text, name, versionId: v?.id, attachments: files.length },
      });
      for (const [i, f] of files.entries()) {
        submit.textContent = `Uploading ${i + 1} of ${files.length}…`;
        try { await upload(`${base}/api/responses/${response.id}/attachments`, f); }
        catch (e) { toast(`Your note was sent, but “${f.name}” didn’t upload: ${e.message}`, { error: true }); }
      }
      toast({ approved: 'Signed off. Thank you, it’s on record.', changes: 'Thanks, your change request has gone to the team.', feedback: 'Thanks, your feedback has gone to the team.', provided: 'Thank you, that’s with the team now.' }[choice]);
      await refresh(item.id);
    } catch (e) { err.textContent = e.message; submit.disabled = false; }
  } },
  h('h3', { id: `${uid}-title` }, collapsed || { approval: 'Your response', feedback: 'Your feedback', input: 'Send us what we need' }[ask]),
  choices,
  h('div', { class: 'field' }, commentLabel, comment),
  filesBlock,
  responder.el,
  confirmNote, submit, err);

  if (!collapsed) return form;
  // Already answered: keep the form tucked away behind a button.
  const wrap = h('div', {});
  const opener = h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => {
    opener.replaceWith(form); form.querySelector('textarea')?.focus();
  } }, collapsed);
  wrap.append(opener);
  return wrap;
}

function commentForm(item, v, title, intro) {
  const uid = `c${++formSeq}`;
  const err = h('p', { class: 'error', role: 'alert' });
  const comment = h('textarea', { class: 'textarea', id: `${uid}-comment`, style: { minHeight: '100px' } });
  const responder = responderField(item, uid);
  const form = h('form', { class: 'stack', 'aria-labelledby': `${uid}-t`, novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault(); err.textContent = '';
    const name = responder.value();
    if (!comment.value.trim()) return (err.textContent = 'Write a comment first.');
    if (!name) return (err.textContent = 'Please tell us who’s responding.');
    try {
      localStorage.setItem(NAME_KEY, name);
      await api(`${base}/api/items/${item.id}/respond`, { method: 'POST', body: { decision: 'comment', comment: comment.value, name, versionId: v?.id } });
      toast('Comment sent to the team.');
      await refresh(item.id);
    } catch (e) { err.textContent = e.message; }
  } },
  h('h3', { id: `${uid}-t`, style: { fontSize: '1.15rem' } }, title),
  intro ? h('p', { class: 'muted small' }, intro) : null,
  h('div', { class: 'field' }, h('label', { for: `${uid}-comment`, class: 'legend' }, 'Comment'), comment),
  responder.el,
  h('div', {}, h('button', { class: 'btn btn--ghost', disabled: state.preview }, 'Send comment')), err);
  return form;
}

function historyBlock(item) {
  const events = [
    ...item.versions.map((v) => ({ at: v.createdAt, v })),
    ...item.responses.map((r) => ({ at: r.createdAt, r })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  if (!events.length) return null;
  return h('section', { class: 'stack', 'aria-labelledby': 'history-title' },
    h('h3', { id: 'history-title', style: { fontSize: '1.15rem' } }, 'History'),
    h('ol', { class: 'thread', style: { listStyle: 'none', margin: 0, padding: 0 } }, events.map((e) => e.v
      ? h('li', { class: 'msg' }, h('div', { class: 'msg__head' }, h('span', {}, h('strong', {}, 'DHD'), ` shared version ${e.v.number}`), h('time', { datetime: e.at }, fmtStamp(e.at))))
      : h('li', { class: `msg${e.r.author === 'dhd' ? ' msg--dhd' : ''}` },
        h('div', { class: 'msg__head' },
          h('span', {}, h('strong', {}, e.r.name || 'DHD'), ` · ${e.r.author === 'dhd' ? (e.r.decision === 'reopen' ? 'Asked for more' : 'Reply') : RESPONSE_SHORT[e.r.decision]}${e.r.versionNumber ? ` · version ${e.r.versionNumber}` : ''}`),
          h('time', { datetime: e.at }, fmtStamp(e.at))),
        e.r.comment ? h('p', { class: 'msg__body' }, e.r.comment) : null,
        fileLinks(e.r.attachments)))));
}

async function refresh(itemId) {
  state = await api(`${base}/api/state`);
  renderApp();
  const item = state.items.find((i) => i.id === itemId);
  if (item) openItem(item);
}

// Keep the page current: statuses change in ClickUp and on our side while it's open.
let polling = false;
async function poll() {
  if (polling || !state || document.visibilityState !== 'visible') return;
  polling = true;
  try {
    const next = await api(`${base}/api/state`);
    const strip = (x) => JSON.stringify({ ...x, serverTime: 0, clickup: x.clickup ? { ...x.clickup, fetchedAt: 0 } : null });
    const changed = strip(next) !== strip(state);
    if (!changed) { state = next; return; }
    if (overlay) return;
    const active = document.activeElement;
    if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
    state = next;
    const y = window.scrollY;
    renderApp();
    window.scrollTo(0, y);
  } catch (e) {
    if (e.status === 401) { state = null; renderGate(); }
  } finally { polling = false; }
}
setInterval(poll, 30_000);
document.addEventListener('visibilitychange', poll);

load();

