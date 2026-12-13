// The client finance store fills from /api/finance and the live SSE charges (demo office).
import { openDemo, check, until } from './_demo.mjs';

const env = await openDemo();
const { page } = env;
try {
  await until(page, () => window.__fin && window.__fin.snap().ready === true);
  const s = await page.evaluate(() => { const s = window.__fin.snap(); return { mtd: s.mtd, budget: s.budget, centers: s.centers.length, quotes: s.quotes.length, hourRate: s.hourRate, forecast: s.forecast }; });
  console.log(JSON.stringify(s));
  check(s.mtd > 0, 'month to date > 0');
  check(s.budget > 0, 'budget > 0');
  check(s.centers >= 5, 'at least 5 cost centers');
  check(s.quotes >= 6, 'at least 6 ticker quotes');
  check(Number.isFinite(s.hourRate) && Number.isFinite(s.forecast), 'burn rate and forecast are finite');
  const n0 = await page.evaluate(() => window.__fin.charges.length);
  await page.waitForTimeout(5000);
  const n1 = await page.evaluate(() => window.__fin.charges.length);
  check(n1 > n0, `live charges keep arriving (${n0} → ${n1})`);
  check(env.errors.length === 0, 'no page errors' + (env.errors.length ? ': ' + env.errors.join(' | ') : ''));
} finally {
  await env.close();
}
