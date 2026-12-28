// SHARD=1/4 runs every fourth test, so parts can run side by side (see tests/run.sh)
const nodeTest = require('node:test'), [part, of] = (process.env.SHARD || '1/1').split('/').map(Number); let seq = 0;
const test = Object.assign((...a) => { if (seq++ % of === part - 1) nodeTest(...a); }, { before: nodeTest.before, after: nodeTest.after }), A = require('node:assert/strict'), fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright'), fake = require('./fake.cjs'), E = require('../shared/engine.js');
const APP = path.join(__dirname, '../app'), AXE = process.env.AXE;
const SIZES = [[320, 568], [375, 667], [393, 852], [430, 932]];
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
let browser, server, base;
test.before(async () => {
  server = http.createServer((q, r) => { let p = path.join(APP, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (p.endsWith('/')) p += 'index.html'; if (!p.startsWith(APP) || !fs.existsSync(p)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', TYPES[p.split('.').pop()] || 'text/plain'); r.end(fs.readFileSync(p)); });
  await new Promise((go) => server.listen(0, go)); base = 'http://localhost:' + server.address().port + '/'; browser = await chromium.launch();
});
test.after(async () => { await browser.close(); server.close(); });

async function boot(o = {}) {
  const api = o.api || fake(o.data), c = await browser.newContext({ viewport: { width: (o.size || SIZES[2])[0], height: (o.size || SIZES[2])[1] }, hasTouch: true, isMobile: true, timezoneId: o.tz || 'America/Jamaica', serviceWorkers: o.sw ? 'allow' : 'block' });
  const s = { api, calls: [], errors: [], delay: 0, mode: 'ok' };
  await c.route(/script\.google\.com/, async (r) => {
    const q = JSON.parse(r.request().postData()); s.calls.push(q.action); s.last = r.request();
    if (s.mode === 'down') return r.abort(); if (s.mode === 'server') return r.fulfill({ body: '<html>Google error</html>', headers: { 'access-control-allow-origin': '*' } });
    const body = api.post(r.request().postData()); if (s.delay) await new Promise((g) => setTimeout(g, s.delay)); if (s.mode === 'lost') return r.abort();
    await r.fulfill({ body, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }).catch(() => {});
  });
  const p = s.p = await c.newPage(); p.setDefaultTimeout(6000); s.c = c; p.on('pageerror', (e) => s.errors.push(String(e))); p.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load/.test(m.text())) s.errors.push(m.text()); });
  if (!o.realClock) await p.clock.install({ time: new Date(o.now || api.NOW) });
  await p.goto(base);
  if (!o.unpaired) { await p.fill('#pair-code', api.writeCode); await p.click('#pair-go'); await p.waitForSelector('.tx, .empty'); }
  s.text = (sel) => p.locator(sel).innerText(); s.done = async () => { A.deepEqual(s.errors, []); await c.close(); };
  s.until = async (fn, msg) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((g) => setTimeout(g, 40)); } A.fail('timed out: ' + msg); };
  s.tap = (m) => p.locator('.tx', { hasText: m }).first().click();
  return s;
}
const fmt = (n) => Math.round(n).toLocaleString('en-US'), ones = (s) => s.replace(/\s+/g, ' ').trim();
const calc = (s, o = {}) => { const f = s.api.call('full'); return E.compute(f.transactions, { limit: f.limit, today: '2026-12-27', ...o }); };

