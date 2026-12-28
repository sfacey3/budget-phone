(function () {
  'use strict';
  var E = window.BudgetEngine, RATE = E.RATE;
  var $ = function (id) { return document.getElementById(id); };
  var CODE = 'budget.code', DATA = 'budget.data', PAGE = 50;
  var CHOICES = ['Subscriptions', 'Dining', 'Entertainment/Shopping', 'ATM', 'Transfer', 'Bills', 'Transit', 'Fees', 'Reimbursable', 'Stocks', 'Uncategorized'];
  var CARDS = ['Sagicor', 'Debit', 'Credit'], NEW_CARDS = ['NCB Debit', 'NCB Credit'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  var conn = null, data = null;
  var ui = { view: 'this', bank: 'all', search: '', category: '', shown: PAGE };
  var loading = false, again = false, saving = false, writes = 0, failed = false;
  var editing = null, addId = '';

  // ---- small helpers
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function put(id, text) { var e = $(id); e.textContent = text; e.classList.remove('ph'); }
  function store(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* full or blocked: the app still works online */ } }
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function group(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function whole(n) { n = Math.round(n) || 0; return (n < 0 ? '-' : '') + group(String(Math.abs(n))); }
  function cents(n) { var p = Math.abs(n).toFixed(2).split('.'); return (n < 0 && +n.toFixed(2) !== 0 ? '-' : '') + group(p[0]) + '.' + p[1]; }
  function auto(n) { return Math.abs(n - Math.round(n)) < 0.005 ? whole(n) : cents(n); }
  function today() { // always Jamaica's date, wherever the phone is
    var p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'America/Jamaica', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  function parts(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? [+m[1], +m[2] - 1, +m[3]] : null; }
  function shortDay(s) { var p = parts(s); return p && MON[p[1]] ? MON[p[1]] + ' ' + p[2] : s || ''; }
  function longDay(s) {
    var p = parts(s); if (!p || !MON[p[1]]) return s || 'no date';
    var t = DAY[new Date(p[0], p[1], p[2], 12).getDay()] + ', ' + MON[p[1]] + ' ' + p[2];
    return p[0] === +today().slice(0, 4) ? t : t + ', ' + p[0];
  }
  function clock(iso) {
    var d = new Date(iso), n = new Date(), hr = d.getHours();
    var t = (hr % 12 || 12) + ':' + ('0' + d.getMinutes()).slice(-2) + ' ' + (hr < 12 ? 'AM' : 'PM');
    return d.toDateString() === n.toDateString() ? t : MON[d.getMonth()] + ' ' + d.getDate() + ', ' + t;
  }
  function title(s) { return (s || 'Unknown').toLowerCase().split(/\s+/).map(function (w) { return w ? w[0].toUpperCase() + w.slice(1) : ''; }).join(' '); }
  function icon(cat) {
    var i = window.ICONS[cat] || window.ICONS.Uncategorized, NS = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', i[1]); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('fill', i[0]); p.setAttribute('d', i[2]);
    s.appendChild(p); return s;
  }
  function options(sel, list, value) {
    sel.textContent = '';
    list.forEach(function (v) { var pair = Array.isArray(v), o = h('option', '', pair ? v[1] : v); o.value = pair ? v[0] : v; sel.appendChild(o); });
    if (value !== undefined) sel.value = value;
  }
  function label(view) { return view === 'this' ? 'this pay period' : view === 'last' ? 'last pay period' : MON[+view.slice(11) - 1] + ' ' + view.slice(6, 10); }
  var toastTimer;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 4000); }

  // ---- server
  function send(c, action, more) {
    var body = { action: action, token: c.k }, stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 45000);
    for (var k in more || {}) body[k] = more[k];
    return fetch(c.u, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), signal: stop.signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
      .then(function (r) { return r.text(); })
      .then(function (t) { // Google can answer with an HTML error page instead of JSON
        try { var j = JSON.parse(t); if (j && typeof j.ok === 'boolean') return j; } catch (e) { /* falls through */ }
        return { ok: false, error: 'server' };
      }, function () { return { ok: false, error: 'network' }; })
      .then(function (j) { clearTimeout(timer); return j; });
  }
  function write(action, more) {
    if (!navigator.onLine) return Promise.resolve({ ok: false, error: 'offline' });
    writes++;
    return send(conn, action, more).then(function (r) {
      if (r.error !== 'busy') return r;
      return new Promise(function (go) { setTimeout(go, 2000); }).then(function () { return send(conn, action, more); });
    }).then(function (r) { writes++; if (r.error === 'auth' || r.error === 'read_only') unpair('That key no longer works. Paste a new setup code.'); return r; });
  }
  function why(code) {
    return { offline: "you're offline, try again when connected", network: "couldn't reach the sheet. Check your connection and try again.", busy: 'another save is running. Try again in a moment.' }[code] || 'something went wrong. Please try again.';
  }

  // ---- loading. One request at a time; a reply that started before a save is thrown away
  function occupied() {
    var a = document.activeElement;
    return saving || !!document.querySelector('dialog[open]') || !!(a && /^(SELECT|INPUT|TEXTAREA)$/.test(a.tagName));
  }
  function refresh(isAuto) {
    if (!conn || (isAuto && (occupied() || document.hidden))) return Promise.resolve();
    if (loading) { if (!isAuto) again = true; return Promise.resolve(); }
    if (!navigator.onLine) { failed = false; sync(); return Promise.resolve(); }
    loading = true; sync();
    var mark = writes, who = conn;
    return send(conn, 'full').then(function (r) {
      loading = false;
      if (conn !== who) return;
      if (r.error === 'auth') { unpair('That key no longer works. Paste a new setup code.'); return; }
      var stale = mark !== writes;
      if (r.ok && (stale || document.querySelector('dialog[open]') || (isAuto && occupied()))) failed = false; // closing the sheet loads again
      else if (r.ok) { failed = false; take(r); }
      else if (!r.ok) { failed = true; if (!data) firstFail(); }
      sync();
      if (again || stale) { again = false; if (!saving) return refresh(false); }
    });
  }
  function take(r) { data = r; store(DATA, JSON.stringify(r)); render(); }
  function firstFail() { ['cats', 'list'].forEach(function (id) { $(id).textContent = ''; }); $('list').appendChild(h('p', 'empty', 'nothing to show yet')); }
  function sync() {
    var at = data ? clock(data.at) : '', t;
    if (!navigator.onLine) t = at ? 'offline · showing ' + at : 'offline · connect to load your numbers';
    else if (loading) t = at ? 'updating…' : 'loading…';
    else if (failed) t = at ? "couldn't update · showing " + at + ' · tap to retry' : "couldn't load · tap to retry";
    else t = 'last sync ' + at;
    if ($('sync').textContent !== t) $('sync').textContent = t;
  }

  // ---- drawing
  function render() {
    if (!data) return;
    var tx = data.transactions, x = E.compute(tx, { limit: data.limit, today: today(), view: ui.view, bank: ui.bank, search: ui.search, category: ui.category });
    var lab = label(ui.view), b = x.budget;

    $('p-this').classList.toggle('on', ui.view === 'this'); $('p-this').setAttribute('aria-pressed', ui.view === 'this');
    $('p-last').classList.toggle('on', ui.view === 'last'); $('p-last').setAttribute('aria-pressed', ui.view === 'last');
    var month = ui.view.indexOf('month:') === 0; $('p-month').classList.toggle('on', month);
    var keys = {}; tx.forEach(function (t) { if (parts(t.transaction_date)) keys[t.transaction_date.slice(0, 7)] = 1; });
    var months = Object.keys(keys).sort().reverse(); if (month && months.indexOf(ui.view.slice(6)) === -1) months.unshift(ui.view.slice(6));
    if (document.activeElement !== $('p-month')) options($('p-month'), [['', 'pick a calendar month']].concat(months.map(function (k) { return [k, label('month:' + k)]; })), month ? ui.view.slice(6) : '');

    put('balance', whole(data.balance)); put('balance-usd', cents(data.balance / RATE));
    $('l-total').textContent = 'total spent – ' + lab;
    put('total', whole(x.total)); put('total-usd', cents(x.totalUsd));
    var s = $('total-sub'); s.textContent = ''; s.appendChild(h('b', '', String(x.count))); s.appendChild(document.createTextNode((x.count === 1 ? ' transaction' : ' transactions') + ' - ' + (ui.bank === 'all' ? 'all cards' : ui.bank) + ' - ' + lab));

    put('remaining', whole(Math.max(b.remaining, 0))); put('spent', 'JMD $' + whole(b.spent));
    put('limit', 'JMD $' + whole(b.limit)); $('limit').setAttribute('aria-label', 'Budget limit JMD $' + whole(b.limit) + ', edit');
    $('leisure').textContent = 'leisure = Dining · Entertainment/Shopping · Fees (all cards) · since ' + shortDay(x.period.start);
    var pct = Math.max(0, b.over ? 100 : b.pct); $('bud-fill').style.width = pct + '%'; $('bud-bar').setAttribute('aria-label', Math.round(pct) + '% of budget used');
    $('l-bud').parentNode.classList.toggle('is-over', b.over); $('over').hidden = !b.over; $('over').textContent = b.over ? 'over budget by JMD $' + whole(-b.remaining) : '';

    var banks = CARDS.slice(); tx.map(function (t) { return t.bank; }).sort().forEach(function (k) { if (k && banks.indexOf(k) === -1) banks.push(k); });
    if (ui.bank !== 'all' && banks.indexOf(ui.bank) === -1) banks.push(ui.bank);
    var box = $('cards'), had = box.contains(document.activeElement) ? document.activeElement.dataset.k : null; box.textContent = '';
    ['all'].concat(banks).forEach(function (k) {
      var p = h('button', ui.bank === k ? 'on' : '', k === 'all' ? 'all cards' : k); p.type = 'button'; p.dataset.k = k; p.setAttribute('aria-pressed', ui.bank === k);
      p.onclick = function () { ui.bank = k; ui.shown = PAGE; render(); }; box.appendChild(p); if (had === k) p.focus({ preventScroll: true });
    });

    var pp = x.period, py = ui.view.slice(6);
    $('cat-period').textContent = month ? '(' + MONTH[+py.slice(5) - 1] + ' ' + py.slice(0, 4) + ')'
      : ui.view === 'this' ? '(this pay period · since ' + shortDay(pp.start) + ')'
      : pp.lastStart && pp.lastEnd ? '(last pay period · ' + shortDay(pp.lastStart) + ' – ' + shortDay(pp.lastEnd) + ')' : '(last pay period)';
    var cats = $('cats'), hadC = cats.contains(document.activeElement) ? document.activeElement.dataset.k : null; cats.textContent = '';
    x.chart.forEach(function (c) {
      var r = h('button', 'cat' + (ui.category === c.category ? ' on' : '')), top = h('span', 'top'), bar = h('span', 'bar'), fill = h('i');
      r.type = 'button'; r.dataset.k = c.category; r.setAttribute('aria-pressed', ui.category === c.category);
      top.appendChild(icon(c.category)); top.appendChild(h('span', 'name', c.category)); top.appendChild(h('span', 'amt', 'JMD ' + whole(c.jmd)));
      bar.style.display = 'block'; fill.style.width = c.pct + '%'; fill.style.background = window.ICONS[c.category][0]; bar.appendChild(fill);
      r.appendChild(top); r.appendChild(bar);
      r.onclick = function () { ui.category = ui.category === c.category ? '' : c.category; ui.shown = PAGE; render(); if (ui.category) $('tx-sec').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
      cats.appendChild(r); if (hadC === c.category) r.focus({ preventScroll: true });
    });
    $('cat-clear').hidden = !ui.category; $('cat-clear').textContent = '✕ clear filter: ' + ui.category;
    drawList(x.list);
    $('add').hidden = false;
  }
  function drawList(list) {
    var box = $('list'), had = box.contains(document.activeElement) ? document.activeElement.dataset.k : null, last = null; box.textContent = '';
    if (!list.length) box.appendChild(h('p', 'empty', ui.category ? 'no ' + ui.category + ' transactions' : 'no transactions yet'));
    list.slice(0, ui.shown).forEach(function (t) {
      if (t.transaction_date !== last) { last = t.transaction_date; box.appendChild(h('h3', 'day', longDay(last))); }
      var jm = t.currency === 'JMD', r = h('button', 'tx' + (t.category === 'Transfer' ? ' transfer' : '')), l = h('span', 'l'), c = h('span', 'c'), rt = h('span', 'r');
      r.type = 'button'; r.dataset.k = t.row; l.style.display = rt.style.display = 'block';
      l.appendChild(h('span', 'm', title(t.merchant)));
      c.appendChild(icon(t.category)); c.appendChild(h('span', '', (t.category || 'Uncategorized') + ' · ' + t.bank)); l.appendChild(c);
      var big = h('span', 'amt', money(t)), sm = h('span', 'o', jm ? 'USD $' + cents(t.amount_original / RATE) : 'JMD ' + whole(E.jmd(t))); big.style.display = sm.style.display = 'block';
      rt.appendChild(big); rt.appendChild(sm); r.appendChild(l); r.appendChild(rt);
      r.onclick = function () { openEdit(t); }; box.appendChild(r); if (had === String(t.row)) r.focus({ preventScroll: true });
    });
    var left = list.length - ui.shown; $('more').hidden = left <= 0; $('more').textContent = 'show ' + Math.min(left, PAGE) + ' more';
  }
  function money(t) { return t.currency === 'JMD' ? 'JMD ' + auto(t.amount_original) : 'USD $' + cents(t.amount_original || t.amount_usd); }

  // ---- sheets
  function open(id) { var d = $(id); say(d, ''); d.showModal(); d.scrollTop = 0; }
  function say(d, msg) { var m = d.querySelector('.form-msg'); if (m) m.textContent = msg; }
  function shut(d) { if (d.open) d.close(); }
  function lock(d, on) { saving = on; d.querySelectorAll('button,input,select').forEach(function (e) { e.disabled = on; }); }
  document.querySelectorAll('dialog').forEach(function (d) {
    d.querySelector('[data-close]').onclick = function () { shut(d); };
    d.addEventListener('cancel', function (e) { if (saving) e.preventDefault(); });
    d.addEventListener('close', function () { document.documentElement.style.removeProperty('--kb'); if (!saving) refresh(true); });
  });

  function openEdit(t) {
    editing = t; var known = CHOICES.slice(); if (known.indexOf(t.category) === -1) known.push(t.category);
    $('e-facts').textContent = money(t) + (t.currency === 'JMD' ? '  /  USD $' + cents(t.amount_original / RATE) : '  /  JMD ' + whole(E.jmd(t))) + '\n' + t.bank;
    $('e-merchant').value = t.merchant; $('e-date').value = t.transaction_date; options($('e-cat'), known, t.category);
    // compare against what the inputs hold, because an input drops line breaks from the raw text
    editing = { t: t, m: $('e-merchant').value, d: $('e-date').value };
    open('d-edit');
  }
  $('f-edit').onsubmit = function (ev) {
    ev.preventDefault(); if (saving) return;
    var d = $('d-edit'), t = editing.t, m = $('e-merchant').value.trim(), day = $('e-date').value, cat = $('e-cat').value, todo = [];
    // category goes first, so the original bank spelling learns the new category as well as the new name
    if (cat !== t.category) todo.push(['category', t.category, cat]);
    if (m !== editing.m.trim()) {
      if (!m) return say(d, 'enter a merchant'); if (m.length > 120) return say(d, 'that merchant name is too long (120 letters at most)');
      if (/^[=+\-@]/.test(m)) return say(d, 'a merchant name can\'t start with = + - or @'); todo.push(['merchant', t.merchant, m]);
    }
    if (day !== editing.d) { if (!parts(day)) return say(d, 'pick a date'); todo.push(['date', t.transaction_date, day]); }
    if (!todo.length) return shut(d);
    if (!navigator.onLine) return say(d, why('offline'));
    lock(d, true); say(d, '');
    var done = todo.length === 1 ? { category: 'category updated', date: 'date updated', merchant: 'saved' }[todo[0][0]] : 'saved';
    (function next() {
      var job = todo.shift();
      if (!job) { lock(d, false); store(DATA, JSON.stringify(data)); shut(d); render(); toast(done); refresh(false); return; }
      write('update', { row: t.row, key: t.key, field: job[0], was: job[1], value: job[2] }).then(function (r) {
        if (!conn) { lock(d, false); shut(d); return; }
        if (r.ok) { t.row = r.row; t.key = r.key; t[job[0] === 'date' ? 'transaction_date' : job[0]] = job[2]; if (job[0] === 'merchant') editing.m = job[2]; if (job[0] === 'date') editing.d = job[2]; return next(); }
        lock(d, false); render();
        if (r.error === 'stale' || r.error === 'conflict') { shut(d); toast(r.error === 'conflict' && r.now ? 'That ' + job[0] + ' was already changed to "' + String(r.now).slice(0, 40) + '". Refreshed, please try again.' : 'That row changed since you opened it. Refreshed, please try again.'); refresh(false); }
        else if (r.error === 'bad_value' || r.error === 'bad_field') say(d, 'the sheet didn\'t accept that ' + job[0]);
        else say(d, why(r.error));
      });
    })();
  };

  var curTouched = false;
  $('add').onclick = function () {
    addId = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    $('f-add').reset(); curTouched = false; $('a-date').value = today();
    var seen = data ? data.transactions.map(function (t) { return t.bank; }) : [];
    options($('a-bank'), CARDS.concat(NEW_CARDS.filter(function (b) { return seen.indexOf(b) !== -1; })), 'Sagicor');
    options($('a-cat'), CHOICES, 'Uncategorized'); open('d-add');
  };
  $('a-cur').onchange = function () { curTouched = true; };
  $('a-bank').onchange = function () { if (!curTouched) $('a-cur').value = this.value === 'Debit' || this.value === 'Credit' ? 'USD' : 'JMD'; };
  function amount(s) { s = s.replace(/[,\s$]/g, ''); return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN; }
  $('f-add').onsubmit = function (ev) {
    ev.preventDefault(); if (saving) return;
    var d = $('d-add'), m = $('a-merchant').value.trim(), a = amount($('a-amount').value);
    if (!m || !a) return say(d, 'enter a merchant and amount');
    if (m.length > 120 || /^[=+\-@]/.test(m)) return say(d, 'check the merchant name: 120 letters at most, and it can\'t start with = + - or @');
    if (!parts($('a-date').value)) return say(d, 'pick a date');
    if (!navigator.onLine) return say(d, why('offline'));
    var q = { clientId: addId, date: $('a-date').value, merchant: m, amount: a, currency: $('a-cur').value, bank: $('a-bank').value, category: $('a-cat').value };
    lock(d, true); say(d, '');
    write('add', q).then(function (r) {
      lock(d, false); if (!conn) return shut(d);
      if (r.ok) { shut(d); toast(r.repeated ? 'that one was already added' : 'transaction added'); refresh(false); }
      else say(d, r.error === 'bad_value' ? 'the sheet didn\'t accept that. Check the date, merchant and amount.' : why(r.error));
    });
  };

  $('limit').onclick = function () { if (!data) return; $('b-val').value = String(data.limit); open('d-limit'); $('b-val').select(); };
  $('f-limit').onsubmit = function (ev) {
    ev.preventDefault(); if (saving) return;
    var d = $('d-limit'), v = amount($('b-val').value);
    if (!(v > 0) || v > 1e8) return say(d, 'enter an amount above 0');
    if (!navigator.onLine) return say(d, why('offline'));
    lock(d, true); say(d, '');
    write('setLimit', { value: v }).then(function (r) {
      lock(d, false); if (!conn) return shut(d);
      if (!r.ok) return say(d, r.error === 'bad_value' ? 'enter an amount above 0' : why(r.error));
      data.limit = r.limit; store(DATA, JSON.stringify(data)); shut(d); render(); toast('budget updated to JMD $' + whole(r.limit)); refresh(false);
    });
  };

  // ---- filters
  function setView(v) { ui.view = v; ui.shown = PAGE; render(); }
  $('p-this').onclick = function () { setView('this'); };
  $('p-last').onclick = function () { setView('last'); };
  $('p-month').onchange = function () { var v = this.value; this.blur(); setView(v ? 'month:' + v : 'this'); };
  $('search').oninput = function () { ui.search = this.value; ui.shown = PAGE; $('search-clear').hidden = !this.value; render(); };
  $('search').onkeydown = function (e) { if (e.key === 'Enter') this.blur(); };
  $('search-clear').onclick = function () { $('search').value = ''; $('search').oninput(); };
  $('cat-clear').onclick = function () { ui.category = ''; ui.shown = PAGE; render(); };
  $('more').onclick = function () { ui.shown += PAGE; render(); };
  $('sync').onclick = function () { refresh(false); };

  // ---- pairing
  function decode(s) {
    try {
      s = s.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
      var o = JSON.parse(atob(s));
      return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(o.u) && /^\w{40,128}$/.test(o.k) ? { u: o.u, k: o.k } : null;
    } catch (e) { return null; }
  }
  function show(paired) { $('pair').hidden = paired; $('app').hidden = !paired; $('add').hidden = !paired || !data; }
  function unpair(msg) {
    conn = null; data = null; failed = false; again = false; saving = false; store(CODE, null); store(DATA, null);
    ui = { view: 'this', bank: 'all', search: '', category: '', shown: PAGE }; $('search').value = ''; $('search-clear').hidden = true;
    document.querySelectorAll('dialog[open]').forEach(function (d) { lock(d, false); shut(d); });
    ['cats', 'list', 'cards'].forEach(function (id) { $(id).textContent = ''; });
    ['balance', 'total', 'remaining', 'balance-usd', 'total-usd', 'spent', 'limit'].forEach(function (id) { $(id).textContent = '–'; });
    $('total-sub').textContent = ''; $('over').hidden = true; $('more').hidden = true; $('cat-clear').hidden = true;
    $('pair-code').value = ''; $('pair-msg').textContent = msg || ''; show(false); window.scrollTo(0, 0);
  }
  $('pair-form').onsubmit = function (ev) {
    ev.preventDefault(); var c = decode($('pair-code').value), msg = $('pair-msg'), go = $('pair-go');
    if (!c) { msg.textContent = "That doesn't look like a setup code. Copy all of it and paste again."; return; }
    if (!navigator.onLine) { msg.textContent = why('offline'); return; }
    msg.textContent = ''; go.disabled = true; go.textContent = 'Connecting…';
    // a limit of 0 is always refused, so this checks for the write key without changing anything
    send(c, 'setLimit', { value: 0 }).then(function (r) {
      if (r.error === 'bad_value') return send(c, 'full');
      return r.ok ? { ok: false, error: 'server' } : r;
    }).then(function (r) {
      go.disabled = false; go.textContent = 'Connect';
      if (r.ok) { conn = c; store(CODE, JSON.stringify(c)); $('pair-code').value = ''; failed = false; show(true); take(r); sync(); return; }
      msg.textContent = r.error === 'auth' ? 'That code no longer works. Ask for a new one.' : r.error === 'read_only' ? "That's the widget's code. Paste the one for the app." : why(r.error);
    });
  };
  $('disconnect').onclick = function () { open('d-out'); };
  $('f-out').onsubmit = function (ev) { ev.preventDefault(); shut($('d-out')); unpair(''); };

  // ---- phone behaviour
  function textSize() { // follow the iPhone's text-size setting, up to double
    if (!window.CSS || !CSS.supports('font', '-apple-system-body')) return;
    var p = h('span', '', 'x'); p.style.cssText = 'font:-apple-system-body;position:absolute;visibility:hidden'; document.body.appendChild(p);
    var px = parseFloat(getComputedStyle(p).fontSize) || 17; p.remove();
    document.documentElement.style.setProperty('--s', String(Math.min(2, Math.max(0.9, px / 17))));
  }
  if (window.visualViewport) visualViewport.addEventListener('resize', function () { // keep an open sheet above the keyboard
    if (!document.querySelector('dialog[open]')) return;
    document.documentElement.style.setProperty('--kb', Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop)) + 'px');
    var a = document.activeElement; if (a && a.closest('dialog')) a.scrollIntoView({ block: 'nearest' });
  });
  var y0 = null, pull = 0;
  addEventListener('touchstart', function (e) { y0 = conn && scrollY <= 0 && e.touches.length === 1 && !document.querySelector('dialog[open]') ? e.touches[0].clientY : null; pull = 0; }, { passive: true });
  addEventListener('touchmove', function (e) {
    var a = document.activeElement; if (a === $('search')) a.blur(); // scrolling away from search lets the page update again
    if (y0 === null) return; pull = scrollY <= 0 ? e.touches[0].clientY - y0 : 0;
    if (pull > 80) $('sync').textContent = 'let go to refresh'; else if ($('sync').textContent === 'let go to refresh') sync();
  }, { passive: true });
  addEventListener('touchend', function () { var go = y0 !== null && pull > 80; y0 = null; pull = 0; if (go) { sync(); refresh(false); } }, { passive: true });
  addEventListener('touchcancel', function () { y0 = null; pull = 0; sync(); }, { passive: true });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { textSize(); if (!occupied()) render(); sync(); refresh(true); } });
  addEventListener('pageshow', function (e) { if (e.persisted) refresh(true); });
  addEventListener('online', function () { sync(); refresh(true); });
  addEventListener('offline', function () { sync(); });
  setInterval(function () { refresh(true); }, 30000);

  // ---- start: draw the saved numbers at once, then update
  textSize();
  try { conn = JSON.parse(read(CODE)); } catch (e) { conn = null; }
  if (conn) { try { data = JSON.parse(read(DATA)); if (!data || !Array.isArray(data.transactions)) data = null; } catch (e) { data = null; } }
  show(!!conn);
  if (conn) {
    if (data) render(); else ['cats', 'list'].forEach(function (id) { for (var i = 0; i < 4; i++) $(id).appendChild(h('div', 'skel')); });
    sync(); refresh(false);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { /* still works online */ });
})();
