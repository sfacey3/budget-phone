// Runs the real Api.gs against an invented sheet, with stand-ins for Google's services.
const fs = require('fs'), vm = require('vm'), crypto = require('crypto'), path = require('path');
const D = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const NOW = '2026-12-27T17:00:00Z';
const jmd = (d, b, m, a, c, n = '', id = '') => [D(d), b, m, a, 'JMD', +(a / 163.33).toFixed(2), c, n, 'email', id];
const usd = (d, b, m, a, c, n = '', id = '') => [D(d), b, m, a, 'USD', a, c, n, 'email', id];
const PAY = 'ACH Clearing Deposit';
function rows() {
  const r = [
    jmd('2026-10-26', 'Sagicor', PAY, 200000, 'Income'), usd('2026-10-28', 'Credit', 'Ads Co', 10, 'Advertising'), jmd('2026-11-25', 'Sagicor', PAY, 180000, 'Income'),
    jmd('2026-12-17', 'Sagicor', PAY, 200000, 'Income'), jmd('2026-12-18', 'Sagicor', PAY, 160000, 'Income'),
    jmd('2026-12-19', 'Sagicor', 'SUNNY GRILL', 5000, 'Dining', '', 'a1'), jmd('2026-12-20', 'Sagicor', 'GCT', 1.25, 'Fees'), jmd('2026-12-20', 'Sagicor', 'GCT', 1.25, 'Fees'),
    usd('2026-12-20', 'Credit', 'TEMU', 100, 'Entertainment/Shopping', '', 'a2'), jmd('2026-12-21', 'Sagicor', 'Share Refund', -31250.45, 'Stocks', '', 'a3'),
    jmd('2026-12-22', 'Sagicor', 'To own account', 50000, 'Transfer', 'internal \u2014 exclude from spend', 'a4'), jmd('2026-12-22', 'Sagicor', 'CORNER GAS STATION', 6420, 'Transit', '', 'a5'),
    usd('2026-12-23', 'Debit', '<script>window.hacked=1</script><img src=x onerror=window.hacked=1>', 12.5, 'Dining', '', 'a6'), usd('2026-12-23', 'Debit', 'Party \u{1F389} Shop', 9.99, '', '', 'a7'),
    jmd('2026-12-24', 'NCB Credit', 'New Bank Shop', 1000, 'Bills', '', 'a8'), usd('2026-12-26', 'Debit', ('Yourdebitcardwasused' + 'x'.repeat(40) + ' online here\n').repeat(9).slice(0, 600), 1, 'Uncategorized', '', 'a9')
  ];
  for (let i = 0; i < 70; i++) r.push(jmd('2026-12-0' + (1 + i % 9), i % 2 ? 'Debit' : 'Sagicor', 'Old Shop ' + i, 1000 + i, i % 3 ? 'Dining' : 'Bills', '', 'o' + i));
  return r;
}
function sheet(rs) {
  return { rows: rs, getLastRow: () => rs.length, getDataRange() { return this.getRange(1, 1, rs.length, Math.max(...rs.map((r) => r.length))); }, appendRow(r) { rs.push(r); },
    getRange: (r, c, h = 1, w = 1) => ({ getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (rs[r - 1 + i] || [])[c - 1 + j] ?? '')), setValue(v) { rs[r - 1][c - 1] = v; }, setValues(v) { v.forEach((x, i) => x.forEach((y, j) => { rs[r - 1 + i][c - 1 + j] = y; })); } }) };
}
module.exports = function (data) {
  const tabs = { Transactions: sheet(data || rows()), Settings: sheet([['budgetLimit', 150000], ['snapshotDate', '2026-12-21'], ['snapshotBalance', 500000]]), merchant_memory: sheet([['raw_merchant', 'clean_merchant', 'category', 'updated']]) };
  const props = { SHEET_ID: 'x' }, cache = {}, logs = [];
  class Now extends Date { constructor(...a) { a.length ? super(...a) : super(NOW); } }
  Object.defineProperty(Now, Symbol.hasInstance, { value: (x) => Object.prototype.toString.call(x) === '[object Date]' });
  const f = { busy: 0 };
  const ctx = { console: { error(e) { f.lastError = e; } }, Date: Now, Logger: { log: (s) => logs.push(s) }, SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => tabs[n] || null }), flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperties: (o) => Object.assign(props, o) }) }, CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !(f.busy-- > 0), releaseLock() {} }) }, ContentService: { MimeType: {}, createTextOutput: (s) => ({ body: s, setMimeType() { return this; } }) },
    Utilities: { DigestAlgorithm: {}, Charset: {}, getUuid: () => crypto.randomUUID(), computeDigest: (_, s) => [...crypto.createHash('sha256').update(s).digest()].map((b) => (b > 127 ? b - 256 : b)), formatDate: (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Jamaica' }).format(d) } };
  vm.createContext(ctx);
  for (const p of ['../shared/engine.js', '../api/Api.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, p), 'utf8'), ctx);
  ctx.makeKeys(); const [, r, w] = /widget\): (\w+)\nWRITE key \(app\): (\w+)/.exec(logs[0]);
  const url = 'https://script.google.com/macros/s/FAKE/exec', code = (k) => Buffer.from(JSON.stringify({ u: url, k })).toString('base64url');
  return Object.assign(f, { tabs, ctx, url, NOW, readCode: code(r), writeCode: code(w), post: (b) => ctx.doPost({ postData: { contents: b } }).body, call: (action, o = {}) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, token: w, ...o }) } }).body) });
};
