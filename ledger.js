'use strict';
// Live ledger: every assistant message the server ingests is priced once (same rules as the cost worker) and
// becomes a "charge" — a journal entry the browser can animate. Charges that the last history scan has not
// counted yet are kept as "pending", so live totals = scan totals + pending, without double counting.

const { costOf, natureUsd, cacheSavings } = require('./pricing.js');

const pad = n => String(n).padStart(2, '0');
const dayKey = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hourKey = ts => `${dayKey(ts)}T${pad(new Date(ts).getHours())}`;
const SEEN_MAX = 4000;

function createLedger({ bootAt, trackScans = true, keep = 400, now = Date.now } = {}) {
  const seen = new Map();          // message id → output tokens priced so far
  const ring = [];                 // newest `keep` charges (live and backfill)
  let fresh = [];                  // live charges not yet drained
  let seq = 0;
  const queue = [];                // pending charges in ingest order (only with trackScans)
  const P = { total: 0, day: new Map(), hour: new Map(), agent: new Map(), root: new Map(), proj: new Map(), nature: new Map() };
  const backfill = new Map();

  const bump = (m, k, v) => { const x = (m.get(k) || 0) + v; if (Math.abs(x) < 1e-12) m.delete(k); else m.set(k, x); };

  function apply(c, sign) {
    P.total += sign * c.usd;
    bump(P.day, c.day, sign * c.usd);
    bump(P.hour, c.hour, sign * c.usd);
    bump(P.agent, c.a, sign * c.usd);
    bump(P.root, c.r, sign * c.usd);
    bump(P.proj, c.p + '\u0000' + c.day, sign * c.usd);
    const mk = c.day.slice(0, 7);
    const n = P.nature.get(mk) || [0, 0, 0, 0, 0];
    for (let i = 0; i < 4; i++) n[i] += sign * c.n[i];
    n[4] += sign * c.s;
    P.nature.set(mk, n);
  }

  function add(agent, msg, ts) {
    if (!msg || !msg.usage || !msg.model || msg.model === '<synthetic>') return null;
    const id = msg.id || '';
    const out = msg.usage.output_tokens || 0;
    const prev = id ? seen.get(id) : undefined;
    let row;
    if (prev == null) row = costOf(msg.model, msg.usage, out, true);
    else if (out > prev) row = costOf(msg.model, msg.usage, out - prev, false);
    else return null;
    if (id) {
      seen.set(id, Math.max(out, prev || 0));
      if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value);
    }
    if (!(row[5] > 0)) return null;
    const c = {
      q: ++seq, id: id || `charge${seq}`, a: agent.id, r: agent.parent || agent.id, p: agent.project || '',
      m: msg.model, usd: row[5], n: natureUsd(msg.model, row), s: cacheSavings(msg.model, row),
      ts, o: row[1], live: ts >= bootAt,
    };
    Object.defineProperty(c, 'at', { value: now(), enumerable: false });
    Object.defineProperty(c, 'day', { value: dayKey(ts), enumerable: false });
    Object.defineProperty(c, 'hour', { value: hourKey(ts), enumerable: false });
    // the ring holds the newest `keep` charges by time: a backfill reads one transcript after another
    if (ring.length < keep || ts >= ring[0].ts) {
      let lo = 0, hi = ring.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ring[mid].ts <= ts) lo = mid + 1; else hi = mid; }
      ring.splice(lo, 0, c);
      if (ring.length > keep) ring.shift();
    }
    if (c.live) {
      fresh.push(c);
      apply(c, 1);
      if (trackScans) queue.push(c);
    } else bump(backfill, c.a, c.usd);
    return c;
  }

  return {
    add,
    get seq() { return seq; },
    drain() { const out = fresh; fresh = []; return out; },
    recent(n = keep) { return ring.slice(-n); },
    backfillOf(id) { return backfill.get(id) || 0; },
    pendingTotal() { return P.total; },
    pendingBy(kind, key) { const m = P[kind]; return (m && m.get(key)) || 0; },
    pendingDays() { return Object.fromEntries(P.day); },
    pendingProjDays() {
      const out = {};
      for (const [k, v] of P.proj) {
        const [p, d] = k.split('\u0000');
        (out[p] || (out[p] = {}))[d] = v;
      }
      return out;
    },
    pendingNature() { return Object.fromEntries([...P.nature].map(([k, v]) => [k, v.slice()])); },
    markScanned(t) {
      if (!trackScans) return;
      while (queue.length && queue[0].at <= t) apply(queue.shift(), -1);
    },
  };
}

module.exports = { createLedger, dayKey, hourKey };
