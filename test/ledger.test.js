'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLedger } = require('../ledger.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const BOOT = new Date(2026, 11, 12, 10, 0, 0).getTime();
const MAIN = { id: 'm1', parent: null, project: 'atlas-api' };
const SUB = { id: 'm1:sub1', parent: 'm1', project: 'atlas-api' };
const msg = (id, out, extra = {}) => ({
  id, model: 'claude-opus-5-5',
  usage: { input_tokens: 10, cache_read_input_tokens: 1e5, cache_creation_input_tokens: 0, output_tokens: out, ...extra },
});
function clockAt(t) { const c = { t, now: () => c.t }; return c; }

test('streamed records of one message are priced once, then only the output delta', () => {
  const c = clockAt(BOOT + 1000);
  const L = createLedger({ bootAt: BOOT, now: c.now });
  const a = L.add(MAIN, msg('msg1', 100), BOOT + 1000);
  const b = L.add(MAIN, msg('msg1', 300), BOOT + 1100);
  assert.ok(a && b);
  near(b.usd, 200 * 20 / 1e6);
  assert.equal(L.add(MAIN, msg('msg1', 300), BOOT + 1200), null);
  assert.equal(b.q, a.q + 1);
  assert.equal(L.seq, b.q);
});

test('records older than boot are backfill: not live, not pending, counted in backfillOf', () => {
  const c = clockAt(BOOT + 5);
  const L = createLedger({ bootAt: BOOT, now: c.now });
  const ch = L.add(MAIN, msg('old', 1000), BOOT - 60e3);
  assert.equal(ch.live, false);
  assert.deepEqual(L.drain(), []);
  assert.equal(L.pendingTotal(), 0);
  near(L.backfillOf('m1'), ch.usd);
  assert.equal(L.recent().length, 1);
});

test('live charges drain once and roll up to their session root', () => {
  const c = clockAt(BOOT + 10);
  const L = createLedger({ bootAt: BOOT, now: c.now });
  const x = L.add(MAIN, msg('a', 500), BOOT + 10);
  const y = L.add(SUB, msg('b', 700), BOOT + 20);
  assert.equal(y.r, 'm1');
  assert.equal(y.a, 'm1:sub1');
  assert.equal(y.p, 'atlas-api');
  assert.equal(L.drain().length, 2);
  assert.deepEqual(L.drain(), []);
  near(L.pendingBy('root', 'm1'), x.usd + y.usd);
  near(L.pendingBy('agent', 'm1:sub1'), y.usd);
  near(L.pendingTotal(), x.usd + y.usd);
  const day = Object.keys(L.pendingDays())[0];
  near(L.pendingBy('day', day), x.usd + y.usd);
  near(L.pendingProjDays()['atlas-api'][day], x.usd + y.usd);
  const n = L.pendingNature()['2026-12'];
  near(n[0] + n[1] + n[2] + n[3], x.usd + y.usd, 1e-9);
  assert.ok(n[4] > 0, 'cache savings recorded');
});

test('markScanned drops charges ingested up to the scan from every pending view', () => {
  const c = clockAt(BOOT + 100);
  const L = createLedger({ bootAt: BOOT, now: c.now });
  const x = L.add(MAIN, msg('a', 500), BOOT + 100);
  c.t = BOOT + 900;
  const y = L.add(MAIN, msg('b', 500), BOOT + 900);
  L.markScanned(BOOT + 500);
  near(L.pendingTotal(), y.usd);
  near(L.pendingBy('root', 'm1'), y.usd);
  const day = Object.keys(L.pendingDays())[0];
  near(L.pendingDays()[day], y.usd);
  near(L.pendingProjDays()['atlas-api'][day], y.usd);
  assert.ok(x.usd > 0);
});

test('without scan tracking markScanned changes nothing', () => {
  const c = clockAt(BOOT + 100);
  const L = createLedger({ bootAt: BOOT, now: c.now, trackScans: false });
  const x = L.add(MAIN, msg('a', 500), BOOT + 100);
  L.markScanned(BOOT + 1e6);
  near(L.pendingTotal(), x.usd);
});

test('recent keeps only the newest entries', () => {
  const c = clockAt(BOOT + 1);
  const L = createLedger({ bootAt: BOOT, now: c.now, keep: 3 });
  for (let i = 0; i < 5; i++) L.add(MAIN, msg('m' + i, 100), BOOT + i);
  const r = L.recent();
  assert.equal(r.length, 3);
  assert.equal(r[2].q, 5);
});

test('unpriced or synthetic models produce no charge', () => {
  const L = createLedger({ bootAt: BOOT });
  assert.equal(L.add(MAIN, { id: 'z', model: '<synthetic>', usage: { output_tokens: 5 } }, BOOT + 1), null);
  assert.equal(L.add(MAIN, { id: 'y', model: 'gpt-4', usage: { output_tokens: 5 } }, BOOT + 1), null);
});

test('recent holds the newest charges by time even when they arrive out of order', () => {
  const L = createLedger({ bootAt: BOOT, now: () => BOOT, keep: 3 });
  // a backfill read one session after another: late records of A, then older records of B
  for (const [id, ts] of [['a1', BOOT - 50], ['a2', BOOT - 10], ['b1', BOOT - 400], ['b2', BOOT - 20], ['b3', BOOT - 30]]) L.add(MAIN, msg(id, 100), ts);
  assert.deepEqual(L.recent().map(c => c.id), ['b3', 'b2', 'a2']);
  assert.deepEqual(L.recent(2).map(c => c.id), ['b2', 'a2']);
});
