// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: brown; icon-glyph: wallet;

// spending journal: budget widgets for Scriptable. Holds no key: run it once inside Scriptable to paste the widget's setup code.
const APP = 'https://sfacey3.github.io/budget-phone/', KEY = 'budget.widget.code', FILE = 'budget-widget.json', DAY = 864e5;
const C = { bg: '#FAF7F2', line: '#E4D5C1', tan: '#C4A882', coffee: '#8B6F47', ink: '#3D2B1A', small: '#6F5637', red: '#B3261E' };
const CATS = { 'Subscriptions': '#8B6F47', 'Dining': '#A0785A', 'Entertainment/Shopping': '#B89070', 'ATM': '#8E8A6A', 'Bills': '#7A8B7F', 'Transit': '#6F8A8B', 'Fees': '#9C8B6E', 'Transfer': '#C4A882', 'Stocks': '#6B8B6E', 'Uncategorized': '#D4BFA0', 'Reimbursable': '#8C7FA8', 'Income': '#7A8B7F', 'Refund': '#9B8F6E', 'Advertising': '#A07888' };

// ---- numbers and words
const whole = (n) => { const r = Math.round(n) || 0; return (r < 0 ? '-' : '') + String(Math.abs(r)).replace(/\B(?=(\d{3})+$)/g, ','); };
const short = (n) => { const a = Math.abs(n), s = n < 0 ? '-' : ''; return a >= 1e6 ? s + (Math.floor(a / 1e5) / 10) + 'M' : a >= 1e3 ? s + Math.floor(a / 1e3) + 'K' : s + Math.floor(a); };
const title = (s) => (s || 'Unknown').toLowerCase().split(/\s+/).map((w) => (w ? w[0].toUpperCase() + w.slice(1) : '')).join(' ');
const cut = (s, n) => (Array.from(s).length > n ? Array.from(s).slice(0, n - 1).join('').trim() + '\u2026' : s);
const day = (ymd) => { const p = String(ymd).split('-'); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p[1] - 1] + ' ' + Number(p[2]); };
const clock = (d) => { const h = d.getHours(), m = d.getMinutes(); return (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' AM' : ' PM'); };
const cash = (r) => { if (r.currency === 'JMD') return 'JMD ' + whole(r.amount); const p = Math.abs(r.amount).toFixed(2).split('.'); return 'USD ' + (r.amount < 0 ? '-' : '') + '$' + p[0].replace(/\B(?=(\d{3})+$)/g, ',') + '.' + p[1]; };

// ---- setup code and saved numbers
function decode(s) {
  try {
    s = String(s).replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
    const o = JSON.parse(Data.fromBase64String(s).toRawString());
    return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(o.u) && /^\w{40,128}$/.test(o.k) ? { u: o.u, k: o.k } : null;
  } catch (e) { return null; }
}
const file = () => { const f = FileManager.local(); return [f, f.joinPath(f.documentsDirectory(), FILE)]; };
function saved() { try { const [f, p] = file(); return f.fileExists(p) ? JSON.parse(f.readString(p)) : null; } catch (e) { return null; } }
function save(d) { try { const [f, p] = file(); f.writeString(p, JSON.stringify(d)); } catch (e) { /* the phone may be locked */ } }
function forget() { try { const [f, p] = file(); if (f.fileExists(p)) f.remove(p); } catch (e) { /* nothing saved */ } }
async function ask(code, action, more) {
  try {
    const r = new Request(code.u); r.method = 'POST'; r.timeoutInterval = 15;
    r.headers = { 'Content-Type': 'text/plain;charset=utf-8' }; r.body = JSON.stringify(Object.assign({ action, token: code.k }, more));
    const j = JSON.parse(await r.loadString()); return j && typeof j.ok === 'boolean' ? j : { ok: false, error: 'server' };
  } catch (e) { return { ok: false, error: 'network' }; }
}
// what to draw: { d: numbers or null, note: a short warning or '', setup: true when there is no working code }
async function load() {
  let code = null, locked = false;
  try { code = Keychain.contains(KEY) ? decode(Keychain.get(KEY)) : null; } catch (e) { locked = true; }
  if (!code && !locked) return { d: null, note: 'tap to set up', setup: true };
  const r = locked ? { ok: false, error: 'locked' } : await ask(code, 'summary');
  if (r.ok && r.budget && isFinite(r.budget.remaining) && isFinite(r.balance)) { const d = Object.assign({ got: Date.now() }, r); save(d); return { d, note: '' }; }
  if (r.error === 'auth') { forget(); return { d: null, note: 'tap to set up', setup: true }; }
  const d = saved(); return d ? { d, note: age(d) } : { d: null, note: "couldn't update" };
}
const age = (d) => (Date.now() - d.got > DAY ? 'open to update' : 'as of ' + clock(new Date(d.got)));
const brief = (v) => (v.note === 'open to update' ? 'old' : v.note.replace('as of ', '').replace(/ [AP]M$/, ''));   // for the two tiny sizes