test('1-6 headline cards, labels and sync line', async () => {
  const s = await boot(), x = calc(s), f = s.api.call('full');
  A.equal(await s.text('#app h1'), 'spending journal'); A.equal(await s.text('#sync'), 'last sync 12:00 PM');
  A.equal(await s.text('#balance'), fmt(f.balance)); A.match(await s.text('#balance-usd'), /^[\d,]+\.\d\d$/);
  A.equal(await s.text('#total'), fmt(x.total)); A.match((await s.text('#l-total')).toLowerCase(), /total spent – this pay period/);
  A.equal(ones(await s.text('#total-sub')), x.count + ' transactions - all cards - this pay period');
  A.equal(await s.text('#remaining'), fmt(x.budget.remaining)); A.equal(await s.text('#spent'), 'JMD $' + fmt(x.budget.spent)); A.equal(await s.text('#limit'), 'JMD $150,000');
  A.equal(await s.text('#leisure'), 'leisure = Dining · Entertainment/Shopping · Fees (all cards) · since Dec 19'); A.equal(await s.p.locator('#over').isVisible(), false);
  A.equal(await s.text('#cat-period'), '(this pay period · since Dec 19)'); await s.done();
});
test('totals equal the engine for every period, card, search and category; budget card never moves', async () => {
  const s = await boot(), p = s.p, bud = await s.text('section.edge-coffee');
  const views = [['this', () => p.click('#p-this')], ['last', () => p.click('#p-last')], ...['2026-12', '2026-11', '2026-10'].map((m) => ['month:' + m, () => p.selectOption('#p-month', m)])];
  for (const [view, go] of views) { await go(); for (const bank of ['all', 'Sagicor', 'Debit', 'Credit', 'NCB Credit']) { await p.click(`#cards [data-k="${bank}"]`); for (const search of ['', 'temu', '6420', '6,420', 'dining']) {
    await p.fill('#search', search); const x = calc(s, { view, bank, search }); A.equal(await s.text('#total'), fmt(x.total), [view, bank, search].join('|')); A.equal(await s.text('#total-sub b'), String(x.count));
    A.deepEqual((await p.locator('.cat .amt').allInnerTexts()), x.chart.map((c) => 'JMD ' + fmt(c.jmd))); A.equal(await s.text('section.edge-coffee'), bud); } } }
  await p.click('#p-this'); await p.click('#cards [data-k="all"]'); await p.fill('#search', '');
  for (const category of ['Dining', 'Fees', 'Uncategorized', 'Subscriptions']) { const t = await s.text('#total'); await p.click(`.cat[data-k="${category}"]`); A.equal(await p.locator('.tx').count(), calc(s, { category }).list.length); A.equal(await s.text('#total'), t); A.equal(await s.text('section.edge-coffee'), bud); await p.click('#cat-clear'); }
  await s.done();
});
test('3, 10 periods, month list and chart headings', async () => {
  const s = await boot(), p = s.p; A.deepEqual(await p.locator('#p-month option').allInnerTexts(), ['pick a calendar month', 'Dec 2026', 'Nov 2026', 'Oct 2026']);
  await p.click('#p-last'); A.equal(await s.text('#cat-period'), '(last pay period · Nov 26 – Dec 18)'); A.equal(await p.getAttribute('#p-last', 'aria-pressed'), 'true');
  await p.selectOption('#p-month', '2026-10'); A.equal(await s.text('#cat-period'), '(October 2026)'); A.match((await s.text('#l-total')).toLowerCase(), /oct 2026/); A.equal(await p.locator('.cat[data-k="Advertising"]').count(), 1);
  await p.selectOption('#p-month', '2026-12'); A.equal(await p.locator('.cat[data-k="Advertising"]').count(), 0); await s.done();
});
test('8 search: original amount with or without commas, clear button', async () => {
  const s = await boot(), p = s.p; for (const q of ['6420', '6,420', 'JMD 6,420.00']) { await p.fill('#search', q); A.equal(await p.locator('.tx').count(), 1, q); A.match(await s.text('.tx'), /Corner Gas Station/); }
  await p.click('#search-clear'); A.equal(await p.inputValue('#search'), ''); A.ok(await p.locator('.tx').count() > 5); A.equal(await p.locator('#search-clear').isVisible(), false); await s.done();
});
test('11 category tap filters, highlights, scrolls; tap again undoes', async () => {
  const s = await boot({ size: [320, 568] }), p = s.p; await p.click('.cat[data-k="Dining"]'); A.equal(await p.getAttribute('.cat[data-k="Dining"]', 'aria-pressed'), 'true'); A.equal(await s.text('#cat-clear'), '✕ clear filter: Dining');
  await s.until(async () => (await p.locator('#tx-sec').boundingBox()).y < 200, 'scrolled to list'); await p.click('.cat[data-k="Dining"]'); A.equal(await p.locator('#cat-clear').isVisible(), false);
  await p.click('.cat[data-k="Subscriptions"]'); A.equal(await s.text('.empty'), 'no Subscriptions transactions'); await s.done();
});
test('12-13 list: date headings, title case, two lines, formats, show more', async () => {
  const s = await boot(), p = s.p; A.equal((await p.locator('.day').first().innerText()), 'Sat, Dec 26'); const row = ones(await p.locator('.tx', { hasText: 'Temu' }).innerText());
  A.match(row, /Temu Entertainment\/Shopping · Credit USD \$100\.00 JMD 16,333/); A.match(ones(await p.locator('.tx', { hasText: 'Share Refund' }).innerText()), /JMD -31,250\.45 USD \$-191\.33/); A.match(ones(await p.locator('.tx', { hasText: 'Gct' }).first().innerText()), /JMD 1\.25/); A.match(ones(await p.locator('.tx', { hasText: 'Sunny Grill' }).innerText()), /JMD 5,000 USD/);
  A.equal(await p.locator('.tx.transfer').count(), 1); const long = await p.locator('.tx .m').first().evaluate((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)); A.ok(long < 2.2, 'lines ' + long);
  await p.selectOption('#p-month', '2026-12'); const n = calc(s, { view: 'month:2026-12' }).list.length; A.equal(await p.locator('.tx').count(), 50); A.equal(await s.text('#more'), 'show ' + Math.min(50, n - 50) + ' more'); await p.click('#more'); A.equal(await p.locator('.tx').count(), n); A.equal(await p.locator('#more').isVisible(), false); await s.done();
});
test('14-15, 17 edit: raw merchant shown, only changed fields sent, memory learns', async () => {
  const s = await boot(), p = s.p, T = s.api.tabs; await s.tap('Sunny Grill'); A.equal(await p.evaluate(() => document.activeElement.id), 'e-title', 'keyboard stays down'); A.equal(await p.inputValue('#e-merchant'), 'SUNNY GRILL'); A.match(await s.text('#e-facts'), /JMD 5,000/);
  A.deepEqual(await p.locator('#e-cat option').allInnerTexts(), ['Subscriptions', 'Dining', 'Entertainment/Shopping', 'ATM', 'Transfer', 'Bills', 'Transit', 'Fees', 'Reimbursable', 'Stocks', 'Uncategorized']);
  s.calls.length = 0; await p.click('#d-edit [type=submit]'); A.equal(await p.locator('#d-edit').isVisible(), false); A.ok(!s.calls.includes('update'), 'nothing changed, nothing sent');
  await s.tap('Sunny Grill'); await p.selectOption('#e-cat', 'Bills'); await p.click('#d-edit [type=submit]'); await s.until(async () => (await s.text('#toast')) === 'category updated', 'toast'); A.equal(s.calls.filter((c) => c === 'update').length, 1); A.equal(T.Transactions.rows[5][6], 'Bills');
  await s.tap('Sunny Grill'); await p.fill('#e-merchant', 'Sunny Grill NK'); await p.fill('#e-date', '2026-12-21'); await p.selectOption('#e-cat', 'Dining'); await p.click('#d-edit [type=submit]'); await s.until(async () => (await s.text('#toast')) === 'saved', 'saved');
  const r = T.Transactions.rows[5]; A.equal(r[2], 'Sunny Grill NK'); A.equal(r[6], 'Dining'); A.equal(Object.prototype.toString.call(r[0]), '[object Date]'); A.equal(r[0].getDate(), 21); A.deepEqual([...T.merchant_memory.rows[1].slice(0, 3)], ['SUNNY GRILL', 'Sunny Grill NK', 'Dining']);
  await p.selectOption('#p-month', '2026-10'); await s.tap('Ads Co'); A.ok((await p.locator('#e-cat option').allInnerTexts()).includes('Advertising')); await p.click('#d-edit [data-close]'); await s.done();
});
test('long merchant with line breaks: changing the category does not rewrite the name', async () => {
  const s = await boot(), p = s.p, was = s.api.tabs.Transactions.rows[15][2]; await p.locator('.tx').first().click(); await p.selectOption('#e-cat', 'Fees'); await p.click('#d-edit [type=submit]'); await s.until(async () => (await s.text('#toast')) === 'category updated', 'toast'); A.equal(s.api.tabs.Transactions.rows[15][2], was); await s.done();
});
test('16 add: fields, checks, double tap and lost reply create one row', async () => {
  const s = await boot(), p = s.p, R = s.api.tabs.Transactions.rows, n = R.length; await p.click('#add'); A.equal(await p.inputValue('#a-date'), '2026-12-27'); await p.click('#d-add [type=submit]'); A.equal(await s.text('#d-add .form-msg'), 'enter a merchant and amount');
  await p.fill('#a-merchant', 'Patty Shop'); await p.fill('#a-amount', '1,633.30'); await p.selectOption('#a-cat', 'Dining'); s.mode = 'lost'; await p.click('#d-add [type=submit]'); await s.until(async () => /couldn't reach/.test(await s.text('#d-add .form-msg')), 'lost reply message'); A.equal(await p.inputValue('#a-merchant'), 'Patty Shop');
  s.mode = 'ok'; s.delay = 150; await p.locator('#d-add [type=submit]').evaluate((b) => { b.click(); b.click(); }); await s.until(async () => /already added/.test(await s.text('#toast')), 'toast'); A.equal(R.length, n + 1); A.deepEqual([...R[n].slice(1, 9)], ['Sagicor', 'Patty Shop', 1633.3, 'JMD', 10, 'Dining', '', 'manual']);
  await p.click('#add'); await p.fill('#a-merchant', 'Two Taps'); await p.fill('#a-amount', '5'); await p.selectOption('#a-bank', 'Debit'); A.equal(await p.inputValue('#a-cur'), 'USD'); await p.locator('#d-add [type=submit]').evaluate((b) => { b.click(); b.click(); }); await s.until(async () => (await s.text('#toast')) === 'transaction added', 'added'); A.equal(R.length, n + 2);
  A.deepEqual(await p.locator('#a-bank option').allInnerTexts(), ['Sagicor', 'Debit', 'Credit', 'NCB Credit']); await s.done();
});
test('7 limit edit; over budget shows 0, red bar and the overage', async () => {
  const s = await boot(), p = s.p; await p.click('#limit'); await p.fill('#b-val', '0'); await p.click('#d-limit [type=submit]'); A.match(await s.text('#d-limit .form-msg'), /above 0/); await p.fill('#b-val', '10,000'); await p.click('#d-limit [type=submit]'); await s.until(async () => (await s.text('#toast')) === 'budget updated to JMD $10,000', 'toast');
  A.equal(s.api.tabs.Settings.rows[0][1], 10000); A.equal(await s.text('#remaining'), '0'); const x = calc(s); A.equal(await s.text('#over'), 'over budget by JMD $' + fmt(-x.budget.remaining)); await s.until(async () => (await p.locator('#bud-fill').evaluate((e) => getComputedStyle(e).backgroundColor)) === 'rgb(179, 38, 30)', 'red'); await s.done();
});
test('zero spent, net refund, and no transactions', async () => {
  let s = await boot({ data: [[new Date(2026, 11, 20, 12), 'Credit', 'Refund', -50, 'USD', -50, 'Dining', '', 'email', 'r']] }); A.equal(await s.text('#remaining'), fmt(150000 + 50 * 163.33)); A.equal(await s.p.locator('#bud-fill').evaluate((e) => e.style.width), '0%'); A.equal(await s.text('.cat[data-k="Dining"] .amt'), 'JMD -8,167'); A.equal(await s.p.locator('.cat[data-k="Dining"] i').evaluate((e) => e.style.width), '0%'); await s.done();
  s = await boot({ data: [[new Date(2026, 9, 1, 12), 'Debit', 'x', 1, 'USD', 1, 'Dining', '', 'email', 'r']] }); A.equal(await s.text('.empty'), 'no transactions yet'); A.equal(await s.text('#total'), '0'); A.equal(await s.text('#remaining'), '150,000'); await s.done();
});
test('hostile merchant stays text; emoji and missing category are fine', async () => {
  const s = await boot(), p = s.p; A.equal(await p.evaluate(() => window.hacked), undefined); A.equal(await p.locator('#list img, #list script').count(), 0); A.equal(await p.locator('.tx', { hasText: '<script>' }).count(), 1); A.match(await p.locator('.tx', { hasText: '🎉' }).innerText(), /Uncategorized/); await p.locator('.tx', { hasText: '<script>' }).click(); A.match(await p.inputValue('#e-merchant'), /^<script>/); A.equal(await p.evaluate(() => window.hacked), undefined); await s.done();
});
test('18 auto refresh every 30 seconds, never with a sheet, select or input open', async () => {
  const s = await boot(), p = s.p; s.calls.length = 0; s.api.tabs.Transactions.rows[5][2] = 'CHANGED NAME'; await p.clock.runFor(31000); await s.until(async () => await p.locator('.tx', { hasText: 'Changed Name' }).count() === 1, 'auto refresh'); A.equal(s.calls.length, 1);
  await s.tap('Changed Name'); await p.fill('#e-merchant', 'half typed'); s.calls.length = 0; await p.clock.runFor(95000); A.deepEqual(s.calls, []); A.equal(await p.inputValue('#e-merchant'), 'half typed'); A.equal(await p.locator('#d-edit').isVisible(), true); await p.click('#d-edit [data-close]'); await s.until(() => s.calls.length === 1, 'refresh on close');
  await p.focus('#search'); s.calls.length = 0; await p.clock.runFor(65000); A.deepEqual(s.calls, []); await p.locator('#search').blur(); await p.focus('#p-month'); await p.clock.runFor(65000); A.deepEqual(s.calls, []); await s.done();
});
test('a reply that arrives while a sheet is open does not disturb it; one request at a time', async () => {
  const s = await boot(), p = s.p; s.delay = 400; s.calls.length = 0; await p.clock.runFor(30500); await s.tap('Sunny Grill'); await p.fill('#e-merchant', 'typing'); await new Promise((g) => setTimeout(g, 600)); A.equal(await p.inputValue('#e-merchant'), 'typing'); A.equal(await p.locator('#d-edit').isVisible(), true); await p.click('#d-edit [data-close]');
  await new Promise((g) => setTimeout(g, 700)); s.calls.length = 0; for (let i = 0; i < 6; i++) await p.locator('#sync').evaluate((e) => e.click()); await new Promise((g) => setTimeout(g, 200)); A.equal(s.calls.length, 1); await new Promise((g) => setTimeout(g, 1500)); A.ok(s.calls.length <= 2); await s.done();
});
test('a slow refresh that began before a save cannot bring the old value back', async () => {
  const s = await boot(), p = s.p; s.delay = 500; await p.click('#sync'); await s.tap('Sunny Grill'); await p.selectOption('#e-cat', 'Bills'); await p.click('#d-edit [type=submit]'); await s.until(async () => /updated/.test(await s.text('#toast')), 'saved'); for (let i = 0; i < 20; i++) { A.match(await p.locator('.tx', { hasText: 'Sunny Grill' }).innerText(), /Bills/); await new Promise((g) => setTimeout(g, 80)); } await s.done();
});
test('failed save keeps the old value; stale and conflict reload; busy retries once', async () => {
  const s = await boot(), p = s.p, R = s.api.tabs.Transactions.rows; await s.tap('Sunny Grill'); await p.selectOption('#e-cat', 'Bills'); s.mode = 'server'; await p.click('#d-edit [type=submit]'); await s.until(async () => /something went wrong/.test(await s.text('#d-edit .form-msg')), 'msg'); A.equal(R[5][6], 'Dining'); await p.click('#d-edit [data-close]'); A.match(await p.locator('.tx', { hasText: 'Sunny Grill' }).innerText(), /Dining/); s.mode = 'ok'; await p.click('#sync'); await s.until(async () => /last sync/.test(await s.text('#sync')), 'recovered');
  await s.tap('Sunny Grill'); await p.selectOption('#e-cat', 'Bills'); R[5][6] = 'Fees'; await p.click('#d-edit [type=submit]'); await s.until(async () => /already changed to "Fees"/.test(await s.text('#toast')), 'conflict'); await s.until(async () => /Fees/.test(await p.locator('.tx', { hasText: 'Sunny Grill' }).innerText()), 'new value'); A.equal(R[5][6], 'Fees');
  await s.tap('Sunny Grill'); await p.selectOption('#e-cat', 'Bills'); const gone = R.splice(5, 1); await p.click('#d-edit [type=submit]'); await s.until(async () => (await s.text('#toast')) === 'That row changed since you opened it. Refreshed, please try again.', 'stale'); await s.until(async () => await p.locator('.tx', { hasText: 'Sunny Grill' }).count() === 0, 'reloaded'); R.splice(5, 0, gone[0]);
  await p.click('#sync'); await s.until(async () => await p.locator('.tx', { hasText: 'Sunny Grill' }).count() === 1, 'back'); await s.tap('Sunny Grill'); await p.selectOption('#e-cat', 'Bills'); s.api.busy = 1; s.calls.length = 0; await p.click('#d-edit [type=submit]'); await s.until(() => s.calls.length === 1, 'first try'); await new Promise((g) => setTimeout(g, 100)); await p.clock.runFor(2100); await s.until(async () => (await s.text('#toast')) === 'category updated', 'retried'); A.equal(R[5][6], 'Bills'); await s.done();
});
test('2 sync line: failed, tap to retry; Google error page is handled', async () => {
  const s = await boot(), p = s.p; s.mode = 'server'; await p.click('#sync'); await s.until(async () => (await s.text('#sync')) === "couldn't update · showing 12:00 PM · tap to retry", 'failed'); A.ok(await p.locator('.tx').count() > 5); s.mode = 'ok'; await p.click('#sync'); await s.until(async () => /^last sync/.test(await s.text('#sync')), 'retry'); s.delay = 300; await p.click('#sync'); A.equal(await s.text('#sync'), 'updating…'); await s.done();
});
test('offline: opens with saved numbers and their age, refuses edits, recovers', async () => {
  const s = await boot({ sw: true, realClock: true }), p = s.p, total = await s.text('#balance'); await p.evaluate(() => navigator.serviceWorker.ready); await s.until(() => p.evaluate(async () => { const k = await caches.keys(); return k.length === 1 && (await (await caches.open(k[0])).keys()).length >= 17; }), 'cached');
  const urls = await p.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map((r) => r.url)); A.ok(urls.every((u) => u.startsWith('http://localhost')), 'no API reply in the cache');
  await s.c.setOffline(true); server.closeAllConnections(); await p.reload(); await p.waitForSelector('.tx, .empty'); A.match(await s.text('#sync'), /^offline · showing (\w+ \d+, )?\d+:\d\d [AP]M$/); A.equal(await s.text('#balance'), total); A.equal(await p.evaluate(() => document.fonts.load('20px Cormorant').then((f) => f.length)), 1);
  await p.click('#add'); await p.fill('#a-merchant', 'x'); await p.fill('#a-amount', '5'); await p.click('#d-add [type=submit]'); A.equal(await s.text('#d-add .form-msg'), "you're offline, try again when connected"); await p.click('#d-add [data-close]'); await s.c.setOffline(false); await s.until(async () => /^last sync/.test(await s.text('#sync')), 'back online'); await s.done();
});
test('saved numbers are drawn before the network answers', async () => {
  const s = await boot(), p = s.p; s.delay = 1500; await p.reload(); await p.waitForSelector('.tx', { timeout: 1000 }); A.equal(await s.text('#sync'), 'updating…'); await s.done();
});
test('pairing: junk, widget key, revoked key, disconnect', async () => {
  const s = await boot({ unpaired: true }), p = s.p, go = async (c) => { await p.fill('#pair-code', c); await p.click('#pair-go'); };
  await go('hello'); A.match(await s.text('#pair-msg'), /doesn't look like a setup code/); await go(Buffer.from(JSON.stringify({ u: 'https://evil.example/exec', k: 'a'.repeat(64) })).toString('base64url')); A.match(await s.text('#pair-msg'), /doesn't look like/); A.equal(s.calls.length, 0);
  await go(Buffer.from(JSON.stringify({ u: s.api.url, k: 'a'.repeat(64) })).toString('base64url')); await s.until(async () => /no longer works/.test(await s.text('#pair-msg')), 'wrong key'); await go(s.api.readCode); await s.until(async () => /widget's code/.test(await s.text('#pair-msg')), 'read key'); await go(s.api.writeCode); await p.waitForSelector('.tx'); A.equal(s.api.tabs.Settings.rows[0][1], 150000);
  A.ok(!(await p.evaluate(() => location.href)).includes('?')); A.equal(s.last.method(), 'POST'); A.ok(!s.last.url().includes('token')); s.api.ctx.makeKeys(); await p.click('#sync'); await p.waitForSelector('#pair:not([hidden])'); A.equal(await p.evaluate(() => localStorage.length), 0); A.match(await s.text('#pair-msg'), /no longer works/); A.equal(await p.locator('#add').isVisible(), false); await s.done();
  const t = await boot(); await t.p.click('#disconnect'); await t.p.click('#d-out [type=submit]'); await t.p.waitForSelector('#pair:not([hidden])'); A.equal(await t.p.evaluate(() => localStorage.length), 0); await t.done();
});
test('uses Jamaica\'s date when the phone is in Tokyo or Los Angeles', async () => {
  for (const [tz, now, day] of [['Asia/Tokyo', '2026-12-27T16:00:00Z', '2026-12-27'], ['America/Los_Angeles', '2026-12-28T05:30:00Z', '2026-12-28'], ['Asia/Tokyo', '2026-12-28T04:30:00Z', '2026-12-27']]) { const s = await boot({ tz, now }); await s.p.click('#add'); A.equal(await s.p.inputValue('#a-date'), day, tz); A.equal(await s.text('#cat-period'), '(this pay period · since Dec 19)'); A.equal((await s.p.locator('.day').first().innerText()), 'Sat, Dec 26'); await s.done(); }
});
test('pull down to refresh', async () => {
  const s = await boot(), p = s.p; s.calls.length = 0; const fire = (t, y) => p.evaluate(([t, y]) => { const o = new Touch({ identifier: 1, target: document.body, clientX: 100, clientY: y }); document.body.dispatchEvent(new TouchEvent(t, { bubbles: true, touches: t === 'touchend' ? [] : [o], changedTouches: [o] })); }, [t, y]);
  await fire('touchstart', 100); await fire('touchmove', 140); await fire('touchend', 140); A.equal(s.calls.length, 0); await fire('touchstart', 100); await fire('touchmove', 220); A.equal(await s.text('#sync'), 'let go to refresh'); await fire('touchend', 220); await s.until(() => s.calls.length === 1, 'refreshed'); await s.done();
});
test('layout: no sideways scroll, 44-point targets, 16 px inputs, at every size and text scale', async () => {
  for (const size of SIZES) for (const scale of [1, 2]) { const s = await boot({ size }), p = s.p; await p.evaluate((v) => document.documentElement.style.setProperty('--s', v), scale); await p.evaluate(() => document.fonts.ready); const at = size + ' x' + scale;
    const wide = () => p.evaluate(() => { const w = innerWidth, d = document.querySelector('dialog[open]'); return [document.documentElement.scrollWidth > w, d && d.scrollWidth > d.clientWidth, ...[...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.closest('#toast') && (r.right > w + 1 || r.left < -1); }).map((e) => e.className || e.id || e.tagName)].filter(Boolean); }); A.deepEqual(await wide(), [], at);
    const small = () => p.evaluate(() => [...document.querySelectorAll('button,input,select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.width < 43.9 || r.height < 43.9 || (/INPUT|SELECT/.test(e.tagName) && parseFloat(getComputedStyle(e).fontSize) < 16)); }).map((e) => e.id || e.textContent)); A.deepEqual(await small(), [], at);
    for (const [btn, d] of [['#add', '#d-add'], ['.tx', '#d-edit'], ['#limit', '#d-limit'], ['#disconnect', '#d-out']]) { await p.locator(btn).first().click(); A.deepEqual(await wide(), [], at + d); A.deepEqual(await small(), [], at + d); const b = await p.locator(d).boundingBox(); A.ok(b.y >= 0 && Math.abs(b.y + b.height - size[1]) < 2, at + d + ' sits at the bottom'); await p.click(d + ' [data-close]'); }
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${size[0]}-x${scale}.png`, fullPage: true }); await s.done(); }
});
test('accessibility scan: no serious issues, every control named', { skip: !AXE && 'set AXE to axe.min.js' }, async () => {
  const s = await boot({ unpaired: true }), p = s.p, scan = async (at) => { await p.evaluate(fs.readFileSync(AXE, 'utf8')); const r = await p.evaluate(() => window.axe.run()); A.deepEqual(r.violations.filter((v) => /serious|critical/.test(v.impact)).map((v) => at + ' ' + v.id + ' ' + v.nodes.slice(0, 3).map((n) => n.target + ' ' + (n.any[0] || {}).message).join(' | ')), []); };
  await scan('pair'); await p.fill('#pair-code', s.api.writeCode); await p.click('#pair-go'); await p.waitForSelector('.tx'); await scan('main'); await p.click('.cat[data-k="Dining"]'); await p.click('#cards [data-k="Debit"]'); await scan('filtered'); for (const [b, d] of [['#add', '#d-add'], ['.tx', '#d-edit'], ['#limit', '#d-limit']]) { await p.locator(b).first().click(); await scan(d); await p.click(d + ' [data-close]'); }
  s.api.tabs.Settings.rows[0][1] = 100; await p.click('#sync'); await p.waitForSelector('#over:not([hidden])'); await new Promise((g) => setTimeout(g, 500)); await scan('over'); await s.done();
});
test('built files hold no key, address, ID or real data', () => {
  const all = fs.readdirSync(APP, { recursive: true }).map(String).filter((f) => /\.(js|html|css|webmanifest)$/.test(f)).map((f) => fs.readFileSync(path.join(APP, f), 'utf8').replace(/'[MmLlHhVvZzCcSsQqTtAa\d\s.,-]{20,}'/g, '')).join('\n'); // icon outlines removed: they can look like IDs
  A.ok(!/AKfy|macros\/s\/\w{20}|[0-9a-f]{64}|@gmail|spreadsheets\/d|(?<![\w/])1[\w-]{43}(?![\w-])/.test(all)); A.ok(!/HtmlService\./.test(fs.readFileSync(path.join(APP, '../api/Api.gs'), 'utf8'))); A.equal(fs.readFileSync(path.join(APP, 'engine.js'), 'utf8'), fs.readFileSync(path.join(APP, '../shared/engine.js'), 'utf8')); A.equal(fs.readFileSync(path.join(APP, '../api/Engine.gs'), 'utf8'), fs.readFileSync(path.join(APP, '../shared/engine.js'), 'utf8'));
});
