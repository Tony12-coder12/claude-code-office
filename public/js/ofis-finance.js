// Finance pavilion: a built-in office add-on (the same contract as local/ofis-extras.js; see "Local plugin
// contract" in ofis.js). A glass pavilion on a lot to the right of the building, where the hall entrances are:
// a marble floor, an LED ticker board quoting every session like a stock, a vault whose gold bars run out as the
// month's budget is spent, three accountants typing, an in-tray for invoices, and a big board on a pole with the
// month to date, the forecast and the burn rate. Money moves: couriers carry every session's spend to the in-tray
// as invoices, a controller walks to the door of a room whose cost center went over its allocation, and red beacons
// flash over rooms that are over or spiking. Every amount comes from fin-store: API list-price equivalents.
import { fin } from './fin-store.js';
import { invoiceStep, accrue } from './fin-model.js';
import { fmtUsd, esc } from './util.js';
import { t as msg, fmtPct } from './i18n.js';

export const areas = [];                      // draws on a lot only; reserves nothing inside the building

const BARS = 40;                              // a full vault; one bar is 2.5% of the monthly budget
const TICK_FPS = 12, SCREEN_FPS = 4;
const TICK_SPEED = 150;                       // ticker scroll, canvas px per second

// debug and test handle (counters for the couriers, controller and beacons are filled in by the animation)
const debug = window.__finOffice = window.__finOffice ||
  { built: false, couriers: 0, delivered: 0, controllerTrips: 0, beacons: 0, bars: null, tickerFrames: 0, frames: 0 };
let shownBars = null;                         // bars on the stack; kept across rebuilds so a rebuild does not replay a flight
const MAX_COURIERS = 10;
const COURIER_SPEED = 2.2, BOSS_OUT = 2.7, BOSS_BACK = 1.9, HOLD_S = 8, STRIDE = 1.15;
// kept across rebuilds: each room's tab (spend not yet invoiced), live spend not yet seen by the animation, the cost
// centers already known to be over, and the controller's queue of trips (projects)
const acc = new Map(), owed = new Map(), overSeen = new Set(), tripQueue = [];
fin.on((type, p) => {
  if (type !== 'charges' || !p.live) return;
  for (const c of p.charges) if (c.r && c.usd > 0) owed.set(c.r, (owed.get(c.r) || 0) + c.usd);
});

const usd2 = v => fmtUsd(v, { digits: 2 });
export const barsFor = s => (s && s.ready && s.budget > 0 ? Math.round(BARS * Math.max(0, 1 - s.mtd / s.budget)) : BARS);

// ---------------------------------------------------------------- canvases

function paintMarble(g, w, h) {
  g.fillStyle = '#ebe7df';
  g.fillRect(0, 0, w, h);
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 28; i++) {
    const c = 118 + (rnd() * 40 | 0);
    g.strokeStyle = `rgba(${c},${c - 4},${c + 6},${(0.08 + rnd() * 0.16).toFixed(3)})`;
    g.lineWidth = 0.6 + rnd() * 2.4;
    let x = rnd() * w, y = rnd() * h;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      const nx = x + (rnd() - 0.3) * 220, ny = y + (rnd() - 0.5) * 180;
      g.quadraticCurveTo((x + nx) / 2 + (rnd() - 0.5) * 80, (y + ny) / 2 + (rnd() - 0.5) * 80, nx, ny);
      x = nx; y = ny;
    }
    g.stroke();
  }
  // tile joints on the texture's own edges and middle, so the repeat seams fall on joints
  g.fillStyle = 'rgba(150,140,124,.5)';
  for (const v of [0, w / 2]) { g.fillRect(v, 0, 2, h); g.fillRect(0, v, w, 2); }
}

// LED ticker: one strip of runs [text, color] laid out once per change, scrolled on every redraw
function tickerRuns(s) {
  const items = [];
  if (s && s.ready) {
    items.push([[msg('fo.mtd').toUpperCase() + ' ', '#9aa4b8'], [fmtUsd(s.mtd), '#ffd25e'], [' / ' + fmtUsd(s.budget), '#9aa4b8']]);
    for (const q of s.quotes) {
      const hot = q.status === 'over' || q.status === 'spike';
      const up = q.chg > 0.005;
      items.push([
        [q.sym + ' ', hot ? '#ff6b6b' : '#ffd25e'],
        [usd2(q.px) + ' ', '#e8ecf3'],
        [(up ? '▲ ' : '▬ ') + usd2(q.chg), hot ? '#ff6b6b' : up ? '#3ddc84' : '#7f8899'],
      ]);
    }
  }
  if (!items.length) items.push([[msg('fin.noQuotes').toUpperCase(), '#7f8899']]);
  return items;
}

function paintBoard(g, w, h, s) {
  g.fillStyle = '#0f1724';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#c9a646';
  g.lineWidth = 6;
  g.strokeRect(5, 5, w - 10, h - 10);
  const pad = 26;
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#c9a646';
  g.font = '600 22px system-ui, sans-serif';
  g.fillText(msg('fin.title').toUpperCase(), pad, 42);
  const ok = s && s.ready;
  const mtd = ok ? s.mtd : 0, budget = ok ? s.budget : 0;
  g.fillStyle = '#9aa4b8';
  g.font = '500 20px system-ui, sans-serif';
  g.fillText(msg('fo.mtd'), pad, 78);
  g.fillStyle = '#ffffff';
  g.font = '700 50px system-ui, sans-serif';
  const big = ok ? fmtUsd(mtd) : '—';
  g.fillText(big, pad, 128);
  const bw = g.measureText(big).width;
  g.fillStyle = '#9aa4b8';
  g.font = '500 26px system-ui, sans-serif';
  g.fillText(' / ' + (ok ? fmtUsd(budget) : '—'), pad + bw, 128);
  // budget bar with a tick at how much of the month has gone by
  const bx = pad, by = 146, bwid = w - pad * 2, bh = 14;
  g.fillStyle = '#243044';
  g.fillRect(bx, by, bwid, bh);
  const used = ok && budget > 0 ? mtd / budget : 0;
  const frac = ok ? s.info.frac : 0;
  g.fillStyle = used > 1 ? '#ff5c5c' : used > frac * 1.1 ? '#f2b84b' : '#3ddc84';
  g.fillRect(bx, by, bwid * Math.min(1, used), bh);
  g.fillStyle = '#ffffff';
  g.fillRect(bx + bwid * Math.min(1, frac) - 1.5, by - 5, 3, bh + 10);
  // forecast and burn rate
  g.font = '500 20px system-ui, sans-serif';
  g.fillStyle = '#9aa4b8';
  g.fillText(msg('fo.fc'), pad, 196);
  g.fillText(msg('fo.burn'), w / 2 + 10, 196);
  g.font = '700 32px system-ui, sans-serif';
  g.fillStyle = ok && s.forecast > budget ? '#ff6b6b' : '#3ddc84';
  g.fillText(ok ? fmtUsd(s.forecast) : '—', pad, 234);
  g.fillStyle = '#ffd25e';
  g.fillText(ok && isFinite(s.hourRate) ? fmtUsd(s.hourRate) + msg('fin.perHour') : '—', w / 2 + 10, 234);
}

