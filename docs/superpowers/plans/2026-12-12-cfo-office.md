# The CFO's Office Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a finance department to Claude Code Office: live per-message spend, a Finance tab that reads like a company's books, and a Finance pavilion in the 3D office with couriers, a ticker, a vault and a controller, so something is always happening on screen.

**Architecture:** The server prices every assistant message as it is ingested (shared `pricing.js`, live `ledger.js`) and streams "charges" over the existing SSE channel; a new `/api/finance` endpoint serves the history the Finance tab needs. In the browser a pure `fin-model.js` does the accounting math, `fin-store.js` holds budget settings + history + live charges, `finans.js` renders the tab, and `ofis-finance.js` is a built-in office add-on (using the existing add-on API) that draws the pavilion and animates money moving.

**Tech Stack:** Node 18+ (no runtime deps), `node:test`, vanilla ES modules, three.js (vendored), SSE.

**Spec:** `docs/superpowers/specs/2026-12-12-cfo-office-design.md`

## Global Constraints

- Zero runtime dependencies; Node ≥ 18; never write to `~/.claude`; bind `127.0.0.1` only (unchanged).
- Every number is an "API list price equivalent"; copy says so where money appears.
- Must work end to end in `--demo`; software-WebGL low-power mode keeps working.
- English and Turkish strings for all new UI (`public/js/i18n.js`, both dictionaries).
- Existing tabs, real mode and the optional `local/ofis-extras.js` add-on keep working.
- Couriers: at most 10 walking at once. Invoice step `clamp(ratePerHour / 450, 0.05, 5)` dollars.
- Spike rule: `usd5m * 12 > 2.5 * usd60m && usd5m >= 1`.
- Cost-center status: `over` if actual > budget, `watch` if actual > 1.1 × budget-to-date, `unbudgeted` if budget is 0 and actual > 0, else `ok`.
- Budget storage: `localStorage['cco.fin']` = `{ budget: number|null, overrides: { [project]: number } }`; demo uses `localStorage['cco.fin.demo']`.

## Review Focus

1. **Empty office / no history** (real mode, nothing ever recorded): Finance tab shows $0 and an auto budget of $100, no NaN/Infinity anywhere; the pavilion still renders and animates. → fin-model tests `defaultBudget({}) === 100`, `snapshot of empty history` in Task 5; Playwright check with zero agents in Task 7.
2. **Bad budget input** (`abc`, `-5`, empty, `6,400`, `$6.4k`): invalid input never becomes the budget; empty means "auto". → `parseBudget` tests in Task 5.
3. **First minutes of a month** (elapsed ≈ 0): budget-to-date ≈ 0 must not produce Infinity/NaN variance or a wild forecast. → `variance(0, x)` and `monthInfo(1st 00:00)` tests in Task 5.
4. **A project with spend but no prior history** (allocation 0): shows `unbudgeted`, not "∞% used". → `costCenters` test in Task 5.
5. **Startup in real mode**: the transcript tail read at startup must not be counted again on top of the cached cost totals, and streamed duplicate records of one message must be priced once. → ledger tests in Task 2.

---

### Task 1: Shared pricing module and test runner

**Files:**
- Create: `pricing.js`
- Modify: `cost-worker.js` (remove `PRICES`/`priceOf`/`costOf`, require them from `./pricing.js`)
- Modify: `package.json` (`"scripts.test": "node --test test/"`, add `"pricing.js"`, `"ledger.js"` to `files`)
- Test: `test/pricing.test.js`

**Interfaces:**
- Produces (CommonJS):
  - `priceOf(model: string) → { i, o, cr } | null` ($ per million tokens, table moved verbatim from cost-worker.js)
  - `costOf(model, usage, outDelta: number, first: boolean) → [inp, out, cw5, cw1, cr, usd, msgs]` (moved verbatim)
  - `natureUsd(model: string, row: number[7]) → [inUsd, outUsd, cwUsd, crUsd]` — token kinds priced separately (cw5 × 1.25 i, cw1 × 2 i), then scaled so the four sum to `row[5]` (keeps fast mode/web search in); all zeros when the model is unpriced or the raw sum is 0.
  - `cacheSavings(model, row) → number` = `row[4] * (i - cr) / 1e6` (0 if unpriced).

