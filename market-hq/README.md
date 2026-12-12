# Market Scanner HQ

A 3D isometric "virtual office" for the [market-scanner](https://github.com/Tony12-coder12/market-scanner) project.
Every piece of the project is a person at a desk:

| Room | Who | What they stand for |
|---|---|---|
| Scanner floor | 10 agents (price desk + accounting desk) | `scanner/agents.py`, `scanner/accounting_agents.py` |
| Strategy lab | Lab director | `scanner/lab.py`, nightly strategy lab |
| Discovery R&D | Inventor + formula machine + trophy shelf | `scanner/discovery.py`, winners in `lab/candidates.json` |
| Trading desk | Stock trader, options trader, LED ticker | `scanner/paper.py`, `scanner/options_paper.py` |
| Operations | Report writer, dashboard keeper, backup dispatcher, data clerk, courier + alert bell | daily email, dashboard refresh, backup kick-off, fundamentals, GitHub-issue alerts |

Press **Replay a weeknight** to fast-forward 4 PM to 10 PM Eastern: desks light up when their scheduled job runs,
the courier carries results between rooms and rings the bell for alerts, and the lighting goes from sunset to night.
**Live clock** follows the real Eastern time. Click anyone for what they do and their latest numbers (the camera flies to them).

Exploring: drag to move around, right-drag (or Shift-drag) to turn, scroll or pinch to zoom, double-click to zoom into a spot,
arrow keys / WASD to move, Q and E to turn. The room buttons at the bottom fly the camera to each room; the buttons on the
left zoom, turn and go back to the whole office. On a phone, one finger moves and two fingers zoom and turn.
The sky outside follows the market: volatility in the top 20% of the last 3 years means rain and lightning.

## Open it

Double-click `Market-Scanner-HQ.html`. It is one self-contained file (three.js and the data are inside), so it needs
no install, no server and no internet (the font falls back if offline).

## Refresh the data

The numbers are a snapshot. To refresh them (needs Node 18+):

```bash
node market-hq/build-state.js ../market-scanner   # reads a local checkout of market-scanner -> market-hq/state.json
node market-hq/build.js                           # rebuilds Market-Scanner-HQ.html
```

If the GitHub CLI is signed in (or `GITHUB_TOKEN` is set), the snapshot also includes recent alerts and workflow runs.

## Files

- `src/hq.html`, `src/hq.css`, `src/hq.js`: the page (plain JS, `THREE` as a global)
- `vendor/three.iife.min.js`: the repo's vendored three.js r186 rebuilt as a classic script, so the page also works from `file://`
- `state.json`: the data snapshot
- `Market-Scanner-HQ.html`: the built single file
