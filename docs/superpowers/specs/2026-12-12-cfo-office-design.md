# The CFO's Office — design

Date: 2026-12-12 · Status: approved (short design, from the brainstorming conversation)

## Intent

Turn Claude Code Office into a showpiece that plays to a finance/accounting background: a finance
department for your AI agents. The existing cost tracker only totals spend; this adds the things a
controller would actually look at (budget, burn rate, forecast, variance, cost centers, job costing,
a live journal) and makes money *visible* in the 3D office. It must look alive at all times: the
user's one addition was "make sure there's enough agentic activity going on that there is always
something happening visually."

## Goals

- **Finance tab** (5th tab, key `5`) that reads like a company's books:
  - monthly budget you set; each project is a cost center with an allocation
  - live burn rate ($/h), month-end forecast from run-rate, runway (date the budget runs out)
  - budget vs. actual by cost center with variance $ / % and Favorable/Unfavorable labels
  - cumulative spend vs. straight-line budget chart with a dashed forecast to month end
  - expense by nature (input, output, cache write, cache read) and what prompt caching saved
  - job costing: each finished subagent task is a "job" with its direct cost; average cost per task
  - a live general journal (Dr AI compute expense / Cr API payable) streaming every priced message
  - an alerts feed (over allocation, spend spikes)
  - a scrolling stock-ticker strip quoting every session like a stock
- **Finance wing in the 3D office**: a glass pavilion next to the building with
  - an LED ticker board scrolling session "quotes" (spend and recent change, green/red)
  - a vault whose gold-bar stack shrinks as the month's budget is spent
  - accountants working at desks (always animated)
  - couriers who carry an invoice from a room to the pavilion whenever that session accrues spend
  - a controller who hurries to the door of a room that blows past its allocation
  - a red beacon flashing over rooms that are over allocation or spiking
- **Always something happening**: the demo is tuned to be busier (shorter subagent tasks, so people
  walk in and out more; rooms keep working), couriers are driven by live spend, and the pavilion's
  ambient animation never stops.
- English and Turkish strings, like the rest of the app.

## Non-goals

- Real billing data, invoices or payments; the numbers stay "API list price equivalent".
- Market data / the Alpaca connection (it currently rejects requests; out of scope).
- Server-side persistence of budgets (they live in the browser).

## Anti-goals (failure even if it technically works)

- Breaking or slowing the existing views, or real (non-demo) mode.
- Writing anything to `~/.claude`, adding runtime dependencies, or sending data anywhere.
- Numbers that contradict each other (e.g. a forecast that disagrees with the totals it is built from).
- A cluttered office that hides the existing rooms, or frame-rate collapse from too many walkers.

## Constraints

- Zero runtime dependencies; Node 18+; vanilla ES modules in the browser; three.js already vendored.
- Must work in demo mode end to end (that is how it will be shown off).
- Low-power (software WebGL) mode must keep working.

## Approaches considered

1. **Built-in office add-on + Finance tab + server live ledger (chosen).** The office already has a
   documented add-on API (`ofis.js` "Local plugin contract": lots beside the building, people, signs,
   per-frame hooks, room positions, door opening). The Finance wing is written as a built-in add-on
   on a lot to the right of the building, where the hall entrances are, so couriers walk out of the
   rooms, down the hall and straight into the pavilion. The loader is generalized from "one optional
   local module" to "built-in add-ons plus the optional local one". The server prices every message
   live with the same price table as the cost worker, so spend moves second by second (including in
   demo mode, where the cost history is otherwise static).
   Trade-off: needs a small loader change and a shared pricing module, but leaves the 2.5k-line
   office core almost untouched.
2. **Hard-code a Finance room into the office core layout.** Deeper integration (it would be a room
   among rooms), but it touches room packing, hall layout and picking in the core, which is the
   riskiest code in the repo.
3. **A separate finance page/app.** Simplest, but loses the office integration that makes it special.

Live spend: server-side pricing (chosen) vs. client-side estimation from token counts. Server-side
reuses the exact cost-worker price table and de-duplication, so the live numbers agree with the
Cost tab.

## Decided design details

- **Live ledger (server).** A shared `pricing.js` (price table + `costOf`) used by both the cost
  worker and the server. Every assistant record ingested is priced once per message id (streamed
  updates add only the output delta). Each priced message becomes a ledger entry
  `{ id, a, p, m, usd, ts, tok }`. New entries go out with every SSE tick (`charges`), the last few
  hundred with the snapshot. Totals (today, hour, week, month, all) and each agent's `usd` add the
  live charges that the last cost scan has not yet counted (ingested after the scan, and newer than
  server start, so the initial tail read is not double counted).
- **Finance model (client).** A pure module (`fin-model.js`, unit-tested with `node --test`):
  straight-line budget-to-date, variance and F/U, run-rate forecast (trailing 7-day daily average,
  plus "at this hour's pace"), runway date, allocation of the monthly budget to projects by their
  share of the last 30 days (overridable per project), expense by nature and cache savings from the
  per-model token rows, job costing from ledger entries.
- **Budget storage.** Browser `localStorage`. Default monthly budget when none is set: last 30 days
  of spend × (days in month / 30), rounded to a clean number. The demo seeds a budget slightly below
  its forecast so the variance story has drama (some cost centers over, some under).
- **Couriers.** One courier per room per accrued $1.00 (threshold scales up if spend is very fast),
  at most ~10 walking at once; they leave through the room's door, walk the hall, exit at the
  entrance and drop the invoice in the pavilion's in-tray. Each drop pulses the in-tray and bumps
  the ticker.
- **Demo tuning.** Subagent tasks shorter (more arrivals/departures), demo cost history scaled to
  match the live spend rate so tiles, chart and forecast agree.

## Left to the builder

- Exact pavilion geometry, colors, and the HTML/CSS of the Finance tab within the app's existing
  dark design system.
- Alert thresholds (spike = last 5 min rate > 2.5× the session's own hourly average, minimum $1).
- Ticker formatting and scroll speed.
