'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { priceOf, costOf, natureUsd, cacheSavings } = require('../pricing.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('priceOf knows current models and rejects others', () => {
  assert.deepEqual(priceOf('claude-opus-5-5'), { i: 4, o: 20, cr: 0.2 });
  assert.equal(priceOf('gpt-4'), null);
});

test('costOf prices a first record fully', () => {
  const u = { input_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6, output_tokens: 1e6 };
  const row = costOf('claude-opus-5-5', u, 1e6, true);
  near(row[5], 4 + 20 + 4 * 1.25 + 0.2);
  assert.equal(row[6], 1);
});

test('costOf prices only the output delta of a later record', () => {
  const u = { input_tokens: 1e6, cache_read_input_tokens: 1e6, output_tokens: 900 };
  const row = costOf('claude-opus-5-5', u, 500, false);
  near(row[5], 500 * 20 / 1e6);
  assert.equal(row[6], 0);
});

test('natureUsd splits a row by token kind and scales to the recorded total', () => {
  const r = natureUsd('claude-opus-5-5', [1e6, 1e6, 1e6, 0, 1e6, 29.2, 1]);
  [4, 20, 5, 0.2].forEach((v, i) => near(r[i], v, 1e-6));
  const r2 = natureUsd('claude-opus-5-5', [1e6, 1e6, 1e6, 0, 1e6, 58.4, 1]);
  [8, 40, 10, 0.4].forEach((v, i) => near(r2[i], v, 1e-6));
  assert.deepEqual(natureUsd('gpt-4', [1, 1, 1, 1, 1, 1, 1]), [0, 0, 0, 0]);
});

test('cacheSavings is cache reads priced at (input - cache read)', () => {
  near(cacheSavings('claude-opus-5-5', [0, 0, 0, 0, 1e6, 0, 0]), 3.8, 1e-9);
  assert.equal(cacheSavings('gpt-4', [0, 0, 0, 0, 1e6, 0, 0]), 0);
});
