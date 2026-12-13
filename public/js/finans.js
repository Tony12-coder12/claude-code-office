// Finance: the agents' books for this month, read like a company's management accounts.
// Budget vs actual by cost center (project), forecast and runway, expense by nature, job costing,
// a live general journal and a stock-ticker strip of the sessions. All amounts are API list-price
// equivalents of the tokens used, not a bill.
import { fmtUsd, fmtDur, fmtClock, esc, modelName } from './util.js';
import { t as msg, locale, fmtPct, fmtDate } from './i18n.js';
import { fin } from './fin-store.js';
import { parseBudget, variance, jobStats } from './fin-model.js';

const SVG = 'http://www.w3.org/2000/svg';
const NATURE = [['in', '#7aa2f7'], ['out', '#9085e9'], ['cw', '#e0af68'], ['cr', '#2ac3a2']];
const STATUS_COLOR = { ok: 'var(--ok)', watch: 'var(--warn)', over: 'var(--err)', unbudgeted: 'var(--accent)', spike: 'var(--err)' };
const pct = x => fmtPct(Math.round(x * 100));
const usd2 = v => fmtUsd(v, { digits: 2 });
const journalUsd = v => (v < 1 ? '$' + v.toFixed(4) : usd2(v));
const monthFmt = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
const DEC = (1.5).toLocaleString(locale).charAt(1);        // the UI language's decimal separator, for typed amounts
const parseAmount = raw => parseBudget(raw, DEC);

function svgEl(tag, attrs = {}, parent) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function niceTicks(max, want = 4) {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const raw = max / want;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return { top, ticks };
}

// "$1,234 U (12%)": a variance against budget, F = favorable (under), U = unfavorable (over)
function varianceHtml(v) {
  const cls = v.fav ? 'fav' : 'unf';
  const tag = msg(v.fav ? 'fin.fav' : 'fin.unf');
  return `<span class="var ${cls}" title="${esc(msg(v.fav ? 'fin.favTip' : 'fin.unfTip'))}">${esc(fmtUsd(Math.abs(v.usd)))} ${esc(tag)}${v.pct ? ` <small>${esc(pct(Math.abs(v.pct)))}</small>` : ''}</span>`;
}

