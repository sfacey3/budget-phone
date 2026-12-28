// Runs the real widget script against stand-ins for Scriptable, with the real Api.gs behind it.
const test = require('node:test'), A = require('node:assert/strict'), fs = require('fs'), path = require('path'), fake = require('./fake.cjs');
const SRC = fs.readFileSync(path.join(__dirname, '../widget/Budget.js'), 'utf8'), ALL = ['small', 'medium', 'large', 'accessoryRectangular', 'accessoryCircular', 'accessoryInline'];
function phone(o = {}) {
  const api = o.api || fake(o.data), P = { api, keys: o.code === null ? {} : { 'budget.widget.code': o.code || api.readCode }, files: {}, calls: [], down: false, locked: false, now: Date.parse(api.NOW), answers: [], said: [], shown: [] };
  class Node { constructor(k) { this.k = k; this.kids = []; } add(k, x) { const n = Object.assign(new Node(k), x); this.kids.push(n); return n; } addText(s) { A.equal(typeof s, 'string'); return this.add('text', { s }); } addImage(img) { return this.add('image', { img }); } addStack() { return this.add('stack'); } addSpacer(n) { this.add('spacer', { n }); } layoutVertically() { this.v = true; } centerAlignContent() { this.mid = true; } centerAlignText() { this.center = true; } setPadding(...p) { this.pad = p; } }
  class ListWidget extends Node { constructor() { super('widget'); this.v = true; } }
  for (const m of ['Small', 'Medium', 'Large', 'AccessoryRectangular', 'AccessoryCircular', 'AccessoryInline']) ListWidget.prototype['present' + m] = async function () { P.shown.push([m, this]); };
  class DrawContext { constructor() { this.ops = []; } addPath(p) { this.p = p; } setFillColor(c) { this.f = c; } setStrokeColor(c) { this.s = c; } setLineWidth(n) { this.w = n; } fillPath() { this.ops.push({ p: this.p.ops, f: this.f }); } strokePath() { this.ops.push({ p: this.p.ops, s: this.s, w: this.w }); } strokeEllipse(r) { this.ops.push({ e: r, s: this.s, w: this.w }); } getImage() { return { size: this.size, ops: this.ops }; } }
  class Path { constructor() { this.ops = []; } addRoundedRect(r, a) { this.ops.push(['r', r, a]); } move(p) { this.ops.push(['M', p]); } addLine(p) { this.ops.push(['L', p]); } }
  class Size { constructor(w, h) { this.width = w; this.height = h; } } class Point { constructor(x, y) { this.x = x; this.y = y; } } class Rect { constructor(x, y, w, h) { Object.assign(this, { x, y, w, h }); } }
  class Color { constructor(hex, a = 1) { this.hex = hex; this.a = a; } } class Font { constructor(name, n) { this.name = name; this.n = n; } static systemFont(n) { return new Font('sans', n); } static semiboldSystemFont(n) { return new Font('bold', n); } }
  class Request { constructor(u) { this.u = u; } async loadString() { A.equal(this.method, 'POST'); A.equal(this.timeoutInterval, 15); A.equal(this.u, api.url); P.calls.push(JSON.parse(this.body).action); if (P.down) throw new Error('offline'); return P.html || api.post(this.body); } }
  class Alert { constructor() { this.a = []; } addAction(n) { this.a.push(n); } addCancelAction() {} addSecureTextField() {} async next() { P.said.push(this.title + ': ' + (this.message || '')); const x = P.answers.shift(); if (x === undefined) return -1; if (x && x.type) { this.t = x.type; return 0; } if (typeof x === 'string') { const i = this.a.indexOf(x); A.ok(i >= 0, 'no button ' + x); return i; } return x; } presentAlert() { return this.next(); } presentSheet() { return this.next(); } textFieldValue() { return this.t; } }
  const Keychain = { contains: (k) => { if (P.locked) throw new Error('locked'); return k in P.keys; }, get: (k) => P.keys[k], set: (k, v) => { P.keys[k] = v; }, remove: (k) => { delete P.keys[k]; } };
  const FileManager = { local: () => ({ documentsDirectory: () => '/d', joinPath: (a, b) => a + '/' + b, fileExists: (p) => p in P.files, readString: (p) => P.files[p], writeString: (p, s) => { P.files[p] = s; }, remove: (p) => { delete P.files[p]; } }) };
  class Now extends Date { constructor(...a) { a.length ? super(...a) : super(P.now); } static now() { return P.now; } }
  P.run = async (family) => {
    let out; const g = { ListWidget, DrawContext, Path, Size, Point, Rect, Color, Font, Request, Alert, Keychain, FileManager, Date: Now, Data: { fromBase64String: (s) => ({ toRawString: () => Buffer.from(s, 'base64').toString('utf8') }) }, Device: { screenSize: () => ({ width: o.width || 393, height: 852 }) }, Script: { name: () => 'Budget', setWidget: (w) => { out = w; }, complete() {} }, config: { runsInWidget: !!family && !/^acc/.test(family), runsInAccessoryWidget: /^acc/.test(family || ''), widgetFamily: family } };
    await new Function(...Object.keys(g), 'return (async () => {' + SRC + '\n})()')(...Object.values(g)); return out;
  };
  P.words = async (f) => words(await P.run(f)); return P;
}
const words = (n) => (n.k === 'text' ? [n.s] : n.kids.flatMap(words)), walk = (n) => [n, ...n.kids.flatMap(walk)];
module.exports = { phone, ALL };
if (process.env.WIDGET_SHOTS) return;

