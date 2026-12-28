// Budget Mobile API - SEPARATE Apps Script project. Never add HtmlService here.
var TAB = 'Transactions';
var TZ = 'America/Jamaica';
// Script Property SHEET_ID picks the spreadsheet. No default on purpose: a test copy can never write to the live sheet.
function book_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')); }
var BANKS = ['Sagicor', 'Debit', 'Credit', 'NCB Debit', 'NCB Credit'];
var CATS = ['Subscriptions', 'Advertising', 'Dining', 'Entertainment/Shopping', 'ATM', 'Transfer', 'Bills', 'Transit', 'Fees', 'Income', 'Reimbursable', 'Stocks', 'Uncategorized'];

function doGet() { return ContentService.createTextOutput('ok'); }

function doPost(e) {
  var out;
  try {
    var q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var scope = scopeFor_(q.token);
    var isWrite = ['update', 'add', 'setLimit'].indexOf(q.action) !== -1;
    if (!scope) out = fail_('auth');
    else if (isWrite && scope !== 'write') out = fail_('read_only');
    else if (q.action === 'summary') out = summary_();
    else if (q.action === 'full') out = full_();
    else if (isWrite) out = locked_(function () { return { update: update_, add: add_, setLimit: setLimit_ }[q.action](q); });
    else out = fail_('bad_action');
  } catch (err) {
    console.error(err);           // details stay in the log, never in the reply
    out = fail_('server');
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// ---- auth: only SHA-256 hashes are stored in Script Properties (READ_HASH, WRITE_HASH)
function sha_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function same_(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function scopeFor_(token) {
  if (typeof token !== 'string' || token.length < 40) return '';
  var h = sha_(token), p = PropertiesService.getScriptProperties();
  if (same_(h, p.getProperty('WRITE_HASH'))) return 'write';
  if (same_(h, p.getProperty('READ_HASH'))) return 'read';
  return '';
}

// ---- helpers
function fail_(code, extra) { var o = { ok: false, error: code }; for (var k in extra || {}) o[k] = extra[k]; return o; }
function locked_(fn) {
  var l = LockService.getScriptLock();
  if (!l.tryLock(10000)) return fail_('busy');
  try { return fn(); } finally { SpreadsheetApp.flush(); l.releaseLock(); }
}
function sheet_() { return book_().getSheetByName(TAB); }
function num_(v) { return parseFloat(String(v === null || v === undefined ? '' : v).replace(/[$,]/g, '')) || 0; }
function day_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var s = String(v || '').trim(), p = s.split('/');
  if (p.length === 3) return (p[2].length === 2 ? '20' : '') + p[2].slice(0, 4) + '-' + ('0' + p[0]).slice(-2) + '-' + ('0' + p[1]).slice(-2);
  return s.slice(0, 10);
}
function realDate_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return null;
  var d = new Date(+m[1], m[2] - 1, +m[3], 12, 0, 0);
  return d.getMonth() === m[2] - 1 && d.getDate() === +m[3] ? d : null;
}
// identity of a row; category and notes are left out so they can change
function key_(r) { return sha_([day_(r[0]), String(r[1]).trim(), String(r[2]).trim(), num_(r[3]).toFixed(2), String(r[4]).trim().toUpperCase(), String(r[9] || '').trim()].join('|')).slice(0, 16); }
function settings_() {
  var sh = book_().getSheetByName('Settings'), o = {};
  if (sh) sh.getDataRange().getValues().forEach(function (r) { o[String(r[0]).trim()] = r[1]; });
  if (!num_(o.budgetLimit) || !o.snapshotDate || o.snapshotBalance === undefined) throw new Error('Settings tab incomplete');
  return { limit: num_(o.budgetLimit), snapDate: day_(o.snapshotDate), snapBalance: num_(o.snapshotBalance) };
}
// same reading rules as getTransactionsFromSheet() in the main project (no header row exists)
function read_() {
  var sh = sheet_(), n = sh.getLastRow(), data = n ? sh.getRange(1, 1, n, 10).getValues() : [], tx = [], seen = {};
  data.forEach(function (r, i) {
    var merchant = String(r[2] || '').trim(), d = day_(r[0]);
    if (!d || String(r[0]).trim().toLowerCase() === 'date') return;
    if (merchant.indexOf('Idwanupym') !== -1 || merchant.indexOf('xixt') !== -1) return;   // old Zapier test rows
    var cur = String(r[4] || 'USD').trim().toUpperCase(), orig = num_(r[3]), usd = num_(r[5]);
    if (usd === 0 && orig > 0) usd = cur === 'JMD' ? parseFloat((orig / BudgetEngine.RATE).toFixed(2)) : orig;
    var t = { row: i, key: key_(r), transaction_date: d, bank: String(r[1] || '').trim(), merchant: merchant, amount_original: orig, currency: cur, amount_usd: usd, category: String(r[6] || 'Uncategorized').trim(), notes: String(r[7] || '').trim(), source_id: String(r[9] || '').trim() };
    if ((t.bank === 'Debit' || t.bank === 'Credit') && !t.source_id && /^auto:/.test(t.notes)) {
      var k = [d, t.bank, merchant.toLowerCase(), orig].join('|'); if (seen[k]) return; seen[k] = 1;
    }
    tx.push(t);
  });
  return tx;
}
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function maskDigits_(s) { return String(s).replace(/\d{5,}/g, function (m) { return '\u2022\u2022' + m.slice(-4); }); }

// ---- reads
function summary_() {
  var s = settings_(), tx = read_(), x = BudgetEngine.compute(tx, { limit: s.limit, today: today_() });
  return {
    ok: true, v: 1, at: new Date().toISOString(), periodStart: x.period.start,
    budget: x.budget, totalSpent: x.total, count: x.count,
    balance: BudgetEngine.sagicorBalance(tx, s.snapDate, s.snapBalance),
    chart: x.chart.filter(function (c) { return Math.round(c.jmd) !== 0; }),
    recent: x.list.slice(0, 5).map(function (t) { return { date: t.transaction_date, merchant: maskDigits_(t.merchant).slice(0, 40), category: t.category, amount: t.amount_original, currency: t.currency }; })
  };
}
function full_() {
  var s = settings_(), tx = read_();
  var bal = BudgetEngine.sagicorBalance(tx, s.snapDate, s.snapBalance);
  tx.forEach(function (t) { t.internal = BudgetEngine.internal(t); if (t.internal) t.notes = 'internal - exclude from spend'; else t.notes = ''; delete t.source_id; });
  return { ok: true, v: 1, at: new Date().toISOString(), limit: s.limit, balance: bal, transactions: tx };
}

// ---- writes
function locate_(data, row, key) {
  if (data[row] && key_(data[row]) === key) return row;
  var hits = []; data.forEach(function (r, i) { if (r[0] !== '' && key_(r) === key) hits.push(i); });
  return hits.length === 1 ? hits[0] : -1;      // never guess
}
function update_(q) {
  var sh = sheet_(), data = sh.getDataRange().getValues(), i = locate_(data, q.row, q.key);
  if (i < 0) return fail_('stale');
  var col = { date: 0, merchant: 2, category: 6 }[q.field], v = q.value;
  if (col === undefined) return fail_('bad_field');
  var now = col === 0 ? day_(data[i][0]) : String(data[i][col] || (col === 6 ? 'Uncategorized' : '')).trim();
  if (now !== q.was) return fail_('conflict', { now: now });
  if (col === 0) { v = realDate_(v); if (!v) return fail_('bad_value'); }
  if (col === 2) { v = String(v || '').trim(); if (!v || v.length > 120 || /^[=+\-@]/.test(v)) return fail_('bad_value'); }
  if (col === 6 && CATS.indexOf(v) === -1) return fail_('bad_value');
  if (now === (col === 0 ? q.value : v)) return { ok: true, row: i, key: q.key };
  sh.getRange(i + 1, col + 1).setValue(v);
  var merchant = String(data[i][2]).trim(), cat = String(data[i][6]).trim();
  if (col === 2) remember_(merchant, v, cat);
  if (col === 6) remember_(merchant, merchant, v);
  data[i][col] = v;
  return { ok: true, row: i, key: key_(data[i]) };
}
function remember_(raw, clean, cat) {
  var sh = book_().getSheetByName('merchant_memory'), d = sh.getDataRange().getValues();
  for (var i = 1; i < d.length; i++) if (String(d[i][0]).trim().toLowerCase() === raw.toLowerCase()) {
    sh.getRange(i + 1, 2, 1, 3).setValues([[clean, cat || d[i][2], new Date()]]); return;
  }
  sh.appendRow([raw, clean, cat, new Date()]);
}
function add_(q) {
  var c = CacheService.getScriptCache(), id = 'add_' + String(q.clientId || '');
  if (!/^add_[\w-]{16,64}$/.test(id)) return fail_('bad_value');
  if (c.get(id)) return { ok: true, repeated: true };   // double tap or retry
  var d = realDate_(q.date), m = String(q.merchant || '').trim(), a = Number(q.amount), cur = q.currency;
  if (!d || !m || m.length > 120 || /^[=+\-@]/.test(m) || !isFinite(a) || a === 0 || Math.abs(a) > 1e8) return fail_('bad_value');
  if (['JMD', 'USD'].indexOf(cur) < 0 || BANKS.indexOf(q.bank) < 0 || CATS.indexOf(q.category) < 0) return fail_('bad_value');
  var usd = cur === 'JMD' ? parseFloat((a / BudgetEngine.RATE).toFixed(2)) : a;
  sheet_().appendRow([d, q.bank, m, a, cur, usd, q.category, '', 'manual']);
  c.put(id, '1', 21600);
  return { ok: true };
}
function setLimit_(q) {
  var v = Number(q.value); if (!isFinite(v) || v <= 0 || v > 1e8) return fail_('bad_value');
  var sh = book_().getSheetByName('Settings'), d = sh.getDataRange().getValues();
  for (var i = 0; i < d.length; i++) if (String(d[i][0]).trim() === 'budgetLimit') { sh.getRange(i + 1, 2).setValue(v); return { ok: true, limit: v }; }
  return fail_('server');
}

// Run from the editor to make or replace the phone keys. The log shows them ONCE.
function makeKeys() {
  var mk = function () { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }, r = mk(), w = mk();
  PropertiesService.getScriptProperties().setProperties({ READ_HASH: sha_(r), WRITE_HASH: sha_(w) });
  Logger.log('READ key (widget): ' + r + '\nWRITE key (app): ' + w);
}