// ---- drawing
function bar(pct, w, h, on, off) {
  const c = new DrawContext(); c.size = new Size(w, h); c.opaque = false; c.respectScreenScale = true;
  const pill = (x, col) => { const p = new Path(); p.addRoundedRect(new Rect(0, 0, x, h), h / 2, h / 2); c.addPath(p); c.setFillColor(col); c.fillPath(); };
  pill(w, off); const x = w * Math.min(Math.max(pct, 0), 100) / 100; if (x > 0) pill(Math.max(x, h), on); return c.getImage();
}
function ring(pct, s) {
  const c = new DrawContext(); c.size = new Size(s, s); c.opaque = false; c.respectScreenScale = true; const t = s * 0.1, m = s / 2, r = m - t / 2;
  c.setLineWidth(t); c.setStrokeColor(new Color('#ffffff', 0.3)); c.strokeEllipse(new Rect(t / 2, t / 2, r * 2, r * 2));
  const end = Math.min(Math.max(pct, 0), 100) / 100;
  if (end > 0) { const p = new Path(), n = Math.max(2, Math.ceil(end * 90)); for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + 2 * Math.PI * end * i / n, q = new Point(m + r * Math.cos(a), m + r * Math.sin(a)); i ? p.addLine(q) : p.move(q); } c.addPath(p); c.setStrokeColor(new Color('#ffffff')); c.strokePath(); }
  return c.getImage();
}
const serif = (n) => new Font('Georgia', n), sans = (n) => Font.systemFont(n), bold = (n) => Font.semiboldSystemFont(n);
function text(to, s, font, color, scale) { const t = to.addText(s); t.font = font; if (color) t.textColor = new Color(color); t.lineLimit = 1; t.minimumScaleFactor = scale || 0.6; return t; }
function pic(to, img, w, h) { const i = to.addImage(img); i.imageSize = new Size(w, h); return i; }
const col = (to, w) => { const s = to.addStack(); s.layoutVertically(); if (w) s.size = new Size(w, 0); return s; };

function budget(to, v, w) {
  const b = v.d && v.d.budget;
  text(to, b && b.over ? 'OVER BUDGET' : 'BUDGET REMAINING', bold(10), b && b.over ? C.red : C.small); to.addSpacer(4);
  text(to, 'JMD', sans(11), C.small); text(to, b ? whole(Math.abs(b.remaining)) : '\u2013', serif(32), b && b.over ? C.red : C.ink, 0.6); to.addSpacer(6);
  pic(to, bar(b ? (b.over ? 100 : b.pct) : 0, w, 6, new Color(b && b.over ? C.red : C.coffee), new Color(C.line)), w, 6); to.addSpacer(6);
  text(to, b ? whole(b.spent) + ' of ' + whole(b.limit) : v.note, sans(11), C.small);
  if (b && v.note) text(to, v.note, sans(10), C.small);
}
function money(to, v) {
  const d = v.d; text(to, 'Sagicor', sans(11), C.small); text(to, d ? 'JMD ' + whole(d.balance) : '\u2013', serif(19), C.ink); to.addSpacer(8);
  text(to, 'Spent this period', sans(11), C.small); text(to, d ? 'JMD ' + whole(d.totalSpent) : '\u2013', serif(19), C.ink);
  if (d) text(to, 'since ' + day(d.periodStart), sans(10), C.small);
}
function top(w, v, inner) {
  const row = w.addStack(); row.centerAlignContent(); const half = Math.floor((inner - 20) / 2);
  budget(col(row, half), v, half); row.addSpacer(20); money(col(row, half), v);
}
function line(to, left, right, inner) { const r = to.addStack(); r.centerAlignContent(); r.size = new Size(inner, 0); text(r, left, sans(12), C.ink, 1); r.addSpacer(8); r.addSpacer(); text(r, right, serif(13), C.ink); }