test('every size shows the same numbers as the API', async () => {
  const p = phone(), s = p.api.call('summary'), f = (n) => Math.round(n).toLocaleString('en-US'), b = s.budget;
  A.deepEqual(await p.words('small'), ['BUDGET REMAINING', 'JMD', f(b.remaining), f(b.spent) + ' of 150,000']);
  const m = await p.words('medium'); for (const x of ['Sagicor', 'JMD ' + f(s.balance), 'Spent this period', 'JMD ' + f(s.totalSpent), 'since Dec 19']) A.ok(m.includes(x), x);
  const l = await p.words('large'); A.ok(l.includes('TOP CATEGORIES')); A.equal(l.slice(l.indexOf('TOP CATEGORIES') + 1, l.indexOf('RECENT')).length, 8); A.equal(l.slice(l.indexOf('RECENT') + 1).length, 6);
  A.deepEqual(await p.words('accessoryRectangular'), ['Budget left', 'JMD ' + f(b.remaining)]); A.deepEqual(await p.words('accessoryCircular'), [Math.floor(b.remaining / 1000) + 'K']); A.deepEqual(await p.words('accessoryInline'), ['JMD ' + f(b.remaining) + ' left']);
});
test('the balance never appears on the Lock Screen', async () => { const p = phone(), n = Math.round(p.api.call('summary').balance).toLocaleString('en-US'); for (const f of ALL.slice(3)) A.ok(!(await p.words(f)).join(' ').includes(n)); });
test('one line each, never shrunk below 0.6, light background, refresh in 20 minutes, opens the app', async () => {
  const p = phone(); for (const f of ALL) { const w = await p.run(f); for (const n of walk(w)) if (n.k === 'text') { A.equal(n.lineLimit, 1); A.ok(n.minimumScaleFactor >= 0.6); } A.equal(w.refreshAfterDate - p.now, 1200000); A.equal(w.url, 'https://sfacey3.github.io/budget-phone/'); if (!/^acc/.test(f)) A.equal(w.backgroundColor.hex, '#FAF7F2'); }
});
test('over budget', async () => { const p = phone(); p.api.tabs.Settings.rows[0][1] = 10000; const o = Math.round(-p.api.call('summary').budget.remaining).toLocaleString('en-US'); const w = await p.run('small'); A.equal(words(w)[0], 'OVER BUDGET'); A.equal(words(w)[2], o); A.equal(walk(w).filter((n) => n.k === 'text')[2].textColor.hex, '#B3261E'); const bar = walk(w).find((n) => n.k === 'image').img.ops; A.equal(bar[1].p[0][1].w, 130); A.equal(bar[1].f.hex, '#B3261E'); A.deepEqual(await p.words('accessoryInline'), ['JMD ' + o + ' over']); A.match((await p.words('accessoryCircular'))[0], /^-/); });
test('offline, Google error page and locked phone keep the last numbers with their time', async () => {
  const p = phone(), good = await p.words('small'); p.now += 3600000; for (const set of [() => { p.down = true; }, () => { p.down = false; p.html = '<html>'; }, () => { p.locked = true; }]) { set(); A.deepEqual(await p.words('small'), [...good, 'as of 12:00 PM']); for (const f of ALL) A.ok((await p.words(f)).length); } A.match((await p.words('accessoryInline'))[0], / left \u00b7 12:00$/); A.equal((await p.words('accessoryCircular'))[1], '12:00'); p.now += 86400000; A.equal((await p.words('small')).pop(), 'open to update'); A.ok((await p.words('accessoryRectangular')).includes('open to update'));
});
test('no code, no saved numbers, or a cut-off key: a dash, never 0', async () => {
  let p = phone({ code: null }); for (const f of ALL) { const t = await p.words(f); A.ok(t.join(' ').includes('\u2013'), f); A.ok(!t.some((x) => /(^|\s)0(\s|$)/.test(x)), f); } A.deepEqual(p.calls, []); A.equal((await p.run('small')).url, 'scriptable:///run/Budget'); A.ok((await p.words('small')).includes('tap to set up'));
  p = phone(); p.down = true; A.deepEqual((await p.words('small')).slice(2), ['\u2013', "couldn't update"]); p = phone(); await p.run('small'); p.api.ctx.makeKeys(); A.ok((await p.words('small')).includes('tap to set up')); A.deepEqual(p.files, {});
});
test('setup: refuses junk and the app code, stores the widget code, changes nothing', async () => {
  const p = phone({ code: null }), a = p.api; p.answers = [{ type: 'junk' }, 0, { type: a.writeCode }, 0, { type: ' ' + a.readCode + '\n' }, 0, 'Small', 'Check special cases', 'Not set up', 'Large']; await p.run(); A.ok(p.said.some((x) => /not right/.test(x))); A.ok(p.said.some((x) => /^Wrong code/.test(x))); A.ok(p.said.some((x) => /^Connected/.test(x))); A.equal(p.keys['budget.widget.code'], a.readCode); A.equal(a.tabs.Settings.rows[0][1], 150000); A.deepEqual(p.shown.map((s) => s[0]), ['Small', 'Large']); A.equal(p.calls.filter((c) => c === 'summary').length, 2, 'no second wait after Connected');
  p.answers = ['Disconnect', 0]; await p.run(); A.deepEqual(p.keys, {}); A.deepEqual(p.files, {});
});
test('a refused code leads straight to the setup box', async () => { const p = phone(); await p.run('small'); p.api.ctx.makeKeys(); p.answers = [-1]; await p.run(); A.match(p.said[0], /^Widget setup code/); });
test('empty period, and money formats', async () => { const p = phone({ data: [[new Date(2026, 9, 1, 12), 'Debit', 'x', 1, 'USD', 1, 'Dining', '', 'email', 'r']] }); A.equal((await p.words('large')).filter((x) => x === 'nothing yet this period').length, 2); A.equal((await p.words('small'))[2], '150,000'); const q = phone({ data: [[new Date(2026, 11, 20, 12), 'Credit', 'BIG REFUND', -1250.5, 'USD', -1250.5, 'Stocks', '', 'email', 'r']] }); A.ok((await q.words('large')).includes('USD -$1,250.50')); });
test('holds no key, API address or document ID', () => A.ok(!/AKfy|macros\/s\/\w{20}|[0-9a-f]{64}|@gmail|spreadsheets\/d/.test(SRC)));
