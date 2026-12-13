// Finance math of the Finance tab and the pavilion: pure functions, no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey, monthInfo, niceBudget, parseBudget, defaultBudget, trailingAvg, variance, forecastMonthEnd, runway,
  allocate, costCenters, cumulative, invoiceStep, accrue, isSpike, symbol, jobStats,
} from '../public/js/fin-model.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const DEC1 = new Date(2026, 11, 1).getTime();
const DAY = 86400e3;

test('niceBudget rounds up to a readable step', () => {
  assert.equal(niceBudget(6369), 6400);
  assert.equal(niceBudget(0), 100);
  assert.equal(niceBudget(-3), 100);
  assert.equal(niceBudget(731), 750);
  assert.equal(niceBudget(23210), 23500);
  assert.equal(niceBudget(61234), 62000);
});

test('parseBudget reads a comma-decimal locale (Turkish: 38.000 is thirty-eight thousand)', () => {
  assert.equal(parseBudget('38.000', ','), 38000);
  assert.equal(parseBudget('1.234,5', ','), 1234.5);
  assert.equal(parseBudget('6,5k', ','), 6500);
  assert.equal(parseBudget('$ 250', ','), 250);
  assert.equal(parseBudget('abc', ','), null);
  assert.equal(parseBudget('-5', ','), null);
  assert.equal(parseBudget('', ','), null);
  assert.equal(parseBudget('6,400'), 6400);            // the default stays the dot-decimal reading
});

test('parseBudget accepts money-ish text and rejects the rest', () => {
  assert.equal(parseBudget('abc'), null);
  assert.equal(parseBudget('-5'), null);
  assert.equal(parseBudget(''), null);
  assert.equal(parseBudget('   '), null);
  assert.equal(parseBudget('0'), null);
  assert.equal(parseBudget('6,400'), 6400);
  assert.equal(parseBudget('$6.4k'), 6400);
  assert.equal(parseBudget(' 250 '), 250);
  assert.equal(parseBudget(null), null);
});

test('defaultBudget scales the last 30 days to the month, $100 with no history', () => {
  assert.equal(defaultBudget({}, Date.now()), 100);
  const days = {};
  for (let i = 0; i < 30; i++) days[dayKey(DEC1 + 14 * DAY - i * DAY)] = 200; // 30 days at $200 up to Dec 15
  days[dayKey(DEC1 - 40 * DAY)] = 9999; // older than 30 days: ignored
  assert.equal(defaultBudget(days, DEC1 + 14 * DAY + 3600e3), niceBudget(6000 * 31 / 30));
});

test('trailingAvg is the mean of the days before today', () => {
  const ms = DEC1 + 9 * DAY + 3600e3;
  const days = { [dayKey(ms)]: 1000 };
  for (let i = 1; i <= 7; i++) days[dayKey(ms - i * DAY)] = i * 10;
  assert.equal(trailingAvg(days, ms), 40);
  assert.equal(trailingAvg({}, ms), 0);
});

test('variance labels favourable and never divides by a zero budget', () => {
  assert.deepEqual(variance(0, 50), { usd: -50, pct: 0, fav: false });
  const v = variance(1000, 800);
  assert.equal(v.fav, true);
  near(v.pct, 0.2);
  assert.equal(variance(1000, 1000).fav, true);
});

test('monthInfo at the first instant of a month and mid-month', () => {
  const a = monthInfo(DEC1);
  assert.equal(a.days, 31);
  assert.equal(a.elapsed, 0);
  assert.equal(a.frac, 0);
  assert.equal(a.key, '2026-12');
  assert.equal(a.remaining, 31);
  assert.equal(a.today, '2026-12-01');
  assert.equal(a.start, DEC1);
  assert.equal(a.end, new Date(2027, 0, 1).getTime());
  near(monthInfo(new Date(2026, 11, 16, 12).getTime()).elapsed, 15.5);
  assert.equal(monthInfo(new Date(2027, 1, 10).getTime()).days, 28);
});

