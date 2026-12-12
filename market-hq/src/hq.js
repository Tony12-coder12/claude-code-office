// Market Scanner HQ: a 3D isometric office where every piece of the market-scanner
// project is a person at a desk. Plain script (THREE is a global), data in window.HQ_STATE.
(() => {
'use strict';
const S = window.HQ_STATE || {};
const T = window.THREE;
const $ = id => document.getElementById(id);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v, d = 1) => (v == null ? 'n/a' : (v > 0 ? '+' : '') + (v * 100).toFixed(d) + '%');
const usd = v => (v == null ? 'n/a' : (v < 0 ? '-$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US'));
const n0 = v => (v == null ? 'n/a' : Math.round(v).toLocaleString('en-US'));
const sg = v => (v == null ? '' : v < 0 ? 'neg' : 'pos');
const dfmt = s => { if (!s) return ''; const d = new Date(s.length <= 10 ? s + 'T12:00:00' : s); return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
const hm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mm = m % 60; return `${(h % 12) || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- data
const AG = Object.fromEntries((S.agents || []).map(a => [a.name, a]));
const paper = (S.paper || []).map(b => ({ ...b, book: /^Lab [0-9a-f]+$/.test(b.book) ? `Lab pick ${b.book.slice(4, 10)}` : b.book })), opts = S.options || [], lab = S.lab || {}, disc = S.discovery || {}, alerts = S.alerts || [], runs = S.runs || {};
const book = paper.find(p => p.book === 'Combined book') || paper[0] || {};
const optPnl = opts.reduce((s, t) => s + (t.pnl || 0), 0);
const winners = disc.winners || [];
const liveWinners = winners.filter(w => w.status === 'paper-trading');
const volP = S.regime ? S.regime.vol_pctile_3y : null;
const weather = volP == null ? 'Unknown' : volP >= 0.8 ? 'Stormy' : volP >= 0.5 ? 'Cloudy' : 'Sunny';
const lastRun = name => { const r = runs[name]; return r ? `${dfmt(r.when)}, ${new Date(r.when).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} ET (${r.conclusion})` : null; };

function verdictClass(v) { v = (v || '').toLowerCase(); return v.startsWith('weak edge') ? 'good' : v.includes('before costs') ? 'warn' : 'bad'; }
function verdictShort(v) { const c = verdictClass(v); return c === 'good' ? 'Promising' : c === 'warn' ? 'Costs eat it' : 'No edge yet'; }

// ---------------------------------------------------------------- the cast
const SCAN = [
  ['mom', 'Momentum', 'Momentum (12-1 month)', 'Buys last year\'s winners and shorts last year\'s losers, skipping the most recent month.'],
  ['rev', 'Reversal', 'Short-term reversal (vs. sector)', 'Bets that last week\'s biggest movers snap back compared with their sector peers.'],
  ['pairs', 'Pairs', 'Pairs / relative value (same sector)', 'Finds two look-alike stocks in the same sector that drifted apart and bets they move back together. Its strongest alerts also go to the options trader.'],
  ['news', 'News drift', 'News-day drift (volume shock)', 'Watches for days with huge trading volume and rides the slow drift that often follows the news.'],
  ['lowvol', 'Low vol', 'Low-volatility anomaly', 'Prefers calm, boring stocks, which have historically earned more per unit of risk than flashy ones.'],
  ['accr', 'Accruals', 'Earnings quality (accruals)', 'Reads the financial statements for profits that are not backed by cash. Paper profits without cash tend to disappoint later.'],
  ['sue', 'Earnings surprise', 'Earnings surprise drift (SUE)', 'Buys after earnings beat expectations and shorts after misses, because prices tend to keep drifting for weeks.'],
  ['prof', 'Profitability', 'Profitability (gross profit / assets)', 'Favors companies that turn their assets into lots of gross profit. Efficient businesses tend to be underpriced.'],
  ['agrow', 'Asset growth', 'Asset growth (empire building)', 'Shorts companies that are rapidly bloating their balance sheets and buys the lean ones. Empire building usually ends badly.'],
  ['iss', 'Issuance', 'Share issuance vs. buybacks', 'Likes companies buying back their own shares and avoids ones printing new shares, since management knows when its stock is cheap.'],
];
const SKIN = ['#f1c7a5', '#d9a07a', '#a9714d', '#7b4a2e', '#f3d2b8', '#c68a62'];
const HAIR = ['#2b2118', '#5a3a22', '#111111', '#b5803e', '#7c2d12', '#3d3d3d', '#d9c08c'];
const PANTS = ['#2f3542', '#3b4a5a', '#4a3f35', '#23272e'];

// seat: x, z of the chair; face: direction the person looks ('n' = toward the back wall)
const PEOPLE = [];
SCAN.forEach(([id, short, key, what], i) => {
  const row = i < 5 ? 0 : 1, col = i % 5;
  PEOPLE.push({
    id, short, key, what, kind: 'agent', dept: row ? 'Scanner floor · accounting desk' : 'Scanner floor · price desk',
    seat: { x: -17.2 + col * 3.6, z: row ? -4.6 : -10.1 }, face: 'n', shirt: row ? '#2f7f6f' : '#3566a8', screen: row ? 'table' : 'chart', jobs: ['scan'],
  });
});
PEOPLE.push(
  { id: 'labd', short: 'Lab director', kind: 'lab', dept: 'Strategy lab', seat: { x: 4.6, z: -7.4 }, face: 'n', shirt: '#7a4fb0', screen: 'chart', jobs: ['lab'] },
  { id: 'inv', short: 'Inventor', kind: 'disc', dept: 'Discovery R&D', seat: { x: 14.6, z: -7.4 }, face: 'n', shirt: '#c2413a', screen: 'code', jobs: ['disc'] },
  { id: 'stock', short: 'Stock trader', kind: 'stock', dept: 'Trading desk · paper ledger', seat: { x: 6, z: 3.4 }, face: 'n', shirt: '#1f2a44', screen: 'chart', wide: true, jobs: ['ledger'] },
  { id: 'optt', short: 'Options trader', kind: 'opt', dept: 'Trading desk · options paper ledger', seat: { x: 14, z: 3.4 }, face: 'n', shirt: '#8a5a12', screen: 'table', wide: true, jobs: ['ledger'] },
  { id: 'rep', short: 'Report writer', kind: 'rep', dept: 'Operations', seat: { x: -16.5, z: 8.1 }, face: 'n', shirt: '#b0572f', screen: 'code', jobs: ['email'] },
  { id: 'dash', short: 'Dashboard keeper', kind: 'dash', dept: 'Operations', seat: { x: -11.5, z: 8.1 }, face: 'n', shirt: '#2a7fb5', screen: 'chart', jobs: ['dash'] },
  { id: 'disp', short: 'Backup dispatcher', kind: 'disp', dept: 'Operations', seat: { x: -6.5, z: 8.1 }, face: 'n', shirt: '#556b2f', screen: 'table', jobs: ['backup'] },
  { id: 'clerk', short: 'Data clerk', kind: 'clerk', dept: 'Operations · records room', seat: { x: -15.2, z: 12.5 }, face: 'n', shirt: '#6d5d4b', screen: 'table', jobs: ['fund'] },
  { id: 'cour', short: 'Courier', kind: 'cour', dept: 'Operations · alerts', stand: { x: -4.2, z: 11.4 }, shirt: '#ff5a1f', jobs: ['alerts'] },
);
const P = Object.fromEntries(PEOPLE.map(p => [p.id, p]));
PEOPLE.forEach((p, i) => { p.skin = SKIN[(i * 5 + 2) % SKIN.length]; p.hair = HAIR[(i * 3 + 1) % HAIR.length]; p.pants = PANTS[i % PANTS.length]; });

// ---------------------------------------------------------------- schedule (minutes after midnight, Eastern)
const JOBS = [
  { id: 'scan', name: 'Daily scan', at: 990, dur: 20, who: SCAN.map(s => s[0]), what: 'All ten scanner agents score every S&P 500 stock' },
  { id: 'ledger', name: 'Paper ledgers', at: 1002, dur: 10, who: ['stock', 'optt'], what: 'Traders update the paper books and options trades', tl: false },
  { id: 'alerts', name: 'Alerts', at: 1012, dur: 6, who: ['cour'], what: 'Findings posted as GitHub issues (emailed to you)' },
  { id: 'backup', name: 'Backup check', at: 1067, dur: 5, who: ['disp'], what: 'Makes sure the scan and lab really ran today' },
  { id: 'lab', name: 'Strategy lab', at: 1080, dur: 45, who: ['labd'], what: 'Mixes signals into recipes and back-tests them' },
  { id: 'dash', name: 'Dashboard', at: 1163, dur: 8, who: ['dash'], what: 'Uploads the latest tables to your dashboard' },
  { id: 'email', name: 'Report email', at: 1212, dur: 8, who: ['rep'], what: 'Writes and emails the plain-English daily report' },
  { id: 'disc', name: 'Discovery', at: 1260, dur: 40, who: ['inv'], what: 'Invents and tests brand-new formulas' },
  { id: 'fund', name: 'Fundamentals', at: 420, dur: 25, who: ['clerk'], what: 'Refreshes SEC filings for all 503 companies', sat: true, tl: false },
];
const J = Object.fromEntries(JOBS.map(j => [j.id, j]));
const T0 = 960, T1 = 1320; // replay window: 4:00 PM to 10:00 PM

// ---------------------------------------------------------------- quips (what people say while working)
function quips(p) {
  const a = AG[p.key];
  if (p.kind === 'agent' && a) {
    const out = [`Sharpe over the last 12 months: ${a.sharpe.l12 == null ? 'n/a' : a.sharpe.l12.toFixed(2)}`, `Verdict: ${verdictShort(a.verdict).toLowerCase()}`, 'Scoring 503 stocks…'];
    if (p.id === 'pairs' && opts[0]) out.push(`${opts[opts.length - 1].pair} drifted apart (z ${opts[opts.length - 1].entry_z})!`);
    if (p.id === 'accr') out.push('Profits without cash? Suspicious.');
    if (p.id === 'agrow') out.push('Who\'s been empire building this quarter?');
    if (p.id === 'iss') out.push('Buybacks good, new shares bad.');
    return out;
  }
  switch (p.kind) {
    case 'lab': return [`${n0(lab.recipes_tested)} recipes tested so far`, `Best in-sample Sharpe: ${lab.best_is_sharpe ?? 'n/a'}`, 'Mixing accruals with pairs… again', `Strict gates: only the real thing gets through`];
    case 'disc': return [`Formula #${n0((disc.formulas || 0) + 1)}…`, `${n0(disc.formulas)} formulas invented`, liveWinners.length ? `${liveWinners.length} winners now paper trading` : 'No winners yet tonight', 'What if volume × 1-week return…'];
    case 'stock': return [`Combined book ${pct(book.total_return, 2)} since ${dfmt(book.start)}`, ...paper.filter(b => b !== book).slice(0, 2).map(b => `${b.book}: ${pct(b.total_return, 2)}`)];
    case 'opt': return opts.length ? opts.map(t => `${t.id} ${t.pair}: ${pct(t.pnl_pct)}`) : ['No open option trades'];
    case 'rep': return ['Writing tonight\'s report…', 'Explaining it in plain English', 'Sending to your Gmail ✉'];
    case 'dash': return ['Uploading fresh CSVs…', 'Dashboard refreshed ✓'];
    case 'disp': return ['Did the scan run today? ✓', 'Did the lab run today? ✓', 'All good, no kick needed'];
    case 'clerk': return ['Filing 503 companies\' SEC reports', 'Balance sheets, check'];
    case 'cour': return alerts.length ? [`New alert #${alerts[0].number}!`] : ['No new alerts'];
  }
  return ['…'];
}

