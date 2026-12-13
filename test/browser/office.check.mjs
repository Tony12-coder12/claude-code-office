// The 3D office in the demo: characters, the finance pavilion built beside the building, one room per session,
// no add-on errors; couriers carry invoices to the pavilion (never more than 10 at once); with a tiny budget
// the controller walks to a room and red beacons light up over the rooms.
// With --shot it saves docs/screenshots/office-finance.png and office-couriers.png.
import path from 'path';
import { fileURLToPath } from 'url';
import { openDemo, check, until } from './_demo.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const shot = process.argv.includes('--shot');
const env = await openDemo({ hash: 'ofis', scale: shot ? 2 : 1 });
const { page } = env;
try {
  await until(page, () => window.__finOffice && window.__finOffice.built === true);
  check(true, 'finance pavilion built');
  await page.waitForTimeout(6000);
  const st = await page.evaluate(async () => {
    const v = document.querySelector('#view-ofis');
    const s = await (await fetch('api/state')).json();
    return {
      chars: v.__ofis.chars, err: v.dataset.ekHata || null,
      rooms: v.__ofis.rooms.length, mains: s.agents.filter(a => a.kind === 'main').length,
      fo: window.__finOffice,
    };
  });
  check(st.chars > 10, `characters on screen (${st.chars})`);
  check(st.rooms === st.mains && st.rooms > 0, `one room per live session (${st.rooms} rooms, ${st.mains} sessions)`);
  check(st.err === null, 'no add-on error' + (st.err ? ': ' + st.err : ''));
  check(st.fo.bars >= 0 && st.fo.bars <= 40, `vault shows ${st.fo.bars} of 40 bars`);
  check(st.fo.tickerFrames > 0, `ticker board redrawn (${st.fo.tickerFrames} frames)`);
  if (shot) {
    // zoom in on the pavilion (with the building beside it) so its sign, ticker and board are readable
    const [px, py] = await page.evaluate(() => { const c = window.__finOffice.center; return document.querySelector('#view-ofis').__ofis.project(c.x - 1.5, 1, c.z); });
    const box = await page.locator('#view-ofis').boundingBox();
    await page.mouse.move(box.x + px, box.y + py);
    await page.mouse.wheel(0, -700);
    await page.waitForTimeout(800);
    // then drag it from where it is to a little right of the middle, with the building on the left
    const [qx, qy] = await page.evaluate(() => { const c = window.__finOffice.center; return document.querySelector('#view-ofis').__ofis.project(c.x, 1.5, c.z); });
    await page.mouse.move(box.x + qx, box.y + qy);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.55, { steps: 12 });
    await page.mouse.up();
    await page.mouse.move(box.x + 5, box.y + box.height - 5);
    await page.waitForTimeout(2500);
    const out = path.join(here, '../../docs/screenshots/office-finance.png');
    await page.screenshot({ path: out, scale: 'css' });
    console.log('saved', path.relative(process.cwd(), out));
  }

  // couriers: sample every 500 ms; at least one invoice delivered within 40 s, never more than 10 walking
  let maxCouriers = 0, delivered = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 40000) {
    const fo = await page.evaluate(() => window.__finOffice);
    maxCouriers = Math.max(maxCouriers, fo.couriers);
    delivered = fo.delivered;
    if (delivered >= 3 && Date.now() - t0 > 15000) break;
    await page.waitForTimeout(500);
  }
  check(delivered >= 1, `invoices delivered to the pavilion (${delivered})`);
  check(maxCouriers >= 1 && maxCouriers <= 10, `couriers walking at once: at most ${maxCouriers} (limit 10)`);

  // over budget: a $100 budget puts every cost center over; the controller makes a trip, beacons light up
  await page.evaluate(() => localStorage.setItem('cco.fin.demo', '{"budget":100,"overrides":{}}'));
  await page.reload();
  await until(page, () => window.__finOffice && window.__finOffice.controllerTrips >= 1 && window.__finOffice.beacons >= 1, null, 30000);
  const fo = await page.evaluate(() => window.__finOffice);
  check(fo.controllerTrips >= 1, `controller trips (${fo.controllerTrips})`);
  check(fo.beacons >= 1, `beacons over rooms (${fo.beacons})`);
  if (shot) {
    // zoom in around the controller while he holds up the sign at the room's door (the hold lasts 8 s)
    await until(page, () => window.__finOffice.controller.state === 'hold', null, 40000);
    const box = await page.locator('#view-ofis').boundingBox();
    const at = await page.evaluate(() => { const c = window.__finOffice.controller; return document.querySelector('#view-ofis').__ofis.project(c.x, 1, c.z); });
    await page.mouse.move(box.x + at[0], box.y + at[1]);
    await page.mouse.wheel(0, -900);
    await page.waitForTimeout(400);
    await page.mouse.move(box.x + 3, box.y + box.height - 3);
    const out = path.join(here, '../../docs/screenshots/office-couriers.png');
    await page.screenshot({ path: out, scale: 'css' });
    console.log('saved', path.relative(process.cwd(), out));
  }
  check(env.errors.length === 0, 'no page errors' + (env.errors.length ? ': ' + env.errors.join(' | ') : ''));
} finally {
  await env.close();
}