- [ ] **Step 1: Write the failing tests** in `test/pricing.test.js`:
  - `priceOf('claude-opus-5-5')` deep-equals `{ i: 4, o: 20, cr: 0.2 }`; `priceOf('gpt-4')` is `null`.
  - `costOf('claude-opus-5-5', { input_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6, output_tokens: 1e6 }, 1e6, true)[5]` ≈ `4 + 20 + 4*1.25 + 0.2` (= 29.2).
  - `costOf(..., 500, false)` (delta record) prices only 500 output tokens: `usd ≈ 500*20/1e6`, msgs 0.
  - `natureUsd('claude-opus-5-5', [1e6, 1e6, 1e6, 0, 1e6, 29.2, 1])` ≈ `[4, 20, 5, 0.2]`; with `row[5] = 58.4` every entry doubles.
  - `cacheSavings('claude-opus-5-5', [0,0,0,0,1e6,0,0])` ≈ `3.8`.
- [ ] **Step 2: Run** `node --test test/` → FAIL (`Cannot find module '../pricing.js'`).
- [ ] **Step 3: Implement** `pricing.js` and switch `cost-worker.js` to it; add the npm script.
- [ ] **Step 4: Run** `node --test test/` → all pass. Also `node server.js --demo --port 7401` starts and `GET /api/cost` returns JSON (then stop it).
- [ ] **Step 5: Commit** `git commit -m "Extract shared pricing module; add node:test runner"`

### Task 2: Live ledger

**Files:**
- Create: `ledger.js`
- Test: `test/ledger.test.js`

**Interfaces:**
- Consumes: `costOf`, `natureUsd`, `cacheSavings` from Task 1.
- Produces (CommonJS) `createLedger({ bootAt: number, trackScans = true, keep = 400, now = Date.now })` returning:
  - `add(agent: { id, parent, project }, msg: { id, model, usage }, ts: number) → charge | null` — de-dup per `msg.id` exactly like cost-worker (first record full, later records only a positive output delta, else `null`); skip `<synthetic>`/missing model/zero usd. `charge = { q, id, a, r, p, m, usd, n: [in$, out$, cw$, cr$], s: savings$, ts, o: outputTokens, live }` with `q` a 1-based sequence, `r = agent.parent || agent.id`, `live = ts >= bootAt`.
  - `seq` (getter, last q) · `drain() → charge[]` live charges since the previous drain · `recent(n = keep) → charge[]` oldest first (live and not) · `backfillOf(agentId) → usd` (sum of non-live charges).
  - Pending (live charges not yet in a cost scan): `pendingTotal()`, `pendingBy(kind: 'day'|'hour'|'agent'|'root', key) → usd`, `pendingDays() → { day: usd }`, `pendingProjDays() → { project: { day: usd } }`, `pendingNature() → { [monthKey 'YYYY-MM']: [in, out, cw, cr, savings] }`.
  - `markScanned(t)` — drops from pending every charge ingested (`now()` at `add`) at or before `t`; no-op when `trackScans` is false.
  - Keys are local time: day `YYYY-MM-DD`, hour `YYYY-MM-DDTHH` (same as server.js `dayKey` / cost-worker `hourKey`).

- [ ] **Step 1: Write the failing tests** (`test/ledger.test.js`, fake `now`):
  - two records with the same `msg.id`, outputs 100 then 300 → two charges, second `usd` prices only 200 output tokens; a third record with output 300 → `null`.
  - record with `ts < bootAt` → charge `live: false`, not in `drain()`, `pendingTotal() === 0`, counted in `backfillOf`.
  - live charges: `drain()` returns them once; second `drain()` is `[]`; `pendingBy('root', mainId)` includes a subagent's charge (`agent.parent = mainId`).
  - `markScanned(t)` removes charges ingested ≤ t from all pending accessors; later charges stay.
  - `trackScans: false` → `markScanned` changes nothing.
  - `recent()` is capped at `keep`.