export function createFinans(root, ctx) {
  const { store } = ctx;
  let visible = false, timer = null, raf = 0, editing = null;
  let tickerX = 0, lastFrame = 0, tickerKey = '', burnShown = null, chartKey = '', topQ = 0;

  root.innerHTML = `<div class="fin">
    <div class="fin-head">
      <div>
        <h2>${esc(msg('fin.title'))}</h2>
        <p class="mly-note">${msg('fin.note')}</p>
      </div>
      <label class="fin-budget" title="${esc(msg('fin.budgetTip'))}">
        <span>${esc(msg('fin.budget'))}</span>
        <input id="fin-budget" type="text" inputmode="decimal" autocomplete="off" spellcheck="false">
      </label>
    </div>
    <div class="fin-ticker" role="marquee" aria-label="${esc(msg('fin.ticker'))}"><div class="run" id="fin-run"></div></div>
    <div class="fin-tiles" id="fin-tiles"></div>
    <div class="fin-grid">
      <section class="mcard">
        <header><h3>${esc(msg('fin.cum'))}</h3><span class="sub" id="fin-month"></span></header>
        <div class="fin-legend">
          <span><i class="l-act"></i>${esc(msg('fin.legActual'))}</span>
          <span><i class="l-bud"></i>${esc(msg('fin.legBudget'))}</span>
          <span><i class="l-fc"></i>${esc(msg('fin.legForecast'))}</span>
          <span><i class="l-cap"></i>${esc(msg('fin.legCap'))}</span>
        </div>
        <div class="chart" id="fin-chart"></div>
      </section>
      <section class="mcard fin-alerts">
        <header><h3>${esc(msg('fin.alerts'))}</h3></header>
        <div id="fin-alerts"></div>
      </section>
    </div>
    <section class="mcard fin-cc">
      <header><h3>${esc(msg('fin.cc'))}</h3><span class="sub">${esc(msg('fin.ccSub'))}</span></header>
      <div class="mtable-wrap"><table class="mtable">
        <thead><tr><th>${esc(msg('fin.colCenter'))}</th><th>${esc(msg('fin.colAlloc'))}</th><th>${esc(msg('fin.colActual'))}</th><th>${esc(msg('fin.colBtd'))}</th><th>${esc(msg('fin.colVar'))}</th><th class="c-used">${esc(msg('fin.colUsed'))}</th><th>${esc(msg('fin.colStatus'))}</th></tr></thead>
        <tbody id="fin-cc"></tbody>
      </table></div>
    </section>
    <div class="fin-grid2">
      <section class="mcard">
        <header><h3>${esc(msg('fin.nature'))}</h3><span class="sub">${esc(msg('fin.natureSub'))}</span></header>
        <div id="fin-nature"></div>
      </section>
      <section class="mcard">
        <header><h3>${esc(msg('fin.jobs'))}</h3><span class="sub">${esc(msg('fin.jobsSub'))}</span></header>
        <div id="fin-jobs"></div>
      </section>
    </div>
    <section class="mcard fin-journal">
      <header><h3>${esc(msg('fin.journal'))}</h3><span class="sub">${esc(msg('fin.journalSub'))}</span></header>
      <div class="jlist" id="fin-journal"></div>
    </section>
  </div>`;
  const $ = s => root.querySelector(s);

  // ------------------------------------------------------------ budget field

  const input = $('#fin-budget');
  function syncBudgetField() {
    if (document.activeElement === input) return;
    const s = fin.snap();
    input.value = fin.settings.budget != null ? Math.round(fin.settings.budget).toLocaleString(locale) : '';
    input.placeholder = msg('fin.budgetPh', { v: fmtUsd(s.autoBudget) });
  }
  let applying = false;
  function applyBudget() {
    const raw = input.value.trim();
    if (!raw) { input.classList.remove('bad'); fin.setBudget(null); }
    else {
      const v = parseAmount(raw);
      if (v == null) {
        input.classList.remove('bad'); void input.offsetWidth; input.classList.add('bad');
        return;
      }
      input.classList.remove('bad');
      fin.setBudget(v);
    }
    applying = true; input.blur(); applying = false;
    syncBudgetField();
    render(true);
  }
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); applyBudget(); }
    if (e.key === 'Escape') { input.classList.remove('bad'); input.blur(); syncBudgetField(); }
  });
  input.addEventListener('blur', () => {
    if (applying) return;
    const raw = input.value.trim();
    if ((raw ? parseAmount(raw) : null) !== fin.settings.budget) applyBudget(); else syncBudgetField();
  });
  input.addEventListener('input', () => input.classList.remove('bad'));

  // ------------------------------------------------------------ ticker

  function renderTicker(s) {
    const items = s.quotes.map(q => {
      const alert = q.status === 'over' || q.status === 'spike';
      const cls = alert ? 'alert' : q.chg > 0.005 ? 'up' : 'flat';
      const arrow = q.chg > 0.005 ? '▲' : '▬';
      return `<span class="q ${cls}" data-id="${esc(q.id)}"><i class="sw" style="background:${esc(q.color)}"></i><b>${esc(q.sym)}</b>${esc(usd2(q.px))}<em>${arrow} ${esc(usd2(q.chg))}</em></span>`;
    }).join('');
    const key = items;
    if (key === tickerKey) return;
    tickerKey = key;
    const run = $('#fin-run');
    // two copies side by side: the strip scrolls by one copy's width and wraps around seamlessly
    run.innerHTML = items ? `<div class="copy">${items}</div><div class="copy" aria-hidden="true">${items}</div>` : `<div class="copy faint">${esc(msg('fin.noQuotes'))}</div>`;
  }

  // ------------------------------------------------------------ tiles

  function renderTiles(s) {
    const info = s.info;
    const auto = fin.settings.budget == null;
    const fcVar = variance(s.budget, s.forecast);
    let rwBig, rwSub;
    if (s.runway.over) { rwBig = msg('fin.overBudget'); rwSub = msg('fin.overBudgetSub', { v: fmtUsd(s.mtd - s.budget) }); }
    else if (s.runway.at == null) { rwBig = msg('fin.noPace'); rwSub = msg('fin.noPaceSub'); }
    else if (s.runway.beyond) { rwBig = msg('fin.lastsPast'); rwSub = msg('fin.lastsPastSub', { v: fmtUsd(Math.max(0, s.budget - s.forecast)) }); }
    else { rwBig = fmtDate('short', new Date(s.runway.at)); rwSub = msg('fin.runsOut'); }
    const used = s.budget > 0 ? s.mtd / s.budget : 0;
    const gaugeCls = used > 1 ? 'over' : used > info.frac * 1.1 ? 'watch' : 'ok';
    $('#fin-tiles').innerHTML = `
      <div class="tile t-mtd"><h4>${esc(msg('fin.mtd'))}</h4><div class="big">${esc(fmtUsd(s.mtd))}</div>
        <div class="sub">${esc(msg('fin.vsBtd', { v: fmtUsd(s.btd) }))} ${varianceHtml(s.v)}</div></div>
      <div class="tile t-budget"><h4>${esc(msg('fin.budget'))}</h4><div class="big">${esc(fmtUsd(s.budget))}${auto ? `<small>${esc(msg('fin.auto'))}</small>` : ''}</div>
        <div class="fgauge ${gaugeCls}"><i style="width:${Math.min(100, used * 100).toFixed(1)}%"></i><b style="left:${(info.frac * 100).toFixed(1)}%" title="${esc(msg('fin.todayMark'))}"></b></div>
        <div class="sub">${esc(msg('fin.used', { p: pct(used), m: pct(info.frac) }))}</div></div>
      <div class="tile t-forecast"><h4>${esc(msg('fin.forecast'))}</h4><div class="big">${esc(fmtUsd(s.forecast))}</div>
        <div class="sub"><span class="var ${fcVar.fav ? 'fav' : 'unf'}">${esc(msg(fcVar.fav ? 'fin.underBy' : 'fin.overBy', { v: fmtUsd(Math.abs(fcVar.usd)) }))}</span></div>
        <div class="sub faint">${esc(msg('fin.pace', { v: fmtUsd(s.pace) }))}</div></div>
      <div class="tile t-burn"><h4><span class="live-dot"></span>${esc(msg('fin.burn'))}</h4><div class="big"><span id="fin-burn">${esc(usd2(burnShown == null ? s.hourRate : burnShown))}</span><small>${esc(msg('fin.perHour'))}</small></div>
        <div class="sub">${esc(msg('fin.burnSub', { t: fmtUsd(s.today), a: fmtUsd(s.avg7) }))}</div></div>
      <div class="tile t-runway"><h4>${esc(msg('fin.runway'))}</h4><div class="big ${s.runway.over ? 'neg' : ''}">${esc(rwBig)}</div>
        <div class="sub">${esc(rwSub)}</div></div>`;
  }

  // ------------------------------------------------------------ cumulative chart

  function renderChart(s) {
    const host = $('#fin-chart');
    const W = Math.max(320, host.clientWidth || 640), H = 250;
    const key = [W, Math.round(s.mtd * 100), s.budget, Math.round(s.forecast), s.info.key, Math.floor(s.info.elapsed * 96)].join('|');
    if (key === chartKey) return;
    chartKey = key;
    const { info, cum } = s;
    const padL = 54, padR = 16, padT = 12, padB = 26;
    const top = niceTicks(Math.max(s.budget, s.forecast, s.mtd, 1) * 1.06);
    const x = d => padL + (d / info.days) * (W - padL - padR);
    const y = v => padT + (1 - v / top.top) * (H - padT - padB);
    host.textContent = '';
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': msg('fin.cum') }, host);
    const defs = svgEl('defs', {}, svg);
    const grad = svgEl('linearGradient', { id: 'fin-area', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    svgEl('stop', { offset: '0%', 'stop-color': '#9085e9', 'stop-opacity': '.35' }, grad);
    svgEl('stop', { offset: '100%', 'stop-color': '#9085e9', 'stop-opacity': '0' }, grad);
    const grid = svgEl('g', { class: 'grid' }, svg);
    for (const v of top.ticks) {
      svgEl('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v) }, grid);
      svgEl('text', { x: padL - 8, y: y(v) + 4, 'text-anchor': 'end' }, svg).textContent = fmtUsd(v, { compact: true });
    }
    for (const d of [1, 8, 15, 22, 29].filter(d => d <= info.days)) {
      svgEl('text', { x: x(d - 0.5), y: H - 8, 'text-anchor': 'middle' }, svg).textContent = String(d);
    }
    svgEl('line', { class: 'base', x1: padL, x2: W - padR, y1: y(0), y2: y(0) }, svg);
    // budget cap and straight-line budget
    svgEl('line', { class: 'fin-cap', x1: padL, x2: W - padR, y1: y(s.budget), y2: y(s.budget) }, svg);
    svgEl('text', { class: 'lbl', x: padL + 8, y: y(s.budget) - 7, 'text-anchor': 'start' }, svg).textContent = msg('fin.capLbl', { v: fmtUsd(s.budget) });
    svgEl('line', { class: 'fin-bud', x1: x(0), y1: y(0), x2: x(info.days), y2: y(s.budget) }, svg);
    // actual: end of each finished day, then "now"
    const todayN = Number(info.today.slice(8, 10));
    const pts = [[0, 0]];
    for (let d = 1; d < todayN; d++) pts.push([d, cum[d - 1] || 0]);
    pts.push([info.elapsed, s.mtd]);
    const line = pts.map(([d, v], i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)},${y(v).toFixed(1)}`).join('');
    svgEl('path', { d: `${line}L${x(info.elapsed).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z`, fill: 'url(#fin-area)' }, svg);
    svgEl('path', { class: 'fin-act', d: line }, svg);
    svgEl('line', { class: 'fin-fc', x1: x(info.elapsed), y1: y(s.mtd), x2: x(info.days), y2: y(s.forecast) }, svg);
    svgEl('circle', { class: 'fin-fc-end', cx: x(info.days), cy: y(s.forecast), r: 3.5 }, svg);
    svgEl('circle', { class: 'fin-now-ring', cx: x(info.elapsed), cy: y(s.mtd), r: 5 }, svg);
    svgEl('circle', { class: 'fin-now', cx: x(info.elapsed), cy: y(s.mtd), r: 4 }, svg);
    // hover: one column per day
    const [yy, mm] = info.key.split('-').map(Number);
    for (let d = 1; d <= info.days; d++) {
      const hit = svgEl('rect', { class: 'hit', x: x(d - 1), y: padT, width: x(1) - x(0), height: H - padT - padB }, svg);
      hit.addEventListener('mousemove', e => {
        const dk = `${yy}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const spent = (fin.history && fin.history.days[dk]) || 0;
        const c = d <= todayN ? cum[d - 1] : null;
        ctx.tip.show(`<div class="h">${esc(fmtDate('long', new Date(yy, mm - 1, d)))}</div>` +
          (c != null ? `<div class="m">${esc(msg('fin.tipSpent', { v: usd2(spent) }))}</div><div class="m">${esc(msg('fin.tipCum', { v: fmtUsd(c) }))}</div>` : `<div class="m">${esc(msg('fin.tipAhead'))}</div>`) +
          `<div class="m faint">${esc(msg('fin.tipBtd', { v: fmtUsd((s.budget * d) / info.days) }))}</div>`, e.clientX, e.clientY);
      });
      hit.addEventListener('mouseleave', () => ctx.tip.hide());
    }
    $('#fin-month').textContent = monthFmt.format(new Date(yy, mm - 1, 1));
  }

  // ------------------------------------------------------------ cost centers

  function renderCenters(s) {
    if (editing) return; // leave the open allocation field alone
    const body = $('#fin-cc');
    if (!s.centers.length) { body.innerHTML = `<tr><td colspan="7" class="m-empty">${esc(msg('fin.noCenters'))}</td></tr>`; return; }
    body.innerHTML = s.centers.map(c => {
      const vb = variance(c.btd, c.actual);
      const st = c.status;
      const usedW = c.used == null ? 0 : Math.min(100, c.used * 100);
      const set = c.project in fin.settings.overrides;
      return `<tr class="st-${st}" data-p="${esc(c.project)}">
        <td><span class="sw" style="background:${esc(c.color)}"></span>${esc(c.project || '—')}</td>
        <td><button class="alloc${set ? ' set' : ''}" title="${esc(msg('fin.allocTip'))}">${esc(fmtUsd(c.budget))}${set ? ` <small>${esc(msg('fin.overridden'))}</small>` : ''}</button></td>
        <td><b>${esc(fmtUsd(c.actual))}</b></td>
        <td>${esc(fmtUsd(c.btd))}</td>
        <td>${c.budget > 0 ? varianceHtml(vb) : '<span class="faint">—</span>'}</td>
        <td class="c-used"><div class="ubar ${st}"><i style="width:${usedW.toFixed(1)}%"></i><b style="left:${(s.info.frac * 100).toFixed(1)}%"></b></div><span>${c.used == null ? '—' : esc(pct(c.used))}</span></td>
        <td><span class="stchip" style="--c:${STATUS_COLOR[st]}">${esc(msg('fin.st.' + st))}</span></td>
      </tr>`;
    }).join('');
  }
  $('#fin-cc').addEventListener('click', e => {
    const b = e.target.closest('button.alloc');
    if (!b) return;
    const project = b.closest('tr').dataset.p;
    editing = project;
    const cur = fin.settings.overrides[project];
    b.outerHTML = `<input class="alloc-in" type="text" inputmode="decimal" value="${cur != null ? Math.round(cur) : ''}" placeholder="${esc(msg('fin.allocPh'))}">`;
    const inp = $('#fin-cc .alloc-in');
    inp.focus();
    const done = apply => {
      if (editing !== project) return;
      if (apply) {
        const raw = inp.value.trim();
        if (raw && parseAmount(raw) == null) { inp.classList.remove('bad'); void inp.offsetWidth; inp.classList.add('bad'); return; }
        fin.setOverride(project, raw ? parseAmount(raw) : null);
      }
      editing = null;
      render(true);
    };
    inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(false));
  });

  // ------------------------------------------------------------ expense by nature

  function renderNature(s) {
    const n = s.nature;
    const total = n.in + n.out + n.cw + n.cr;
    const host = $('#fin-nature');
    if (!(total > 0)) { host.innerHTML = `<div class="m-empty">${esc(msg('fin.noSpend'))}</div>`; return; }
    const bar = NATURE.map(([k, c]) => `<i style="flex:${n[k]} 1 0;background:${c}" title="${esc(msg('fin.n.' + k))}"></i>`).join('');
    const rows = NATURE.map(([k, c]) => `<div class="nrow"><span class="sw" style="background:${c}"></span><span>${esc(msg('fin.n.' + k))}</span><b>${esc(fmtUsd(n[k]))}</b><em>${esc(pct(n[k] / total))}</em></div>`).join('');
    const gross = total + n.savings;
    host.innerHTML = `<div class="mixbar">${bar}</div>${rows}<div class="nrow ntotal"><span></span><span>${esc(msg('fin.n.total'))}</span><b>${esc(fmtUsd(total))}</b><em></em></div>` +
      `<div class="fin-saved">${msg('fin.saved', { v: esc(fmtUsd(n.savings)), p: esc(pct(gross > 0 ? n.savings / gross : 0)) })}</div>`;
  }

  // ------------------------------------------------------------ job costing

  function renderJobs() {
    const jobs = [...store.agents.values()].filter(a => a.kind === 'sub' && a.status === 'done' && a.usd > 0)
      .map(a => ({ a, end: a.since || a.updated || a.started || 0 }))
      .sort((x, y) => y.end - x.end);
    const host = $('#fin-jobs');
    if (!jobs.length) { host.innerHTML = `<div class="m-empty">${esc(msg('fin.noJobs'))}</div>`; return; }
    const st = jobStats(jobs.map(j => j.a.usd));
    const rows = jobs.slice(0, 12).map(({ a, end }) => {
      const parent = store.agents.get(a.parent);
      const proj = a.project || (parent && parent.project) || '';
      return `<tr><td class="jdesc" title="${esc(a.desc || '')}">${esc(a.desc || a.name || '—')}</td><td><span class="sw" style="background:${esc(a.color || '#888')}"></span>${esc(proj)}</td><td>${esc(a.started ? fmtDur(end - a.started) : '—')}</td><td><b>${esc(usd2(a.usd))}</b></td></tr>`;
    }).join('');
    host.innerHTML = `<div class="jobstats">${msg('fin.jobStats', { n: st.n, avg: esc(usd2(st.avg)), med: esc(usd2(st.median)), max: esc(usd2(st.max)) })}</div>
      <div class="mtable-wrap"><table class="mtable"><thead><tr><th>${esc(msg('fin.colJob'))}</th><th>${esc(msg('fin.colProject'))}</th><th>${esc(msg('fin.colDur'))}</th><th>${esc(msg('fin.colCost'))}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  // ------------------------------------------------------------ journal

  function renderJournal() {
    const list = fin.charges.slice(-160).sort((a, b) => b.ts - a.ts || b.q - a.q).slice(0, 40);
    const host = $('#fin-journal');
    if (!list.length) { host.innerHTML = `<div class="m-empty">${esc(msg('fin.noJournal'))}</div>`; return; }
    const prevTop = topQ;
    topQ = Math.max(topQ, ...list.map(c => c.q));
    host.innerHTML = list.map(c => `<div class="jr${prevTop && c.q > prevTop ? ' new' : ''}" data-q="${c.q}">
      <span class="jt">${esc(fmtClock(c.ts, true))}</span>
      <span class="jdr">${esc(msg('fin.dr'))} <i>— ${esc(c.p || '—')}</i></span>
      <span class="jcr">${esc(msg('fin.cr'))}</span>
      <span class="jm">${esc(modelName(c.m))}</span>
      <b class="ja">${esc(journalUsd(c.usd))}</b></div>`).join('');
  }

  // ------------------------------------------------------------ alerts

  function renderAlerts(s) {
    const host = $('#fin-alerts');
    if (!s.alerts.length) { host.innerHTML = `<div class="m-empty">${esc(msg('fin.noAlerts'))}</div>`; return; }
    const t = store.now();
    const list = [...s.alerts].sort((a, b) => (b.active - a.active) || (b.at - a.at));
    host.innerHTML = list.map(a => {
      const mins = Math.max(0, Math.round((t - a.at) / 60e3));
      const when = mins ? msg('time.minAgo', { n: mins }) : msg('time.now');
      return `<div class="al k-${a.kind}${a.active ? '' : ' cleared'}" style="--c:${STATUS_COLOR[a.kind] || 'var(--warn)'}">
        <i></i><span>${esc(msg('fin.a.' + a.kind, { p: a.project || '' }))}</span><em>${esc(a.active ? when : msg('fin.cleared'))}</em></div>`;
    }).join('');
  }

  // ------------------------------------------------------------ loop

  function render(force) {
    if (!visible) return;
    const s = fin.snap();
    if (force) chartKey = '';
    syncBudgetField();
    renderTicker(s);
    renderTiles(s);
    renderChart(s);
    renderCenters(s);
    renderNature(s);
    renderJobs();
    renderJournal();
    renderAlerts(s);
  }

  // ticker scroll and the burn counter run per frame while the tab is open
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function frame(ts) {
    raf = requestAnimationFrame(frame);
    const dt = lastFrame ? Math.min(0.1, (ts - lastFrame) / 1000) : 0;
    lastFrame = ts;
    const run = $('#fin-run');
    const copy = run.firstElementChild;
    if (copy && !reduced && run.children.length > 1) {
      const w = copy.offsetWidth;
      tickerX = w > 0 ? (tickerX + 55 * dt) % w : 0;
      run.style.transform = `translateX(${-tickerX}px)`;
    }
    const target = fin.snap().hourRate;
    burnShown = burnShown == null ? target : burnShown + (target - burnShown) * Math.min(1, dt * 1.5);
    const b = document.getElementById('fin-burn');
    if (b) b.textContent = usd2(burnShown);
  }

  const off = fin.on(type => { if (visible && type !== 'charges') render(type === 'settings'); });
  const ro = new ResizeObserver(() => { if (visible) { chartKey = ''; renderChart(fin.snap()); } });
  ro.observe(root);

  return {
    show() {
      visible = true;
      render(true);
      timer = setInterval(() => render(false), 1000);
      lastFrame = 0;
      raf = requestAnimationFrame(frame);
    },
    hide() {
      visible = false;
      clearInterval(timer);
      cancelAnimationFrame(raf);
      ctx.tip.hide();
    },
    update() { /* the 1 s loop keeps the tab current */ },
    destroy() { off(); ro.disconnect(); },
  };
}