// ---------------------------------------------------------------- renderer, camera
const stage = $('stage');
const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.outputColorSpace = T.SRGBColorSpace;
stage.prepend(renderer.domElement);
const scene = new T.Scene();
scene.background = new T.Color('#1b2340');
const cam = new T.OrthographicCamera(-1, 1, 1, -1, -200, 400);
const view = { az: Math.PI / 4 + 0.12, el: 0.6, zoom: 1.15, tx: 0, tz: 0.5 };
function applyCam() {
  const r = 90;
  cam.position.set(view.tx + r * Math.cos(view.el) * Math.sin(view.az), r * Math.sin(view.el), view.tz + r * Math.cos(view.el) * Math.cos(view.az));
  cam.lookAt(view.tx, 0, view.tz);
  const w = stage.clientWidth || 800, h = stage.clientHeight || 600, asp = w / h;
  const half = (asp < 1 ? 30 / asp : 20) / view.zoom;
  cam.left = -half * asp; cam.right = half * asp; cam.top = half; cam.bottom = -half;
  cam.updateProjectionMatrix();
}

const hemi = new T.HemisphereLight('#fff6e8', '#5a5048', 1.1); scene.add(hemi);
const sun = new T.DirectionalLight('#ffffff', 1.6);
sun.position.set(-18, 34, 20); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 26, bottom: -26, near: 1, far: 100 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
scene.add(sun); scene.add(sun.target);

// ---------------------------------------------------------------- building blocks
const MATS = new Map();
function mat(c, o = {}) {
  const k = c + JSON.stringify(o);
  if (!MATS.has(k)) MATS.set(k, new T.MeshStandardMaterial({ color: c, roughness: 0.82, metalness: 0.02, ...o }));
  return MATS.get(k);
}
const BOX = new T.BoxGeometry(1, 1, 1);
function box(parent, w, h, d, c, x, y, z, o = {}) {
  const m = new T.Mesh(BOX, c && c.isMaterial ? c : mat(c, o.m));
  m.scale.set(w, h, d); m.position.set(x, y + h / 2, z);
  m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false;
  parent.add(m); return m;
}
function cyl(parent, rt, rb, h, c, x, y, z, seg = 14, o = {}) {
  const m = new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg), c && c.isMaterial ? c : mat(c, o.m));
  m.position.set(x, y + h / 2, z); m.castShadow = o.cast !== false; m.receiveShadow = true; parent.add(m); return m;
}
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'); draw(g, w, h);
  const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  t.userData = { cv, g }; return t;
}
const world = new T.Group(); scene.add(world);

// screens: a few shared pictures, each screen gets its own material for brightness
const SCREENS = {
  chart: canvasTex(128, 80, (g, w, h) => { g.fillStyle = '#0d1b2a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#1e3a55'; for (let y = 10; y < h; y += 14) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } g.strokeStyle = '#3ee08f'; g.lineWidth = 3; g.beginPath(); let v = 55; for (let x = 4; x < w; x += 8) { v += Math.sin(x * 0.7) * 7 - 2.2; g.lineTo(x, v); } g.stroke(); }),
  table: canvasTex(128, 80, (g, w, h) => { g.fillStyle = '#10202c'; g.fillRect(0, 0, w, h); for (let r = 0; r < 7; r++) { g.fillStyle = r ? (r % 2 ? '#5cc8ff' : '#ffd166') : '#ffffff'; for (let c = 0; c < 4; c++) g.fillRect(6 + c * 31, 6 + r * 10, 18 + ((r * 7 + c * 3) % 9), 4); } }),
  code: canvasTex(128, 80, (g, w, h) => { g.fillStyle = '#1a1424'; g.fillRect(0, 0, w, h); const cols = ['#ff7b72', '#d2a8ff', '#79c0ff', '#a5d6ff', '#ffa657']; for (let r = 0; r < 8; r++) { g.fillStyle = cols[r % cols.length]; g.fillRect(6 + (r % 3) * 8, 6 + r * 9, 30 + ((r * 37) % 70), 4); } }),
};

// ---------------------------------------------------------------- the floor plan
const ZONES = [
  { id: 'scan', name: 'Scanner floor', x0: -20, x1: -1, z0: -14, z1: 1.6, c: '#41597a' },
  { id: 'ops', name: 'Operations', x0: -20, x1: -1, z0: 4.4, z1: 14, c: '#b9a283' },
  { id: 'lab', name: 'Strategy lab', x0: 1, x1: 10.3, z0: -14, z1: -4, c: '#d6e4de' },
  { id: 'disc', name: 'Discovery R&D', x0: 10.7, x1: 20, z0: -14, z1: -4, c: '#e3d9ee' },
  { id: 'trade', name: 'Trading desk', x0: 1, x1: 20, z0: -2, z1: 6.4, c: '#2e3a42' },
  { id: 'lobby', name: 'Lobby', x0: 1, x1: 20, z0: 8.6, z1: 14, c: '#d9cfbd' },
];
box(world, 42, 0.9, 30.6, '#cbc3b4', 0, -0.9, -0.1);
box(world, 42.8, 0.6, 31.4, '#2a2e38', 0, -1.5, -0.1);
for (const z of ZONES) box(world, z.x1 - z.x0, 0.05, z.z1 - z.z0, z.c, (z.x0 + z.x1) / 2, 0, (z.z0 + z.z1) / 2, { cast: false });
// aisle stripes
box(world, 0.12, 0.06, 28, '#e7dfcf', 0, 0, 0, { cast: false });