- [ ] **Step 2: Run** `node --test test/` → FAIL (module missing).
- [ ] **Step 3: Implement** `ledger.js`: running aggregate maps updated in `add`; a queue of pending charges (only when `trackScans`) popped in `markScanned`; `seen` map of message id → output tokens capped at 4000 entries (delete oldest).
- [ ] **Step 4: Run** `node --test test/` → pass.
- [ ] **Step 5: Commit** `git commit -m "Add live charge ledger"`

### Task 3: Server integration and /api/finance

**Files:**
- Modify: `server.js`, `cost-worker.js`
- Test: `test/server.test.js`

**Interfaces:**
- Consumes: Task 1, Task 2.
- Produces:
  - `onAssistant` calls `ledger.add(a, msg, ts)` when `msg.usage` is present.
  - SSE `tick` payload gains `charges: charge[]` (from `drain()`); `snap` gains `charges: ledger.recent(300)`; `cost` payload gains `q: ledger.seq`.
  - `costTotals()` adds pending: `today += pendingBy('day', today)`, `hour`/`prevHour` via `'hour'`, `week`/`month` by summing `pendingDays()` over their days, `all += pendingTotal()`.
  - `usdOf(a)` = cached scan value + `pendingBy(a.kind === 'main' ? 'root' : 'agent', a.id)`.
  - Worker: `summary()` adds `projects[p].days = { day: usd }`; the `summary` message adds `started` (scan start ms). Server calls `ledger.markScanned(m.started)` on every non-cached summary.
  - `GET api/finance` → `{ now, q, demo, scannedAt, days: { day: usd }, projects: { name: { days: { day: usd }, sessions, color } }, nature: { in, out, cw, cr, savings }, ledger: charge[] }` — `days`/`projects` = scan summary + pending; `nature` = current month: `natureUsd`/`cacheSavings` over `summary.days[d][model]` rows of this month + `pendingNature()[month]`.
  - `createOffice()` handle exposes nothing new; tests use `createOffice({ demo: true, loadConfigFiles: false }).listen(0, …)`. (Make `listen` pass the real port to the callback URL when `port === 0`.)

- [ ] **Step 1: Write the failing test** `test/server.test.js`: start a demo office on port 0; `GET /api/finance` → `days` has today's key with a number > 0, `projects['atlas-api'].days` exists, `nature.in + nature.out + nature.cw + nature.cr > 0`, `ledger.length > 0`, every ledger entry has `q, a, r, usd, ts`. Read the SSE stream until a `tick` with a non-empty `charges` array arrives (timeout 15 s); each has `live === true`. Close the server.
- [ ] **Step 2: Run** `node --test test/server.test.js` → FAIL (404 / no charges).
- [ ] **Step 3: Implement** the server and worker changes above.
- [ ] **Step 4: Run** `node --test test/` → pass.
- [ ] **Step 5: Commit** `git commit -m "Stream live charges; add /api/finance"`

### Task 4: Demo tuning (busier office, coherent money)

**Files:**
- Modify: `demo.js`, `server.js` (demo start)
- Test: extend `test/server.test.js`

**Interfaces:**
- Consumes: ledger (Task 2), server start (Task 3).
- Produces: `costSummary(rate)` where `rate` = live demo spend in $/hour measured from the backfill (server computes `sum(backfill usd in the last 2 h) / 2`). History: weekday ≈ `rate × (7 + 4·rnd)` hours, weekend ≈ `rate × (1.5 + 2·rnd)`, mild upward trend; today's hours follow the existing weighting; `projects[p].days` split by the existing shares ±20% noise (per-day project sums equal the day total). After `costSummary`, the server sets `summary.files[a.file] = ledger.backfillOf(a.id)` for every demo agent. Subagent tasks: `maxSteps` `8 + rnd·22` (was `25 + rnd·45`); spawn chance when below target `0.3` (was `0.12`).