// accountant screens: the newest priced messages scrolling like a ledger, and a price chart
function paintLedger(g, w, h, t) {
  g.fillStyle = '#0c121c';
  g.fillRect(0, 0, w, h);
  const rows = fin.charges.slice(-24).reverse();
  g.font = '600 15px ui-monospace, monospace';
  const lh = 20, top = 22 - ((t * 9) % lh);
  for (let i = 0; i < Math.ceil(h / lh) + 1; i++) {
    const c = rows[i % Math.max(1, rows.length)];
    const y = top + i * lh;
    g.fillStyle = i % 2 ? '#111a28' : '#0c121c';
    g.fillRect(0, y - 15, w, lh);
    if (!c) continue;
    g.fillStyle = '#7aa2f7';
    g.fillText(String(c.p || '').slice(0, 13), 8, y);
    g.fillStyle = '#3ddc84';
    const v = usd2(c.usd);
    g.fillText(v, w - 10 - g.measureText(v).width, y);
  }
}

function paintChart(g, w, h, series) {
  g.fillStyle = '#0c121c';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#1b2638';
  g.lineWidth = 1;
  for (let y = 24; y < h; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  const lo = Math.min(...series), hi = Math.max(...series), span = hi - lo || 1;
  const n = series.length, cw = w / n;
  for (let i = 1; i < n; i++) {
    const a = series[i - 1], b = series[i], up = b >= a;
    const y0 = h - 12 - (a - lo) / span * (h - 30), y1 = h - 12 - (b - lo) / span * (h - 30);
    g.fillStyle = up ? '#3ddc84' : '#ff6b6b';
    g.fillRect(i * cw + 2, Math.min(y0, y1), Math.max(2, cw - 4), Math.max(2, Math.abs(y1 - y0)));
  }
}

// ---------------------------------------------------------------- the pavilion

export function decorate(api) {
  const { THREE } = api;
  const lot = api.lot({ key: 'finance', width: 11, depth: 8.5, side: 'right' });
  const W = lot.userData.size.x, D = lot.userData.size.z;     // 8.5 away from the building, 11 along it
  const B = api.batch(lot);
  const own = m => { m.userData.own = true; return m; };
  const T = 0.14, WH = api.wallH, LOW = 0.45, GTOP = 2.0;
  const WALL = '#3b4252', TRIM = '#c9a646', FRAME = '#d5dbe4', LOWC = '#4a5263';
  const frames = [];                                          // per-frame callbacks of this build

  // ---- floor
  const marble = api.canvasTexture(512, 512, paintMarble);
  marble.wrapS = marble.wrapT = THREE.RepeatWrapping;
  marble.repeat.set(W / 2, D / 2);
  const floor = own(new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), api.material(new THREE.MeshLambertMaterial({ map: marble }))));
  floor.position.set(W / 2, 0.012, D / 2);
  floor.receiveShadow = true;
  lot.add(floor);
  B.box(3.6, 0.019, 3.95, 5.9, 0.006, 2.1, '#2c3e5c');        // rug under the accountants' desks

  // ---- walls: a solid back wall (z = 0) for the ticker and the sign; low walls with glass on the other sides
  B.box(W / 2, WH / 2, T / 2, W, WH, T, WALL);
  B.box(W / 2, WH + 0.03, T / 2, W + 0.04, 0.06, T + 0.05, TRIM);
  const DOOR = 1.4, dz0 = D / 2 - DOOR / 2, dz1 = D / 2 + DOOR / 2;   // door in the -x wall, facing the building
  const low = (x, z, sx, sz) => B.box(x, LOW / 2, z, sx, LOW, sz, LOWC);
  low(W - T / 2, D / 2, T, D);
  low(W / 2, D - T / 2, W, T);
  low(T / 2, dz0 / 2, T, dz0);
  low(T / 2, (dz1 + D) / 2, T, D - dz1);
  const glass = api.material(new THREE.MeshLambertMaterial({ color: '#d4f0fa', transparent: true, opacity: 0.16, depthWrite: false }));
  const pane = (x, z, sx, sz, y0 = LOW, y1 = GTOP) => {
    const m = new THREE.Mesh(api.geo.box, glass);
    m.scale.set(sx, y1 - y0, sz);
    m.position.set(x, (y0 + y1) / 2, z);
    m.renderOrder = 2;
    lot.add(m);
    return m;
  };
  pane(W - T / 2, (T + D) / 2, 0.03, D - T);
  pane(W / 2, D - T / 2, W, 0.03);
  pane(T / 2, (T + dz0) / 2, 0.03, dz0 - T);
  pane(T / 2, (dz1 + D) / 2, 0.03, D - dz1);
  const mull = (x, z) => B.box(x, (LOW + GTOP) / 2, z, 0.07, GTOP - LOW, 0.07, FRAME);
  for (let i = 1; i <= 6; i++) mull(W - T / 2, T + (D - T) * i / 6);
  for (let i = 0; i < 6; i++) mull(W * i / 6, D - T / 2);
  for (const z of [dz0 / 2, dz0, dz1, (dz1 + D) / 2]) mull(T / 2, z);
  B.box(W - T / 2, GTOP, D / 2, 0.1, 0.07, D, FRAME);
  B.box(W / 2, GTOP, D - T / 2, W, 0.07, 0.1, FRAME);
  B.box(T / 2, GTOP, D / 2, 0.1, 0.07, D, FRAME);
  B.box(T / 2, GTOP + 0.09, D / 2, 0.16, 0.12, DOOR + 0.2, TRIM);   // gold header over the door
  B.box(0.62, 0.018, D / 2, 0.8, 0.008, DOOR - 0.1, '#7a2e2e');     // door mat

  // sliding glass door (opens for anyone walking through: see `door`)
  const door = { open: 0, want: 0 };
  const leafMat = api.mat(FRAME);
  const leaves = [-1, 1].map(side => {
    const gq = new THREE.Group();
    const lf = new THREE.Mesh(api.geo.box, glass);
    lf.scale.set(0.03, GTOP - 0.05, DOOR / 2 - 0.04);
    lf.position.y = (GTOP - 0.05) / 2 + 0.02;
    lf.renderOrder = 2;
    const edge = new THREE.Mesh(api.geo.box, leafMat);
    edge.scale.set(0.05, GTOP - 0.05, 0.05);
    edge.position.set(0, (GTOP - 0.05) / 2 + 0.02, -side * (DOOR / 4 - 0.04));
    gq.add(lf, edge);
    gq.position.set(T / 2 + 0.06, 0, D / 2 + side * DOOR / 4);
    gq.userData.side = side;
    lot.add(gq);
    return gq;
  });
  frames.push((t, dt) => {
    door.open += (door.want - door.open) * Math.min(1, dt * 7);
    for (const lf of leaves) lf.position.z = D / 2 + lf.userData.side * (DOOR / 4 + door.open * DOOR / 2 * 0.92);
    door.want = 0;
  });

  // ---- sign on top of the back wall
  const sign = api.sign(msg('tab.finans'), { sub: msg('fin.title'), color: TRIM, width: 3.6, height: 1.0 });
  sign.position.set(3.2, WH + 0.06 + 0.5, T / 2);
  lot.add(sign);

  // ---- LED ticker board on the back wall
  const TK0 = 0.35, TK1 = 6.05, TKW = TK1 - TK0, TKH = TKW / 16, TKY = 1.7;
  B.box((TK0 + TK1) / 2, TKY, T + 0.04, TKW + 0.16, TKH + 0.14, 0.08, '#15181f');
  const tickTex = api.canvasTexture(2048, 128, (g, w, h) => { g.fillStyle = '#05070a'; g.fillRect(0, 0, w, h); });
  const tick = own(new THREE.Mesh(new THREE.PlaneGeometry(TKW, TKH), api.material(new THREE.MeshBasicMaterial({ map: tickTex }))));
  tick.position.set((TK0 + TK1) / 2, TKY, T + 0.085);
  lot.add(tick);
  const tcv = tickTex.image, tg = tcv.getContext('2d');
  const dots = document.createElement('canvas');              // LED dot grid laid over the text
  dots.width = dots.height = 6;
  const dg = dots.getContext('2d');
  dg.fillStyle = 'rgba(0,0,0,.5)';
  dg.fillRect(0, 0, 6, 2);
  dg.fillRect(0, 0, 2, 6);
  const dotFill = tg.createPattern(dots, 'repeat');
  let runs = [], runW = 0, runKey = '', scroll = 0, lastTick = -1;
  const layoutTicker = s => {
    const items = tickerRuns(s);
    const key = JSON.stringify(items);
    if (key === runKey) return;
    runKey = key;
    tg.font = '700 78px ui-monospace, Menlo, Consolas, monospace';
    runs = [];
    let x = 0;
    for (const it of items) {
      for (const [text, color] of it) { const w = tg.measureText(text).width; runs.push({ x, text, color }); x += w; }
      x += 110;                                               // gap with a diamond
      runs.push({ x: x - 72, text: '◆', color: '#3a4458' });
    }
    runW = Math.max(x, 1);
  };
  const drawTicker = dt => {
    scroll = (scroll + TICK_SPEED * dt) % runW;
    tg.fillStyle = '#05070a';
    tg.fillRect(0, 0, tcv.width, tcv.height);
    tg.font = '700 78px ui-monospace, Menlo, Consolas, monospace';
    tg.textBaseline = 'middle';
    for (let base = -scroll; base < tcv.width; base += runW) {
      for (const r of runs) {
        const x = base + r.x;
        if (x > tcv.width || x < -900) continue;
        tg.fillStyle = r.color;
        tg.fillText(r.text, x, 68);
      }
    }
    tg.fillStyle = dotFill;
    tg.fillRect(0, 0, tcv.width, tcv.height);
    tickTex.needsUpdate = true;
    debug.tickerFrames++;
  };

  // ---- vault (back right corner) with the gold stack beside it, and the big board on a pole above it
  const VX0 = 6.35, VX1 = W - T - 0.06, VZ0 = T, VZ1 = 2.05, VH = 2.05;
  const vx = (VX0 + VX1) / 2, vz = (VZ0 + VZ1) / 2;
  B.rbox(vx, VH / 2, vz, VX1 - VX0, VH, VZ1 - VZ0, 0.06, '#5b6270');
  B.box(vx, VH + 0.03, vz, VX1 - VX0 + 0.06, 0.06, VZ1 - VZ0 + 0.06, '#3a3f49');
  const DY = 0.98, DR = 0.6;
  B.cyl(vx, DY, VZ1 + 0.03, DR * 2 + 0.24, 0.06, '#7b8494', Math.PI / 2, 0);
  B.cyl(vx, DY, VZ1 + 0.1, DR * 2, 0.1, '#aeb6c4', Math.PI / 2, 0);
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2;
    B.cyl(vx + Math.cos(a) * (DR - 0.08), DY + Math.sin(a) * (DR - 0.08), VZ1 + 0.16, 0.055, 0.03, '#e2e7ef', Math.PI / 2, 0);
  }
  B.box(vx - DR - 0.1, DY, VZ1 + 0.08, 0.1, 0.56, 0.12, '#6c7482');     // hinge
  B.cyl(vx, DY + 0.36, VZ1 + 0.17, 0.15, 0.04, '#2b2f38', Math.PI / 2, 0); // dial
  const wheel = new THREE.Group();
  const steel = api.mat('#e9edf3');
  for (let k = 0; k < 3; k++) {
    const sp = new THREE.Mesh(api.geo.box, steel);
    sp.scale.set(0.62, 0.035, 0.035);
    sp.rotation.z = k * Math.PI / 3;
    wheel.add(sp);
  }
  const rim = own(new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.022, 6, 28), steel));
  const hub = new THREE.Mesh(api.geo.cyl, steel);
  hub.scale.set(0.13, 0.07, 0.13);
  hub.rotation.x = Math.PI / 2;
  wheel.add(rim, hub);
  wheel.position.set(vx, DY - 0.06, VZ1 + 0.2);
  lot.add(wheel);

  // gold bars: a five-layer pyramid on a plinth, filled bottom layer first; the top ones leave first
  const GX = 5.45, GZ = 1.15, PT = 0.18;
  B.box(GX, PT / 2, GZ, 0.9, PT, 1.3, '#262a33');
  B.box(GX, PT + 0.005, GZ, 0.94, 0.012, 1.34, TRIM);
  const posts = [[GX - 0.62, GZ + 0.9], [GX + 0.66, GZ + 0.9], [GX + 0.66, GZ - 0.62]];
  for (const [x, z] of posts) { B.cyl(x, 0.45, z, 0.06, 0.9, TRIM); B.cyl(x, 0.02, z, 0.24, 0.04, TRIM); B.pot(x, 0.92, z, 0.1, 0.06, TRIM); }
  B.cyl((posts[0][0] + posts[1][0]) / 2, 0.76, posts[0][1], 0.035, posts[1][0] - posts[0][0], '#9b1c2c', 0, Math.PI / 2);
  B.cyl(posts[1][0], 0.76, (posts[1][1] + posts[2][1]) / 2, 0.035, posts[1][1] - posts[2][1], '#9b1c2c', Math.PI / 2, 0);
  const slots = [];
  for (let L = 0; L < 5; L++) {
    const n = 6 - L;
    for (let r = 0; r < 2; r++) for (let c = 0; c < n; c++) {
      slots.push(new THREE.Vector3(GX + (r - 0.5) * 0.34, PT + 0.012 + 0.0425 + L * 0.088, GZ + (c - (n - 1) / 2) * 0.175));
    }
  }
  const barGeo = new THREE.BoxGeometry(0.3, 0.085, 0.15);
  const goldMat = api.material(new THREE.MeshLambertMaterial({ color: '#f0bf2a', emissive: '#4d3600' }));
  const bars = own(new THREE.InstancedMesh(barGeo, goldMat, BARS));
  bars.castShadow = true;
  const m4 = new THREE.Matrix4();
  slots.forEach((p, i) => bars.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
  bars.instanceMatrix.needsUpdate = true;
  lot.add(bars);
  const flying = [];
  const setBars = (n, animate) => {
    const prev = shownBars == null ? n : shownBars;
    if (animate) {
      for (let i = n; i < prev; i++) {
        const mat = api.material(new THREE.MeshLambertMaterial({ color: '#f0bf2a', emissive: '#4d3600', transparent: true }));
        const m = new THREE.Mesh(barGeo, mat);
        m.position.copy(slots[i]);
        lot.add(m);
        flying.push({ m, mat, t0: -1, delay: (prev - 1 - i) * 0.18, spin: (i % 2 ? 1 : -1) * (2 + (i % 3)) });
      }
    }
    shownBars = n;
    bars.count = n;
    debug.bars = n;
  };
  setBars(barsFor(fin.snap()), false);
  frames.push((t, dt) => {
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i];
      if (f.t0 < 0) f.t0 = t + f.delay;
      const k = (t - f.t0) / 1.6;
      if (k < 0) continue;
      f.m.position.y += dt * (0.6 + k * 2.2);
      f.m.rotation.y += dt * f.spin;
      f.mat.opacity = Math.max(0, 1 - k);
      if (k >= 1) { lot.remove(f.m); f.mat.dispose(); flying.splice(i, 1); }
    }
    if (flying.length) api.wake();
  });

  // big board on a pole rising from the vault roof, turned toward the camera
  const POLE = 4.0, BW = 3.0, BH = 1.55, ROT = Math.PI / 4;
  B.cyl(vx, (VH + POLE) / 2, vz, 0.13, POLE - VH, '#3a3f49');
  B.box(vx, POLE + BH / 2 - 0.02, vz, BW + 0.12, BH + 0.12, 0.1, '#1a1f29', ROT);
  const boardTex = api.canvasTexture(512, 256, (g, w, h) => paintBoard(g, w, h, null));
  const board = own(new THREE.Mesh(new THREE.PlaneGeometry(BW, BH), api.material(new THREE.MeshBasicMaterial({ map: boardTex }))));
  board.position.set(vx + Math.sin(ROT) * 0.056, POLE + BH / 2 - 0.02, vz + Math.cos(ROT) * 0.056);
  board.rotation.y = ROT;
  lot.add(board);
  api.fitInclude(board);
  let boardKey = '';

  // ---- accountants: three desks facing the ticker, screens toward the room
  const DX = [1.75, 3.6, 5.45], DZ = 3.55, WOOD = (api.palette.woodDark || '#6b4f3a');
  const skins = api.palette.skins, hairs = api.palette.hairs;
  const shirts = ['#eef1f5', '#3d5a80', '#e6dfd0'];
  const ledgerTex = api.canvasTexture(256, 288, (g, w, h) => paintLedger(g, w, h, 0));
  const chartTex = api.canvasTexture(256, 144, (g, w, h) => paintChart(g, w, h, [1, 2]));
  const screenMat = [api.material(new THREE.MeshBasicMaterial({ map: ledgerTex })), api.material(new THREE.MeshBasicMaterial({ map: chartTex }))];
  const people = [];
  DX.forEach((x, i) => {
    B.rbox(x, 0.745, DZ, 1.5, 0.05, 0.7, 0.02, WOOD);
    for (const sx of [-0.7, 0.7]) B.box(x + sx, 0.36, DZ, 0.05, 0.72, 0.62, '#596273');
    B.box(x, 0.47, DZ - 0.3, 1.34, 0.46, 0.03, '#4c5464');
    B.box(x, 1.13, DZ - 0.24, 0.8, 0.48, 0.04, '#1c2028');             // monitor
    B.box(x, 0.93, DZ - 0.21, 0.06, 0.24, 0.04, '#596273');
    B.box(x, 0.78, DZ - 0.2, 0.28, 0.02, 0.16, '#596273');
    B.box(x, 0.78, DZ + 0.22, 0.46, 0.02, 0.14, '#2a2e36');            // keyboard
    B.box(x + 0.5, 0.79, DZ + 0.05, 0.18, 0.04, 0.22, '#d9d4c7');      // adding machine
    B.cyl(x + 0.5, 0.83, DZ - 0.04, 0.06, 0.16, '#f6f3ea', 0, Math.PI / 2);
    B.cyl(x - 0.42, 0.81, DZ - 0.1, 0.08, 0.1, ['#c0392b', '#2e86c1', '#e8e2d0'][i]);   // mug
    // chair behind the desk
    const cz = DZ + 0.82;
    B.cyl(x, 0.03, cz, 0.46, 0.04, '#2b2f38');
    B.cyl(x, 0.24, cz, 0.05, 0.4, '#596273');
    B.rbox(x, 0.45, cz, 0.5, 0.07, 0.48, 0.03, '#2f3542');
    B.rbox(x, 0.78, cz + 0.27, 0.48, 0.55, 0.07, 0.03, '#2f3542');
    // screen: the ledger on the outer desks (each shows half of the ledger canvas), a chart in the middle
    const sg = new THREE.PlaneGeometry(0.72, 0.4);
    if (i !== 1) {
      const uv = sg.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) * 0.5 + (i === 0 ? 0.5 : 0));
    }
    const scr = own(new THREE.Mesh(sg, screenMat[i === 1 ? 1 : 0]));
    scr.position.set(x, 1.13, DZ - 0.218);
    lot.add(scr);
    const f = api.person({ skin: skins[(i * 3 + 1) % skins.length], hair: hairs[(i * 2 + 2) % hairs.length], hairStyle: i * 2 % 5, shirt: shirts[i], pants: '#2b2f3a', pose: 'sit' });
    f.root.position.set(x, 0, cz - 0.08);
    f.root.rotation.y = Math.PI;
    const visor = new THREE.Mesh(api.geo.box, api.mat('#2e9d5b'));   // the green eyeshade of the trade
    visor.scale.set(0.4, 0.025, 0.22);
    visor.position.set(0, 0.12, 0.17);
    visor.rotation.x = 0.3;
    f.head.add(visor);
    lot.add(f.root);
    people.push(f);
  });
  frames.push(t => {
    for (const [i, f] of people.entries()) {
      const ph = i * 2.1;
      const burst = Math.sin(t * 0.55 + ph) > -0.45;               // types in bursts, looks up at the ticker in between
      const a = burst ? 0.1 : 0.02;
      f.armL.rotation.x = -1.2 + Math.sin(t * 17 + ph) * a;
      f.armR.rotation.x = -1.2 + Math.sin(t * 17 + ph + 1.9) * a;
      f.armL.rotation.z = -0.22;
      f.armR.rotation.z = 0.22;
      f.head.rotation.x = burst ? 0.12 : -0.22;
      f.head.rotation.y = burst ? 0 : Math.sin(t * 0.4 + ph) * 0.35;
    }
  });

  // in-tray on the front desk (the one nearest the door): the couriers drop invoices here
  const TRX = DX[0] - 0.55, TRZ = DZ - 0.1;
  B.box(TRX, 0.785, TRZ, 0.36, 0.02, 0.28, '#2b2f38');
  for (const [ox, oz, sx, sz] of [[0, -0.14, 0.36, 0.02], [0, 0.14, 0.36, 0.02], [-0.18, 0, 0.02, 0.28], [0.18, 0, 0.02, 0.28]]) B.box(TRX + ox, 0.82, TRZ + oz, sx, 0.07, sz, '#2b2f38');
  const paper = new THREE.Mesh(api.geo.box, api.mat('#f8f6f0'));
  paper.position.set(TRX, 0.8, TRZ);
  lot.add(paper);
  const tray = { x: TRX, z: TRZ, pulse: 0 };
  frames.push((t, dt) => {
    const h = 0.012 + Math.min(16, debug.delivered) * 0.006;
    tray.pulse = Math.max(0, tray.pulse - dt * 2.5);
    const s = 1 + tray.pulse * 0.25;
    paper.scale.set(0.3 * s, h, 0.22 * s);
    paper.position.y = 0.795 + h / 2;
  });

  // ---- controller's desk (front right) and a waiting corner (front left)
  const CX = 6.6, CZ = 7.3;
  B.rbox(CX, 0.75, CZ, 1.7, 0.06, 0.85, 0.025, '#4a3426');
  B.box(CX, 0.37, CZ - 0.38, 1.6, 0.72, 0.05, '#3b2a1f');
  for (const sx of [-0.8, 0.8]) B.box(CX + sx, 0.37, CZ, 0.06, 0.74, 0.8, '#3b2a1f');
  B.box(CX + 0.45, 0.8, CZ + 0.2, 0.34, 0.04, 0.08, TRIM);            // name plate
  B.box(CX - 0.35, 0.79, CZ, 0.3, 0.02, 0.22, '#f8f6f0');             // papers
  B.rbox(CX, 0.5, CZ + 0.8, 0.6, 0.1, 0.56, 0.04, '#5a1f24');         // leather chair
  B.rbox(CX, 0.95, CZ + 1.08, 0.6, 0.85, 0.1, 0.04, '#5a1f24');
  B.cyl(CX, 0.25, CZ + 0.8, 0.06, 0.4, '#596273');
  B.cyl(CX, 0.03, CZ + 0.8, 0.5, 0.04, '#2b2f38');
  B.rbox(2.2, 0.26, D - 0.62, 2.0, 0.4, 0.75, 0.08, '#41566f');      // sofa
  B.rbox(2.2, 0.62, D - 0.3, 2.0, 0.5, 0.18, 0.08, '#41566f');
  for (const sx of [-1.0, 1.0]) B.rbox(2.2 + sx, 0.45, D - 0.62, 0.18, 0.4, 0.75, 0.06, '#38495e');
  B.rbox(2.2, 0.34, D - 1.55, 1.1, 0.05, 0.6, 0.02, '#2b2f38');      // coffee table
  B.box(2.2, 0.17, D - 1.55, 0.06, 0.32, 0.4, '#596273');
  B.box(2.0, 0.375, D - 1.55, 0.26, 0.02, 0.2, '#e8d9a8');            // annual report
  for (const [x, z] of [[0.55, D - 0.55], [W - 0.55, D - 0.55], [W - 0.55, 2.55]]) {
    B.pot(x, 0.24, z, 0.42, 0.48, '#c9b79c');
    B.blob(x, 0.75, z, 0.62, 0.7, 0.62, '#4f8a4b');
    B.blob(x + 0.08, 1.05, z - 0.05, 0.42, 0.45, 0.42, '#5d9d57');
  }

  // ---- tooltips with live numbers (invisible hit boxes; their html is refreshed every second)
  const hitMat = api.mat('#000000');
  const hit = (x, y, z, sx, sy, sz) => {
    const m = new THREE.Mesh(api.geo.box, hitMat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    m.visible = false;
    lot.add(m);
    return m;
  };
  const tips = {
    vault: hit((GX - 0.5 + VX1) / 2, 1.1, (VZ0 + VZ1) / 2 + 0.1, VX1 - GX + 0.5, 2.2, VZ1 - VZ0 + 0.3),
    board: hit(vx, POLE + BH / 2, vz, BW * 0.75, BH, BW * 0.75),
    ticker: hit((TK0 + TK1) / 2, TKY, T + 0.1, TKW, TKH + 0.1, 0.08),
    tray: hit(TRX, 0.85, TRZ, 0.44, 0.22, 0.36),
  };
  const tipHtml = (title, lines) => `<div class="of-tip"><div class="h">${esc(title)}</div>${lines.map(l => `<div class="m">${l}</div>`).join('')}</div>`;
  const eq = `<span class="of-tn">${esc(msg('fo.eq'))}</span>`;
  const refreshTips = s => {
    const ok = s && s.ready;
    const spent = ok ? msg('fo.spent', { m: esc(fmtUsd(s.mtd)), b: esc(fmtUsd(s.budget)), p: esc(fmtPct(Math.round(s.budget > 0 ? s.mtd / s.budget * 100 : 0))) }) : '—';
    const left = ok ? (s.mtd > s.budget ? msg('fin.overBudgetSub', { v: esc(fmtUsd(s.mtd - s.budget)) }) : msg('fo.left', { v: esc(fmtUsd(s.budget - s.mtd)) })) : '';
    const html = {
      vault: tipHtml(msg('fo.vault'), [msg('fo.bars', { n: shownBars }), spent, esc(left), eq]),
      board: tipHtml(msg('fo.board'), [
        `${esc(msg('fo.mtd'))} <b>${esc(ok ? fmtUsd(s.mtd) : '—')}</b> / ${esc(ok ? fmtUsd(s.budget) : '—')}`,
        `${esc(msg('fo.fc'))} <b>${esc(ok ? fmtUsd(s.forecast) : '—')}</b>`,
        `${esc(msg('fo.burn'))} <b>${esc(ok ? fmtUsd(s.hourRate) + msg('fin.perHour') : '—')}</b>`, eq]),
      ticker: tipHtml(msg('fin.ticker'), ok && s.quotes.length
        ? s.quotes.slice(0, 6).map(q => `<b>${esc(q.sym)}</b> ${esc(usd2(q.px))} <span class="of-tn">${q.chg > 0.005 ? '▲' : '▬'} ${esc(usd2(q.chg))}</span>`).concat([eq])
        : [esc(msg('fin.noQuotes'))]),
      tray: tipHtml(msg('fo.tray'), [esc(msg('fo.trayTip', { n: debug.delivered }))]),
    };
    for (const k of Object.keys(tips)) {
      const m = tips[k];
      if (m.userData.pick) m.userData.pick.html = html[k];
      else api.tooltip(m, html[k]);
    }
  };

  // ---------------------------------------------------------------- money in motion
  // Walkers move in world coordinates (api.group); lot-local points are offset by the lot's position.
  const LX = lot.position.x, LZ = lot.position.z;
  const plan = api.layout();
  const doorZ = LZ + D / 2, walkX = LX - 0.7;
  const padDoor = { x: LX, z: doorZ }, inside = { x: LX + 0.45, z: doorZ };
  const trayStand = { x: LX + TRX - 0.5, z: LZ + TRZ };
  // a room's way to the pavilion: from inside by its door out to the hall lane, along the lane out of the entrance,
  // then the walk line between the building and the pavilion (clear of the planters on the building's edge), and
  // in through the pavilion door
  const route = id => {
    const r = plan.rooms.find(x => x.id === id);
    const hall = r && plan.halls[r.hall];
    if (!hall) return null;
    return {
      door: { x: r.doorX, z: r.door === 'back' ? r.z0 : r.z1 }, lane: hall.lane,
      pts: [
        { x: r.doorX, z: r.door === 'back' ? r.z0 + 0.7 : r.z1 - 0.7 }, { x: r.doorX, z: hall.lane },
        { x: plan.entryX, z: hall.lane }, { x: walkX, z: hall.lane }, { x: walkX, z: doorZ }, inside,
      ],
    };
  };
  const turn = (root, head, dt) => {
    const d = Math.atan2(Math.sin(head - root.rotation.y), Math.cos(head - root.rotation.y));
    root.rotation.y += d * Math.min(1, dt * 10);
  };
  // moves walker w along w.pts from w.i; true once it has reached the last point
  const walkOn = (w, dt, speed) => {
    const p = w.f.root.position;
    let left = speed * dt;
    while (left > 1e-6 && w.i < w.pts.length) {
      const q = w.pts[w.i], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
      if (d < 1e-3) { w.i++; continue; }
      const m = Math.min(d, left);
      p.x += dx / d * m;
      p.z += dz / d * m;
      left -= m;
      w.dist += m;
      w.head = Math.atan2(dx, dz);
      if (m >= d - 1e-6) w.i++;
    }
    turn(w.f.root, w.head, dt);
    return w.i >= w.pts.length;
  };
  // the office's walk cycle: legs ±0.6 rad, arms ±0.55, a little bob
  const stride = (f, dist, swingRight = true) => {
    const ph = dist / STRIDE * Math.PI * 2, sn = Math.sin(ph);
    f.legL.rotation.x = sn * 0.6;
    f.legR.rotation.x = -sn * 0.6;
    f.armL.rotation.x = -sn * 0.55;
    if (swingRight) f.armR.rotation.x = sn * 0.55;
    f.hip.position.y = 0.42 + Math.abs(Math.cos(ph)) * 0.025;
  };
  const near = (p, q, r) => Math.abs(p.x - q.x) < r && Math.abs(p.z - q.z) < r;
  const doors = (p, rt) => {
    if (near(p, padDoor, 1.7)) door.want = 1;
    if (rt && near(p, rt.door, 1.3)) api.openDoorsNear(rt.door.x, rt.door.z);
  };

  // couriers: a pool of ten in yellow, each with a white envelope in the right hand
  const couriers = [];
  const envMat = api.mat('#ffffff');
  for (let i = 0; i < MAX_COURIERS; i++) {
    const f = api.person({ skin: skins[(i * 5 + 2) % skins.length], hair: hairs[(i * 3 + 1) % hairs.length], hairStyle: i % 5, shirt: '#f2c230', pants: '#3b4252' });
    const env = new THREE.Mesh(api.geo.box, envMat);
    env.scale.set(0.26, 0.17, 0.03);
    env.position.set(0, -0.36, 0.07);
    f.armR.add(env);
    f.root.visible = false;
    api.group.add(f.root);
    couriers.push({ f, state: 'free', pts: null, i: 0, dist: 0, head: 0, wait: 0, t: 0, usd: 0, rt: null, dropped: false });
  }
  const spawn = (rt, usd, wait) => {
    const c = couriers.find(x => x.state === 'free');
    if (!c) return;
    Object.assign(c, { state: 'wait', rt, pts: [...rt.pts, trayStand], i: 1, dist: 0, wait, usd, t: 0, dropped: false });
    c.f.root.position.set(rt.pts[0].x, 0, rt.pts[0].z);
    c.f.root.scale.setScalar(1);
    c.head = c.f.root.rotation.y = Math.atan2(rt.pts[1].x - rt.pts[0].x, rt.pts[1].z - rt.pts[0].z);
  };
  // "+$x" rising from the in-tray on every delivery (a small pool of sprites)
  const floaters = [];
  for (let i = 0; i < 6; i++) {
    const tex = api.canvasTexture(256, 80, () => {});
    const mat = api.material(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }));
    const sp = new THREE.Sprite(mat);
    sp.scale.set(0.95, 0.3, 1);
    sp.renderOrder = 5;
    sp.visible = false;
    lot.add(sp);
    floaters.push({ sp, mat, tex, t: -1 });
  }
  const floatUp = text => {
    const fl = floaters.find(x => x.t < 0) || floaters.reduce((a, b) => (a.t > b.t ? a : b));
    const g = fl.tex.image.getContext('2d');
    g.clearRect(0, 0, 256, 80);
    g.font = '800 54px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 8;
    g.strokeStyle = 'rgba(8,28,16,.85)';
    g.strokeText(text, 128, 42);
    g.fillStyle = '#3ddc84';
    g.fillText(text, 128, 42);
    fl.tex.needsUpdate = true;
    fl.t = 0;
    fl.sp.visible = true;
  };
  const deliver = usd => {
    debug.delivered++;
    tray.pulse = 1;
    floatUp('+' + usd2(usd));
  };
  let lastSpawn = -1;
  const spawnDue = t => {
    if (t - lastSpawn < 0.25) return;
    lastSpawn = t;
    if (!owed.size) return;
    const step = invoiceStep(fin.snap().hourRate);
    let free = couriers.filter(c => c.state === 'free').length;
    for (const [id, usd] of owed) {
      owed.delete(id);
      const rt = route(id);
      if (!rt) continue;                                      // not a room in this layout (dormant, or just gone)
      const n = accrue(acc, id, usd, step, free);
      for (let k = 0; k < n; k++) spawn(rt, step, k * 0.8);
      free -= n;
    }
  };
  const courierFrame = (t, dt) => {
    let walking = 0, lead = null;
    for (const c of couriers) {
      if (c.state === 'free') continue;
      const f = c.f;
      if (c.state === 'wait') {
        c.wait -= dt;
        if (c.wait <= 0) { c.state = 'walk'; f.root.visible = true; }
        continue;
      }
      walking++;
      if (c.state === 'walk') {
        const done = walkOn(c, dt, COURIER_SPEED);
        stride(f, c.dist, false);
        f.armR.rotation.x = -0.75;                            // holds the envelope out in front
        doors(f.root.position, c.rt);
        if (!lead) lead = f.root.position;
        if (done) { c.state = 'drop'; c.t = 0; }
      } else {
        c.t += dt;
        turn(f.root, Math.PI / 2, dt);                        // face the tray (+x)
        f.armR.rotation.x = -1.25;
        if (c.t >= 0.35 && !c.dropped) { c.dropped = true; deliver(c.usd); }
        if (c.t >= 0.55) {
          const k = Math.min(1, (c.t - 0.55) / 0.4);
          f.root.scale.setScalar(Math.max(0.001, 1 - k));
          if (k >= 1) { c.state = 'free'; f.root.visible = false; }
        }
      }
    }
    debug.couriers = walking;
    debug.courierAt = lead && { x: lead.x, z: lead.z };
    for (const fl of floaters) {
      if (fl.t < 0) continue;
      fl.t += dt;
      const k = fl.t / 1.5;
      fl.sp.position.set(TRX, 1.05 + k * 0.9, TRZ);
      fl.mat.opacity = Math.max(0, 1 - k * k);
      if (k >= 1) { fl.t = -1; fl.sp.visible = false; }
    }
  };

  // the controller: dark suit, red tie, seated at the desk in front; walks to a room whose cost center went over
  // its allocation, holds up an "Over budget" sign at its door for eight seconds, then walks back (one trip at a time)
  const seat = { x: LX + CX, z: LZ + CZ + 0.72 }, aside = { x: LX + CX - 1.15, z: LZ + CZ + 0.85 };
  const boss = api.person({ skin: skins[3 % skins.length], hair: '#a7abb3', hairStyle: 1, shirt: '#2b3140', pants: '#1f2430', pose: 'sit' });
  const tie = new THREE.Mesh(api.geo.box, api.mat('#b3212e'));
  tie.scale.set(0.07, 0.24, 0.02);
  tie.position.set(0, 0.2, 0.145);
  boss.upper.add(tie);
  boss.root.position.set(seat.x, 0, seat.z);
  boss.root.rotation.y = Math.PI;
  api.group.add(boss.root);
  api.nameTag(boss.root, msg('fo.controller'));
  const signTex = api.canvasTexture(512, 220, () => {});
  const sign2 = new THREE.Group();
  const plate = new THREE.Mesh(api.geo.box, api.mat('#f4f4f4'));
  plate.scale.set(0.98, 0.44, 0.03);
  const face = own(new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.395), api.material(new THREE.MeshBasicMaterial({ map: signTex }))));
  face.position.z = 0.017;
  const stick = new THREE.Mesh(api.geo.box, api.mat('#8a6a4a'));
  stick.scale.set(0.035, 0.45, 0.035);
  stick.position.y = -0.4;
  sign2.add(plate, face, stick);
  sign2.position.set(0, 1.72, 0.08);
  sign2.visible = false;
  boss.root.add(sign2);
  const paintSign = project => {
    const g = signTex.image.getContext('2d');
    g.fillStyle = '#d62f3a';
    g.fillRect(0, 0, 512, 220);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 10;
    g.strokeRect(10, 10, 492, 200);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 64px system-ui, sans-serif';
    g.fillText(msg('fo.overSign'), 256, 92, 460);
    g.font = '700 38px system-ui, sans-serif';
    g.fillText(String(project), 256, 160, 460);
    signTex.needsUpdate = true;
  };
  const bw = { f: boss, state: 'seated', pts: null, i: 0, dist: 0, head: Math.PI, t: 0, rt: null };
  const bossFrame = dt => {
    if (bw.state === 'seated') {
      while (tripQueue.length) {
        const project = tripQueue.shift();
        const q = fin.snap().quotes.find(x => x.project === project);
        const rt = q && route(q.id);
        if (!rt) continue;
        Object.assign(bw, { state: 'out', rt, pts: [aside, ...rt.pts.slice(1).reverse()], i: 0, dist: 0 });
        boss.setPose('stand');
        paintSign(project);
        break;
      }
      return;
    }
    api.wake();                                               // a trip is an event: keep the frame rate up while it lasts
    if (bw.state === 'hold') {
      bw.t += dt;
      turn(boss.root, bw.rt.door.z > bw.rt.lane ? 0 : Math.PI, dt);
      boss.armL.rotation.x = boss.armR.rotation.x = -2.75 + Math.sin(bw.t * 6) * 0.08;
      api.openDoorsNear(bw.rt.door.x, bw.rt.door.z);
      if (bw.t >= HOLD_S) {
        Object.assign(bw, { state: 'back', pts: [...bw.pts.slice(0, -1).reverse(), seat], i: 0 });
        sign2.visible = false;
      }
    } else {
      const done = walkOn(bw, dt, bw.state === 'out' ? BOSS_OUT : BOSS_BACK);
      stride(boss, bw.dist);
      doors(boss.root.position, bw.rt);
      if (done && bw.state === 'out') {
        Object.assign(bw, { state: 'hold', t: 0 });
        sign2.visible = true;
        debug.controllerTrips++;
      } else if (done) {
        bw.state = 'seated';
        boss.setPose('sit');
        boss.root.position.set(seat.x, 0, seat.z);
        boss.root.rotation.y = Math.PI;
      }
    }
    sign2.rotation.y = Math.PI / 4 - boss.root.rotation.y;    // the sign faces the camera
    debug.controller = { state: bw.state, x: boss.root.position.x, z: boss.root.position.z };
  };
  const watchCenters = s => {
    if (!s.ready) return;
    for (const c of s.centers) {
      if (c.status !== 'over') overSeen.delete(c.project);
      else if (!overSeen.has(c.project)) { overSeen.add(c.project); tripQueue.push(c.project); }
    }
  };

  // beacons: a red dome with a pulsing glow on the back wall of every room that is over its allocation or spiking
  const domeGeo = api.material(new THREE.SphereGeometry(0.23, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2));
  const glowGeo = api.material(new THREE.SphereGeometry(0.62, 16, 10));
  const beamGeo = api.material(new THREE.CylinderGeometry(0.34, 0.07, 1.6, 20, 1, true));   // widens upward
  const domeMat = api.material(new THREE.MeshBasicMaterial({ color: '#ff2a2a' }));
  const glowMat = api.material(new THREE.MeshBasicMaterial({ color: '#ff3b3b', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
  const beamMat = api.material(new THREE.MeshBasicMaterial({ color: '#ff4040', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const baseMat = api.mat('#2b2f38');
  const beacons = api.rooms().map(r => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(api.geo.cyl, baseMat);
    base.scale.set(0.4, 0.07, 0.4);
    base.position.y = 0.035;
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = 0.07;
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.position.y = 0.18;
    glow.renderOrder = 3;
    const beam = new THREE.Mesh(beamGeo, beamMat);      // a light shaft, visible from the zoomed-out view
    beam.position.y = 0.95;
    beam.renderOrder = 3;
    g.add(base, dome, glow, beam);
    g.position.set(r.center.x, api.wallH + 0.04, r.rect.z0 + 0.08);
    g.visible = false;
    api.group.add(g);
    return { id: r.id, g, glow };
  });
  const updateBeacons = s => {
    const hot = new Set(s.quotes.filter(q => q.status === 'over' || q.status === 'spike').map(q => q.id));
    let n = 0;
    for (const b of beacons) { b.g.visible = hot.has(b.id); if (b.g.visible) n++; }
    debug.beacons = n;
  };
  const beaconFrame = t => {
    const p = 0.5 + 0.5 * Math.sin(t * Math.PI * 4);          // 2 Hz
    domeMat.color.setRGB(0.55 + 0.45 * p, 0.04 + 0.14 * p, 0.04 + 0.14 * p);
    glowMat.opacity = 0.1 + 0.42 * p;
    beamMat.opacity = 0.05 + 0.2 * p;
    for (const b of beacons) if (b.g.visible) b.glow.scale.setScalar(0.65 + 0.6 * p);
  };

  // ---- the live loop: numbers once a second, the ticker at ~12 fps, the screens at ~4 fps
  let lastSec = -1, lastScreen = -1;
  const series = Array.from({ length: 22 }, (_, i) => 50 + Math.sin(i * 0.7) * 6 + i * 0.8);
  const live = (t, dt) => {
    debug.frames++;
    if (t - lastSec >= 1 || lastSec < 0) {
      lastSec = t;
      const s = fin.snap();
      layoutTicker(s);
      const key = s.ready ? [s.mtd.toFixed(0), s.budget, s.forecast.toFixed(0), s.hourRate.toFixed(0), s.info.frac.toFixed(3)].join() : '';
      if (key !== boardKey) { boardKey = key; paintBoard(boardTex.image.getContext('2d'), 512, 256, s); boardTex.needsUpdate = true; }
      const n = barsFor(s);
      if (n !== shownBars) setBars(n, true);
      refreshTips(s);
      watchCenters(s);
      updateBeacons(s);
    }
    spawnDue(t);
    courierFrame(t, dt);
    bossFrame(dt);
    beaconFrame(t);
    if (t - lastTick >= 1 / TICK_FPS || lastTick < 0) { drawTicker(lastTick < 0 ? 0 : t - lastTick); lastTick = t; }
    if (t - lastScreen >= 1 / SCREEN_FPS || lastScreen < 0) {
      lastScreen = t;
      paintLedger(ledgerTex.image.getContext('2d'), 256, 288, t);
      ledgerTex.needsUpdate = true;
      const last = series[series.length - 1];
      series.push(Math.max(10, last + (Math.random() - 0.42) * 4));
      series.shift();
      paintChart(chartTex.image.getContext('2d'), 256, 144, series);
      chartTex.needsUpdate = true;
    }
    for (const fn of frames) fn(t, dt);
    wheel.rotation.z = Math.sin(t * 0.45) * 0.9;
  };
  refreshTips(fin.snap());
  api.onFrame(live);

  debug.center = { x: lot.position.x + W / 2, z: lot.position.z + D / 2 };   // world coordinates (for checks)
  debug.built = true;
}
