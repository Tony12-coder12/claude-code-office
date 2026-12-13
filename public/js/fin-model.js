// Finance math for the Finance tab and the office pavilion. Pure functions: no DOM, no imports,
// so Node's test runner can load it as-is. All money is API list-price equivalent dollars.

const DAY = 86400e3;
const pad = n => String(n).padStart(2, '0');

export const dayKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// Calendar month containing `ms` (local time); elapsed and remaining are in days.
export function monthInfo(ms) {
  const d = new Date(ms);
  const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const elapsed = Math.min(days, Math.max(0, (ms - start) / DAY));
  return { key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, start, end, days, elapsed, frac: elapsed / days, remaining: days - elapsed, today: dayKey(ms) };
}

export function niceBudget(x) {
  if (!(x > 0)) return 100;
  const step = x < 1000 ? 50 : x < 10000 ? 100 : x < 50000 ? 500 : 1000;
  return Math.ceil(x / step) * step;
}

// "6,400", "$6.4k", " 250 " → number; anything that is not a positive amount → null (null means "auto").
// dec is the decimal separator of the UI language: with ',' (Turkish) "38.000" is 38000 and "6,5k" is 6500.
export function parseBudget(s, dec = '.') {
  if (s == null) return null;
  const group = dec === ',' ? '.' : ',';
  let t = String(s).replace(/[$\s]/g, '').split(group).join('').replace(dec, '.').toLowerCase();
  let mult = 1;
  if (t.endsWith('k')) { mult = 1000; t = t.slice(0, -1); }
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const v = Number(t) * mult;
  return Number.isFinite(v) && v > 0 ? v : null;
}

const sumDays = (days, ms, from, to) => { let x = 0; for (let i = from; i < to; i++) x += days[dayKey(ms - i * DAY)] || 0; return x; };

// Last 30 days (today included) scaled to this month's length, rounded up to a readable amount.
export const defaultBudget = (days, ms) => niceBudget((sumDays(days || {}, ms, 0, 30) * monthInfo(ms).days) / 30);

// Mean daily spend of the n days before today.
export const trailingAvg = (days, ms, n = 7) => sumDays(days || {}, ms, 1, n + 1) / n;

export function variance(budget, actual) {
  const usd = budget - actual;
  return { usd, pct: budget > 0 ? usd / budget : 0, fav: actual <= budget };
}

export const forecastMonthEnd = (mtd, avgDaily, remainingDays) => mtd + avgDaily * remainingDays;

// When the month's budget runs out at the current daily pace.
export function runway(budget, mtd, avgDaily, ms) {
  const over = mtd >= budget;
  if (over) return { at: ms, over, beyond: false };
  if (!(avgDaily > 0)) return { at: null, over, beyond: false };
  const at = ms + ((budget - mtd) / avgDaily) * DAY;
  return { at, over, beyond: at > monthInfo(ms).end };
}

// Overrides first; the rest of the budget is split by the other projects' share of 30-day spend
// (evenly when none of them spent anything).
export function allocate(budget, share30, overrides = {}) {
  const out = {};
  let fixed = 0;
  for (const [p, v] of Object.entries(overrides)) { out[p] = Math.max(0, v); fixed += out[p]; }
  const rest = Object.keys(share30 || {}).filter(p => !(p in out));
  const left = Math.max(0, budget - fixed);
  const tot = rest.reduce((x, p) => x + Math.max(0, share30[p]), 0);
  for (const p of rest) out[p] = tot > 0 ? (left * Math.max(0, share30[p])) / tot : left / rest.length;
  return out;
}

// One row per project that has a budget or spend this month, biggest spender first.
export function costCenters({ allocation, actual, frac }) {
  const names = new Set([...Object.keys(allocation || {}), ...Object.keys(actual || {})]);
  const rows = [];
  for (const project of names) {
    const budget = (allocation && allocation[project]) || 0;
    const act = (actual && actual[project]) || 0;
    const btd = budget * frac;
    const status = budget === 0 ? (act > 0 ? 'unbudgeted' : 'ok') : act > budget ? 'over' : act > 1.1 * btd ? 'watch' : 'ok';
    rows.push({ project, budget, actual: act, btd, v: variance(budget, act), used: budget > 0 ? act / budget : null, status });
  }
  return rows.sort((a, b) => b.actual - a.actual || a.project.localeCompare(b.project));
}

// Running month-to-date total for each day of the month; null for days still ahead.
export function cumulative(days, info) {
  const [y, m] = info.key.split('-').map(Number);
  const todayN = Number(info.today.slice(8, 10));
  const out = [];
  let run = 0;
  for (let i = 1; i <= info.days; i++) {
    if (i > todayN) { out.push(null); continue; }
    run += (days || {})[`${y}-${pad(m)}-${pad(i)}`] || 0;
    out.push(run);
  }
  return out;
}

// Dollars one courier carries: a busier office sends bigger invoices, not more walkers.
export const invoiceStep = ratePerHour => Math.min(5, Math.max(0.05, (ratePerHour || 0) / 450));

// Add `usd` to a room's tab; returns how many invoices (of `step` each) leave now, at most `free`.
// The leftover is capped at two invoices so a backlog never turns into a parade.
export function accrue(acc, room, usd, step, free) {
  let v = (acc.get(room) || 0) + usd;
  const n = Math.max(0, Math.min(Math.floor(v / step), free));
  v = Math.min(v - n * step, 2 * step);
  acc.set(room, v);
  return n;
}

export const isSpike = (usd5m, usd60m) => usd5m * 12 > 2.5 * usd60m && usd5m >= 1;

export const symbol = project => String(project || '').toUpperCase().replace(/[^A-Z0-9]/g, '-').slice(0, 10);

export function jobStats(costs) {
  const n = costs.length;
  if (!n) return { n: 0, avg: 0, median: 0, max: 0 };
  const s = [...costs].sort((a, b) => a - b);
  const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  return { n, avg: s.reduce((x, v) => x + v, 0) / n, median, max: s[n - 1] };
}
