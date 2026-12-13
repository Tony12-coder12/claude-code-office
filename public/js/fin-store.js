// Client-side finance state: the history from /api/finance, the live charges from the SSE stream,
// and the budget settings kept in localStorage. snap() turns it all into the numbers the Finance
// tab and the office pavilion show. Money is API list-price equivalent dollars.
import {
  monthInfo, niceBudget, defaultBudget, trailingAvg, variance, forecastMonthEnd, runway,
  allocate, costCenters, cumulative, isSpike, symbol,
} from './fin-model.js';

const MIN = 60e3, DAY = 86400e3;
const KEEP_MS = 65 * MIN;   // charges older than this are dropped (beyond the 60 min windows)
const KEEP_MIN = 400;       // ...but the newest few hundred always stay, for the journal
const KEEP_MAX = 8000;
const SNAP_CAP = 300;       // the server sends at most this many recent charges at once

let store = null;
let loading = null;
let memo = null, memoAt = 0;
let horizon = null;         // nothing is known before this time (the first batch we got was truncated)
let stale = false;          // history is from before a resync: fold nothing into it until it is reloaded
const seen = new Set();
const listeners = new Set();
const alertSince = new Map();
let alertLog = [];

const emptyHistory = () => ({ q: 0, days: {}, projects: {}, nature: { in: 0, out: 0, cw: 0, cr: 0, savings: 0 }, ledger: [] });
const now = () => (store ? store.now() : Date.now());
const pad = n => String(n).padStart(2, '0');
const localDay = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function emit(type, payload) {
  for (const fn of listeners) { try { fn(type, payload); } catch (e) { console.error('[fin] listener', e); } }
}

const storageKey = () => (fin.demo ? 'cco.fin.demo' : 'cco.fin');
function cleanSettings(o) {
  const budget = o && typeof o.budget === 'number' && o.budget > 0 && isFinite(o.budget) ? o.budget : null;
  const overrides = {};
  if (o && o.overrides && typeof o.overrides === 'object') {
    for (const [p, v] of Object.entries(o.overrides)) if (typeof v === 'number' && v >= 0 && isFinite(v)) overrides[p] = v;
  }
  return { budget, overrides };
}
function readSettings() {
  let raw = null;
  try { raw = localStorage.getItem(storageKey()); } catch { /* storage disabled */ }
  let parsed = null;
  try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
  fin.settings = cleanSettings(parsed);
  return raw != null;
}
function saveSettings() {
  try { localStorage.setItem(storageKey(), JSON.stringify(fin.settings)); } catch { /* storage disabled */ }
  memo = null;
  emit('settings', fin.settings);
}

// Add one charge that the current history does not include yet.
function fold(c) {
  const h = fin.history;
  const d = localDay(c.ts);
  h.days[d] = (h.days[d] || 0) + c.usd;
  const p = h.projects[c.p] || (h.projects[c.p] = { days: {}, sessions: 0, color: colorOf(c.p) });
  p.days[d] = (p.days[d] || 0) + c.usd;
  if (d.slice(0, 7) === monthInfo(now()).key && Array.isArray(c.n)) {
    h.nature.in += c.n[0] || 0; h.nature.out += c.n[1] || 0; h.nature.cw += c.n[2] || 0; h.nature.cr += c.n[3] || 0;
    h.nature.savings += c.s || 0;
  }
}

function colorOf(project) {
  const h = fin.history;
  if (h && h.projects[project] && h.projects[project].color) return h.projects[project].color;
  if (store) for (const a of store.agents.values()) if (a.project === project && a.color) return a.color;
  return '#8a93a6';
}

function trim() {
  const cut = now() - KEEP_MS;
  const ch = fin.charges;
  let k = 0;
  while (ch.length - k > KEEP_MAX || (ch.length - k > KEEP_MIN && ch[k].ts < cut)) k++;
  if (!k) return;
  let last = 0;
  for (const c of ch.splice(0, k)) { seen.delete(c.q); last = Math.max(last, c.ts); }
  // nothing before the newest dropped charge is complete any more
  horizon = Math.max(horizon || 0, last);
}

