// Shared by the browser checks: a demo office on a free port and a Chromium page pointed at it.
// Usage: const env = await openDemo({ hash: 'finans' }); ... await env.close();
import { createRequire } from 'module';
import os from 'os';
import path from 'path';

const require = createRequire(import.meta.url);
const { createOffice } = require('../../server.js');

// office: createOffice options to use instead of the demo (e.g. { claudeDir, dataDir } for real mode on a fixture).
export async function openDemo({ hash = '', width = 1600, height = 1000, scale = 1, init, office: opts } = {}) {
  const { chromium } = require('playwright');
  const office = createOffice(Object.assign({ demo: true, loadConfigFiles: false, dataDir: path.join(os.tmpdir(), 'cco-browser-check') }, opts));
  let srv;
  const base = await new Promise(resolve => { srv = office.listen(0, '127.0.0.1', resolve); });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.stack || e)));
  // a failed request is reported by its response below (with its URL); the optional add-on probe may 404
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !/\/local\/ofis-extras\.js$/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(base + (hash ? '#' + hash : ''));
  return {
    base, browser, context, page, errors,
    async close() { await browser.close(); srv.closeAllConnections && srv.closeAllConnections(); srv.close(); },
  };
}

export function check(cond, what) {
  if (!cond) throw new Error('check failed: ' + what);
  console.log('ok -', what);
}

export const until = async (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout, polling: 250 });