// walls with windows
const winMat = new T.MeshBasicMaterial({ color: '#9cc0e0' });
const WALL = '#ece6da';
box(world, 42, 3.4, 0.5, WALL, 0, 0, -14.85);
box(world, 0.5, 3.4, 30, WALL, -20.85, 0, -0.1);
for (let x = -17; x <= 18; x += 4.4) { box(world, 3, 1.5, 0.05, winMat, x, 1.25, -14.58, { cast: false, receive: false }); box(world, 3.3, 0.12, 0.25, '#ffffff', x, 1.13, -14.5); }
for (let z = -11; z <= 13; z += 4.4) { if (z > 3 && z < 7) continue; box(world, 0.05, 1.5, 3, winMat, -20.58, 1.25, z, { cast: false, receive: false }); box(world, 0.25, 0.12, 3.3, '#ffffff', -20.5, 1.13, z); }
// glass partitions around the lab and R&D (with doors)
const glass = new T.MeshStandardMaterial({ color: '#cfe9ff', transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.1, depthWrite: false });
function glassWall(x0, z0, x1, z1) { const w = Math.abs(x1 - x0) || 0.06, d = Math.abs(z1 - z0) || 0.06; const m = box(world, w, 2.4, d, glass, (x0 + x1) / 2, 0.05, (z0 + z1) / 2, { cast: false, receive: false }); box(world, w, 0.08, d, '#9aa3ad', (x0 + x1) / 2, 2.45, (z0 + z1) / 2, { cast: false }); return m; }
glassWall(0.9, -14.5, 0.9, -3.9);
glassWall(10.5, -14.5, 10.5, -3.9);
glassWall(0.9, -3.9, 3.3, -3.9); glassWall(4.7, -3.9, 13.3, -3.9); glassWall(14.7, -3.9, 20.6, -3.9);

// ---------------------------------------------------------------- furniture
function plant(x, z, s = 1) { cyl(world, 0.32 * s, 0.25 * s, 0.5 * s, '#c8643c', x, 0, z); const l = new T.Mesh(new T.IcosahedronGeometry(0.55 * s, 0), mat('#3f8f4f', { flatShading: true })); l.position.set(x, 0.95 * s, z); l.castShadow = true; world.add(l); }
const ROT = { n: 0, w: Math.PI / 2, e: -Math.PI / 2, s: Math.PI };

function makeDesk(p) {
  const g = new T.Group(); g.position.set(p.seat.x, 0, p.seat.z - 0.85); g.rotation.y = ROT[p.face || 'n'];
  const W = p.wide ? 3.2 : 2.2;
  box(g, W, 0.08, 1.1, '#c69a66', 0, 0.7, 0);
  box(g, 0.08, 0.7, 1.0, '#a07a50', -W / 2 + 0.06, 0, 0); box(g, 0.08, 0.7, 1.0, '#a07a50', W / 2 - 0.06, 0, 0);
  box(g, W - 0.2, 0.45, 0.04, '#a07a50', 0, 0.25, -0.45);
  const screens = [];
  const xs = p.wide ? [-1, 0, 1] : [0];
  for (const sx of xs) {
    const mg = new T.Group(); mg.position.set(sx * 1.02, 0, -0.32 + Math.abs(sx) * 0.1); mg.rotation.y = -sx * 0.3; g.add(mg);
    box(mg, 0.08, 0.28, 0.08, '#2b2f36', 0, 0.78, 0);
    box(mg, 0.98, 0.62, 0.06, '#1f2329', 0, 0.98, -0.02);
    const sm = new T.MeshBasicMaterial({ map: SCREENS[p.screen || 'chart'], color: '#555555' });
    const s = new T.Mesh(new T.PlaneGeometry(0.9, 0.54), sm); s.position.set(0, 1.29, 0.015); mg.add(s); screens.push(sm);
  }
  box(g, 0.6, 0.03, 0.2, '#e4e4e4', 0, 0.78, 0.12);
  cyl(g, 0.07, 0.06, 0.16, ['#ff5a1f', '#ffffff', '#3566a8', '#ffd166'][PEOPLE.indexOf(p) % 4], W / 2 - 0.35, 0.78, 0.1, 10);
  // chair
  box(g, 0.62, 0.08, 0.6, '#2d3340', 0, 0.42, 0.85); box(g, 0.62, 0.62, 0.08, '#2d3340', 0, 0.5, 1.17); box(g, 0.08, 0.42, 0.08, '#555', 0, 0, 0.85);
  g.traverse(o => { if (o.isMesh) o.userData.pid = p.id; });
  world.add(g); p.desk = g; p.screens = screens;
}

// ---------------------------------------------------------------- people
function makeFigure(p, seated) {
  const g = new T.Group();
  const shirt = mat(p.shirt), skin = mat(p.skin), hair = mat(p.hair), pants = mat(p.pants), shoe = mat('#1d1d1f');
  const part = (parent, w, h, d, m, x, y, z) => box(parent, w, h, d, m, x, y, z);
  const body = new T.Group(); g.add(body);
  const legs = [];
  if (seated) {
    part(body, 0.2, 0.14, 0.55, pants, -0.12, 0.48, -0.22); part(body, 0.2, 0.14, 0.55, pants, 0.12, 0.48, -0.22);
    part(body, 0.18, 0.46, 0.16, pants, -0.12, 0.04, -0.46); part(body, 0.18, 0.46, 0.16, pants, 0.12, 0.04, -0.46);
    part(body, 0.2, 0.08, 0.28, shoe, -0.12, 0, -0.52); part(body, 0.2, 0.08, 0.28, shoe, 0.12, 0, -0.52);
  } else {
    for (const sx of [-0.12, 0.12]) { const lg = new T.Group(); lg.position.set(sx, 0.6, 0); part(lg, 0.19, 0.56, 0.2, pants, 0, -0.56, 0); part(lg, 0.2, 0.08, 0.3, shoe, 0, -0.6, -0.04); body.add(lg); legs.push(lg); }
  }
  const torsoY = seated ? 0.5 : 0.6;
  const torso = new T.Group(); torso.position.y = torsoY; body.add(torso);
  part(torso, 0.52, 0.6, 0.3, shirt, 0, 0, 0);
  const head = new T.Group(); head.position.y = 0.62; torso.add(head);
  part(head, 0.14, 0.08, 0.14, skin, 0, 0, 0);
  part(head, 0.4, 0.4, 0.38, skin, 0, 0.06, 0);
  part(head, 0.42, 0.13, 0.4, hair, 0, 0.4, 0.01);
  part(head, 0.42, 0.26, 0.1, hair, 0, 0.18, 0.17);
  part(head, 0.06, 0.06, 0.02, mat('#1d1d1f'), -0.09, 0.27, -0.195); part(head, 0.06, 0.06, 0.02, mat('#1d1d1f'), 0.09, 0.27, -0.195);
  const arms = [];
  for (const sx of [-0.33, 0.33]) { const a = new T.Group(); a.position.set(sx, 0.55, 0); part(a, 0.14, 0.52, 0.14, shirt, 0, -0.5, 0); part(a, 0.12, 0.1, 0.12, skin, 0, -0.6, 0); torso.add(a); arms.push(a); }
  if (p.id === 'cour') { const env = box(arms[1], 0.36, 0.05, 0.26, '#ffffff', 0, -0.66, -0.1); env.visible = false; p.envelope = env; }
  g.traverse(o => { if (o.isMesh) o.userData.pid = p.id; });
  Object.assign(p, { g, body, torso, head, arms, legs, seated });
  world.add(g);
}
for (const p of PEOPLE) {
  if (p.seat) { makeDesk(p); makeFigure(p, true); p.g.position.set(p.seat.x, 0, p.seat.z); p.g.rotation.y = ROT[p.face || 'n']; }
  else { makeFigure(p, false); p.g.position.set(p.stand.x, 0, p.stand.z); p.home = { ...p.stand }; }
  p.state = 'idle'; p.phase = Math.random() * 10;
}

// ---------------------------------------------------------------- props per room
// scanner floor: row dividers and a water cooler
box(world, 18, 0.9, 0.12, '#55708f', -10, 0, -8.0); box(world, 18, 0.9, 0.12, '#55708f', -10, 0, -2.5);
cyl(world, 0.3, 0.3, 0.9, '#e8eef2', -19.2, 0, 0.6); cyl(world, 0.22, 0.22, 0.45, '#7fc4ef', -19.2, 0.9, 0.6, 14, { m: { transparent: true, opacity: 0.8 } });
plant(-19.3, -13.3); plant(-1.7, -13.3); plant(-1.8, 0.8, 0.8);

// strategy lab: whiteboard + bench with flasks
const wbTex = canvasTex(512, 256, () => {});
function drawWhiteboard(extra) {
  const { g } = wbTex.userData; g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#7a4fb0'; g.font = 'bold 34px sans-serif'; g.fillText('Strategy lab', 22, 48);
  g.fillStyle = '#1d1f24'; g.font = '26px sans-serif';
  g.fillText(`Recipes tested: ${n0((lab.recipes_tested || 0) + (extra || 0))}`, 22, 100);
  g.fillText(`Best in-sample Sharpe: ${lab.best_is_sharpe ?? 'n/a'}`, 22, 140);
  g.fillText(`In paper trading: ${liveWinners.length + (lab.candidates || 0)}`, 22, 180);
  g.fillText(`Confirmed profitable: ${lab.confirmed ?? 0}`, 22, 220);
  g.strokeStyle = '#c2413a'; g.lineWidth = 4; g.beginPath(); g.moveTo(360, 210); for (let i = 0; i < 8; i++) g.lineTo(370 + i * 16, 210 - Math.abs(Math.sin(i * 1.3)) * 60 - i * 6); g.stroke();
  wbTex.needsUpdate = true;
}
drawWhiteboard(0);
box(world, 6.2, 3.1, 0.12, '#cfd3d8', 4.6, 0.4, -14.5);
{ const m = new T.Mesh(new T.PlaneGeometry(6, 3), new T.MeshBasicMaterial({ map: wbTex })); m.position.set(4.6, 1.95, -14.43); world.add(m); }
box(world, 2.6, 0.9, 1, '#e9ecef', 8.4, 0, -11);
const flasks = [];
['#7a4fb0', '#3ee08f', '#ffd166', '#5cc8ff'].forEach((c, i) => { const f = cyl(world, 0.08, 0.2, 0.42, c, 7.5 + i * 0.6, 0.9, -11, 12, { m: { emissive: c, emissiveIntensity: 0.1 } }); f.material = f.material.clone(); flasks.push(f); });
plant(9.6, -4.6, 0.8);

