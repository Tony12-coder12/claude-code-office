// The 3D office in the demo: characters, built-in add-ons (the finance pavilion), no add-on errors.
// Until the finance add-on exists, a temporary stub stands in for it to prove the loader runs built-ins.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { openDemo, check, until } from './_demo.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const addon = path.join(here, '../../public/js/ofis-finance.js');
const stub = !fs.existsSync(addon);
if (stub) fs.writeFileSync(addon, 'export const areas = [];\nexport function decorate() { window.__decorated = (window.__decorated || 0) + 1; }\n');

const env = await openDemo({ hash: 'ofis' });
const { page } = env;
try {
  await page.waitForTimeout(6000);
  const st = await page.evaluate(() => { const v = document.querySelector('#view-ofis'); return { chars: v.__ofis.chars, err: v.dataset.ekHata || null }; });
  check(st.chars > 10, `characters on screen (${st.chars})`);
  check(st.err === null, 'no add-on error' + (st.err ? ': ' + st.err : ''));
  if (stub) check(await page.evaluate(() => window.__decorated >= 1), 'built-in add-on decorate() ran');
  check(env.errors.length === 0, 'no page errors' + (env.errors.length ? ': ' + env.errors.join(' | ') : ''));
} finally {
  await env.close();
  if (stub) fs.unlinkSync(addon);
}
