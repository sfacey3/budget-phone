const test = require('node:test'), A = require('node:assert/strict'), fs = require('fs'), vm = require('vm'), crypto = require('crypto');
const D = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
function sheet(rows) {
  return {
    rows,
    getLastRow() { return rows.length; },
    getDataRange() { return this.getRange(1, 1, rows.length, Math.max(...rows.map((r) => r.length))); },
    getRange(r, c, h = 1, w = 1) {
      return {
        getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValue: (v) => { rows[r - 1][c - 1] = v; },
        setValues: (v) => v.forEach((x, i) => x.forEach((y, j) => { rows[r - 1 + i][c - 1 + j] = y; }))
      };
    },
    appendRow(r) { rows.push(r); }
  };
}
function boot() {
  const tabs = {
    Transactions: sheet([
      [D('2026-12-17'), 'Sagicor', 'ACH Clearing Deposit', 200000, 'JMD', 1224.5, 'Income', '', 'manual', ''],
      [D('2026-12-18'), 'Sagicor', 'ACH Clearing Deposit', 160000, 'JMD', 979.6, 'Income', '', 'manual', ''],
      [D('2026-12-20'), 'Sagicor', 'GCT', 1.25, 'JMD', 0.01, 'Fees', 'manual: x', 'statement', ''],
      [D('2026-12-20'), 'Sagicor', 'GCT', 1.25, 'JMD', 0.01, 'Fees', 'manual: x', 'statement', ''],
      [D('2026-12-22'), 'Credit', 'TEMU', 100, 'USD', 100, 'Entertainment/Shopping', 'auto: BOA alert', 'email', 'm1'],
      [D('2026-12-22'), 'Sagicor', 'Outgoing transfer to 123456789', 20000, 'JMD', 122.45, 'Transfer', 'x (internal - exclude from spend)', 'email', 'm2']
    ]),
    Settings: sheet([['budgetLimit', 150000], ['snapshotDate', D('2026-12-21')], ['snapshotBalance', 500000]]),
    merchant_memory: sheet([['raw_merchant', 'clean_merchant', 'category', 'updated'], ['temu', 'Temu', 'Entertainment/Shopping', '']])
  };
  const props = { SHEET_ID: 'test' }, cache = {}, logs = [];
  class Now extends Date { constructor(...a) { a.length ? super(...a) : super('2026-12-27T17:00:00Z'); } }
  const ctx = {
    console: { error() {} }, Date: Now, Logger: { log: (s) => logs.push(s) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => tabs[n] || null }), flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperties: (o) => Object.assign(props, o) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'j' }, createTextOutput: (s) => ({ body: s, setMimeType() { return this; } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, getUuid: () => crypto.randomUUID(),
      computeDigest: (_, s) => [...crypto.createHash('sha256').update(s).digest()].map((b) => (b > 127 ? b - 256 : b)),
      formatDate: (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Jamaica' }).format(d)
    }
  };
  // Date objects made by the test must pass "instanceof Date" inside the sandbox
  Object.defineProperty(Now, Symbol.hasInstance, { value: (x) => Object.prototype.toString.call(x) === '[object Date]' });
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/../shared/engine.js', 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/../api/Api.gs', 'utf8'), ctx);
  ctx.makeKeys();
  const [, r, w] = /widget\): (\w+)\nWRITE key \(app\): (\w+)/.exec(logs[0]);
  const call = (action, o = {}, token = w) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, token, ...o }) } }).body);
  return { tabs, props, call, r, w, ctx };
}

