// The Finance tab in the demo office: tiles, ticker, cost centers, live journal, budget input, Turkish label.
import { openDemo, check, until } from './_demo.mjs';

const shot = process.argv.includes('--shot');
let env = await openDemo({ hash: 'finans', scale: shot ? 2 : 1 });
let { page } = env;
try {
  await until(page, () => document.querySelectorAll('.fin-tiles .tile').length >= 5);
  await until(page, () => document.querySelectorAll('.fin-ticker .q').length >= 6);
  await until(page, () => document.querySelectorAll('.fin-cc tbody tr').length >= 5);
  check(true, 'tiles, ticker quotes and cost-center rows are on screen');
  await until(page, () => document.querySelectorAll('.fin-journal .jr').length > 0);
  const q0 = await page.evaluate(() => Number(document.querySelector('.fin-journal .jr').dataset.q));
  await until(page, q => Number(document.querySelector('.fin-journal .jr').dataset.q) > q, q0, 8000);
  check(true, 'new journal entries arrive');

  if (shot) {
    await page.waitForTimeout(2500);
    await page.screenshot({ path: 'docs/screenshots/finance.png', scale: 'css' });   // rendered at 2x, saved 1600x1000 like the others
    console.log('screenshot: docs/screenshots/finance.png');
  }

  const input = page.locator('#fin-budget');
  const before = await page.evaluate(() => window.__fin.snap().budget);
  await input.fill('abc');
  await input.press('Enter');
  check(await page.evaluate(() => window.__fin.snap().budget) === before, 'invalid budget text is ignored');
  check(await input.evaluate(el => el.classList.contains('bad')), 'invalid budget text is flagged');
  await input.fill('5000');
  await input.press('Enter');
  await until(page, () => /\$5,000/.test(document.querySelector('.fin-tiles .tile.t-budget').textContent));
  check(true, 'a typed budget shows on the budget tile');
  await input.fill('');
  await input.press('Enter');
  const auto = await page.evaluate(() => { const s = window.__fin.snap(); return { set: window.__fin.settings.budget, budget: s.budget, auto: s.autoBudget }; });
  check(auto.set === null && auto.budget === auto.auto, 'an empty field goes back to the auto budget');

  const text = await page.evaluate(() => document.getElementById('view-finans').textContent);
  check(!/NaN|Infinity|undefined/.test(text), 'no NaN / Infinity / undefined on the page');
  check(env.errors.length === 0, 'no page errors' + (env.errors.length ? ': ' + env.errors.join(' | ') : ''));
} finally {
  await env.close();
}

env = await openDemo({ hash: 'finans', init: () => localStorage.setItem('cco.lang', 'tr') });
try {
  const label = await env.page.textContent('.top .seg button[data-view="finans"]');
  check(label.trim() === 'Finans', `Turkish tab label reads "${label.trim()}"`);
  await until(env.page, () => document.querySelectorAll('.fin-tiles .tile').length >= 5);
  // Turkish writes thirty-eight thousand as 38.000: it must not become a $38 budget, and it reads back the same way
  const tin = env.page.locator('#fin-budget');
  await tin.fill('38.000');
  await tin.press('Enter');
  const trBudget = await env.page.evaluate(() => window.__fin.settings.budget);
  check(trBudget === 38000, `Turkish "38.000" sets a budget of 38000 (${trBudget})`);
  await tin.blur();
  await until(env.page, () => document.getElementById('fin-budget').value !== '');
  const shown = await tin.inputValue();
  check(shown === '38.000', `the Turkish budget field shows "${shown}"`);
  check(env.errors.length === 0, 'no page errors in Turkish');
} finally {
  await env.close();
}