// How much of the last `ms` the buffer really covers.
function coverage(ms) {
  if (horizon == null) return ms;
  return Math.max(0, Math.min(ms, now() - horizon));
}

// ---------------------------------------------------------------- snapshot

function computeSnap(t) {
  const h = fin.history || emptyHistory();
  const info = monthInfo(t);
  const days = h.days || {};
  let mtd = 0;
  for (const [d, v] of Object.entries(days)) if (d.startsWith(info.key)) mtd += v;
  const today = days[info.today] || 0;
  const autoBudget = defaultBudget(days, t);
  const avg7 = trailingAvg(days, t);
  const forecast = forecastMonthEnd(mtd, avg7, info.remaining);

  // demo: once, a budget a little under the forecast, so the variance story has some drama
  if (fin.ready && fin.demo && !fin._seeded) {
    fin._seeded = true;
    if (!readSettings()) { fin.settings.budget = niceBudget(forecast * 0.92); saveSettings(); }
  }
  const budget = fin.settings.budget != null ? fin.settings.budget : autoBudget;

  // burn rate over the last hour (scaled up while the buffer covers less than that)
  const cov60 = coverage(60 * MIN);
  const hourRate = cov60 >= 2 * MIN ? (fin.rate(cov60) * 60 * MIN) / cov60 : 0;
  const pace = mtd + hourRate * 24 * info.remaining;

  // cost centers: the budget split by each project's share of the 30 days before today
  const share30 = {}, actual = {};
  for (const [name, p] of Object.entries(h.projects || {})) {
    let s = 0;
    for (let i = 1; i <= 30; i++) s += p.days[localDay(t - i * DAY)] || 0;
    share30[name] = s;
    let a = 0;
    for (const [d, v] of Object.entries(p.days || {})) if (d.startsWith(info.key)) a += v;
    if (a > 0) actual[name] = a;
  }
  const allocation = allocate(budget, share30, fin.settings.overrides);
  const centers = costCenters({ allocation, actual, frac: info.frac })
    .filter(c => c.budget > 0 || c.actual > 0)
    .map(c => Object.assign(c, { color: colorOf(c.project) }));
  const statusOf = Object.fromEntries(centers.map(c => [c.project, c.status]));

  // ticker: every session priced at its running cost, with what it spent in the last 5 minutes
  const spikeReady = cov60 >= 15 * MIN;
  const used = new Map();
  const quotes = [];
  const spikes = [];
  for (const a of store ? store.mains() : []) {
    const mine = c => c.r === a.id;
    const chg = fin.rate(5 * MIN, mine);
    const spiking = spikeReady && isSpike(chg, (fin.rate(cov60, mine) * 60 * MIN) / cov60);
    if (spiking) spikes.push(a);
    let sym = symbol(a.project) || 'SESSION';
    const n = (used.get(sym) || 0) + 1;
    used.set(sym, n);
    if (n > 1) sym = `${sym.slice(0, 8)}.${n}`;
    quotes.push({ id: a.id, sym, project: a.project, color: a.color || colorOf(a.project), px: a.usd || 0, chg, status: spiking ? 'spike' : statusOf[a.project] || 'ok' });
  }

  // alerts: each condition keeps the time it first appeared; the feed keeps the last 20
  const active = new Map();
  if (fin.ready) {
    for (const c of centers) if (c.status !== 'ok') active.set(`${c.status}:${c.project}`, { kind: c.status, project: c.project });
    for (const a of spikes) active.set(`spike:${a.id}`, { kind: 'spike', project: a.project });
    if (forecast > budget) active.set('forecast', { kind: 'forecast', project: null });
  }
  for (const [key, x] of active) {
    if (alertSince.has(key)) continue;
    alertSince.set(key, t);
    alertLog.unshift({ key, kind: x.kind, project: x.project, at: t, active: true });
  }
  for (const key of [...alertSince.keys()]) if (!active.has(key)) alertSince.delete(key);
  for (const e of alertLog) e.active = alertSince.get(e.key) === e.at;
  alertLog = alertLog.slice(0, 20);

  const btd = budget * info.frac;
  return {
    ready: fin.ready, info, budget, autoBudget, mtd, today, btd, v: variance(btd, mtd), avg7, forecast, pace, hourRate,
    runway: runway(budget, mtd, avg7, t), centers, nature: Object.assign({}, h.nature), cum: cumulative(days, info),
    quotes, alerts: alertLog.map(e => Object.assign({}, e)),
  };
}

