#!/usr/bin/env node
'use strict';
// Reads a local checkout of the market-scanner repo and writes market-hq/state.json,
// the snapshot the Market Scanner HQ office shows.
//
//   node market-hq/build-state.js ../market-scanner
//
// Optional: with the GitHub CLI signed in (or GITHUB_TOKEN set) it also pulls the latest alerts (GitHub issues) and workflow runs.

const fs = require('fs');
const path = require('path');

const repo = path.resolve(process.argv[2] || '../market-scanner');
const out = path.join(__dirname, 'state.json');
const REPO_SLUG = process.env.SCANNER_REPO || 'Tony12-coder12/market-scanner';

const read = p => fs.readFileSync(path.join(repo, p), 'utf8');
const json = p => JSON.parse(read(p).replace(/\bNaN\b/g, 'null'));
const num = v => (v === '' || v == null || Number.isNaN(+v) ? null : +v);
const r4 = v => (v == null ? null : Math.round(v * 1e4) / 1e4);

function csv(p) {
  const rows = [];
  const text = read(p).trim();
  if (!text) return rows;
  const lines = text.split(/\r?\n/);
  const split = line => {
    const cells = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { cells.push(cur); cur = ''; } else cur += ch;
    }
    cells.push(cur); return cells;
  };
  const head = split(lines[0]);
  for (const l of lines.slice(1)) { const c = split(l); rows.push(Object.fromEntries(head.map((h, i) => [h, c[i]]))); }
  return rows;
}

async function gh(url) {
  // 1) the GitHub CLI, if it is installed and signed in
  try {
    const out = require('child_process').execFileSync('gh', ['api', `repos/${REPO_SLUG}/${url}`], { stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(out.toString());
  } catch {}
  // 2) a token in GITHUB_TOKEN
  const token = process.env.GITHUB_TOKEN;
  if (!token) return null;
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO_SLUG}/${url}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'market-hq-snapshot' },
    });
    return r.ok ? r.json() : null;
  } catch { return null; }
}

(async () => {
  const latest = json('reports/latest.json');
  const sharpe = s => r4(s && s.Sharpe);
  const agents = Object.entries(latest.agents || {}).map(([name, v]) => ({
    name,
    verdict: (latest.verdicts || {})[name] || '',
    sharpe: { is: sharpe(v['In sample']), oos: sharpe(v['Out of sample']), l12: sharpe(v['Last 12 months']) },
  }));

  const paper = Object.entries(latest.paper_trading || {}).map(([book, v]) => ({
    book, start: v.start, days: v.days, total_return: r4(v.total_return), max_dd: r4(v.max_dd),
  }));

  const options = (latest.options_paper || []).map(t => ({
    id: t.trade_id, pair: t.pair, opened: t.opened, legs: t.legs, status: t.status,
    cost: t.cost, value: t.value, pnl: t.pnl, pnl_pct: t.pnl_pct, entry_z: t.entry_z,
  }));

  let lab = {};
  try { const l = csv('dashboard/lab_summary.csv')[0] || {}; lab = { recipes_tested: num(l.recipes_tested), best_is_sharpe: num(l.best_is_sharpe), candidates: num(l.candidates), confirmed: num(l.confirmed) }; } catch {}

  let discovery = {};
  try {
    const st = json('lab/discovery_state.json');
    const cands = Object.entries(json('lab/candidates.json')).filter(([, c]) => c.source === 'discovery').map(([id, c]) => ({
      id, found: c.found, status: c.status, oos_sharpe: r4(c.oos_sharpe), oos_t: r4(c.oos_t),
      description: (c.description || '').replace(/^1x discovered signal \(|\);.*$/g, ''),
    }));
    discovery = { formulas: st.n_formulas, runs: (st.runs || []).slice(-5), winners: cands };
  } catch {}

  let holdings = {};
  try { const h = csv('dashboard/holdings.csv'); holdings = { long: h.filter(x => x.side === 'long').length, short: h.filter(x => x.side === 'short').length }; } catch {}

  const issues = await gh('issues?state=all&per_page=30');
  const alerts = (issues || []).filter(i => !i.pull_request).slice(0, 8).map(i => ({
    number: i.number, title: i.title, created: i.created_at, labels: (i.labels || []).map(l => l.name),
  }));
  const runsRaw = await gh('actions/runs?per_page=30');
  const runs = {};
  for (const r of (runsRaw && runsRaw.workflow_runs) || []) {
    if (!runs[r.name]) runs[r.name] = { when: r.created_at, conclusion: r.conclusion || r.status };
  }

  const state = {
    generated: new Date().toISOString(),
    asof: latest.asof,
    regime: latest.regime,
    agents, paper, options, lab, discovery, holdings, alerts, runs,
  };
  fs.writeFileSync(out, JSON.stringify(state, null, 1));
  console.log(`Wrote ${path.relative(process.cwd(), out)} (as of ${state.asof}, ${agents.length} agents, ${alerts.length} alerts)`);
})();
