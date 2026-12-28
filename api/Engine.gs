/* budget engine v1 - pure, no DOM, no Google APIs. Mirrors dashboard.html render() + Code.gs, live Version 70. */
(function (root) {
  'use strict';
  var RATE = 163.33;
  var MIN_PAY = 150000;
  var LEISURE = ['Dining', 'Entertainment/Shopping', 'Fees'];
  var NOT_SPENT = ['Income', 'Refund', 'Reimbursable', 'Stocks'];
  var CHART = ['Subscriptions', 'Advertising', 'Dining', 'Entertainment/Shopping', 'ATM', 'Bills', 'Transit', 'Fees', 'Transfer', 'Stocks', 'Uncategorized'];

  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function noon(s) { return new Date(s + 'T12:00:00'); }
  function nextDay(s) { var d = noon(s); d.setDate(d.getDate() + 1); return iso(d); }
  function num(v) { return parseFloat(v) || 0; }
  function jmd(t) { return t.currency === 'JMD' ? num(t.amount_original) : num(t.amount_usd) * RATE; }
  function internal(t) {
    var n = t.notes || '';
    return n.indexOf('internal - exclude from spend') !== -1 || n.indexOf('internal \u2014 exclude from spend') !== -1;
  }

  // today = 'YYYY-MM-DD' in America/Jamaica
  function payPeriods(tx, today) {
    var days = [];
    tx.forEach(function (t) {
      if (!t.transaction_date || t.category !== 'Income') return;
      if ((t.merchant || '').toLowerCase().indexOf('ach clearing') === -1) return;
      if (jmd(t) < MIN_PAY) return;
      if (days.indexOf(t.transaction_date) === -1) days.push(t.transaction_date);
    });
    days.sort();
    var n = noon(today);
    var cutoff = iso(new Date(n.getFullYear(), n.getMonth() - 2, n.getDate()));
    var recent = days.filter(function (d) { return d >= cutoff; });
    var start = recent.length ? nextDay(recent[recent.length - 1]) : today.slice(0, 8) + '01';
    var ends = days.filter(function (d, i) {
      var nx = days[i + 1];
      return !nx || Math.round((noon(nx) - noon(d)) / 86400000) > 3;
    }).filter(function (d) { return d < start; });
    return {
      start: start,
      lastEnd: ends.length ? ends[ends.length - 1] : '',
      lastStart: ends.length > 1 ? nextDay(ends[ends.length - 2]) : ''
    };
  }

  // view: 'this' | 'last' | 'month:YYYY-MM'
  function inView(t, view, pp) {
    var d = t.transaction_date || '';
    if (view === 'this') return d >= pp.start;
    if (view === 'last') return !((pp.lastStart && d < pp.lastStart) || (pp.lastEnd && d > pp.lastEnd));
    return d.slice(0, 7) === view.slice(6);
  }

  function matchesSearch(t, q) {
    var s = String(q || '').trim().toLowerCase();
    if (!s) return true;
    if ((t.merchant || '').toLowerCase().indexOf(s) !== -1 ||
      (t.category || '').toLowerCase().indexOf(s) !== -1 ||
      String(t.amount_usd || '').indexOf(s) !== -1) return true;
    // amounts as she sees them: original currency or USD, with or without commas and currency signs
    var n = s.replace(/^(jmd|usd|j)?\s*\$?\s*/, '').replace(/,/g, '');
    if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(n)) return false;
    return [t.amount_original, t.amount_usd].some(function (a) {
      a = num(a);
      return String(a).indexOf(n) !== -1 || (n.indexOf('.') !== -1 && a.toFixed(2).indexOf(n) !== -1);
    });
  }

  // o: { limit, today, view, bank, search, category }
  function compute(tx, o) {
    var view = o.view || 'this', bank = o.bank || 'all';
    var pp = payPeriods(tx, o.today);
    var period = tx.filter(function (t) { return inView(t, view, pp); });
    var shown = period.filter(function (t) { return (bank === 'all' || t.bank === bank) && matchesSearch(t, o.search); });

    var total = 0;
    shown.forEach(function (t) { if (!internal(t) && NOT_SPENT.indexOf(t.category) === -1) total += jmd(t); });

    // budget: ALWAYS the current pay period, all cards, no search
    var spent = 0;
    tx.forEach(function (t) {
      if (!t.transaction_date || t.transaction_date < pp.start || internal(t)) return;
      if (LEISURE.indexOf(t.category) !== -1) spent += jmd(t);
    });
    var remaining = o.limit - spent;

    // chart: follows the period, ignores bank + search, does NOT drop internal rows
    var sums = {};
    period.forEach(function (t) { var c = t.category || 'Uncategorized'; sums[c] = (sums[c] || 0) + jmd(t); });
    var max = 1; Object.keys(sums).forEach(function (k) { if (sums[k] > max) max = sums[k]; });
    var oldMonth = view.indexOf('month:') === 0 && view.slice(6) < '2026-12';
    var chart = CHART.filter(function (c) { return c !== 'Advertising' || oldMonth || sums[c]; }).map(function (c) {
      var v = sums[c] || 0;
      return { category: c, jmd: v, pct: Math.max(0, v / max * 100) };
    });

    var list = shown.filter(function (t) { return !o.category || (t.category || 'Uncategorized') === o.category; })
      .sort(function (a, b) { return a.transaction_date < b.transaction_date ? 1 : a.transaction_date > b.transaction_date ? -1 : 0; });

    return {
      period: pp, count: shown.length, total: total, totalUsd: total / RATE,
      budget: { limit: o.limit, spent: spent, remaining: remaining, over: remaining < 0, pct: Math.min(spent / o.limit * 100, 100) },
      chart: chart, list: list
    };
  }

  function sagicorBalance(tx, snapDate, snapBalance) {
    var net = 0;
    tx.forEach(function (t) {
      if (t.bank !== 'Sagicor' || !t.transaction_date || t.transaction_date < snapDate) return;
      if (t.transaction_date === snapDate && String(t.notes || '').indexOf('manual: Sagicor statement') === 0) return;
      var a = jmd(t);
      net += (t.category === 'Income' || t.category === 'Refund' || a < 0) ? Math.abs(a) : -Math.abs(a);
    });
    return snapBalance + net;
  }

  var api = { RATE: RATE, LEISURE: LEISURE, NOT_SPENT: NOT_SPENT, CHART: CHART, jmd: jmd, internal: internal, matchesSearch: matchesSearch, payPeriods: payPeriods, compute: compute, sagicorBalance: sagicorBalance };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BudgetEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