- [ ] **Step 1: Write the failing test**: demo `/api/finance` has a numeric `rate` (live demo $/h; `null` in real mode); for yesterday, the sum of `projects[*].days[yesterday]` equals `days[yesterday]` within 1%; the mean of the weekday totals in the last 30 days divided by `rate` lies in [5, 13].
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test test/` → pass; start the demo and confirm at `/api/state` after 60 s that ≥ 3 subagents changed status (walk-ins/outs happen).
- [ ] **Step 5: Commit** `git commit -m "Demo: busier subagents, cost history matched to live spend"`

### Task 5: Finance math (fin-model.js)

**Files:**
- Create: `public/js/fin-model.js`, `public/js/package.json` (`{ "type": "module" }` so Node can import the browser modules)
- Test: `test/fin-model.test.mjs`

**Interfaces:**
- Produces (ESM, no DOM, no imports):
  - `dayKey(ms) → 'YYYY-MM-DD'` (local)
  - `monthInfo(ms) → { key: 'YYYY-MM', start, end, days, elapsed, frac, remaining, today }` (elapsed/remaining in days, frac = elapsed/days)
  - `niceBudget(x) → number` — x ≤ 0 → 100; step 50 (<1k), 100 (<10k), 500 (<50k), else 1000; `ceil(x/step)*step`
  - `parseBudget(s) → number | null` — strips `$`, spaces, `,`; `k` suffix ×1000; returns null for non-finite or ≤ 0
  - `defaultBudget(days, ms) → number` — `niceBudget(sum of the last 30 days incl. today × monthDays / 30)`
  - `trailingAvg(days, ms, n = 7) → number` — mean of the n days before today (today excluded)
  - `variance(budget, actual) → { usd, pct, fav }` — `usd = budget - actual`, `pct = budget > 0 ? usd / budget : 0`, `fav = actual <= budget`
  - `forecastMonthEnd(mtd, avgDaily, remainingDays) → number`
  - `runway(budget, mtd, avgDaily, ms) → { at: number|null, over: boolean, beyond: boolean }` — over if mtd ≥ budget; at = ms + (budget − mtd)/avgDaily days; beyond if at > month end; at null if avgDaily ≤ 0
  - `allocate(budget, share30, overrides = {}) → { project: usd }` — overrides first; the rest split by share of the non-overridden projects' 30-day spend; never negative
  - `costCenters({ allocation, actual, frac }) → [{ project, budget, actual, btd, v: variance, used: number|null, status }]` sorted by actual desc (status rules in Global Constraints; `used` null when budget is 0)
  - `cumulative(days, info) → (number|null)[]` — length `info.days`, running total through today, null after
  - `invoiceStep(ratePerHour) → number`, `accrue(acc: Map, room, usd, step, free) → n` (adds usd; n = min(whole steps, free); subtracts n steps; caps the leftover at `2 × step`)
  - `isSpike(usd5m, usd60m) → boolean`, `symbol(project) → string` (uppercase, non-alphanumerics → `-`, max 10 chars), `jobStats(costs: number[]) → { n, avg, median, max }`

- [ ] **Step 1: Write the failing tests** (`test/fin-model.test.mjs`), including the Review Focus cases:
  - `niceBudget(6369) === 6400`, `niceBudget(0) === 100`, `niceBudget(731) === 750`, `niceBudget(23210) === 23500`.
  - `parseBudget('abc') === null`, `parseBudget('-5') === null`, `parseBudget('') === null`, `parseBudget('6,400') === 6400`, `parseBudget('$6.4k') === 6400`.
  - `defaultBudget({}, Date.now()) === 100`.
  - `variance(0, 50)` → `{ usd: -50, pct: 0, fav: false }`; `variance(1000, 800).fav === true`.
  - `monthInfo(new Date(2026, 11, 1).getTime())` → `days 31`, `elapsed 0`, `frac 0`, `key '2026-12'`; on Dec 16 12:00 → `elapsed 15.5`.
  - `forecastMonthEnd(1000, 100, 10) === 2000`; `runway(1000, 400, 100, Dec 1 ms).at` is 6 days later; `runway(1000, 1200, 100, …).over === true`; `runway(1000, 0, 0, …).at === null`.
  - `allocate(1000, { a: 300, b: 100 }, { c: 200 })` → `{ a: 600, b: 200, c: 200 }`.
  - `costCenters({ allocation: { a: 100, n: 0 }, actual: { a: 60, n: 5 }, frac: 0.5 })`: `a.status === 'watch'` (60 > 1.1×50), `n.status === 'unbudgeted'`, `n.used === null`.
  - `cumulative({ '2026-12-01': 10, '2026-12-02': 5 }, monthInfo(Dec 2 noon))` starts `[10, 15, null, …]`, length 31.
  - `invoiceStep(290) ≈ 0.644`, `invoiceStep(1) === 0.05`, `invoiceStep(1e6) === 5`; `accrue(acc, 'r', 2.3, 1, 10) === 2` leaving 0.3; then `accrue(acc, 'r', 50, 1, 3) === 3` leaving exactly 2.
  - `isSpike(2, 4) === true`, `isSpike(0.5, 0.5) === false` (< $1), `isSpike(1, 12) === false`.
  - `symbol('atlas-api') === 'ATLAS-API'`, `symbol('my very long project') === 'MY-VERY-LO'`.
- [ ] **Step 2: Run** `node --test test/` → FAIL.
- [ ] **Step 3: Implement** `fin-model.js`.
- [ ] **Step 4: Run** `node --test test/` → pass.
- [ ] **Step 5: Commit** `git commit -m "Add finance model (budget, variance, forecast, allocation)"`

### Task 6: Client finance store and app wiring

**Files:**
- Create: `public/js/fin-store.js`
- Modify: `public/js/main.js` (wire SSE + header live "today"), `public/js/util.js` only if a formatter is missing

**Interfaces:**
- Consumes: fin-model (Task 5), `/api/finance` + SSE `charges`/`q` (Task 3).
- Produces `export const fin`:
  - `attach(store)`, `load() → Promise` (fetch `api/finance`), `addCharges(list, live: boolean)` (dedupe by `q`; charges with `q > history.q` are folded into `history.days`, `history.projects[p].days`, `history.nature`), `on(fn(type: 'history'|'charges'|'settings', payload)) → unsubscribe` (`'charges'` payload = the new charges and the `live` flag).
  - `settings` (`{ budget, overrides }`), `setBudget(n|null)`, `setOverride(project, n|null)`.
  - `rate(ms, filter?) → usd` over buffered live charges newer than `now − ms` (filter receives a charge).
  - `snap() → FinSnapshot` memoized 500 ms: `{ ready, info, budget, autoBudget, mtd, today, btd, v, avg7, forecast, hourRate, runway, centers, nature, cum, quotes: [{ id, sym, project, color, px, chg, status }], alerts: [{ key, kind: 'over'|'watch'|'unbudgeted'|'spike'|'forecast', project, at }] }` — `hourRate = rate(60 min)` (×60/elapsed minutes while fewer than 60 min of charges exist); demo with no saved demo budget seeds `niceBudget(forecast × 0.92)` once into `cco.fin.demo`; alerts keep the time a condition first appeared (log of last 20).
  - `window.__fin = fin` for verification.
- main.js: `fin.attach(store)`; `snap` → `fin.addCharges(d.charges || [], false)`; `tick` → `fin.addCharges(d.charges || [], true)`; first connect and each `cost` event whose `scannedAt` changed → `fin.load()`; header "today" KPI shows `fin.snap().today` once ready (re-render every 2 s while it changes).

- [ ] **Step 1: Write the verification script** `test/browser/fin-store.check.mjs` (Playwright, demo server on a free port): after load, within 15 s `window.__fin.snap().ready === true`, `mtd > 0`, `budget > 0`, `centers.length >= 5`, `quotes.length >= 6`; `fin.charges.length` grows over 5 s; no page errors.
- [ ] **Step 2: Run** `node test/browser/fin-store.check.mjs` → FAIL (`__fin` undefined).
- [ ] **Step 3: Implement** `fin-store.js` and the main.js wiring.
- [ ] **Step 4: Run** the check → PASS; `node --test test/` still passes.
- [ ] **Step 5: Commit** `git commit -m "Client finance store wired to live charges"`

### Task 7: Finance tab

**Files:**
- Create: `public/js/finans.js`
- Modify: `public/index.html` (5th tab `data-view="finans"`, `<section id="view-finans" class="view view-finans">`), `public/js/main.js` (register view, key `5`), `public/js/i18n.js` (EN + TR `fin.*`, `tab.finans`, `tab.finans.tip`), `public/app.css`
- Test: `test/browser/finans.check.mjs`

**Interfaces:**
- Consumes: `fin` (Task 6), ctx helpers (`fmtUsd`, `esc`, `icon`, `tip`).
- Produces `createFinans(root, ctx) → { show, hide, update }`. Layout top to bottom:
  1. Header: title, note (API list-price equivalent), budget field (placeholder = auto budget; Enter/blur applies `parseBudget`, empty → auto; invalid input flashes red and keeps the old value).
  2. Ticker strip: every live session as `SYM $px ▲/▼ $chg` (green up / red down vs 5 min ago), scrolling continuously (CSS animation on duplicated content, rebuilt every 3 s without restarting the scroll).
  3. Tiles: Month to date (vs budget-to-date, variance with F/U), Monthly budget (% used gauge), Forecast month-end (± vs budget), Burn rate ($/h, live, counts up smoothly), Runway (date, or "lasts past month end", or "over budget").
  4. Cumulative chart (SVG): actual line + area, straight-line budget, dashed forecast to month end, pulsing "now" dot, budget cap line.
  5. Cost centers table: swatch + project, allocation (click to override; Enter applies, empty resets), actual, budget-to-date, variance $ and F/U, % used bar, status chip.
  6. Expense by nature (this month): stacked bar + four rows + "Prompt caching saved $X (Y% of gross)".
  7. Job costing: last 12 finished subagent tasks (desc, project, duration, cost) + avg / median / max per job.
  8. Live journal: newest first, last 40 entries; each row `time · Dr AI compute expense — <project> · Cr API payable · <model> · $amount`; new rows slide in.
  9. Alerts feed.
- Updates: on `fin.on(...)` and a 1 s interval while visible (the tab is always moving: ticker, journal, burn counter).

- [ ] **Step 1: Write the check** `test/browser/finans.check.mjs`: open `#finans`, wait until `.fin-tiles .tile` count ≥ 5, `.fin-ticker .q` count ≥ 6, `.fin-cc tbody tr` count ≥ 5, journal rows increase within 8 s; type `abc` in the budget field + Enter → budget unchanged; type `5000` + Enter → tile shows `$5,000`; clear + Enter → auto; screenshot `docs/screenshots/finance.png` (1600×1000, deviceScaleFactor 2); no page errors. Also load with `?lang=`… set `localStorage['cco.lang']='tr'` and assert the tab label reads `Finans`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; look at the screenshot.
- [ ] **Step 5: Commit** `git commit -m "Finance tab: budget, forecast, cost centers, journal, ticker"`