// discovery R&D: the formula machine + trophy shelf
const machine = new T.Group(); machine.position.set(17.6, 0, -10.6); world.add(machine);
box(machine, 2.4, 1.7, 1.8, '#4a4f5c', 0, 0, 0); box(machine, 2.0, 0.5, 0.05, '#1c1f27', 0, 1.0, 0.91);
const gears = [];
[[-0.6, 2.05, 0.5, '#ffd166'], [0.25, 2.25, 0.38, '#ff5a1f'], [0.85, 2.0, 0.28, '#5cc8ff']].forEach(([x, y, r, c]) => { const t = new T.Mesh(new T.TorusGeometry(r, 0.11, 6, 12), mat(c, { flatShading: true })); t.position.set(x, y, 0); t.castShadow = true; machine.add(t); gears.push(t); });
const bulbs = [];
for (let i = 0; i < 6; i++) { const b = new T.Mesh(new T.SphereGeometry(0.07, 8, 6), new T.MeshBasicMaterial({ color: '#333' })); b.position.set(-0.75 + i * 0.3, 1.25, 0.94); machine.add(b); bulbs.push(b); }
box(machine, 0.9, 0.14, 0.7, '#2b2f36', 0, 1.7, 0);
box(world, 3.6, 0.1, 0.5, '#8a6a46', 13.2, 1.5, -14.35); box(world, 3.6, 0.1, 0.5, '#8a6a46', 13.2, 0.6, -14.35);
const trophies = [];
winners.slice(0, 5).forEach((w, i) => {
  const c = w.status === 'paper-trading' ? '#f2b705' : '#9aa0a6';
  const t = new T.Group(); t.position.set(11.9 + i * 0.85, 1.6, -14.35);
  cyl(t, 0.13, 0.13, 0.08, '#5b4630', 0, 0, 0); cyl(t, 0.04, 0.04, 0.18, c, 0, 0.08, 0); cyl(t, 0.18, 0.06, 0.24, c, 0, 0.26, 0, 14, { m: { metalness: 0.6, roughness: 0.3 } });
  world.add(t); trophies.push(t);
});
plant(19.3, -4.7, 0.8);

// trading desk: LED ticker wall
const tickTex = canvasTex(2048, 96, (g, w, h) => {
  g.fillStyle = '#06090d'; g.fillRect(0, 0, w, h);
  const items = [
    ['COMBINED BOOK', pct(book.total_return, 2), book.total_return],
    ...paper.filter(b => b !== book).map(b => [b.book.toUpperCase(), pct(b.total_return, 2), b.total_return]),
    ...opts.map(t => [`${t.id} ${t.pair}`, pct(t.pnl_pct), t.pnl_pct]),
    ['MARKET WEATHER', weather.toUpperCase(), null],
    ['DISCOVERY WINNERS', String(liveWinners.length), 1],
    ['LAB RECIPES', n0(lab.recipes_tested), null],
  ];
  g.font = 'bold 44px monospace'; g.textBaseline = 'middle';
  let x = 30;
  for (let k = 0; k < 3 && x < w; k++) for (const [a, b, v] of items) {
    g.fillStyle = '#ffb000'; g.fillText(a, x, h / 2); x += g.measureText(a).width + 18;
    g.fillStyle = v == null ? '#e8e8e8' : v < 0 ? '#ff5c5c' : '#3ee08f'; g.fillText(b, x, h / 2); x += g.measureText(b).width + 60;
    if (x > w) break;
  }
});
tickTex.wrapS = T.RepeatWrapping;
box(world, 16.4, 1.7, 0.2, '#15181d', 10.5, 0.1, -1.55);
{ const m = new T.Mesh(new T.PlaneGeometry(16, 0.75), new T.MeshBasicMaterial({ map: tickTex })); m.position.set(10.5, 1.35, -1.44); world.add(m); }
const tickBars = [];
for (let i = 0; i < 20; i++) { const v = paper.length ? Math.sin(i * 1.7) : 0; const b = box(world, 0.5, 0.05 + Math.abs(v) * 0.45, 0.02, v < 0 ? '#ff5c5c' : '#3ee08f', 3 + i * 0.78, 0.25, -1.44, { cast: false, m: { emissive: v < 0 ? '#ff5c5c' : '#3ee08f', emissiveIntensity: 0.8 } }); tickBars.push(b); }
box(world, 3.4, 0.72, 1.4, '#3d4a54', 10, 0, 5.2); plant(19.2, 5.8, 0.8); plant(1.8, 5.8, 0.8);

// operations: filing cabinets, printer, red phone, mailbox + bell
for (let i = 0; i < 4; i++) { box(world, 0.9, 1.5, 0.8, '#8d949c', -19.8 + 0.05, 0, 6.8 + i * 1.6 + 2.2 * 0, { m: {} }).position.x = -19.9 + 0.5; }
for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) box(world, 0.04, 0.05, 0.3, '#3d4249', -18.98, 0.35 + k * 0.45, 6.8 + i * 1.6, { cast: false });
box(world, 0.7, 0.4, 0.5, '#e9e9e9', -15.4, 0.78, 7.2);
box(world, 0.25, 0.12, 0.18, '#d0302b', -5.6, 0.78, 7.15);
const mailbox = new T.Group(); mailbox.position.set(-2.4, 0, 12.4); world.add(mailbox);
box(mailbox, 0.12, 0.9, 0.12, '#333', 0, 0, 0); box(mailbox, 0.8, 0.6, 0.5, '#c2413a', 0, 0.9, 0);
const bell = new T.Group(); bell.position.set(0, 1.55, 0); mailbox.add(bell);
cyl(bell, 0.06, 0.28, 0.3, '#f2b705', 0, 0, 0, 14, { m: { metalness: 0.5, roughness: 0.35 } });
plant(-1.8, 5.0, 0.8); plant(-19.2, 13.3);

// lobby: clock tower, sofa, plants, doormat
const clockTex = canvasTex(256, 256, () => {});
function drawClock(m) {
  const { g } = clockTex.userData; const c = 128;
  g.clearRect(0, 0, 256, 256); g.fillStyle = '#fbf8f1'; g.beginPath(); g.arc(c, c, 120, 0, 7); g.fill();
  g.lineWidth = 10; g.strokeStyle = '#1d1f24'; g.stroke();
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.lineWidth = 6; g.beginPath(); g.moveTo(c + Math.sin(a) * 96, c - Math.cos(a) * 96); g.lineTo(c + Math.sin(a) * 110, c - Math.cos(a) * 110); g.stroke(); }
  const hA = ((m / 60) % 12) / 12 * Math.PI * 2, mA = (m % 60) / 60 * Math.PI * 2;
  g.lineCap = 'round'; g.lineWidth = 12; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.sin(hA) * 60, c - Math.cos(hA) * 60); g.stroke();
  g.strokeStyle = '#ff5a1f'; g.lineWidth = 7; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.sin(mA) * 92, c - Math.cos(mA) * 92); g.stroke();
  clockTex.needsUpdate = true;
}
box(world, 1.3, 3.6, 1.3, '#3b4250', 5, 0, 11.4);
for (const [rx, x, z] of [[0, 5, 12.06], [Math.PI / 2, 5.66, 11.4]]) { const m = new T.Mesh(new T.CircleGeometry(0.55, 32), new T.MeshBasicMaterial({ map: clockTex })); m.position.set(x, 2.95, z); m.rotation.y = rx; world.add(m); }
box(world, 3.6, 0.45, 1.1, '#3566a8', 12.5, 0, 12.9); box(world, 3.6, 0.6, 0.3, '#2c5590', 12.5, 0.45, 13.35); box(world, 0.3, 0.35, 1.1, '#2c5590', 10.85, 0.45, 12.9); box(world, 0.3, 0.35, 1.1, '#2c5590', 14.15, 0.45, 12.9);
box(world, 1.6, 0.4, 0.8, '#c69a66', 12.5, 0, 11.4);
box(world, 2.4, 0.03, 1.2, '#7a3b2e', 17.5, 0.04, 13.3, { cast: false });
plant(19.2, 9.3); plant(8.2, 13.3); plant(1.8, 9.3, 0.9);