function build(size, v) {
  const w = new ListWidget(), d = v.d, b = d && d.budget; w.refreshAfterDate = new Date(Date.now() + 20 * 60000);
  w.url = v.setup ? 'scriptable:///run/' + encodeURIComponent(Script.name()) : APP;
  if (size === 'accessoryInline') { text(w, b ? (b.over ? 'JMD ' + whole(-b.remaining) + ' over' : 'JMD ' + whole(b.remaining) + ' left') + (v.note ? ' \u00b7 ' + brief(v) : '') : 'Budget \u2013 ' + v.note, sans(12)); return w; }
  if (size === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true; w.setPadding(0, 0, 0, 0); w.backgroundImage = ring(b ? (b.over ? 100 : b.pct) : 0, 76);
    const t = text(w, b ? (b.over ? '-' : '') + short(Math.abs(b.remaining)) : '\u2013', bold(16)); t.centerAlignText();
    if (b && v.note) text(w, brief(v), sans(9)).centerAlignText(); return w;
  }
  if (size === 'accessoryRectangular') {
    text(w, b && b.over ? 'Over budget' : 'Budget left', sans(12)); text(w, b ? 'JMD ' + whole(Math.abs(b.remaining)) : '\u2013', bold(18)); w.addSpacer(4);
    if (b) pic(w, bar(b.over ? 100 : b.pct, 140, 5, new Color('#ffffff'), new Color('#ffffff', 0.3)), 140, 5);
    if (v.note) text(w, v.note, sans(10)); return w;
  }
  w.backgroundColor = new Color(C.bg); w.setPadding(14, 14, 14, 14);
  const wide = Math.min(Device.screenSize().width, Device.screenSize().height) < 390 ? 292 : 310;   // room inside the padding
  if (size === 'small') { budget(w, v, wide < 300 ? 120 : 130); return w; }
  top(w, v, wide); if (size !== 'large' || !d) return w;
  w.addSpacer(12); const cats = (d.chart || []).filter((c) => c.jmd > 0).sort((x, y) => y.jmd - x.jmd).slice(0, 4), max = cats.length ? cats[0].jmd : 1;
  text(w, 'TOP CATEGORIES', bold(10), C.small); w.addSpacer(4);
  if (!cats.length) text(w, 'nothing yet this period', sans(12), C.small);
  cats.forEach((c) => { line(w, c.category, 'JMD ' + whole(c.jmd), wide); w.addSpacer(2); pic(w, bar(c.jmd / max * 100, wide, 4, new Color(CATS[c.category] || C.tan), new Color(C.line)), wide, 4); w.addSpacer(4); });
  w.addSpacer(6); text(w, 'RECENT', bold(10), C.small); w.addSpacer(3);
  (d.recent || []).slice(0, 3).forEach((r) => { line(w, day(r.date) + '  ' + cut(title(r.merchant), 22), cash(r), wide); w.addSpacer(3); });
  if (!(d.recent || []).length) text(w, 'nothing yet this period', sans(12), C.small);
  return w;
}

