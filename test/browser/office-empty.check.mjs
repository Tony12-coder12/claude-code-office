// Real mode with nothing ever recorded (an empty Claude directory): the office has no rooms, yet the finance
// pavilion is still built and animates; the Finance tab shows $0, the auto budget of $100, and no NaN/Infinity.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { openDemo, check, until } from './_demo.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cco-empty-'));
fs.mkdirSync(path.join(tmp, 'claude'));
const env = await openDemo({ hash: 'ofis', office: { demo: false, claudeDir: path.join(tmp, 'claude'), dataDir: path.join(tmp, 'data') } });
const { page } = env;
try {
  await until(page, () => window.__finOffice && window.__finOffice.built === true);
  const st = await page.evaluate(() => { const v = document.querySelector('#view-ofis'); return { rooms: v.__ofis.rooms.length, err: v.dataset.ekHata || null }; });
  check(st.rooms === 0, 'no rooms in the empty office');
  check(st.err === null, 'no add-on error' + (st.err ? ': ' + st.err : ''));
  const f0 = await page.evaluate(() => window.__finOffice.frames);
  await page.waitForTimeout(1500);
  const f1 = await page.evaluate(() => window.__finOffice.frames);
  check(f1 > f0, `pavilion animates (${f1 - f0} frames in 1.5 s)`);

  await page.evaluate(() => { location.hash = 'finans'; });
  await until(page, () => document.querySelectorAll('#fin-tiles > *').length >= 5);
  const tab = await page.evaluate(() => ({
    text: document.querySelector('#view-finans').innerText,
    budget: document.querySelector('#fin-tiles .t-budget').innerText,
    mtd: document.querySelector('#fin-tiles .t-mtd').innerText,
  }));
  check(/\$0(\.00)?\b/.test(tab.mtd), `month to date is $0 (${tab.mtd.replace(/\s+/g, ' ')})`);
  check(/\$100(?![\d.,])/.test(tab.budget), `auto budget is $100 (${tab.budget.replace(/\s+/g, ' ')})`);
  check(!/NaN|Infinity|undefined/.test(tab.text), 'no NaN/Infinity/undefined in the Finance tab');
  check(env.errors.length === 0, 'no page errors' + (env.errors.length ? ': ' + env.errors.join(' | ') : ''));
} finally {
  await env.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
// real mode runs the cost worker thread, which would keep this script alive after the server is closed
process.exit(0);