test('auth: no key, wrong key, read key cannot write, only hashes stored', () => {
  const x = boot();

  A.equal(x.call('summary', {}, 'x'.repeat(64)).error, 'auth');
  A.equal(x.call('summary', {}, '').error, 'auth');
  A.equal(x.call('summary', {}, x.r).ok, true);
  A.equal(x.call('setLimit', { value: 1 }, x.r).error, 'read_only');
  A.ok(!JSON.stringify(x.props).includes(x.w));
  A.equal(x.ctx.doGet().body, 'ok');
});
test('garbage body gives a clean error', () => {
  const x = boot();
  A.deepEqual(JSON.parse(x.ctx.doPost({ postData: { contents: '{' } }).body), { ok: false, error: 'server' });
  A.equal(x.call('nope').error, 'bad_action');
});
test('summary numbers and masking', () => {
  const s = boot().call('summary');
  A.equal(s.periodStart, '2026-12-19');
  A.equal(Math.round(s.budget.spent), Math.round(2.5 + 16333));
  A.equal(s.balance, 480000);
  A.ok(!JSON.stringify(s).includes('123456789'));
  A.ok(JSON.stringify(s).includes('\u2022\u20226789'));
});
test('full gives the same totals through the engine', () => {
  const x = boot(), f = x.call('full'), E = require('../shared/engine.js');
  const c = E.compute(f.transactions, { limit: f.limit, today: '2026-12-27' });
  A.equal(c.total, x.call('summary').totalSpent);
  A.equal(f.transactions[2].row, 2);
});
test('category edit writes the cell and merchant_memory', () => {
  const x = boot(), t = x.call('full').transactions[4];
  const r = x.call('update', { row: t.row, key: t.key, field: 'category', was: 'Entertainment/Shopping', value: 'Dining' });
  A.equal(r.ok, true); A.equal(r.key, t.key);
  A.equal(x.tabs.Transactions.rows[4][6], 'Dining');
  A.equal(x.tabs.merchant_memory.rows[1][2], 'Dining'); A.equal(x.tabs.merchant_memory.rows.length, 2);
});
test('rows that moved are still found; rows that vanished are refused', () => {
  const x = boot(), t = x.call('full').transactions[4], q = { row: t.row, key: t.key, field: 'merchant', was: 'TEMU', value: 'Temu' };
  x.tabs.Transactions.rows.splice(2, 1);
  const r = x.call('update', q);
  A.equal(r.ok, true); A.equal(r.row, 3); A.notEqual(r.key, t.key);
  A.equal(x.tabs.Transactions.rows[3][2], 'Temu');
  const before = JSON.stringify(x.tabs.Transactions.rows);
  A.equal(x.call('update', q).error, 'stale');
  A.equal(JSON.stringify(x.tabs.Transactions.rows), before);
});
test('identical fee rows: exact position works, a shifted position is refused', () => {
  const x = boot(), t = x.call('full').transactions[3];
  A.equal(x.call('update', { row: 3, key: t.key, field: 'category', was: 'Fees', value: 'Bills' }).row, 3);
  A.equal(x.call('update', { row: 1, key: t.key, field: 'category', was: 'Fees', value: 'Bills' }).error, 'stale');
});
test('conflict when the value changed since it was read', () => {
  const x = boot(), t = x.call('full').transactions[4];
  x.tabs.Transactions.rows[4][6] = 'Bills';
  const r = x.call('update', { row: 4, key: t.key, field: 'category', was: 'Entertainment/Shopping', value: 'Dining' });
  A.equal(r.error, 'conflict'); A.equal(r.now, 'Bills');
});
test('date edit stores a real date; bad values are refused', () => {
  const x = boot(), t = x.call('full').transactions[4], q = { row: 4, key: t.key, field: 'date', was: '2026-12-22' };
  A.equal(x.call('update', { ...q, value: '2026-02-31' }).error, 'bad_value');
  A.equal(x.call('update', { ...q, value: '2026-12-23' }).ok, true);
  A.equal(Object.prototype.toString.call(x.tabs.Transactions.rows[4][0]), '[object Date]');
  A.equal(x.call('full').transactions[4].transaction_date, '2026-12-23');
  const k = x.call('full').transactions[4].key;
  A.equal(x.call('update', { row: 4, key: k, field: 'merchant', was: 'TEMU', value: '=1+1' }).error, 'bad_value');
  A.equal(x.call('update', { row: 4, key: k, field: 'category', was: 'Entertainment/Shopping', value: 'Card payment' }).error, 'bad_value');
});
test('add: one row per clientId, USD worked out, real date', () => {
  const x = boot(), q = { clientId: 'aaaaaaaa-bbbb-cccc', date: '2026-12-26', merchant: 'Patty Shop', amount: 1633.3, currency: 'JMD', bank: 'Sagicor', category: 'Dining' };
  A.equal(x.call('add', q).ok, true); A.equal(x.call('add', q).repeated, true);
  A.equal(x.tabs.Transactions.rows.length, 7);
  const r = x.tabs.Transactions.rows[6]; A.equal(r[5], 10); A.equal(r[8], 'manual'); A.equal(r.length, 9);
  A.equal(x.call('add', { ...q, clientId: 'aaaaaaaa-bbbb-dddd', amount: 'abc' }).error, 'bad_value');
});
test('limit edit', () => {
  const x = boot();
  A.equal(x.call('setLimit', { value: 0 }).error, 'bad_value');
  A.equal(x.call('setLimit', { value: 175000 }).ok, true);
  A.equal(x.call('summary').budget.limit, 175000);
});