// ---------------------------------------------------------------- public

export const fin = {
  ready: false,
  demo: false,
  _seeded: false,
  history: null,
  charges: [],
  settings: { budget: null, overrides: {} },

  attach(s) { store = s; },

  load() {
    if (loading) return loading;
    loading = fetch('api/finance', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(h => {
        const first = !fin.history;
        fin.demo = !!h.demo;
        if (first) readSettings();
        h.days = h.days || {}; h.projects = h.projects || {};
        h.nature = Object.assign({ in: 0, out: 0, cw: 0, cr: 0, savings: 0 }, h.nature);
        fin.history = h;
        // charges that arrived after the server built this answer belong on top of it
        stale = false;
        for (const c of fin.charges) if (c.q > h.q) fold(c);
        fin.addCharges(h.ledger || [], false);
        fin.ready = true;
        memo = null;
        emit('history', h);
      })
      .catch(e => console.warn('[fin] could not load /api/finance:', e && e.message))
      .finally(() => { loading = null; });
    return loading;
  },

  // `live`: true for charges from the stream's ticks, false for the snapshot's and history's backlog.
  addCharges(list, live) {
    if (!list || !list.length) return;
    const fresh = [];
    for (const c of list) {
      if (!c || typeof c.q !== 'number' || !(c.usd >= 0) || seen.has(c.q)) continue;
      if (horizon != null && c.ts < horizon) continue;
      seen.add(c.q);
      fresh.push(c);
    }
    if (!fresh.length) return;
    if (!live && list.length >= SNAP_CAP && !fin.charges.length) horizon = Math.min(...list.map(c => c.ts));
    const ordered = !fin.charges.length || fresh[0].q > fin.charges[fin.charges.length - 1].q;
    fin.charges.push(...fresh);
    if (!ordered) fin.charges.sort((a, b) => a.q - b.q);
    if (fin.history && !stale) for (const c of fresh) if (c.q > fin.history.q) fold(c);
    trim();
    memo = null;
    emit('charges', { charges: fresh, live: !!live });
  },

  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // Forget the buffered charges (a new SSE snapshot resends them; the server may have restarted,
  // and its sequence numbers with it). The history stays on screen until load() replaces it.
  reset() {
    fin.charges = [];
    seen.clear();
    horizon = null;
    stale = !!fin.history;
    memo = null;
  },

  setBudget(n) {
    fin.settings.budget = typeof n === 'number' && n > 0 && isFinite(n) ? n : null;
    saveSettings();
  },
  setOverride(project, n) {
    if (typeof n === 'number' && n >= 0 && isFinite(n)) fin.settings.overrides[project] = n;
    else delete fin.settings.overrides[project];
    saveSettings();
  },

  // Dollars of buffered charges in the last `ms` (optionally only those `filter` accepts).
  rate(ms, filter) {
    const from = now() - ms;
    let x = 0;
    for (const c of fin.charges) if (c.ts > from && (!filter || filter(c))) x += c.usd;
    return x;
  },

  snap() {
    const t = now();
    if (memo && t - memoAt < 500) return memo;
    memo = computeSnap(t);
    memoAt = t;
    return memo;
  },
};

window.__fin = fin;
