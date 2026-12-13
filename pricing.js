'use strict';
// Anthropic API list prices, shared by the cost worker (history) and the server's live ledger.
// With a subscription this is not your bill: it is the API-price equivalent of your usage.

// $ per million tokens: [input, output, cache read]. Cache writes: 5 min = 1.25x input, 1 h = 2x input.
// Source: Anthropic's published list prices (June 2026) and prompt-caching multipliers.
// Pre-4.5 models use their historical list prices.
const PRICES = [
  [/fable-5-1|mythos-5-1/, 10, 50, 0.25],
  [/fable-5|mythos-5/, 10, 50, 1.0],
  [/opus-5-5/, 4, 20, 0.20],
  [/opus-5/, 5, 25, 0.5],
  [/opus-4-[5-9]/, 5, 25, 0.5],
  [/opus-4|opus-3/, 15, 75, 1.5],
  [/sonnet-5/, 2, 10, 0.2],
  [/sonnet/, 3, 15, 0.3],
  [/haiku-4/, 1, 5, 0.1],
  [/haiku-3-5/, 0.8, 4, 0.08],
  [/haiku/, 0.25, 1.25, 0.03],
];

function priceOf(model) {
  for (const [re, i, o, cr] of PRICES) if (re.test(model)) return { i, o, cr };
  return null;
}

// One assistant record → [input, output, cacheWrite5m, cacheWrite1h, cacheRead, usd, messages].
// The first record of a message carries its input side; later streamed records only add output (outDelta).
function costOf(model, u, outDelta, first) {
  const p = priceOf(model);
  const fast = u.speed === 'fast' ? 2 : 1;
  let inp = 0, cw5 = 0, cw1 = 0, cr = 0, web = 0;
  if (first) {
    inp = u.input_tokens || 0;
    cr = u.cache_read_input_tokens || 0;
    const cc = u.cache_creation || {};
    cw1 = cc.ephemeral_1h_input_tokens || 0;
    cw5 = cc.ephemeral_5m_input_tokens != null ? cc.ephemeral_5m_input_tokens : Math.max(0, (u.cache_creation_input_tokens || 0) - cw1);
    web = (u.server_tool_use && u.server_tool_use.web_search_requests) || 0;
  }
  const out = outDelta;
  if (!p) return [inp, out, cw5, cw1, cr, 0, first ? 1 : 0];
  const usd = fast * (inp * p.i + out * p.o + cw5 * p.i * 1.25 + cw1 * p.i * 2 + cr * p.cr) / 1e6 + web * 0.01;
  return [inp, out, cw5, cw1, cr, usd, first ? 1 : 0];
}

// Expense by nature: a token row split into [input $, output $, cache write $, cache read $], scaled so the parts
// add up to the recorded total (which may include fast mode and web searches).
function natureUsd(model, row) {
  const p = priceOf(model);
  if (!p) return [0, 0, 0, 0];
  const parts = [row[0] * p.i, row[1] * p.o, row[2] * p.i * 1.25 + row[3] * p.i * 2, row[4] * p.cr].map(v => v / 1e6);
  const raw = parts[0] + parts[1] + parts[2] + parts[3];
  if (!(raw > 0)) return [0, 0, 0, 0];
  const k = row[5] / raw;
  return parts.map(v => v * k);
}

// What prompt caching saved: cache reads would otherwise have been billed as plain input.
function cacheSavings(model, row) {
  const p = priceOf(model);
  return p ? row[4] * (p.i - p.cr) / 1e6 : 0;
}

module.exports = { PRICES, priceOf, costOf, natureUsd, cacheSavings };
