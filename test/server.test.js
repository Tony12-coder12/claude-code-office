'use strict';
// Integration: a demo office on a free port; /api/finance and the live `charges` on the SSE stream.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { createOffice } = require('../server.js');

let base, srv;
test.before(async () => {
  const office = createOffice({ demo: true, loadConfigFiles: false, dataDir: require('os').tmpdir() + '/cco-test' });
  await new Promise(resolve => { srv = office.listen(0, '127.0.0.1', url => { base = url; resolve(); }); });
});
test.after(() => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(); });

const getJson = p => new Promise((resolve, reject) => {
  http.get(base + p, res => {
    let s = '';
    res.setEncoding('utf8');
    res.on('data', d => { s += d; });
    res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
  }).on('error', reject);
});

const pad = n => String(n).padStart(2, '0');
const dayKey = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

test('listen(0) reports the real port', () => {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.ok(!base.endsWith(':0/'));
});

test('/api/finance returns history, nature and the ledger', async () => {
  const f = await getJson('api/finance');
  const today = dayKey(Date.now());
  assert.equal(typeof f.days[today], 'number');
  assert.ok(f.days[today] > 0);
  assert.ok(f.projects['atlas-api'] && f.projects['atlas-api'].days);
  const n = f.nature;
  assert.ok(n.in + n.out + n.cw + n.cr > 0);
  assert.ok(n.savings >= 0);
  assert.ok(f.ledger.length > 0);
  for (const c of f.ledger) for (const k of ['q', 'a', 'r', 'usd', 'ts']) assert.ok(k in c, `ledger entry has ${k}`);
  assert.equal(typeof f.q, 'number');
});

test('SSE ticks carry live charges', async () => {
  const charges = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { req.destroy(); reject(new Error('no charges within 15 s')); }, 15000);
    const req = http.get(base + 'events', res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', d => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (!block.startsWith('event: tick')) continue;
          const data = JSON.parse(block.split('\ndata: ')[1]);
          if (data.charges && data.charges.length) { clearTimeout(timer); req.destroy(); resolve(data.charges); return; }
        }
      });
    });
    req.on('error', () => {});
  });
  for (const c of charges) { assert.equal(c.live, true); assert.ok(c.usd > 0); }
});

test('demo cost history matches the live spend rate and splits exactly by project', async () => {
  const f = await getJson('api/finance');
  assert.equal(typeof f.rate, 'number');
  assert.ok(f.rate > 0);
  const y = dayKey(Date.now() - 86400e3);
  const projSum = Object.values(f.projects).reduce((x, p) => x + (p.days[y] || 0), 0);
  assert.ok(Math.abs(projSum - f.days[y]) <= f.days[y] * 0.01, `projects ${projSum} vs day ${f.days[y]}`);
  const weekdays = [];
  for (let i = 1; i <= 30; i++) {
    const ts = Date.now() - i * 86400e3, wd = new Date(ts).getDay();
    if (wd !== 0 && wd !== 6) weekdays.push(f.days[dayKey(ts)] || 0);
  }
  const avg = weekdays.reduce((x, v) => x + v, 0) / weekdays.length;
  const hours = avg / f.rate;
  assert.ok(hours >= 5 && hours <= 13, `weekday average is ${hours.toFixed(1)} hours of live spend`);
});