// rain outside (only when the market is stormy)
const RAIN_N = weather === 'Stormy' ? 420 : weather === 'Cloudy' ? 120 : 0;
const rainPos = new Float32Array(RAIN_N * 6);
const rainSeed = [];
for (let i = 0; i < RAIN_N; i++) {
  const side = Math.random() < 0.6;
  const x = side ? -24 + Math.random() * 46 : -26 + Math.random() * 4.5, z = side ? -21 + Math.random() * 5.6 : -15 + Math.random() * 30;
  rainSeed.push([x, z, Math.random() * 14]);
}
const rainGeo = new T.BufferGeometry(); rainGeo.setAttribute('position', new T.BufferAttribute(rainPos, 3));
const rain = new T.LineSegments(rainGeo, new T.LineBasicMaterial({ color: '#a9c3df', transparent: true, opacity: 0.55 }));
if (RAIN_N) scene.add(rain);

// ---------------------------------------------------------------- labels, bubbles
const labelsEl = $('labels');
const v3 = new T.Vector3();
function toScreen(x, y, z) {
  v3.set(x, y, z).project(cam);
  return [(v3.x + 1) / 2 * stage.clientWidth, (1 - v3.y) / 2 * stage.clientHeight, v3.z];
}
for (const p of PEOPLE) { const el = document.createElement('div'); el.className = 'lb'; el.innerHTML = `<i></i>${esc(p.short)}`; labelsEl.appendChild(el); p.lb = el; }
const zoneLabels = ZONES.map(z => { const el = document.createElement('div'); el.className = 'lb zone'; el.textContent = z.name; labelsEl.appendChild(el); return { el, x: z.x0 + 1.4, z: z.z1 - 0.6, w: z }; });
zoneLabels.forEach(l => { if (l.w.id === 'trade' || l.w.id === 'scan') l.z = l.w.z1 - 0.4; });

const bubbles = [];
function say(pid, text, ms = 4200, cls = '') {
  const p = P[pid]; if (!p) return;
  if (p.bub) { p.bub.el.remove(); bubbles.splice(bubbles.indexOf(p.bub), 1); }
  const el = document.createElement('div'); el.className = 'bub ' + cls; el.textContent = text; labelsEl.appendChild(el);
  const b = { el, p, until: performance.now() + ms }; p.bub = b; bubbles.push(b);
}

// ---------------------------------------------------------------- clock, schedule, states
const clock = { mode: 'replay', min: T0, day: 4, speed: 180, playing: true, pauseUntil: 0 };
function etNow() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
  const get = t => (parts.find(x => x.type === t) || {}).value;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, min: (+get('hour') % 24) * 60 + +get('minute') + +get('second') / 60 };
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function jobOn(j, day) { return j.sat ? day === 6 : day >= 1 && day <= 5; }
function activeJobs(min, day) { return JOBS.filter(j => jobOn(j, day) && min >= j.at && min < j.at + j.dur); }
function statusOf(p, min, day) {
  const act = activeJobs(min, day).find(j => j.who.includes(p.id));
  if (act) return { s: 'work', job: act };
  if (p.trip) return { s: 'work', job: { name: 'Delivering', what: p.trip.label } };
  const weekday = day >= 1 && day <= 5;
  if (weekday && min >= 540 && min < 1350) return { s: 'idle' };
  return { s: 'sleep' };
}

// ---------------------------------------------------------------- courier trips (real-time walks)
const PATHS = {
  scan: { label: 'Carrying today\'s signals', stops: [[-4.2, 3], [-10, 3], [-10, -1.4, 'pick:pairs'], [-10, 3], [0, 3], [0, 5.2], [6, 5.2, 'drop:stock'], [14, 5.2, 'drop:optt'], [0, 5.2], [0, 3], [-4.2, 3], [-4.2, 11.4, 'alert']] },
  lab: { label: 'Bringing lab results to the dashboard', stops: [[-4.2, 3], [0, 3], [0, -3], [4, -3], [4, -5.4, 'pick:labd'], [4, -3], [0, -3], [0, 3], [-11.5, 3], [-11.5, 6.0, 'drop:dash'], [-11.5, 3], [-4.2, 3], [-4.2, 11.4]] },
  disc: { label: 'Rushing new formulas to the lab', stops: [[-4.2, 3], [0, 3], [0, -3], [14, -3], [14, -5.4, 'pick:inv'], [14, -3], [4, -3], [4, -5.4, 'drop:labd'], [4, -3], [0, -3], [0, 3], [-4.2, 3], [-4.2, 11.4]] },
  email: { label: 'Posting tonight\'s report', stops: [[-4.2, 3], [-16.5, 3], [-16.5, 6.0, 'pick:rep'], [-16.5, 3], [0, 3], [0, 7.5], [17.5, 7.5], [17.5, 15.5, 'post'], [17.5, 7.5], [0, 7.5], [0, 3], [-4.2, 3], [-4.2, 11.4]] },
};
function startTrip(key) {
  const c = P.cour; if (!PATHS[key]) return;
  c.trip = { key, label: PATHS[key].label, i: 0, pos: { x: c.g.position.x, z: c.g.position.z } };
}
function onStop(tag) {
  const c = P.cour; const [act, who] = tag.split(':');
  if (act === 'pick') { c.envelope.visible = true; say(who, 'Here, take this!', 2600); }
  if (act === 'drop') { say(who, who === 'dash' ? 'Thanks! Updating the dashboard.' : who === 'labd' ? (liveWinners.length ? `Ooh, ${liveWinners.length} new winners to paper trade!` : 'Nothing passed tonight. Next!') : 'Got it, rebalancing the paper book.', 3200); }
  if (act === 'post') { c.envelope.visible = false; say('cour', 'Report sent to your inbox ✉', 3000); }
  if (act === 'alert') { c.envelope.visible = false; ringBell(); say('cour', alerts.length ? `New alert: ${alerts.find(a => (a.labels || []).includes('alert'))?.title || alerts[0].title}` : 'All quiet: no alerts today', 5200, 'alert'); }
}
let bellUntil = 0;
function ringBell() { bellUntil = performance.now() + 2200; }

// fire job starts / ends as the clock passes them
function onJob(j, edge) {
  if (edge === 'start') { const who = j.who[Math.floor(Math.random() * j.who.length)]; if (who !== 'cour') say(who, j.id === 'scan' ? 'Market closed. Let\'s scan!' : quips(P[who])[0], 3600); }
  if (edge === 'end') {
    if (j.id === 'scan') startTrip('scan');
    if (j.id === 'lab') startTrip('lab');
    if (j.id === 'disc') { startTrip('disc'); trophyGlow = performance.now() + 4000; }
    if (j.id === 'email') startTrip('email');
    if (j.id === 'backup') say('disp', 'Everything ran on time. Back to my crossword.', 3600);
  }
}
let trophyGlow = 0;
function advanceTo(min, day, fire) {
  if (fire) for (const j of JOBS) {
    if (!jobOn(j, day)) continue;
    if (clock.min < j.at && min >= j.at) onJob(j, 'start');
    if (clock.min < j.at + j.dur && min >= j.at + j.dur) onJob(j, 'end');
  }
  clock.min = min; clock.day = day;
}

// ---------------------------------------------------------------- sky and light by time of day
const SKY = [[0, '#121a33'], [380, '#121a33'], [430, '#e7a07a'], [480, '#a9c7e2'], [930, '#b4cbe0'], [975, '#f0a36c'], [1010, '#6b4f7c'], [1050, '#1b2340'], [1440, '#121a33']];
const cA = new T.Color(), cB = new T.Color();
function skyAt(m) {
  for (let i = 1; i < SKY.length; i++) if (m <= SKY[i][0]) { const [a0, c0] = SKY[i - 1], [a1, c1] = SKY[i]; return cA.set(c0).lerp(cB.set(c1), (m - a0) / (a1 - a0 || 1)).clone(); }
  return new T.Color(SKY[0][1]);
}
let flashUntil = 0, nextFlash = performance.now() + 5000;
function light(m) {
  const sky = skyAt(m);
  if (weather === 'Stormy') sky.lerp(new T.Color('#3a4150'), 0.45);
  const day = Math.max(0, Math.min(1, (Math.min(m - 400, 1040 - m)) / 60));
  scene.background = sky;
  hemi.intensity = 1.25 + 0.0 * day; hemi.color.set(day > 0.5 ? '#fff6e8' : '#ffe2bf');
  sun.intensity = 0.55 + 1.1 * day; sun.color.copy(day > 0.3 ? new T.Color('#ffffff') : new T.Color('#c6cff5'));
  const now = performance.now();
  if (weather === 'Stormy' && !reduced && now > nextFlash) { flashUntil = now + 140; nextFlash = now + 5000 + Math.random() * 9000; }
  winMat.color.copy(now < flashUntil ? new T.Color('#ffffff') : sky.clone().lerp(new T.Color('#ffffff'), 0.15));
}