test('forecast and runway', () => {
  assert.equal(forecastMonthEnd(1000, 100, 10), 2000);
  const r = runway(1000, 400, 100, DEC1);
  assert.equal(r.at, DEC1 + 6 * DAY);
  assert.equal(r.over, false);
  assert.equal(r.beyond, false);
  assert.equal(runway(1000, 1200, 100, DEC1).over, true);
  assert.equal(runway(1000, 0, 0, DEC1).at, null);
  assert.equal(runway(100000, 0, 10, DEC1).beyond, true);
});

test('allocate honours overrides, splits the rest by 30-day share, never negative', () => {
  assert.deepEqual(allocate(1000, { a: 300, b: 100 }, { c: 200 }), { a: 600, b: 200, c: 200 });
  assert.deepEqual(allocate(100, { a: 1 }, { b: 500 }), { a: 0, b: 500 });
  assert.deepEqual(allocate(90, { a: 0, b: 0, c: 0 }), { a: 30, b: 30, c: 30 });
  assert.deepEqual(allocate(500, {}), {});
});

test('costCenters: watch, unbudgeted, over and ok', () => {
  const rows = costCenters({ allocation: { a: 100, n: 0, o: 10, k: 100 }, actual: { a: 60, n: 5, o: 12, k: 20 }, frac: 0.5 });
  const by = Object.fromEntries(rows.map(r => [r.project, r]));
  assert.equal(by.a.status, 'watch');
  assert.equal(by.a.btd, 50);
  near(by.a.used, 0.6);
  assert.equal(by.n.status, 'unbudgeted');
  assert.equal(by.n.used, null);
  assert.equal(by.o.status, 'over');
  assert.equal(by.k.status, 'ok');
  assert.deepEqual(rows.map(r => r.project), ['a', 'k', 'o', 'n']);
  assert.equal(costCenters({ allocation: { z: 50 }, actual: {}, frac: 0 })[0].status, 'ok');
});

test('cumulative runs through today and is null after', () => {
  const c = cumulative({ '2026-12-01': 10, '2026-12-02': 5 }, monthInfo(new Date(2026, 11, 2, 12).getTime()));
  assert.equal(c.length, 31);
  assert.deepEqual(c.slice(0, 4), [10, 15, null, null]);
});

test('empty history yields finite numbers everywhere', () => {
  const info = monthInfo(DEC1);
  const budget = defaultBudget({}, DEC1);
  const avg = trailingAvg({}, DEC1);
  const nums = [budget, avg, forecastMonthEnd(0, avg, info.remaining), variance(budget * info.frac, 0).usd, variance(budget * info.frac, 0).pct];
  for (const n of nums) assert.ok(Number.isFinite(n), `${n} is not finite`);
  assert.deepEqual(cumulative({}, info).slice(0, 2), [0, null]);
  assert.deepEqual(costCenters({ allocation: allocate(budget, {}), actual: {}, frac: info.frac }), []);
  assert.deepEqual(jobStats([]), { n: 0, avg: 0, median: 0, max: 0 });
});

test('invoice step and accrual of courier trips', () => {
  near(invoiceStep(290), 290 / 450);
  assert.equal(invoiceStep(1), 0.05);
  assert.equal(invoiceStep(1e6), 5);
  assert.equal(invoiceStep(0), 0.05);
  const acc = new Map();
  assert.equal(accrue(acc, 'r', 2.3, 1, 10), 2);
  near(acc.get('r'), 0.3);
  assert.equal(accrue(acc, 'r', 50, 1, 3), 3);
  assert.equal(acc.get('r'), 2);
  assert.equal(accrue(acc, 'q', 5, 1, 0), 0);
});

test('spike rule, ticker symbol and job stats', () => {
  assert.equal(isSpike(2, 4), true);
  assert.equal(isSpike(0.5, 0.5), false);
  assert.equal(isSpike(1, 12), false);
  assert.equal(symbol('atlas-api'), 'ATLAS-API');
  assert.equal(symbol('my very long project'), 'MY-VERY-LO');
  assert.deepEqual(jobStats([4, 1, 3, 2]), { n: 4, avg: 2.5, median: 2.5, max: 4 });
  assert.equal(jobStats([5, 1, 3]).median, 3);
});