### Task 8: Built-in office add-ons

**Files:**
- Modify: `public/js/ofis.js` (loader + `runExtras` + `rebuild` area merge)

**Interfaces:**
- Produces: `const BUILTIN_ADDONS = ['js/ofis-finance.js']`. The loader imports each built-in, then (if present) `local/ofis-extras.js`, into `extras = { mods: [{ mod, areas }], areas: [...all areas] }`. A module with `areas = []` is valid (lot-only). `runExtras` calls every `mod.decorate(api)` (errors isolated per module; async ones awaited together before `finish`). Behavior for a lone local module is unchanged.

- [ ] **Step 1: Write the check** `test/browser/office.check.mjs`: open `#ofis` in demo, wait 6 s; `document.querySelector('#view-ofis').__ofis.chars > 10`; `dataset.ekHata` is unset; with a temporary stub `public/js/ofis-finance.js` exporting `areas = []` and `decorate(api) { window.__decorated = (window.__decorated||0) + 1 }`, `window.__decorated >= 1`.
- [ ] **Step 2: Run** → FAIL (`__decorated` undefined).
- [ ] **Step 3: Implement** the loader change.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `git commit -m "Office: built-in add-on modules alongside the local one"`

### Task 9: Finance pavilion (static scene + ambient life)

**Files:**
- Modify: `public/js/ofis-finance.js` (replace the stub)

