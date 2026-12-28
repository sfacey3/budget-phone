const test = require('node:test');
const A = require('node:assert/strict');
const E = require('../shared/engine.js');

let row = 0;
const t = (d, bank, merchant, amt, cur, cat, notes = '') => ({
  transaction_date: d, bank, merchant, amount_original: amt, currency: cur,
  amount_usd: cur === 'JMD' ? +(amt / 163.33).toFixed(2) : amt, category: cat, notes, source_id: '', _rowIndex: row++
});
const PAY = 'ACH Clearing Deposit';
// Invented data only. Pay cycles end 2026-10-26, 2026-11-25, 2026-12-18.
const TX = [
  t('2026-10-26', 'Sagicor', PAY, 200000, 'JMD', 'Income'),
  t('2026-10-26', 'Sagicor', PAY, 160000, 'JMD', 'Income'),
  t('2026-11-10', 'Credit', 'Ads', 10, 'USD', 'Advertising'),
  t('2026-11-24', 'Sagicor', PAY, 200000, 'JMD', 'Income'),
  t('2026-11-25', 'Sagicor', PAY, 150000, 'JMD', 'Income'),
  t('2026-11-26', 'Debit', 'Cafe', 10, 'USD', 'Dining'),
  t('2026-12-01', 'Sagicor', 'Rent', 41000, 'JMD', 'Bills'),
  t('2026-12-05', 'Sagicor', PAY, 149999.99, 'JMD', 'Income'), // under the paycheck threshold
  t('2026-12-17', 'Sagicor', PAY, 200000, 'JMD', 'Income'),
  t('2026-12-18', 'Sagicor', PAY, 160000, 'JMD', 'Income'),
  t('2026-12-18', 'Credit', 'Last Day Shop', 20, 'USD', 'Entertainment/Shopping'),
  t('2026-12-19', 'Sagicor', 'Grill', 5000, 'JMD', 'Dining'),
  t('2026-12-19', 'Sagicor', 'GCT', 1.25, 'JMD', 'Fees'),
  t('2026-12-19', 'Sagicor', 'GCT', 1.25, 'JMD', 'Fees'), // identical fees are real, never collapse
  t('2026-12-20', 'Credit', 'Temu', 100, 'USD', 'Entertainment/Shopping'),
  t('2026-12-20', 'Credit', 'Temu', -25, 'USD', 'Entertainment/Shopping'), // refund
  t('2026-12-21', 'Sagicor', 'PayPal transfer', 50000, 'JMD', 'Transfer', 'internal \u2014 exclude from spend (own)'),
  t('2026-12-21', 'Sagicor', 'To NCB', 20000, 'JMD', 'Transfer', 'x (internal - exclude from spend)'),
  t('2026-12-21', 'Debit', 'Unmarked transfer', 1000, 'JMD', 'Transfer'),
  t('2026-12-21', 'Sagicor', 'Stock Purchase', 30000, 'JMD', 'Stocks', 'manual: Sagicor statement 21/12 - x'),
  t('2026-12-22', 'Sagicor', 'Friend lunch', 8000, 'JMD', 'Reimbursable'),
  t('2026-12-22', 'Debit', 'Gas', 3000, 'JMD', 'Transit')
];
const run = (o) => E.compute(TX, Object.assign({ limit: 150000, today: '2026-12-27' }, o));
const near = (a, b) => A.ok(Math.abs(a - b) < 0.005, a + ' vs ' + b);
const R = 163.33;

test('pay period starts the day after the latest qualifying deposit', () => {
  A.deepEqual(E.payPeriods(TX, '2026-12-27'), { start: '2026-12-19', lastEnd: '2026-12-18', lastStart: '2026-11-26' });
});
test('no deposits: starts on the 1st of this month', () => {
  A.equal(E.payPeriods([], '2026-12-27').start, '2026-12-01');
});
test('deposits older than two months do not set the start', () => {
  A.equal(E.payPeriods(TX, '2027-02-19').start, '2027-02-01');
  A.equal(E.payPeriods(TX, '2027-02-18').start, '2026-12-19');
});
test('budget counts only leisure categories, nets refunds', () => {
  const b = run().budget;
  near(b.spent, 5000 + 2.5 + 75 * R);
  near(b.remaining, 150000 - b.spent);
  A.equal(b.over, false);
});
test('budget ignores bank, search and view', () => {
  const s = run().budget.spent;
  [{ bank: 'Debit' }, { search: 'temu' }, { view: 'last' }, { view: 'month:2026-11' }].forEach((o) => A.equal(run(o).budget.spent, s));
});
test('over budget', () => {
  const b = run({ limit: 10000 }).budget;
  A.equal(b.over, true); A.equal(b.pct, 100);
});
test('total spent leaves out internal, Income, Refund, Reimbursable and Stocks', () => {
  near(run().total, 5000 + 2.5 + 75 * R + 1000 + 3000);
  A.equal(run().count, 11);
});
test('total spent follows bank and search', () => {
  near(run({ bank: 'Debit' }).total, 4000);
  near(run({ search: 'TEMU' }).total, 75 * R);
});
test('last pay period is inclusive on both ends', () => {
  near(run({ view: 'last' }).total, 10 * R + 41000 + 20 * R);
});
test('chart keeps internal transfers and stocks and ignores bank/search', () => {
  const c = Object.fromEntries(run({ bank: 'Debit', search: 'zzz' }).chart.map((x) => [x.category, x]));
  near(c.Transfer.jmd, 71000); near(c.Stocks.jmd, 30000);
  A.equal(c.Transfer.pct, 100); A.equal(c.Reimbursable, undefined); A.equal(c.Income, undefined);
});
test('Advertising only shows for months before Dec 2026 or when it has data', () => {
  const has = (o) => run(o).chart.some((x) => x.category === 'Advertising');
  A.equal(has({}), false); A.equal(has({ view: 'month:2026-10' }), true); A.equal(has({ view: 'month:2026-12' }), false);
});
test('category filter narrows the list only', () => {
  const x = run({ category: 'Fees' });
  A.equal(x.list.length, 2); near(x.total, run().total);
});
test('list is newest first, sheet order within a day', () => {
  const l = run().list;
  A.equal(l[0].merchant, 'Friend lunch'); A.equal(l[1].merchant, 'Gas'); A.equal(l[l.length - 1].merchant, 'GCT');
});
test('Sagicor balance: statement rows on the snapshot day are already inside it', () => {
  // on/after 21st: -50000 -20000 (statement stock row skipped) -8000
  near(E.sagicorBalance(TX, '2026-12-21', 500000), 422000);
  // snapshot the day before: the stock purchase now counts, the 19th-20th do not
  near(E.sagicorBalance(TX, '2026-12-20', 500000), 392000);
});
test('Sagicor balance: Income and negative rows are money in', () => {
  near(E.sagicorBalance([t('2026-12-22', 'Sagicor', 'x', 100, 'JMD', 'Income'), t('2026-12-22', 'Sagicor', 'y', -40, 'JMD', 'Stocks')], '2026-12-21', 0), 140);
});
test('search finds the original amount, with or without commas', () => {
  const hit = (q) => run({ search: q }).list.map((x) => x.merchant);
  A.deepEqual(hit('8000'), ['Friend lunch']); A.deepEqual(hit('8,000'), ['Friend lunch']);
  A.deepEqual(hit('JMD 8,000.00'), ['Friend lunch']); A.deepEqual(hit('$1.25'), ['GCT', 'GCT']);
  A.deepEqual(hit('-25'), ['Temu']); A.deepEqual(hit('  temu '), ['Temu', 'Temu']); A.deepEqual(hit('jmd'), []);
});