// ---------------------------------------------------------------- UI: header, timeline, panel
function kpis() {
  const k = [
    [weather, `Market weather (volatility ${volP == null ? 'n/a' : Math.round(volP * 100) + 'th pct'})`, weather === 'Stormy' ? 'acc' : ''],
    [pct(book.total_return, 2), `Paper book since ${dfmt(book.start)}`, sg(book.total_return)],
    [usd(optPnl), `Options paper P&L, ${opts.length} trades`, sg(optPnl)],
    [n0(lab.recipes_tested), 'Lab recipes tested', ''],
    [`${liveWinners.length} / ${n0(disc.formulas)}`, 'Discovery winners / formulas', liveWinners.length ? 'pos' : ''],
    [alerts.length ? `#${alerts[0].number}` : 'none', 'Latest alert', 'acc'],
  ];
  $('kpis').innerHTML = k.map(([b, s, c]) => `<div class="kpi"><b class="${c}">${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
  $('asof').textContent = `Data as of the ${dfmt(S.asof)} close · snapshot ${dfmt(S.generated)}`;
}
const TL = JOBS.filter(j => j.tl !== false);
function buildTimeline() {
  $('tl').innerHTML = '<div class="rail"></div>' + TL.map(j => `<button data-j="${j.id}" class="${j.id === 'backup' ? 'alt' : ''}" style="left:${((j.at - T0) / (T1 - T0) * 100).toFixed(2)}%" title="${esc(j.what)}"><span>${esc(j.name)}${j.id === 'backup' ? ' ' + hm(j.at) : ''}</span><i></i><em>${hm(j.at).replace(':00', '')}</em></button>`).join('') + '<div class="head" id="tlHead"></div>';
  $('tl').addEventListener('click', e => {
    const b = e.target.closest('button[data-j]'); if (!b) return;
    const j = J[b.dataset.j];
    setMode('replay'); clock.day = 4; advanceTo(j.at - 0.5, 4, false); clock.playing = true; updatePlay();
  });
}
function updateTimeline() {
  const weekday = clock.day >= 1 && clock.day <= 5;
  for (const b of $('tl').querySelectorAll('button[data-j]')) {
    const j = J[b.dataset.j];
    b.classList.toggle('now', weekday && clock.min >= j.at && clock.min < j.at + j.dur);
    b.classList.toggle('done', weekday && clock.min >= j.at + j.dur);
  }
  const f = (clock.min - T0) / (T1 - T0);
  $('tlHead').style.left = (Math.max(0, Math.min(1, f)) * 100).toFixed(2) + '%';
  $('tlHead').style.display = f < 0 || f > 1 ? 'none' : '';
}
function setMode(m) { clock.mode = m; $('live').classList.toggle('on', m === 'live'); updatePlay(); }
function updatePlay() { $('play').textContent = clock.mode === 'replay' && clock.playing ? 'Pause replay' : 'Replay a weeknight'; }
$('play').addEventListener('click', () => {
  if (clock.mode !== 'replay') { setMode('replay'); clock.day = 4; advanceTo(T0, 4, false); clock.playing = true; }
  else clock.playing = !clock.playing;
  updatePlay();
});
$('live').addEventListener('click', () => { const n = etNow(); setMode('live'); advanceTo(n.min, n.day, false); });
$('speed').addEventListener('change', e => { clock.speed = +e.target.value; });

let openId = null;
function sharpeBars(a) {
  const rows = [['In sample', a.sharpe.is], ['Out of sample', a.sharpe.oos], ['Last 12 months', a.sharpe.l12]];
  return `<div class="bars">${rows.map(([l, v]) => { const w = Math.min(50, Math.abs(v || 0) / 1.5 * 50); return `<div class="bar"><span>${l}</span><div><s class="${v < 0 ? 'n' : ''}" style="${v < 0 ? `right:50%;left:auto;width:${w}%` : `width:${w}%`}"></s></div><b>${v == null ? 'n/a' : v.toFixed(2)}</b></div>`; }).join('')}</div>`;
}
const table = rows => `<table>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
function panelHtml(p) {
  const st = statusOf(p, clock.min, clock.day);
  const stTxt = st.s === 'work' ? `Working: ${esc(st.job.name)}` : st.s === 'idle' ? 'At the desk, waiting for the next job' : 'Off for the night';
  const jobs = JOBS.filter(j => p.jobs.includes(j.id));
  const sched = jobs.map(j => `${esc(j.name)} at ${hm(j.at)} ET ${j.sat ? 'on Saturdays' : 'on weeknights'}`).join('; ');
  let h = `<h2>${esc(p.short)}</h2><p class="dept">${esc(p.dept)}</p><span class="st ${st.s}"><i></i>${stTxt}</span>`;
  const run = name => { const r = lastRun(name); return r ? `<p><b>Last run:</b> ${esc(r)}</p>` : ''; };
  if (p.kind === 'agent') {
    const a = AG[p.key] || { verdict: '', sharpe: {} };
    h += `<p>${esc(p.what)}</p><p class="verdict ${verdictClass(a.verdict)}"><b>${verdictShort(a.verdict)}.</b> ${esc(a.verdict)}</p>`;
    h += `<h3>Sharpe ratio after trading costs</h3>${sharpeBars(a)}<p style="font-size:13px;color:var(--mute)">Sharpe = return earned per unit of risk. After costs, around 0.5 or higher starts to be interesting.</p>`;
    h += `<p><b>Schedule:</b> ${sched}.</p>${run('Daily market scan')}`;
  } else if (p.kind === 'lab') {
    h += `<p>Takes the scanner agents' signals, mixes them into recipes (weights, smoothing, how often to rebalance) and back-tests each one. A recipe has to pass strict gates, including a test on years it never saw, before it starts paper trading.</p>`;
    h += table([['Recipes tested', n0(lab.recipes_tested)], ['Best in-sample Sharpe', lab.best_is_sharpe ?? 'n/a'], ['Candidates in paper trading', n0(lab.candidates)], ['Confirmed profitable', n0(lab.confirmed)]]);
    h += `<p><b>Schedule:</b> ${sched}.</p>${run('Strategy lab (nightly search)')}`;
  } else if (p.kind === 'disc') {
    h += `<p>Invents brand-new formulas from about 40 ingredients (price moves, volume, SEC filings), then makes each one survive four gates: training years, validation years, a novelty check against the lab, and a holdout test on 2020 onward. Winners go to the lab and start paper trading.</p>`;
    h += table([['Formulas invented', n0(disc.formulas)], ...((disc.runs || []).slice(-3).map(r => [`Night of ${dfmt(r.date)}`, `${n0(r.formulas)} tried, ${r.candidates} won`]))]);
    if (winners.length) h += `<h3>Trophy shelf</h3>` + table(winners.map(w => [`${esc(w.description)}<br><small>${esc(w.status)} · found ${dfmt(w.found)}</small>`, `Sharpe ${w.oos_sharpe == null ? 'n/a' : w.oos_sharpe.toFixed(2)}`]));
    h += `<p style="font-size:13px;color:var(--mute)">So far every winner is the same idea: short-term reversal after high-volume weeks. Back-tests assume cheap trading, so paper trading is the real test.</p>`;
    h += `<p><b>Schedule:</b> ${sched}.</p>${run('Discovery agent (invents new signals)')}`;
  } else if (p.kind === 'stock') {
    h += `<p>Keeps the paper (pretend-money) stock books. Each evening the books rebalance to the agents' latest picks and count trading costs, so you can see whether an idea works going forward and not just in a back-test.</p>`;
    h += table([['Book', 'Return'], ...paper.map(b => [`${esc(b.book)}<br><small>since ${dfmt(b.start)}, ${b.days} days, worst dip ${pct(b.max_dd, 2)}</small>`, `<span class="${sg(b.total_return)}">${pct(b.total_return, 2)}</span>`])]);
    if (S.holdings && S.holdings.long) h += `<p>Holding ${S.holdings.long} longs and ${S.holdings.short} shorts today.</p>`;
    h += `<p><b>Schedule:</b> right after the daily scan.</p>`;
  } else if (p.kind === 'opt') {
    h += `<p>When the pairs agent spots two related stocks stretched very far apart, this trader buys a call on the cheap one and a put on the expensive one (paper money, at most $10k premium, max 3 open trades).</p>`;
    h += opts.length ? table(opts.map(t => [`<b>${esc(t.id)} ${esc(t.pair)}</b><br><small>${esc(t.legs)} · opened ${dfmt(t.opened)} · cost ${usd(t.cost)}</small>`, `<span class="${sg(t.pnl)}">${usd(t.pnl)}<br>${pct(t.pnl_pct)}</span>`])) : '<p>No option trades yet.</p>';
    h += `<p><b>Schedule:</b> right after the daily scan.</p>`;
  } else if (p.kind === 'cour') {
    h += `<p>Runs between the rooms with the day's findings and rings the bell when something important happens. Every alert becomes a GitHub issue, which emails you.</p>`;
    h += alerts.length ? `<h3>Recent alerts</h3>` + table(alerts.slice(0, 6).map(a => [`#${a.number} ${esc(a.title)}`, dfmt(a.created)])) : '<p>No alerts in this snapshot.</p>';
  } else {
    const what = {
      rep: 'Writes the plain-English daily report after the lab finishes, and emails it from your Gmail to you every weeknight.',
      dash: 'Re-uploads the latest result tables to your claude.ai dashboard every weeknight, so the charts stay current.',
      disp: 'The safety net. GitHub sometimes starts scheduled jobs late or not at all, so the dispatcher checks that the scan and the lab ran today and kicks them off if they did not.',
      clerk: 'Every Saturday morning pulls fresh SEC filings (balance sheets, income statements) for all 503 S&P 500 companies. The accounting agents read from these files.',
    }[p.kind];
    h += `<p>${what}</p><p><b>Schedule:</b> ${sched}.</p>`;
    if (p.kind === 'clerk') h += run('Fetch SEC fundamentals');
  }
  return h;
}
function openPanel(id) { openId = id; $('panel').hidden = false; $('panelBody').innerHTML = panelHtml(P[id]); }
function closePanel() { openId = null; $('panel').hidden = true; }
$('panelClose').addEventListener('click', closePanel);
addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });

// ---------------------------------------------------------------- input: drag to turn, wheel/pinch to zoom, click to inspect
const ray = new T.Raycaster(), ndc = new T.Vector2();
function pick(cx, cy) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set((cx - r.left) / r.width * 2 - 1, -(cy - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, cam);
  const hit = ray.intersectObjects(world.children, true).find(h => h.object.userData.pid);
  return hit ? hit.object.userData.pid : null;
}
// camera helpers: pan in screen space, zoom toward a point, fly to a spot
const ZMIN = 0.7, ZMAX = 6;
const ground = new T.Plane(new T.Vector3(0, 1, 0), 0), gp = new T.Vector3();
function groundAt(cx, cy) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set((cx - r.left) / r.width * 2 - 1, -(cy - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, cam);
  return ray.ray.intersectPlane(ground, gp) ? gp.clone() : null;
}
function clampView() {
  view.tx = Math.max(-21, Math.min(21, view.tx)); view.tz = Math.max(-15, Math.min(15, view.tz));
  view.zoom = Math.max(ZMIN, Math.min(ZMAX, view.zoom));
}
function panScreen(dx, dy) {
  const k = (cam.top - cam.bottom) / stage.clientHeight;
  const ca = Math.cos(view.az), sa = Math.sin(view.az), se = Math.max(0.2, Math.sin(view.el));
  // camera right on the ground = (cos az, -sin az); away from camera = (-sin az, -cos az)
  view.tx += (-dx * ca + (dy / se) * -sa) * k;
  view.tz += (dx * sa + (dy / se) * -ca) * k;
  clampView(); applyCam();
}
function zoomAt(cx, cy, factor) {
  const before = cx == null ? null : groundAt(cx, cy);
  view.zoom *= factor; clampView(); applyCam();
  if (before) { const after = groundAt(cx, cy); if (after) { view.tx += before.x - after.x; view.tz += before.z - after.z; clampView(); applyCam(); } }
}
let fly = null;
function flyTo(o, ms = 900) {
  if (reduced) ms = 1;
  let az = o.az == null ? view.az : o.az;
  while (az - view.az > Math.PI) az -= Math.PI * 2; while (view.az - az > Math.PI) az += Math.PI * 2;
  fly = { from: { tx: view.tx, tz: view.tz, zoom: view.zoom, az: view.az, el: view.el }, to: { tx: o.tx ?? view.tx, tz: o.tz ?? view.tz, zoom: o.zoom ?? view.zoom, az, el: o.el ?? view.el }, t0: performance.now(), ms };
}
function stepFly(now) {
  if (!fly) return;
  const u = Math.min(1, (now - fly.t0) / fly.ms), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
  for (const k of ['tx', 'tz', 'zoom', 'az', 'el']) view[k] = fly.from[k] + (fly.to[k] - fly.from[k]) * e;
  applyCam(); if (u >= 1) fly = null;
}
const HOME = { tx: 0, tz: 0.5, zoom: 1.15, az: Math.PI / 4 + 0.12, el: 0.6 };
const ROOMS = [
  ['all', 'Whole office', HOME],
  ['scan', 'Scanner floor', { tx: -10, tz: -6.5, zoom: 2.3 }],
  ['lab', 'Strategy lab', { tx: 5.5, tz: -9, zoom: 3 }],
  ['disc', 'Discovery R&D', { tx: 15.3, tz: -9, zoom: 3 }],
  ['trade', 'Trading desk', { tx: 10.5, tz: 2.5, zoom: 2.5 }],
  ['ops', 'Operations', { tx: -10.5, tz: 9.2, zoom: 2.4 }],
  ['lobby', 'Lobby', { tx: 10.5, tz: 11.5, zoom: 2.6 }],
];
$('rooms').innerHTML = ROOMS.map(([id, name]) => `<button data-room="${id}">${esc(name)}</button>`).join('');
$('rooms').addEventListener('click', e => {
  const b = e.target.closest('button[data-room]'); if (!b) return;
  const r = ROOMS.find(x => x[0] === b.dataset.room); flyTo({ ...r[2] });
  for (const x of $('rooms').children) x.classList.toggle('on', x === b);
});
$('nav').addEventListener('click', e => {
  const b = e.target.closest('button[data-nav]'); if (!b) return;
  const a = b.dataset.nav;
  if (a === 'in') flyTo({ zoom: Math.min(ZMAX, view.zoom * 1.5) }, 300);
  if (a === 'out') flyTo({ zoom: Math.max(ZMIN, view.zoom / 1.5) }, 300);
  if (a === 'left') flyTo({ az: view.az - Math.PI / 4 }, 500);
  if (a === 'right') flyTo({ az: view.az + Math.PI / 4 }, 500);
  if (a === 'home') { flyTo({ ...HOME }); for (const x of $('rooms').children) x.classList.toggle('on', x.dataset.room === 'all'); }
});
function focusPerson(id) {
  const p = P[id]; const pos = p.g.position;
  flyTo({ tx: pos.x + 1.6, tz: pos.z - 0.6, zoom: Math.max(view.zoom, 3.2) }, 800);
}