// ---- running it by hand inside Scriptable
const SIZES = [['Small', 'small', 'presentSmall'], ['Medium', 'medium', 'presentMedium'], ['Large', 'large', 'presentLarge'], ['Lock Screen: rectangle', 'accessoryRectangular', 'presentAccessoryRectangular'], ['Lock Screen: circle', 'accessoryCircular', 'presentAccessoryCircular'], ['Lock Screen: one line', 'accessoryInline', 'presentAccessoryInline']];
async function tell(t, m) { const a = new Alert(); a.title = t; a.message = m; a.addAction('OK'); await a.presentAlert(); }
async function pick(t, m, names) { const a = new Alert(); a.title = t; if (m) a.message = m; names.forEach((n) => a.addAction(n)); a.addCancelAction('Close'); return a.presentSheet(); }
async function setup() {
  for (;;) {
    const a = new Alert(); a.title = 'Widget setup code'; a.message = "Paste the widget's setup code. You only do this once."; a.addSecureTextField('setup code', ''); a.addAction('Connect'); a.addCancelAction('Cancel');
    if (await a.presentAlert() !== 0) return false;
    const code = decode(a.textFieldValue(0)); if (!code) { await tell('That code is not right', "It doesn't look like a setup code. Copy all of it and try again."); continue; }
    const r = await ask(code, 'summary');
    if (!r.ok) { await tell('Not connected', r.error === 'auth' ? 'That code no longer works. Make a new one.' : "Couldn't reach your budget. Check your connection and try again."); continue; }
    if ((await ask(code, 'setLimit', { value: 0 })).error !== 'read_only') { await tell('Wrong code', "That is the app's code, which can make changes. Use the widget's code."); continue; }   // 0 is always refused, so nothing changes
    Keychain.set(KEY, a.textFieldValue(0).replace(/\s/g, '')); save(Object.assign({ got: Date.now() }, r)); await tell('Connected', 'Now you can add the widget to your Home Screen or Lock Screen.'); return { d: saved(), note: '' };
  }
}
const SAMPLE = { got: Date.now(), periodStart: '2026-12-19', balance: 300000, totalSpent: 88000, budget: { limit: 150000, spent: 168250, remaining: -18250, over: true, pct: 100 }, chart: [{ category: 'Dining', jmd: 40250 }, { category: 'Bills', jmd: 20000 }], recent: [{ date: '2026-12-20', merchant: 'EXAMPLE SHOP', amount: 1500, currency: 'JMD' }] };
async function menu() {
  let has = false; try { has = Keychain.contains(KEY); } catch (e) { /* treated as not set up */ }
  let v = has ? null : await setup(); if (!has && !v) return;
  if (!v || !v.d) v = await load();
  if (v.setup) { const x = await setup(); if (!x) return; v = x.d ? x : await load(); }   // the saved code was refused: ask for a new one
  for (;;) {
    const n = await pick('Budget widget', v.note || 'Up to date', SIZES.map((s) => s[0]).concat(['Check special cases', 'Change setup code', 'Disconnect']));
    if (n < 0) return;
    if (n < SIZES.length) { await build(SIZES[n][1], v)[SIZES[n][2]](); continue; }
    if (n === SIZES.length) {
      const k = await pick('Special cases', 'Made-up numbers, except offline.', ['Over budget', 'Offline', 'More than a day old', 'Not set up']); if (k < 0) continue;
      const old = Object.assign({}, v.d || SAMPLE), x = k === 0 ? { d: SAMPLE, note: '' } : k === 1 ? { d: old, note: 'as of ' + clock(new Date(old.got)) } : k === 2 ? { d: old, note: 'open to update' } : { d: null, note: 'tap to set up', setup: true };
      const s = await pick('Which size?', '', SIZES.map((z) => z[0])); if (s >= 0) await build(SIZES[s][1], x)[SIZES[s][2]](); continue;
    }
    if (n === SIZES.length + 1) { const x = await setup(); if (x) v = x.d ? x : await load(); continue; }
    try { Keychain.remove(KEY); } catch (e) { /* already gone */ } forget(); await tell('Disconnected', 'The code and saved numbers are gone from this phone.'); return;
  }
}

if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(build(config.widgetFamily || 'small', await load())); else await menu();
Script.complete();
