/*
 * Demo mode: stands in for the portal's server, so the real client page runs as a static site.
 * - Answers the page's API calls from data.json. Nothing is sent anywhere.
 * - Moves every date in the demo data so "today" in the data is today in real life,
 *   which keeps due dates like "in 2 days" looking right whenever the demo is opened.
 * - Sign-offs, feedback and uploads work, but only in this browser tab (kept in sessionStorage).
 */
(() => {
  const KEY = 'dhd-portal-demo-state';
  const realFetch = window.fetch.bind(window);
  const DAY = 86400000;
  let state = null;

  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function shiftDates(data) {
    const offset = Math.round((new Date(ymd(new Date())) - new Date(data.today)) / DAY);
    const walk = (v) => {
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return ymd(new Date(new Date(v).getTime() + offset * DAY));
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v)) return new Date(new Date(v).getTime() + offset * DAY).toISOString();
      return v;
    };
    return walk(data);
  }

  async function getState() {
    if (state) return state;
    const saved = sessionStorage.getItem(KEY);
    if (saved) state = JSON.parse(saved);
    else state = shiftDates(await realFetch('data.json').then((r) => r.json()));
    return state;
  }
  const save = () => sessionStorage.setItem(KEY, JSON.stringify(state));
  const id = () => Math.random().toString(36).slice(2, 10).toUpperCase();
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const STATUS = { approved: 'approved', changes: 'changes', feedback: 'received', provided: 'received' };

  window.fetch = async (input, opts = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.includes('/api/')) return realFetch(input, opts);
    const s = await getState();
    if (url.endsWith('/api/state')) {
      s.serverTime = new Date().toISOString();
      if (s.clickup) s.clickup.fetchedAt = new Date().toISOString();
      return json(s);
    }
    if (url.endsWith('/api/login') || url.endsWith('/api/logout')) return json({ ok: true });
    const m = /\/api\/items\/([^/]+)\/respond$/.exec(url);
    if (m && opts.method === 'POST') {
      const item = s.items.find((i) => i.id === m[1]);
      if (!item) return json({ error: 'Not found' }, 404);
      const body = JSON.parse(opts.body || '{}');
      const v = item.versions.find((x) => x.id === body.versionId) || item.versions.at(-1);
      const response = { id: id(), versionId: v?.id || null, versionNumber: v?.number || null, author: 'client', decision: body.decision,
        comment: body.comment || '', name: body.name || 'You', createdAt: new Date().toISOString(), attachments: [] };
      item.responses.push(response);
      if (STATUS[body.decision]) {
        item.status = STATUS[body.decision];
        item.decidedAt = response.createdAt;
        item.decidedBy = response.name;
      }
      save();
      return json({ response });
    }
    return json({ error: 'This is a demo, so that isn’t available.' }, 400);
  };

  // File uploads go through XMLHttpRequest: keep the file name and size, but nothing leaves the browser.
  const RealXHR = window.XMLHttpRequest;
  window.XMLHttpRequest = class extends RealXHR {
    open(method, url, ...rest) { this._demoUrl = url; return super.open(method, url, ...rest); }
    setRequestHeader(k, v) { if (k === 'X-Filename') this._demoName = decodeURIComponent(v); if (!this._demoUrl?.includes('/api/')) super.setRequestHeader(k, v); }
    send(body) {
      const m = /\/api\/responses\/([^/]+)\/attachments$/.exec(this._demoUrl || '');
      if (!m) return super.send(body);
      getState().then((s) => {
        const r = s.items.flatMap((i) => i.responses).find((x) => x.id === m[1]);
        r?.attachments.push({ id: id(), filename: this._demoName || 'file', size: body?.size || 0, url: '#demo-file' });
        save();
        Object.defineProperty(this, 'status', { value: 200 });
        Object.defineProperty(this, 'responseText', { value: '{}' });
        this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 1 });
        this.onload?.();
      });
    }
  };
})();