// input: drag to move around, right-drag (or Shift) to turn, wheel / pinch to zoom, click to inspect
const ptrs = new Map(); let drag = null, pinch = null;
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('.panel,.nav,.rooms')) return;
  fly = null;
  stage.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: 0, turn: e.button === 2 || e.shiftKey || e.altKey };
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, ang: Math.atan2(b.y - a.y, b.x - a.x) }; drag = null; }
});
stage.addEventListener('pointermove', e => {
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, ang = Math.atan2(b.y - a.y, b.x - a.x);
    panScreen(mx - pinch.mx, my - pinch.my);
    zoomAt(mx, my, d / pinch.d);
    view.az -= ang - pinch.ang; applyCam();
    Object.assign(pinch, { d, mx, my, ang }); return;
  }
  if (drag) {
    const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly; drag.lx = e.clientX; drag.ly = e.clientY;
    drag.moved = Math.max(drag.moved, Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y));
    if (drag.moved > 4) stage.classList.add('dragging');
    if (drag.turn) { view.az -= dx * 0.006; view.el = Math.max(0.3, Math.min(1.25, view.el + dy * 0.004)); applyCam(); }
    else panScreen(dx, dy);
    return;
  }
  const id = pick(e.clientX, e.clientY); stage.classList.toggle('hover', !!id);
});
function endPtr(e) {
  ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
  if (drag && drag.moved <= 4 && e.type === 'pointerup') { const id = pick(e.clientX, e.clientY); if (id) { openPanel(id); focusPerson(id); } else closePanel(); }
  if (!ptrs.size) { drag = null; stage.classList.remove('dragging'); }
}
stage.addEventListener('pointerup', endPtr); stage.addEventListener('pointercancel', endPtr);
stage.addEventListener('contextmenu', e => e.preventDefault());
stage.addEventListener('dblclick', e => { if (!e.target.closest('.panel,.nav,.rooms')) { const g = groundAt(e.clientX, e.clientY); if (g) flyTo({ tx: g.x, tz: g.z, zoom: Math.min(ZMAX, view.zoom * 1.8) }, 500); } });
stage.addEventListener('wheel', e => { if (e.target.closest('.panel')) return; e.preventDefault(); fly = null; zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
const keys = new Set();
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,select,textarea')) return;
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) { keys.add(k); e.preventDefault(); }
  if (k === '+' || k === '=') zoomAt(null, null, 1.25);
  if (k === '-' || k === '_') zoomAt(null, null, 0.8);
  if (k === 'q') flyTo({ az: view.az - Math.PI / 4 }, 400);
  if (k === 'e') flyTo({ az: view.az + Math.PI / 4 }, 400);
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
function stepKeys(dt) {
  if (!keys.size) return;
  const v = 520 * dt; let dx = 0, dy = 0;
  if (keys.has('arrowleft') || keys.has('a')) dx += v; if (keys.has('arrowright') || keys.has('d')) dx -= v;
  if (keys.has('arrowup') || keys.has('w')) dy += v; if (keys.has('arrowdown') || keys.has('s')) dy -= v;
  fly = null; panScreen(dx, dy);
}

// ---------------------------------------------------------------- animation
const SCREEN_LEVEL = { work: 1, idle: 0.45, sleep: 0.08 };
function animPerson(p, t, dt) {
  const st = statusOf(p, clock.min, clock.day); p.state = st.s;
  const ph = t * 1.0 + p.phase;
  if (p.seated) {
    const lvl = SCREEN_LEVEL[st.s];
    for (const s of p.screens) { const flick = st.s === 'work' ? 0.9 + 0.1 * Math.sin(t * 9 + p.phase) : 1; s.color.setScalar(lvl * flick); }
    const sleep = st.s === 'sleep', work = st.s === 'work';
    const k = Math.min(1, dt * 4);
    p.torso.rotation.x += ((sleep ? -0.35 : work ? -0.08 : 0.05) - p.torso.rotation.x) * k;
    p.head.rotation.x += ((sleep ? -0.55 : work ? -0.1 : 0.04 * Math.sin(ph * 0.6)) - p.head.rotation.x) * k;
    p.head.rotation.y = work ? 0.12 * Math.sin(ph * 0.7) : sleep ? 0 : 0.35 * Math.sin(ph * 0.25);
    p.arms.forEach((a, i) => {
      const target = sleep ? -1.45 : work ? -1.15 + (reduced ? 0 : 0.18 * Math.sin(t * 16 + i * Math.PI + p.phase)) : -0.35;
      a.rotation.x += (target - a.rotation.x) * k; a.rotation.z = i ? -0.08 : 0.08;
    });
    p.body.position.y = sleep ? 0 : 0.015 * Math.sin(ph * 1.5);
  }
}
function animCourier(t, dt) {
  const c = P.cour, tr = c.trip;
  if (tr) {
    const stop = PATHS[tr.key].stops[tr.i];
    const dx = stop[0] - tr.pos.x, dz = stop[1] - tr.pos.z, d = Math.hypot(dx, dz), step = 4.2 * dt;
    if (d <= step) { tr.pos.x = stop[0]; tr.pos.z = stop[1]; if (stop[2]) onStop(stop[2]); tr.i++; if (tr.i >= PATHS[tr.key].stops.length) { c.trip = null; c.g.rotation.y = 0; } }
    else { tr.pos.x += dx / d * step; tr.pos.z += dz / d * step; c.g.rotation.y = Math.atan2(-dx, -dz); }
    c.g.position.set(tr.pos.x, 0, tr.pos.z);
    const sw = Math.sin(t * 11);
    c.legs[0].rotation.x = sw * 0.6; c.legs[1].rotation.x = -sw * 0.6;
    c.arms[0].rotation.x = -sw * 0.5; c.arms[1].rotation.x = c.envelope.visible ? -0.9 : sw * 0.5;
    c.body.position.y = Math.abs(Math.sin(t * 11)) * 0.06;
  } else {
    c.legs.forEach(l => { l.rotation.x *= 0.8; }); c.arms[0].rotation.x *= 0.8; c.arms[1].rotation.x *= 0.8; c.body.position.y = 0;
    c.head.rotation.y = 0.4 * Math.sin(t * 0.4);
  }
  const ring = performance.now() < bellUntil;
  bell.rotation.z = ring ? 0.5 * Math.sin(t * 30) : 0;
}

let last = performance.now(), wbExtra = 0, lastClockMin = -1, chatterAt = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; const t = now / 1000;
  stepFly(now); stepKeys(dt);
  // clock
  if (clock.mode === 'live') { const n = etNow(); advanceTo(n.min, n.day, true); }
  else if (clock.playing) {
    if (now < clock.pauseUntil) {}
    else if (clock.min >= T1) { advanceTo(T0, 4, false); P.cour.trip = null; P.cour.g.position.set(P.cour.home.x, 0, P.cour.home.z); }
    else { const m = Math.min(T1, clock.min + dt * clock.speed / 60); advanceTo(m, clock.day, true); if (m >= T1) clock.pauseUntil = now + 2500; }
  }
  // people
  for (const p of PEOPLE) if (p.seated) animPerson(p, t, dt);
  animCourier(t, dt);
  // working props
  const labOn = statusOf(P.labd, clock.min, clock.day).s === 'work', discOn = statusOf(P.inv, clock.min, clock.day).s === 'work';
  flasks.forEach((f, i) => { f.material.emissiveIntensity = labOn ? 0.5 + 0.4 * Math.sin(t * 4 + i) : 0.08; });
  if (labOn) { wbExtra += dt * 37; if (Math.floor(wbExtra) % 7 === 0) drawWhiteboard(Math.floor(wbExtra)); } else if (wbExtra) { wbExtra = 0; drawWhiteboard(0); }
  gears.forEach((g, i) => { g.rotation.z += dt * (discOn ? (i % 2 ? -3 : 2.4) : 0.15); });
  bulbs.forEach((b, i) => b.material.color.set(discOn ? ((Math.floor(t * 6) + i) % 3 === 0 ? '#ffd166' : '#ff5a1f') : '#333333'));
  const glow = now < trophyGlow;
  trophies.forEach((tr, i) => { tr.position.y = 1.6 + (glow ? Math.abs(Math.sin(t * 6 + i)) * 0.18 : 0); });
  tickTex.offset.x = (tickTex.offset.x + dt * 0.035) % 1;
  tickBars.forEach((b, i) => { b.scale.y = 0.05 + Math.abs(Math.sin(t * 0.8 + i * 1.3)) * 0.5; });
  // rain
  if (RAIN_N) {
    for (let i = 0; i < RAIN_N; i++) { const s = rainSeed[i]; s[2] -= dt * (reduced ? 4 : 16); if (s[2] < -0.5) s[2] = 12 + Math.random() * 3; const o = i * 6; rainPos[o] = s[0]; rainPos[o + 1] = s[2]; rainPos[o + 2] = s[1]; rainPos[o + 3] = s[0] + 0.05; rainPos[o + 4] = s[2] + 0.55; rainPos[o + 5] = s[1]; }
    rainGeo.attributes.position.needsUpdate = true;
  }
  // chatter: someone who is working says something every few seconds
  if (now > chatterAt) {
    chatterAt = now + 2600 + Math.random() * 2200;
    const busy = PEOPLE.filter(p => p.state === 'work' && p.id !== 'cour' && !p.bub);
    if (busy.length) { const p = busy[Math.floor(Math.random() * busy.length)]; const q = quips(p); say(p.id, q[Math.floor(Math.random() * q.length)]); }
  }
  // light + clock face + HUD
  light(clock.min);
  const cm = Math.floor(clock.min);
  if (cm !== lastClockMin) {
    lastClockMin = cm; drawClock(clock.min);
    $('clockTime').textContent = hm(clock.min);
    $('clockDay').textContent = (clock.mode === 'replay' ? 'A typical weeknight' : DAYS[clock.day]) + ' · Eastern';
    const act = activeJobs(clock.min, clock.day);
    const weekday = clock.day >= 1 && clock.day <= 5;
    $('clockMode').textContent = act.length ? `Now: ${act.map(j => j.name).join(' + ')}` : clock.mode === 'replay' ? 'Replay' : weekday ? 'Live · between jobs' : 'Live · weekend, office closed';
    updateTimeline();
    if (openId) $('panelBody').innerHTML = panelHtml(P[openId]);
  }
  renderer.render(scene, cam);
  // labels follow their people
  const W = stage.clientWidth, H = stage.clientHeight;
  for (const p of PEOPLE) {
    const pos = p.g.position, top = p.seated ? 2.15 : 2.35;
    const [x, y] = toScreen(pos.x, top, pos.z);
    p.lb.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    p.lb.className = 'lb ' + p.state + (p.state !== 'work' && W < 700 && view.zoom < 1.6 ? ' quiet' : ''); p.lb.style.display = x < -80 || x > W + 80 || y < -20 || y > H + 40 ? 'none' : '';
    p.lb.style.opacity = view.zoom < 0.95 && p.state !== 'work' ? 0.55 : 1;
  }
  for (const l of zoneLabels) { const [x, y] = toScreen(l.x, 0.1, l.z); l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(0,-50%)`; }
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    if (now > b.until) { b.el.remove(); bubbles.splice(i, 1); b.p.bub = null; continue; }
    const pos = b.p.g.position; const [x, y] = toScreen(pos.x, (b.p.seated ? 2.15 : 2.35), pos.z);
    b.el.style.transform = `translate(${x.toFixed(1)}px,${(y - 24).toFixed(1)}px) translate(-50%,-100%)`;
  }
}

// ---------------------------------------------------------------- start
function resize() { renderer.setSize(stage.clientWidth, stage.clientHeight, false); applyCam(); }
new ResizeObserver(resize).observe(stage);
kpis(); buildTimeline(); resize();
const n = etNow();
if (n.day >= 1 && n.day <= 5 && n.min >= 975 && n.min < T1) { setMode('live'); advanceTo(n.min, n.day, false); }
else { setMode('replay'); advanceTo(T0 + 20, 4, false); }
updatePlay();
setTimeout(() => { $('help').style.opacity = '0.0'; $('help').style.transition = 'opacity 1s'; }, 9000);
window.__hq = { clock, advanceTo, openPanel, view, applyCam, startTrip, flyTo };
requestAnimationFrame(frame);
})();