**Interfaces:**
- Consumes: add-on `api` (lot, batch, person, sign, canvasTexture, material, onFrame, nameTag, tooltip, layout, rooms), `fin.snap()`.
- Produces: `export const areas = []`, `export function decorate(api)`; module-level debug `window.__finOffice = { couriers, delivered, controllerTrips, beacons }` (counters, filled in Task 10).
- Scene on `api.lot({ key: 'finance', width: 11, depth: 8.5, side: 'right' })`: marble floor, low walls + glass panes, door on the −x wall facing the building at the z of the lot's middle, wall sign "Finance" / "CFO's Office", LED ticker board on the back wall (canvas 2048×128, redrawn ~12 fps with scrolling quotes from `fin.snap().quotes`), vault (round door, gold bars: `InstancedMesh` of 40 bars, visible count = `round(40 × max(0, 1 − mtd/budget))`, bars leaving fly up and fade), three accountant desks with seated people typing (arm animation in `onFrame`), in-tray on the front desk, "big board" sign on a pole above the roof (canvas: `MTD $x / $budget`, forecast, burn $/h; redrawn each second), tooltips on vault/board/ticker with the live numbers.

- [ ] **Step 1: Write the check** — extend `test/browser/office.check.mjs`: `window.__finOffice.built === true`, the office still has one room per live session (`__ofis.rooms.length` equals the number of main agents in `/api/state`); screenshot `docs/screenshots/office-finance.png`; no page errors.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; view the screenshot (pavilion visible next to the building, readable sign and ticker).
- [ ] **Step 5: Commit** `git commit -m "Finance pavilion: ticker board, vault, accountants, big board"`

### Task 10: Money in motion (couriers, controller, beacons)

**Files:**
- Modify: `public/js/ofis-finance.js`

**Interfaces:**
- Consumes: `fin.on('charges')` (live only), fin-model `invoiceStep`, `accrue`, `isSpike`; `api.layout()`, `api.rooms()`, `api.openDoorsNear`, `api.wake`.
- Produces: behavior + counters in `window.__finOffice`.
  - **Couriers:** per room accumulator (`accrue`, step = `invoiceStep(fin.snap().hourRate)`), spawn ≤ 10 concurrent; path: inside the room by the door → out the door (`openDoorsNear` each frame near a door) → hall lane → `entryX` → walk line `lot.x0 − 0.7` → pavilion door → in-tray; walk speed 2.2 u/s with the office's walk cycle (legs ±0.6 rad, arms ±0.55); yellow shirt, white envelope in hand; on arrival the tray pulses, a "+$x" floater rises, the courier shrinks out; `delivered++`.
  - **Controller:** dark suit, seated in the pavilion; when a cost center first becomes `over`, walks to that room's door, holds a red "Over budget" sign for 8 s, walks back; one trip at a time (queue); `controllerTrips++`.
  - **Beacons:** red dome + additive glow pulsing at 2 Hz on the top of the back wall of rooms whose project is `over` or spiking (`isSpike` on the room's root charges); `beacons` = count shown.
  - Rebuilds drop in-flight couriers cleanly (state per build; accumulators module-level).

- [ ] **Step 1: Write the check** — extend `test/browser/office.check.mjs`: within 40 s in demo, `__finOffice.delivered >= 1` and max concurrent couriers ≤ 10 (sample every 500 ms); force an over-budget state by setting `localStorage['cco.fin.demo'] = '{"budget":100,"overrides":{}}'` and reloading → within 30 s `controllerTrips >= 1` and `beacons >= 1`; screenshot `docs/screenshots/office-couriers.png`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; check frame time stays sane (`__ofis.frameMs` < 2× the value before this task in the same environment).
- [ ] **Step 5: Commit** `git commit -m "Couriers, controller and over-budget beacons"`

### Task 11: Docs, screenshots, final verification

**Files:**
- Modify: `README.md` (Features: "CFO's Office" bullets; screenshots table; keyboard `5`; how the live ledger works; budget is stored in the browser)
- Create: `docs/screenshots/finance.png`, `docs/screenshots/office-finance.png` (from the checks)

- [ ] **Step 1:** Run every check: `node --test test/` and each `test/browser/*.check.mjs` → all pass.
- [ ] **Step 2:** Manual pass in the browser (Playwright screenshots): Dashboard, Office, Timeline, Cost, Finance in EN and TR; real mode with an empty `--claude-dir` (zero agents) shows no errors and $0.
- [ ] **Step 3:** Update README.
- [ ] **Step 4: Commit** `git commit -m "README: The CFO's Office"` and push the branch.
