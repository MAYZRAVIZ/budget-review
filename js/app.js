/* Monthly Budget Review - runs entirely on this device. No network, no accounts, no analytics. */
(function () {
  'use strict';

  var KEY = 'budgetReview.v1';
  var TZ = 'Asia/Manila';
  var GROUPS = ['Housing', 'Food', 'Health', 'Transportation', 'Personal', 'Loan', 'Entertainment'];
  var GROUP_COLORS = { Housing: '#0f766e', Food: '#d97706', Health: '#dc2626', Transportation: '#2563eb', Personal: '#9333ea', Loan: '#be123c', Entertainment: '#0891b2', Other: '#64748b' };
  var DEFAULT_ITEMS = [
    ['Mortgage/Rent', 'Housing'], ['Insurance', 'Housing'], ['Electricity', 'Housing'], ['Water', 'Housing'],
    ['Gas', 'Housing'], ['Waste removal', 'Housing'], ['Phone', 'Housing'], ['TV/Internet', 'Entertainment'],
    ['Clothing', 'Personal'], ['Sport and Gym', 'Health'], ['Personal care', 'Personal'], ['Groceries', 'Food'],
    ['Dining out', 'Food'], ['Personal loan', 'Loan'], ['Credit cards', 'Loan']
  ];

  /* ---------- helpers ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid() { return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  var pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function peso(n) { n = r2(n); if (n === 0) n = 0; return pesoFmt.format(n); }
  function parseMoney(s, allowNeg) {
    s = String(s == null ? '' : s).replace(/PHP/ig, '').replace(/[\u20B1\s,]/g, '');
    if (!/^-?\d*\.?\d*$/.test(s) || s === '' || s === '-' || s === '.' || s === '-.') return null;
    var n = parseFloat(s);
    if (!isFinite(n)) return null;
    if (n < 0 && !allowNeg) return null;
    return r2(n);
  }
  function numIn(v) { var n = parseFloat(v); return isFinite(n) ? r2(n) : 0; }

  var dateParts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  function todayStr() {
    var p = {}; dateParts.formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  var monthFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  var monthShortFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' });
  var dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  function mkDate(key, d) { return new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, d || 1)); }
  function monthLabel(key) { return monthFmt.format(mkDate(key)); }
  function monthShort(key) { return monthShortFmt.format(mkDate(key)); }
  function dayLabel(ds) { return dayFmt.format(mkDate(ds.slice(0, 7), +ds.slice(8, 10))); }
  function addMonths(key, n) {
    var t = (+key.slice(0, 4)) * 12 + (+key.slice(5, 7) - 1) + n;
    var y = Math.floor(t / 12), m = (t % 12) + 1;
    return y + '-' + (m < 10 ? '0' : '') + m;
  }
  function daysIn(key) { return new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate(); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function validDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && +s.slice(5, 7) >= 1 && +s.slice(5, 7) <= 12 && +s.slice(8, 10) >= 1 && +s.slice(8, 10) <= daysIn(s.slice(0, 7)); }
  function sum(arr, f) { var t = 0; arr.forEach(function (x) { t += f(x); }); return r2(t); }

  /* ---------- data ---------- */
  var storageOk = true;
  function emptyData() { return { v: 2, months: {}, debts: [], noTouch: { goal: 0, withdrawals: [] } }; }
  function defaultItems() {
    return DEFAULT_ITEMS.map(function (p, i) { return { id: 'def-' + i, name: p[0], group: p[1], planned: 0 }; });
  }
  function arr(a) { return Array.isArray(a) ? a : []; }
  function sanitize(d) {
    if (!d || typeof d !== 'object' || !d.months || typeof d.months !== 'object') throw new Error('This file is not a Monthly Budget backup.');
    var out = emptyData();
    Object.keys(d.months).forEach(function (k) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(k)) return;
      var m = d.months[k] || {};
      var seen = {};
      function id(x) { var i = (x && x.id != null) ? String(x.id) : uid(); while (seen[i]) i = uid(); seen[i] = 1; return i; }
      var items = arr(m.items).map(function (x) {
        return { id: id(x), name: String((x && x.name) || 'Item').slice(0, 80), group: GROUPS.indexOf(x && x.group) >= 0 ? x.group : 'Personal', planned: Math.max(0, numIn(x && x.planned)) };
      });
      var itemIds = {}; items.forEach(function (i) { itemIds[i.id] = 1; });
      out.months[k] = {
        opening: (m.opening == null || m.opening === '' || !isFinite(parseFloat(m.opening))) ? null : numIn(m.opening),
        savings: 0,
        items: items,
        ntPlanned: Math.max(0, numIn(m.ntPlanned)),
        deposits: arr(m.deposits).map(function (x) {
          var dt = validDate(String(x && x.date)) ? x.date : k + '-01';
          return { id: id(x), date: dt, note: String((x && x.note) || '').slice(0, 120), amount: Math.max(0, numIn(x && x.amount)) };
        }),
        income: arr(m.income).map(function (x) {
          var dt = validDate(String(x && x.date)) ? x.date : k + '-01';
          return { id: id(x), date: dt, desc: String((x && x.desc) || 'Income').slice(0, 120), amount: Math.max(0, numIn(x && x.amount)) };
        }),
        expenses: arr(m.expenses).map(function (x) {
          var dt = validDate(String(x && x.date)) ? x.date : k + '-01';
          return { id: id(x), date: dt, desc: String((x && x.desc) || '').slice(0, 120), itemId: (x && x.itemId != null && itemIds[String(x.itemId)]) ? String(x.itemId) : null, amount: Math.max(0, numIn(x && x.amount)) };
        })
      };
      var legacy = Math.max(0, numIn(m.savings));
      if (legacy > 0) out.months[k].deposits.push({ id: uid(), date: k + '-01', note: 'Savings moved from earlier version', amount: legacy });
    });
    var nt = (d.noTouch && typeof d.noTouch === 'object') ? d.noTouch : {};
    out.noTouch = {
      goal: Math.max(0, numIn(nt.goal)),
      withdrawals: arr(nt.withdrawals).map(function (x) {
        var dt = validDate(String(x && x.date)) ? x.date : todayStr();
        return { id: (x && x.id != null) ? String(x.id) : uid(), date: dt, amount: Math.max(0, numIn(x && x.amount)), reason: String((x && x.reason) || '').slice(0, 200) };
      }).filter(function (w) { return w.amount > 0; })
    };
    out.debts = arr(d.debts).map(function (x) {
      return { id: (x && x.id != null) ? String(x.id) : uid(), name: String((x && x.name) || 'Debt').slice(0, 80), needed: Math.max(0, numIn(x && x.needed)), min: Math.max(0, numIn(x && x.min)), paid: Math.max(0, numIn(x && x.paid)) };
    });
    return out;
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return sanitize(JSON.parse(raw));
    } catch (e) { /* fall through */ }
    return emptyData();
  }
  var data;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { storageOk = false; toast('Could not save: browser storage is blocked or full.'); }
  }
  function ensureMonth(key) {
    if (!data.months[key]) data.months[key] = { opening: null, savings: 0, items: defaultItems(), income: [], expenses: [], ntPlanned: 0, deposits: [] };
    return data.months[key];
  }
  function getMonth(key) {
    return data.months[key] || { opening: null, savings: 0, items: defaultItems(), income: [], expenses: [], ntPlanned: 0, deposits: [], virtual: true };
  }
  function monthKeys() { return Object.keys(data.months).sort(); }
  function prevKey(key) {
    var ks = monthKeys().filter(function (k) { return k < key; });
    return ks.length ? ks[ks.length - 1] : null;
  }
  function openingFor(key) {
    var m = getMonth(key);
    if (m.opening != null) return m.opening;
    var p = prevKey(key);
    return p ? calc(p).balanceForward : 0;
  }
  function ntOf(key) {
    var out = { deposits: 0, withdrawals: 0 };
    var m = data.months[key];
    if (m) out.deposits = sum(arr(m.deposits), function (x) { return x.amount; });
    out.withdrawals = sum(arr(data.noTouch.withdrawals).filter(function (w) { return w.date.slice(0, 7) === key; }), function (w) { return w.amount; });
    out.net = r2(out.deposits - out.withdrawals);
    return out;
  }
  function lockedTotal() {
    var dep = 0;
    monthKeys().forEach(function (k) { dep += sum(arr(data.months[k].deposits), function (x) { return x.amount; }); });
    return r2(dep - sum(arr(data.noTouch.withdrawals), function (w) { return w.amount; }));
  }
  function calc(key) {
    var m = getMonth(key), by = {}, ids = {};
    m.items.forEach(function (i) { ids[i.id] = 1; });
    m.expenses.forEach(function (e) { by[e.itemId || '__unc'] = r2((by[e.itemId || '__unc'] || 0) + e.amount); });
    var unc = 0;
    Object.keys(by).forEach(function (k) { if (!ids[k]) unc = r2(unc + by[k]); });
    var totalExp = sum(m.expenses, function (e) { return e.amount; });
    var totalInc = sum(m.income, function (e) { return e.amount; });
    var opening = openingFor(key), nt = ntOf(key);
    return {
      by: by, uncategorized: unc,
      planned: sum(m.items, function (i) { return i.planned; }),
      expenses: totalExp, income: totalInc, opening: opening,
      difference: r2(totalInc - totalExp), savings: nt.net,
      noTouch: nt.net, deposits: nt.deposits, withdrawals: nt.withdrawals, ntPlanned: m.ntPlanned || 0,
      available: r2(totalInc - nt.net - totalExp),
      overAvailable: totalExp > r2(totalInc - nt.net) + 0.004,
      allowance: r2(totalInc - nt.net),
      balanceForward: r2(opening + totalInc - totalExp - nt.net),
      autoOpening: m.opening == null
    };
  }
  function itemById(m, id) { for (var i = 0; i < m.items.length; i++) if (m.items[i].id === id) return m.items[i]; return null; }
  function isEmptyAll() { return monthKeys().length === 0 && data.debts.length === 0; }

  /* ---------- state ---------- */
  var view = { tab: 'budget', month: todayStr().slice(0, 7), filter: '' };
  var TITLES = { budget: 'Monthly Budget', expenses: 'Expenses', analysis: 'Spending Analysis', debts: 'Debt Tracker', more: 'More' };

  /* ---------- toast, sheet, dialog ---------- */
  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  var sheetState = null;
  function closeSheet() {
    $('#sheetRoot').innerHTML = ''; sheetState = null; document.body.classList.remove('noscroll');
  }
  function fieldHtml(f) {
    var id = 'f_' + f.id, h = '<div class="field"><label for="' + id + '">' + esc(f.label) + '</label>';
    if (f.type === 'select') {
      h += '<select id="' + id + '">' + f.options.map(function (o) {
        return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(f.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('') + '</select>';
    } else if (f.type === 'date') {
      h += '<input id="' + id + '" type="date" value="' + esc(f.value) + '"' + (f.min ? ' min="' + f.min + '"' : '') + (f.max ? ' max="' + f.max + '"' : '') + ' />';
    } else if (f.type === 'money') {
      h += '<input id="' + id + '" type="text" inputmode="' + (f.mode || 'decimal') + '" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="' + esc(f.placeholder || '0.00') + '" value="' + esc(f.value) + '" />';
    } else {
      h += '<input id="' + id + '" type="text" autocomplete="off" autocapitalize="sentences" maxlength="' + (f.max || 80) + '" placeholder="' + esc(f.placeholder || '') + '" value="' + esc(f.value) + '" />';
    }
    if (f.hint) h += '<div class="hint">' + esc(f.hint) + '</div>';
    return h + '</div>';
  }
  function openSheet(o) {
    closeSheet();
    var h = '<div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(o.title) + '"><div class="sheet-panel">' +
      '<div class="sheet-head"><button type="button" class="btn ghost" data-sheet="cancel">Cancel</button><h2>' + esc(o.title) + '</h2>' +
      '<button type="button" class="btn primary" data-sheet="save">' + esc(o.saveLabel || 'Save') + '</button></div>' +
      '<div class="sheet-body"><form id="sheetForm" novalidate>' + (o.intro ? '<p class="notes">' + esc(o.intro) + '</p>' : '') +
      o.fields.map(fieldHtml).join('') + '<p class="form-error" id="formError" role="alert"></p>' +
      '<button type="button" class="btn primary wide" data-sheet="save">' + esc(o.saveLabel || 'Save') + '</button></form></div></div></div>';
    $('#sheetRoot').innerHTML = h;
    document.body.classList.add('noscroll');
    sheetState = o;
    $('#sheetForm').addEventListener('submit', function (e) { e.preventDefault(); sheetSave(); });
  }
  function sheetSave() {
    if (!sheetState) return;
    var vals = {};
    sheetState.fields.forEach(function (f) { vals[f.id] = $('#f_' + f.id).value; });
    var err = sheetState.onSave(vals);
    if (err) { $('#formError').textContent = err; return; }
    closeSheet();
  }
  function confirmBox(title, msg, yes, fn) {
    var w = document.createElement('div');
    w.className = 'dialog-wrap'; w.id = 'dialogWrap';
    w.innerHTML = '<div class="dialog" role="alertdialog" aria-modal="true" aria-label="' + esc(title) + '"><h2>' + esc(title) + '</h2><p>' + esc(msg) + '</p>' +
      '<div class="btns"><button type="button" class="btn" data-dlg="no">Cancel</button><button type="button" class="btn danger" data-dlg="yes">' + esc(yes) + '</button></div></div>';
    document.body.appendChild(w);
    w.addEventListener('click', function (e) {
      var b = e.target.closest('[data-dlg]');
      if (!b) return;
      w.remove();
      if (b.getAttribute('data-dlg') === 'yes') fn();
    });
  }

  /* ---------- rendering ---------- */
  function stat(k, v, cls) { return '<div class="stat"><div class="k">' + esc(k) + '</div><div class="v ' + (cls || '') + '">' + esc(v) + '</div></div>'; }
  function diffText(planned, actual) {
    var d = r2(planned - actual);
    if (planned === 0 && actual === 0) return { t: 'No plan yet', c: 'muted' };
    if (d > 0.004) return { t: peso(d) + ' under', c: 'good' };
    if (d < -0.004) return { t: peso(-d) + ' over', c: 'bad' };
    return { t: 'On budget', c: 'good' };
  }
  function itemOptions(m, withBlank) {
    var o = m.items.map(function (i) { return { value: i.id, label: i.name }; });
    if (withBlank) o.unshift({ value: '', label: 'Uncategorized' });
    return o;
  }

  var LOCK = '\uD83D\uDD12';
  function lockedCard(compact) {
    var t = lockedTotal(), goal = data.noTouch.goal || 0, h = '';
    var pct = goal > 0 ? Math.max(0, Math.min(100, t / goal * 100)) : 0;
    h += '<div class="card lock-card" id="lockCard"><div class="lock-head"><span class="lock-ico" aria-hidden="true">' + LOCK + '</span><div><div class="lock-k">No-Touch Savings &middot; locked, all months</div>' +
      '<div class="lock-v" id="lockedTotal">' + peso(t) + '</div></div></div>';
    if (goal > 0) {
      h += '<div class="bar goal"><span style="width:' + pct.toFixed(1) + '%"></span></div>' +
        '<div class="meta"><span>Goal ' + peso(goal) + '</span><span id="goalPct">' + pct.toFixed(0) + '%' + (t >= goal ? ' &middot; reached!' : ' &middot; ' + peso(goal - t) + ' to go') + '</span></div>';
    }
    h += '<div class="row-actions lock-actions"><button type="button" class="btn small" data-act="nt-goal">' + (goal > 0 ? 'Change goal' : 'Set savings goal') + '</button>' +
      '<button type="button" class="btn small" data-act="nt-details">' + (compact ? 'Details &amp; history' : 'Deposits &amp; history') + '</button></div></div>';
    return h;
  }
  function availBlock(c, key) {
    var h = '<div class="card avail-card"><div class="kv"><div class="l">Available to spend<small>Income - no-touch deposits - expenses' + (c.withdrawals ? ' (+ emergency withdrawals)' : '') + '</small></div>' +
      '<div class="r ' + (c.available >= 0 ? 'good' : 'bad') + '" id="availSpend">' + peso(c.available) + '</div></div></div>';
    if (c.overAvailable) {
      h += '<div class="banner danger" id="dipWarn" role="alert">&#9888; Expenses of ' + peso(c.expenses) + ' are more than the ' + peso(c.allowance) + ' available after No-Touch Savings in ' + esc(monthLabel(key)) + '. You would be dipping into savings.</div>';
    }
    return h;
  }
  function ntMonthCard(key) {
    var m = getMonth(key), c = calc(key), h = '';
    var planned = c.ntPlanned, left = r2(planned - c.deposits);
    h += '<div class="section-title">No-Touch Savings &middot; ' + esc(monthLabel(key)) + '</div><div class="card" id="ntMonth">' +
      '<div class="kv"><div class="l">Planned deposit</div><div class="r"><span id="ntPlanned">' + peso(planned) + '</span><button type="button" class="btn small" data-act="nt-plan">Edit</button></div></div>' +
      '<div class="kv"><div class="l">Actual deposits</div><div class="r good" id="ntDeposits">' + peso(c.deposits) + '</div></div>' +
      (c.withdrawals ? '<div class="kv"><div class="l bad">Emergency withdrawals</div><div class="r bad" id="ntWithdrawn">-' + peso(c.withdrawals) + '</div></div>' : '') +
      '<div class="meta"><span>' + (planned > 0 ? (left > 0.004 ? peso(left) + ' left to deposit' : 'Planned deposit reached') : 'No planned deposit yet') + '</span></div>' +
      (planned > 0 ? '<div class="bar"><span style="width:' + Math.min(100, c.deposits / planned * 100).toFixed(1) + '%"></span></div>' : '');
    var deps = arr(m.deposits).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var wds = arr(data.noTouch.withdrawals).filter(function (w) { return w.date.slice(0, 7) === key; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    h += '<div class="row-actions" style="margin-top:10px"><button type="button" class="btn primary small" data-act="nt-add">+ Add deposit</button></div>';
    if (!deps.length) h += '<div class="empty">No deposits this month.</div>';
    deps.forEach(function (d) {
      h += '<div class="nt-row"><div><div class="item-name">' + peso(d.amount) + '</div><div class="desc">' + esc(dayLabel(d.date)) + (d.note ? ' &middot; ' + esc(d.note) : '') + '</div></div>' +
        '<div class="nt-actions"><button type="button" class="btn small" data-act="nt-edit" data-id="' + esc(d.id) + '">Edit</button><button type="button" class="btn small danger" data-act="nt-del" data-id="' + esc(d.id) + '">Delete</button></div></div>';
    });
    wds.forEach(function (w) {
      h += '<div class="nt-row withdrawal"><div><div class="item-name bad">Emergency withdrawal -' + peso(w.amount) + '</div><div class="desc">' + esc(dayLabel(w.date)) + ' &middot; ' + esc(w.reason) + '</div></div>' +
        '<div class="nt-actions"><button type="button" class="btn small danger" data-act="wd-del" data-id="' + esc(w.id) + '">Delete</button></div></div>';
    });
    h += '<div class="row-actions" style="margin:10px 0 0"><button type="button" class="btn danger wide small" data-act="nt-withdraw">Emergency withdrawal&hellip;</button></div>' +
      '<p class="legend-note">No-Touch Savings is not a spending category. Money leaves it only through an emergency withdrawal.</p></div>';
    return h;
  }

  function renderBudget() {
    var key = view.month, m = getMonth(key), c = calc(key), h = '';
    if (isEmptyAll()) {
      h += '<div class="card"><h2>Welcome</h2><p class="notes">Set your planned amounts below, then log expenses as you spend. Everything stays on this phone. Want to look around first?</p>' +
        '<button type="button" class="btn primary wide" data-act="sample">Load sample data</button></div>';
    }
    h += lockedCard(true) + availBlock(c, key);
    var d = r2(c.planned - c.expenses);
    h += '<div class="stats">' + stat('Planned', peso(c.planned)) + stat('Actual', peso(c.expenses)) +
      stat(d >= 0 ? 'Under budget' : 'Over budget', peso(Math.abs(d)), d >= 0 ? 'good' : 'bad') + '</div>';
    var pk = prevKey(key);
    h += '<div class="row-actions"><button type="button" class="btn primary" data-act="add-item">+ Add item</button>' +
      (pk ? '<button type="button" class="btn" data-act="copy-prev">Copy from ' + esc(monthShort(pk)) + '</button>' : '') + '</div>';
    if (!m.items.length) h += '<div class="empty">No budget items yet. Tap + Add item.</div>';
    m.items.forEach(function (it) {
      var actual = c.by[it.id] || 0, dt = diffText(it.planned, actual);
      var pct = it.planned > 0 ? Math.min(100, actual / it.planned * 100) : (actual > 0 ? 100 : 0);
      var over = actual > it.planned + 0.004;
      h += '<div class="item" data-item="' + esc(it.id) + '"><div class="item-top"><div><div class="item-name">' + esc(it.name) + '</div><span class="chip">' + esc(it.group) + '</span></div>' +
        '<div class="amt ' + dt.c + '">' + esc(dt.t) + '</div></div>' +
        '<div class="meta"><span>Planned ' + peso(it.planned) + '</span><span>Actual ' + peso(actual) + '</span></div>' +
        '<div class="bar ' + (over ? 'over' : '') + '"><span style="width:' + pct.toFixed(1) + '%"></span></div>' +
        '<div class="item-actions"><button type="button" class="btn small" data-act="edit-item" data-id="' + esc(it.id) + '">Edit</button>' +
        '<button type="button" class="btn small danger" data-act="del-item" data-id="' + esc(it.id) + '">Delete</button>' +
        '<button type="button" class="btn small" data-act="add-exp-for" data-id="' + esc(it.id) + '">+ Expense</button></div></div>';
    });
    h += ntMonthCard(key);
    if (c.uncategorized > 0) {
      h += '<div class="item"><div class="item-top"><div><div class="item-name">Uncategorized</div><span class="chip">Other</span></div><div class="amt bad">' + peso(c.uncategorized) + '</div></div>' +
        '<div class="meta"><span>Expenses without a budget item. Edit them in Expenses.</span></div></div>';
    }
    return h;
  }

  function expRow(e, m) {
    var it = itemById(m, e.itemId);
    return '<div class="item"><div class="item-top"><div><div class="item-name">' + esc(e.desc || '(no description)') + '</div>' +
      '<div class="desc">' + esc(dayLabel(e.date)) + ' &middot; ' + esc(it ? it.name : 'Uncategorized') + '</div></div>' +
      '<div class="amt">' + peso(e.amount) + '</div></div>' +
      '<div class="item-actions"><button type="button" class="btn small" data-act="edit-exp" data-id="' + esc(e.id) + '">Edit</button>' +
      '<button type="button" class="btn small danger" data-act="del-exp" data-id="' + esc(e.id) + '">Delete</button></div></div>';
  }
  function renderExpenses() {
    var key = view.month, m = getMonth(key), h = '';
    var ids = {}; m.items.forEach(function (i) { ids[i.id] = 1; });
    if (view.filter && view.filter !== '__unc' && !ids[view.filter]) view.filter = '';
    var list = m.expenses.filter(function (e) {
      if (!view.filter) return true;
      if (view.filter === '__unc') return !e.itemId || !ids[e.itemId];
      return e.itemId === view.filter;
    }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1); });
    var opts = [{ value: '', label: 'All categories' }].concat(itemOptions(m)).concat([{ value: '__unc', label: 'Uncategorized' }]);
    h += '<div class="field"><label for="filterSelect">Filter by category</label><select id="filterSelect">' + opts.map(function (o) {
      return '<option value="' + esc(o.value) + '"' + (o.value === view.filter ? ' selected' : '') + '>' + esc(o.label) + '</option>';
    }).join('') + '</select></div>';
    h += '<div class="stats two">' + stat(view.filter ? 'Filtered total' : 'Total expenses', peso(sum(list, function (e) { return e.amount; }))) + stat('Entries', String(list.length)) + '</div>';
    h += '<div class="row-actions"><button type="button" class="btn primary" data-act="add-expense">+ Add expense</button></div>';
    var ce = calc(key);
    if (ce.overAvailable) h += '<div class="banner danger" id="dipWarnExp" role="alert">&#9888; Expenses are more than what is available to spend this month (' + peso(ce.allowance) + ' after No-Touch Savings). You would be dipping into savings.</div>';
    if (!list.length) h += '<div class="empty">No expenses for ' + esc(monthLabel(key)) + (view.filter ? ' in this category' : '') + ' yet.</div>';
    list.forEach(function (e) { h += expRow(e, m); });
    return h;
  }

  function groupTotals(key) {
    var m = getMonth(key), c = calc(key), rows = {};
    GROUPS.forEach(function (g) { rows[g] = { group: g, planned: 0, actual: 0, items: [] }; });
    m.items.forEach(function (i) {
      var g = rows[i.group] || (rows[i.group] = { group: i.group, planned: 0, actual: 0, items: [] });
      g.planned = r2(g.planned + i.planned); g.actual = r2(g.actual + (c.by[i.id] || 0)); g.items.push(i.name);
    });
    var out = GROUPS.map(function (g) { return rows[g]; });
    if (c.uncategorized > 0) out.push({ group: 'Other', planned: 0, actual: c.uncategorized, items: ['Uncategorized'] });
    return out;
  }
  function chartSvg(rows) {
    var max = 0, total = 0; rows.forEach(function (r) { if (r.actual > max) max = r.actual; total += r.actual; });
    var rh = 34, w = 340, bx = 104, bw = 120, hgt = rows.length * rh + 4, s = '';
    rows.forEach(function (r, i) {
      var y = i * rh + 4, len = max > 0 ? Math.max(r.actual > 0 ? 3 : 0, r.actual / max * bw) : 0;
      var pct = total > 0 ? Math.round(r.actual / total * 100) : 0;
      s += '<text x="0" y="' + (y + 15) + '">' + esc(r.group) + '</text>' +
        '<rect class="trk" x="' + bx + '" y="' + (y + 4) + '" width="' + bw + '" height="14" rx="7"></rect>' +
        '<rect x="' + bx + '" y="' + (y + 4) + '" width="' + len.toFixed(1) + '" height="14" rx="7" fill="' + (GROUP_COLORS[r.group] || '#64748b') + '"></rect>' +
        '<text x="' + (bx + bw + 8) + '" y="' + (y + 15) + '">' + esc(peso(r.actual)) + '</text>' +
        '<text class="sub" x="' + (bx) + '" y="' + (y + 31) + '" font-size="10">' + pct + '% of spending</text>';
    });
    return '<svg class="chart" id="groupChart" viewBox="0 0 ' + w + ' ' + hgt + '" role="img" aria-label="Spending by group">' + s + '</svg>';
  }
  function renderAnalysis() {
    var key = view.month, m = getMonth(key), c = calc(key), h = '';
    h += lockedCard(false) + availBlock(c, key);
    h += '<div class="card"><h2>Summary &middot; ' + esc(monthLabel(key)) + '</h2>' +
      '<div class="kv"><div class="l">Opening balance<small>' + (c.autoOpening ? 'Auto: previous month balance forward' : 'Set by you') + '</small></div>' +
      '<div class="r"><span id="sumOpening">' + peso(c.opening) + '</span><button type="button" class="btn small" data-act="edit-opening">Edit</button>' +
      (c.autoOpening ? '' : '<button type="button" class="btn small" data-act="auto-opening">Auto</button>') + '</div></div>' +
      '<div class="kv"><div class="l">Total income</div><div class="r good" id="sumIncome">' + peso(c.income) + '</div></div>' +
      '<div class="kv"><div class="l">Total expenses</div><div class="r bad" id="sumExpenses">' + peso(c.expenses) + '</div></div>' +
      '<div class="kv"><div class="l">No-Touch Savings<small>' + LOCK + ' Locked deposits this month' + (c.withdrawals ? ', minus emergency withdrawals' : '') + '</small></div><div class="r"><span id="sumSavings">' + peso(c.noTouch) + '</span><button type="button" class="btn small" data-act="nt-details">Manage</button></div></div>' +
      '<div class="kv"><div class="l">Difference<small>Income minus No-Touch Savings minus expenses</small></div><div class="r ' + (c.available >= 0 ? 'good' : 'bad') + '" id="sumDiff">' + peso(c.available) + '</div></div>' +
      '<div class="kv total"><div class="l">Balance forward<small>Opening + income - No-Touch Savings - expenses</small></div><div class="r ' + (c.balanceForward >= 0 ? 'good' : 'bad') + '" id="sumBalance">' + peso(c.balanceForward) + '</div></div></div>';

    h += '<div class="section-title">Income</div><div class="row-actions"><button type="button" class="btn primary" data-act="add-income">+ Add income</button></div>';
    if (!m.income.length) h += '<div class="empty">No income entries for this month.</div>';
    m.income.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (e) {
      h += '<div class="item"><div class="item-top"><div><div class="item-name">' + esc(e.desc) + '</div><div class="desc">' + esc(dayLabel(e.date)) + '</div></div><div class="amt good">' + peso(e.amount) + '</div></div>' +
        '<div class="item-actions"><button type="button" class="btn small" data-act="edit-inc" data-id="' + esc(e.id) + '">Edit</button>' +
        '<button type="button" class="btn small danger" data-act="del-inc" data-id="' + esc(e.id) + '">Delete</button></div></div>';
    });

    var rows = groupTotals(key);
    h += '<div class="section-title">Spending by group</div><div class="card">' + chartSvg(rows) +
      '<p class="legend-note">Change which group an item belongs to from Budget &rarr; Edit.</p></div>';
    h += '<div class="card"><table><thead><tr><th>Group</th><th>Planned</th><th>Actual</th></tr></thead><tbody>' + rows.map(function (r) {
      return '<tr><td>' + esc(r.group) + '<div class="desc">' + esc(r.items.join(', ') || 'No items') + '</div></td><td>' + peso(r.planned) + '</td><td>' + peso(r.actual) + '</td></tr>';
    }).join('') + '<tr><td><b>Total</b></td><td><b>' + peso(c.planned) + '</b></td><td><b>' + peso(c.expenses) + '</b></td></tr></tbody></table></div>';
    return h;
  }

  function renderDebts() {
    var h = '', tn = sum(data.debts, function (d) { return d.needed; }), tm = sum(data.debts, function (d) { return d.min; }),
      tp = sum(data.debts, function (d) { return d.paid; }), tr = sum(data.debts, function (d) { return Math.max(0, d.needed - d.paid); });
    h += '<div class="stats two">' + stat('Total amount needed', peso(tn)) + stat('Total minimum payments', peso(tm)) + stat('Total paid', peso(tp), 'good') + stat('Total remaining', peso(tr), tr > 0 ? 'bad' : 'good') + '</div>';
    h += '<div class="row-actions"><button type="button" class="btn primary" data-act="add-debt">+ Add debt</button></div>';
    if (!data.debts.length) h += '<div class="empty">No debts recorded.</div>';
    data.debts.forEach(function (d) {
      var rem = Math.max(0, r2(d.needed - d.paid)), pct = d.needed > 0 ? Math.min(100, d.paid / d.needed * 100) : 0;
      h += '<div class="item"><div class="item-top"><div class="item-name">' + esc(d.name) + '</div><div class="amt">' + peso(d.needed) + '</div></div>' +
        '<div class="meta"><span>Minimum payment ' + peso(d.min) + '</span><span>Paid ' + peso(d.paid) + '</span></div>' +
        '<div class="meta"><span class="' + (rem > 0 ? 'bad' : 'good') + '">Remaining ' + peso(rem) + '</span><span>' + pct.toFixed(0) + '% paid</span></div>' +
        '<div class="bar"><span style="width:' + pct.toFixed(1) + '%"></span></div>' +
        '<div class="item-actions"><button type="button" class="btn small" data-act="edit-debt" data-id="' + esc(d.id) + '">Edit</button>' +
        '<button type="button" class="btn small danger" data-act="del-debt" data-id="' + esc(d.id) + '">Delete</button></div></div>';
    });
    return h;
  }

  var offlineStatus = 'Checking...';
  function renderMore() {
    return (storageOk ? '' : '<div class="banner">Storage is blocked in this browser, so nothing can be saved.</div>') +
      '<div class="card"><h2>Export</h2><div class="row-actions">' +
      '<button type="button" class="btn" data-act="export-csv">Export CSV (' + esc(monthShort(view.month)) + ')</button>' +
      '<button type="button" class="btn" data-act="export-all-csv">CSV: all expenses</button></div>' +
      '<div class="row-actions"><button type="button" class="btn primary" data-act="export-json">Export JSON backup</button></div></div>' +
      '<div class="card"><h2>Import</h2><p class="notes">Restore a JSON backup. This replaces everything currently on this phone.</p>' +
      '<button type="button" class="btn wide" data-act="import-json">Import JSON backup</button></div>' +
      '<div class="card"><h2>Data</h2><div class="row-actions"><button type="button" class="btn" data-act="sample">Load sample data</button>' +
      '<button type="button" class="btn danger" data-act="clear">Erase all data</button></div></div>' +
      '<div class="card"><h2>Privacy &amp; offline</h2><p class="notes">All data is saved only in this browser on this device (local storage). The app has no accounts, no analytics and sends nothing anywhere. After the first open it works with no internet.</p>' +
      '<div class="kv"><div class="l">Offline copy</div><div class="r" id="offlineStatus">' + esc(offlineStatus) + '</div></div>' +
      '<p class="notes">Tip: back up regularly with Export JSON. Clearing Safari website data erases the app data.</p></div>';
  }

  var scrollMemo = 0;
  function render(keepScroll) {
    var y = keepScroll ? window.scrollY : 0;
    $('#pageTitle').textContent = TITLES[view.tab];
    $('#monthBar').style.display = (view.tab === 'debts' || view.tab === 'more') ? 'none' : 'flex';
    // month select
    var sel = $('#monthSelect'), opts = '';
    var lo = addMonths(view.month, -12), hi = addMonths(view.month, 12);
    monthKeys().forEach(function (k) { if (k < lo) lo = k; if (k > hi) hi = k; });
    for (var k = lo; k <= hi; k = addMonths(k, 1)) {
      opts += '<option value="' + k + '"' + (k === view.month ? ' selected' : '') + '>' + esc(monthLabel(k)) + (data.months[k] ? '' : '') + '</option>';
    }
    sel.innerHTML = opts;
    var fn = { budget: renderBudget, expenses: renderExpenses, analysis: renderAnalysis, debts: renderDebts, more: renderMore }[view.tab];
    $('#view').innerHTML = fn();
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      var on = t.getAttribute('data-tab') === view.tab;
      t.classList.toggle('active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    window.scrollTo(0, y);
  }

  /* ---------- sheets for each entity ---------- */
  function groupOpts() { return GROUPS.map(function (g) { return { value: g, label: g }; }); }
  function itemSheet(id) {
    var key = view.month, m0 = getMonth(key), it = id ? itemById(m0, id) : null;
    openSheet({
      title: it ? 'Edit budget item' : 'Add budget item', saveLabel: it ? 'Save' : 'Add',
      fields: [
        { id: 'name', label: 'Name', type: 'text', value: it ? it.name : '', placeholder: 'e.g. Groceries' },
        { id: 'group', label: 'Group', type: 'select', options: groupOpts(), value: it ? it.group : 'Personal', hint: 'Used in Spending Analysis.' },
        { id: 'planned', label: 'Planned amount (PHP) per month', type: 'money', value: it && it.planned ? String(it.planned) : '' }
      ],
      onSave: function (v) {
        var name = v.name.trim(); if (!name) return 'Please enter a name.';
        var pl = v.planned.trim() === '' ? 0 : parseMoney(v.planned); if (pl == null) return 'Planned amount must be a number like 1,500.00.';
        var m = ensureMonth(key);
        if (it) { var t = itemById(m, id); t.name = name; t.group = v.group; t.planned = pl; }
        else m.items.push({ id: uid(), name: name, group: v.group, planned: pl });
        save(); render(true); toast(it ? 'Item updated' : 'Item added');
      }
    });
  }
  function expenseSheet(id, presetItem) {
    var key = view.month, m0 = getMonth(key), e = id ? m0.expenses.filter(function (x) { return x.id === id; })[0] : null;
    var today = todayStr(), defDate = today.slice(0, 7) === key ? today : key + '-01';
    openSheet({
      title: e ? 'Edit expense' : 'Add expense', saveLabel: e ? 'Save' : 'Add',
      fields: [
        { id: 'date', label: 'Date', type: 'date', value: e ? e.date : defDate, min: key + '-01', max: key + '-' + pad2(daysIn(key)) },
        { id: 'desc', label: 'Description', type: 'text', value: e ? e.desc : '', placeholder: 'e.g. Weekly market run', max: 120 },
        { id: 'item', label: 'Category', type: 'select', options: itemOptions(m0, true), value: e ? (e.itemId || '') : (presetItem || (view.filter && view.filter !== '__unc' ? view.filter : '')) },
        { id: 'amount', label: 'Amount (PHP)', type: 'money', value: e ? String(e.amount) : '' }
      ],
      onSave: function (v) {
        if (!validDate(v.date)) return 'Please choose a date.';
        if (v.date.slice(0, 7) !== key) return 'Pick a date in ' + monthLabel(key) + '. Use the month selector to switch months.';
        var amt = parseMoney(v.amount); if (amt == null || amt <= 0) return 'Enter an amount greater than 0, like 1,250.50.';
        var m = ensureMonth(key), itemId = v.item || null;
        if (e) { var t = m.expenses.filter(function (x) { return x.id === id; })[0]; t.date = v.date; t.desc = v.desc.trim(); t.itemId = itemId; t.amount = amt; }
        else m.expenses.push({ id: uid(), date: v.date, desc: v.desc.trim(), itemId: itemId, amount: amt });
        save(); render(true); toast(e ? 'Expense updated' : 'Expense added');
      }
    });
  }
  function incomeSheet(id) {
    var key = view.month, m0 = getMonth(key), e = id ? m0.income.filter(function (x) { return x.id === id; })[0] : null;
    var today = todayStr(), defDate = today.slice(0, 7) === key ? today : key + '-01';
    openSheet({
      title: e ? 'Edit income' : 'Add income', saveLabel: e ? 'Save' : 'Add',
      fields: [
        { id: 'date', label: 'Date', type: 'date', value: e ? e.date : defDate, min: key + '-01', max: key + '-' + pad2(daysIn(key)) },
        { id: 'desc', label: 'Description', type: 'text', value: e ? e.desc : '', placeholder: 'e.g. Salary', max: 120 },
        { id: 'amount', label: 'Amount (PHP)', type: 'money', value: e ? String(e.amount) : '' }
      ],
      onSave: function (v) {
        if (!validDate(v.date)) return 'Please choose a date.';
        if (v.date.slice(0, 7) !== key) return 'Pick a date in ' + monthLabel(key) + '.';
        var amt = parseMoney(v.amount); if (amt == null || amt <= 0) return 'Enter an amount greater than 0.';
        var m = ensureMonth(key), desc = v.desc.trim() || 'Income';
        if (e) { var t = m.income.filter(function (x) { return x.id === id; })[0]; t.date = v.date; t.desc = desc; t.amount = amt; }
        else m.income.push({ id: uid(), date: v.date, desc: desc, amount: amt });
        save(); render(true); toast(e ? 'Income updated' : 'Income added');
      }
    });
  }
  function amountSheet(title, label, current, allowNeg, hint, apply) {
    openSheet({
      title: title, fields: [{ id: 'amount', label: label, type: 'money', value: String(current), mode: allowNeg ? 'text' : 'decimal', hint: hint }],
      onSave: function (v) {
        var n = v.amount.trim() === '' ? 0 : parseMoney(v.amount, allowNeg);
        if (n == null) return 'Enter a valid amount like 5,000.00' + (allowNeg ? ' (a minus sign is allowed).' : '.');
        apply(n); save(); render(true); toast('Saved');
      }
    });
  }
  function debtSheet(id) {
    var d = id ? data.debts.filter(function (x) { return x.id === id; })[0] : null;
    openSheet({
      title: d ? 'Edit debt' : 'Add debt', saveLabel: d ? 'Save' : 'Add',
      fields: [
        { id: 'name', label: 'Debt name', type: 'text', value: d ? d.name : '', placeholder: 'e.g. Credit card' },
        { id: 'needed', label: 'Amount needed (PHP)', type: 'money', value: d ? String(d.needed) : '' },
        { id: 'min', label: 'Minimum payment (PHP)', type: 'money', value: d ? String(d.min) : '' },
        { id: 'paid', label: 'Amount paid so far (optional)', type: 'money', value: d && d.paid ? String(d.paid) : '', hint: 'Remaining = amount needed minus paid.' }
      ],
      onSave: function (v) {
        var name = v.name.trim(); if (!name) return 'Please enter a debt name.';
        var needed = parseMoney(v.needed); if (needed == null) return 'Amount needed must be a number like 25,000.';
        var min = v.min.trim() === '' ? 0 : parseMoney(v.min); if (min == null) return 'Minimum payment must be a number.';
        var paid = v.paid.trim() === '' ? 0 : parseMoney(v.paid); if (paid == null) return 'Amount paid must be a number.';
        if (d) { d.name = name; d.needed = needed; d.min = min; d.paid = paid; }
        else data.debts.push({ id: uid(), name: name, needed: needed, min: min, paid: paid });
        save(); render(true); toast(d ? 'Debt updated' : 'Debt added');
      }
    });
  }

  function depositSheet(id) {
    var key = view.month, d = id ? arr(getMonth(key).deposits).filter(function (x) { return x.id === id; })[0] : null;
    var today = todayStr(), defDate = today.slice(0, 7) === key ? today : key + '-01';
    openSheet({
      title: d ? 'Edit deposit' : 'Add No-Touch deposit', saveLabel: d ? 'Save' : 'Add',
      intro: 'Money moved into No-Touch Savings. It is locked and not available to spend.',
      fields: [
        { id: 'date', label: 'Date', type: 'date', value: d ? d.date : defDate, min: key + '-01', max: key + '-' + pad2(daysIn(key)) },
        { id: 'note', label: 'Note', type: 'text', value: d ? d.note : '', placeholder: 'e.g. Payday savings', max: 120 },
        { id: 'amount', label: 'Amount (PHP)', type: 'money', value: d ? String(d.amount) : '' }
      ],
      onSave: function (v) {
        if (!validDate(v.date)) return 'Please choose a date.';
        if (v.date.slice(0, 7) !== key) return 'Pick a date in ' + monthLabel(key) + '.';
        var amt = parseMoney(v.amount); if (amt == null || amt <= 0) return 'Enter an amount greater than 0.';
        var m = ensureMonth(key); if (!m.deposits) m.deposits = [];
        if (d) { var t = m.deposits.filter(function (x) { return x.id === id; })[0]; t.date = v.date; t.note = v.note.trim(); t.amount = amt; }
        else m.deposits.push({ id: uid(), date: v.date, note: v.note.trim(), amount: amt });
        save(); render(true); toast(d ? 'Deposit updated' : 'Deposit locked in');
      }
    });
  }
  function withdrawDialog() {
    var key = view.month, locked = lockedTotal();
    var today = todayStr(), defDate = today.slice(0, 7) === key ? today : key + '-01';
    var w = document.createElement('div');
    w.className = 'dialog-wrap'; w.id = 'wdWrap';
    w.innerHTML = '<div class="dialog wd-dialog" role="alertdialog" aria-modal="true" aria-label="Emergency withdrawal"><h2 class="bad">Emergency withdrawal</h2>' +
      '<p>This takes money out of No-Touch Savings (' + peso(locked) + ' locked). Use it only for a real emergency. It is recorded in the history and shown in red.</p>' +
      '<div class="field"><label for="wd_date">Date</label><input id="wd_date" type="date" value="' + defDate + '" min="' + key + '-01" max="' + key + '-' + pad2(daysIn(key)) + '" /></div>' +
      '<div class="field"><label for="wd_amount">Amount (PHP)</label><input id="wd_amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" /></div>' +
      '<div class="field"><label for="wd_reason">Reason (required)</label><input id="wd_reason" type="text" maxlength="200" autocomplete="off" placeholder="e.g. Hospital bill" /></div>' +
      '<div class="field"><label for="wd_confirm">Type WITHDRAW to confirm</label><input id="wd_confirm" type="text" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" /></div>' +
      '<p class="form-error" id="wdError" role="alert"></p>' +
      '<div class="btns"><button type="button" class="btn" data-wd="no">Cancel</button><button type="button" class="btn danger" data-wd="yes" id="wdGo">Withdraw</button></div></div>';
    document.body.appendChild(w);
    w.addEventListener('click', function (e) {
      var b = e.target.closest('[data-wd]');
      if (!b) return;
      if (b.getAttribute('data-wd') === 'no') { w.remove(); return; }
      var err = $('#wdError', w), dt = $('#wd_date', w).value, amt = parseMoney($('#wd_amount', w).value), reason = $('#wd_reason', w).value.trim(), conf = $('#wd_confirm', w).value.trim();
      if (!validDate(dt) || dt.slice(0, 7) !== key) { err.textContent = 'Pick a date in ' + monthLabel(key) + '.'; return; }
      if (amt == null || amt <= 0) { err.textContent = 'Enter an amount greater than 0.'; return; }
      if (amt > locked + 0.004) { err.textContent = 'Only ' + peso(locked) + ' is locked. Enter that amount or less.'; return; }
      if (!reason) { err.textContent = 'Please write a reason.'; return; }
      if (conf !== 'WITHDRAW') { err.textContent = 'Type WITHDRAW (capital letters) to confirm.'; return; }
      data.noTouch.withdrawals.push({ id: uid(), date: dt, amount: amt, reason: reason });
      w.remove(); save(); render(true); toast('Emergency withdrawal recorded');
    });
  }

  /* ---------- sample data, copy month ---------- */
  function loadSample() {
    var cur = todayStr().slice(0, 7), months = {};
    var planned = [12000, 1500, 3500, 600, 800, 200, 999, 1699, 1500, 1500, 1200, 9000, 3000, 4000, 3000];
    [-2, -1, 0].forEach(function (off, mi) {
      var key = addMonths(cur, off), items = defaultItems(), dim = daysIn(key);
      items.forEach(function (it, i) { it.planned = planned[i]; });
      function dt(d) { return key + '-' + pad2(Math.min(d, dim)); }
      var spend = [
        [1, 'Condo rent', 0, 12000], [3, 'Health insurance premium', 1, 1500], [5, 'Meralco bill', 2, 3200 + mi * 250], [6, 'Water bill', 3, 540 + mi * 20],
        [7, 'LPG refill', 4, 780], [8, 'Garbage collection', 5, 200], [9, 'Phone plan', 6, 999], [10, 'Fiber internet', 7, 1699],
        [11, 'Groceries - week 1', 11, 2400 + mi * 150], [12, 'Gym membership', 9, 1500], [14, 'Haircut and toiletries', 10, 1350 - mi * 100],
        [15, 'Jollibee and Mang Inasal', 12, 1100 + mi * 300], [16, 'Groceries - week 2', 11, 2650], [17, 'T-shirts', 8, 1800 - mi * 400],
        [20, 'Personal loan payment', 13, 4000], [21, 'Groceries - week 3', 11, 2300 + mi * 100], [22, 'Credit card payment', 14, 3000 + mi * 500],
        [24, 'Dinner with friends', 12, 1500 + mi * 200], [27, 'Groceries - week 4', 11, 2500]
      ];
      var maxDay = mi === 2 ? Math.max(1, +todayStr().slice(8, 10)) : 31;
      months[key] = {
        opening: mi === 0 ? 8000 : null, savings: 0, items: items, ntPlanned: 3000 + mi * 500,
        deposits: [{ id: uid(), date: dt(16), note: 'Payday savings', amount: 3000 + mi * 500 }],
        income: [{ id: uid(), date: dt(1), desc: 'Salary (1st half)', amount: 25000 }, { id: uid(), date: dt(16), desc: 'Salary (2nd half)', amount: 25000 }].concat(mi === 1 ? [{ id: uid(), date: dt(12), desc: 'Freelance project', amount: 5000 }] : []),
        expenses: spend.filter(function (s) { return s[0] <= maxDay; }).map(function (s) { return { id: uid(), date: dt(s[0]), desc: s[1], itemId: items[s[2]].id, amount: s[3] }; })
      };
    });
    data = { v: 2, months: months, debts: [
      { id: uid(), name: 'Personal loan (bank)', needed: 60000, min: 4000, paid: 12000 },
      { id: uid(), name: 'Credit card (BDO)', needed: 25000, min: 2500, paid: 5000 },
      { id: uid(), name: 'Appliance installment', needed: 18000, min: 1500, paid: 0 }
    ], noTouch: { goal: 50000, withdrawals: [] } };
    view.month = cur; view.filter = '';
    save(); render(); toast('Sample data loaded');
  }
  function copyFromPrev() {
    var key = view.month, pk = prevKey(key); if (!pk) return;
    var m = data.months[key], hasData = m && (m.expenses.length || m.income.length || m.items.some(function (i) { return i.planned > 0; }));
    function doCopy() {
      var src = data.months[pk], dst = ensureMonth(key), nameMap = {};
      var oldItems = dst.items.slice();
      dst.items = src.items.map(function (i) { var n = { id: uid(), name: i.name, group: i.group, planned: i.planned }; nameMap[i.name] = n.id; return n; });
      var oldById = {}; oldItems.forEach(function (i) { oldById[i.id] = i.name; });
      dst.expenses.forEach(function (e) { e.itemId = (e.itemId && oldById[e.itemId] && nameMap[oldById[e.itemId]]) || null; });
      var dim = daysIn(key);
      dst.income = src.income.map(function (e) { return { id: uid(), date: key + '-' + pad2(Math.min(+e.date.slice(8, 10), dim)), desc: e.desc, amount: e.amount }; });
      dst.ntPlanned = src.ntPlanned || 0;
      view.filter = '';
      save(); render(true); toast('Copied from ' + monthShort(pk));
    }
    if (hasData) confirmBox('Copy from ' + monthShort(pk) + '?', 'This replaces this month\'s budget items and income with last month\'s. Expenses you already entered are kept.', 'Copy', doCopy);
    else doCopy();
  }

  /* ---------- export / import ---------- */
  function csvCell(v) { v = String(v == null ? '' : v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function csvRows(rows) { return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    try {
      if (navigator.standalone && navigator.canShare && window.File) {
        var f = new File([blob], name, { type: type });
        if (navigator.canShare({ files: [f] })) { navigator.share({ files: [f], title: name }).catch(function () {}); return; }
      }
    } catch (e) { /* fall back to link download */ }
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    toast('Exported ' + name);
  }
  function exportCsv() {
    var key = view.month, m = getMonth(key), c = calc(key), rows = [];
    rows.push(['Monthly Budget Review', monthLabel(key), 'PHP']); rows.push([]);
    rows.push(['SUMMARY']); rows.push(['Opening balance', c.opening]); rows.push(['Total income', c.income]); rows.push(['Total expenses', c.expenses]);
    rows.push(['No-Touch Savings (locked this month)', c.noTouch]); rows.push(['No-Touch deposits', c.deposits]);
    if (c.withdrawals) rows.push(['Emergency withdrawals', c.withdrawals]);
    rows.push(['Difference', c.available]); rows.push(['Available to spend', c.available]); rows.push(['Balance forward', c.balanceForward]);
    rows.push(['No-Touch Savings locked (all months)', lockedTotal()]); rows.push([]);
    rows.push(['NO-TOUCH DEPOSITS']); rows.push(['Date', 'Note', 'Amount']);
    arr(m.deposits).forEach(function (x) { rows.push([x.date, x.note, x.amount]); }); rows.push([]);
    rows.push(['MONTHLY BUDGET']); rows.push(['Item', 'Group', 'Planned', 'Actual', 'Planned minus actual']);
    m.items.forEach(function (i) { var a = c.by[i.id] || 0; rows.push([i.name, i.group, i.planned, a, r2(i.planned - a)]); });
    if (c.uncategorized) rows.push(['Uncategorized', 'Other', 0, c.uncategorized, r2(-c.uncategorized)]);
    rows.push(['Total', '', c.planned, c.expenses, r2(c.planned - c.expenses)]); rows.push([]);
    rows.push(['EXPENSES']); rows.push(['Date', 'Description', 'Category', 'Amount']);
    m.expenses.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (e) { var it = itemById(m, e.itemId); rows.push([e.date, e.desc, it ? it.name : 'Uncategorized', e.amount]); });
    rows.push([]); rows.push(['INCOME']); rows.push(['Date', 'Description', 'Amount']);
    m.income.forEach(function (e) { rows.push([e.date, e.desc, e.amount]); });
    rows.push([]); rows.push(['SPENDING BY GROUP']); rows.push(['Group', 'Planned', 'Actual']);
    groupTotals(key).forEach(function (g) { rows.push([g.group, g.planned, g.actual]); });
    rows.push([]); rows.push(['DEBTS']); rows.push(['Debt', 'Amount needed', 'Minimum payment', 'Paid', 'Remaining']);
    data.debts.forEach(function (d) { rows.push([d.name, d.needed, d.min, d.paid, Math.max(0, r2(d.needed - d.paid))]); });
    download('budget-' + key + '.csv', '\ufeff' + csvRows(rows), 'text/csv;charset=utf-8');
  }
  function exportAllCsv() {
    var rows = [['Month', 'Date', 'Description', 'Category', 'Amount']];
    monthKeys().forEach(function (k) {
      var m = data.months[k];
      m.expenses.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (e) { var it = itemById(m, e.itemId); rows.push([k, e.date, e.desc, it ? it.name : 'Uncategorized', e.amount]); });
    });
    download('budget-all-expenses.csv', '\ufeff' + csvRows(rows), 'text/csv;charset=utf-8');
  }
  function exportJson() {
    download('budget-backup-' + todayStr() + '.json', JSON.stringify(data, null, 2), 'application/json');
  }

  /* ---------- events ---------- */
  function findExp(id) { var m = getMonth(view.month); return m.expenses.filter(function (x) { return x.id === id; })[0]; }
  document.addEventListener('click', function (ev) {
    var sb = ev.target.closest('[data-sheet]');
    if (sb) { if (sb.getAttribute('data-sheet') === 'save') sheetSave(); else closeSheet(); return; }
    var b = ev.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act'), id = b.getAttribute('data-id'), key = view.month;
    switch (act) {
      case 'tab': view.tab = b.getAttribute('data-tab'); render(); break;
      case 'month-prev': view.month = addMonths(view.month, -1); render(); break;
      case 'month-next': view.month = addMonths(view.month, 1); render(); break;
      case 'add-item': itemSheet(null); break;
      case 'edit-item': itemSheet(id); break;
      case 'del-item': {
        var it = itemById(getMonth(key), id); if (!it) break;
        var n = getMonth(key).expenses.filter(function (e) { return e.itemId === id; }).length;
        confirmBox('Delete "' + it.name + '"?', n ? n + ' expense' + (n > 1 ? 's' : '') + ' in this category will become Uncategorized.' : 'This removes the item from ' + monthLabel(key) + '.', 'Delete', function () {
          var m = ensureMonth(key); m.items = m.items.filter(function (x) { return x.id !== id; });
          m.expenses.forEach(function (e) { if (e.itemId === id) e.itemId = null; });
          save(); render(true); toast('Item deleted');
        });
        break;
      }
      case 'add-exp-for': expenseSheet(null, id); break;
      case 'copy-prev': copyFromPrev(); break;
      case 'add-expense': expenseSheet(null); break;
      case 'edit-exp': expenseSheet(id); break;
      case 'del-exp': {
        var e = findExp(id); if (!e) break;
        confirmBox('Delete this expense?', (e.desc || 'Expense') + ' - ' + peso(e.amount), 'Delete', function () {
          var m = ensureMonth(key); m.expenses = m.expenses.filter(function (x) { return x.id !== id; }); save(); render(true); toast('Expense deleted');
        });
        break;
      }
      case 'add-income': incomeSheet(null); break;
      case 'edit-inc': incomeSheet(id); break;
      case 'del-inc': {
        var inc = getMonth(key).income.filter(function (x) { return x.id === id; })[0]; if (!inc) break;
        confirmBox('Delete this income?', inc.desc + ' - ' + peso(inc.amount), 'Delete', function () {
          var m = ensureMonth(key); m.income = m.income.filter(function (x) { return x.id !== id; }); save(); render(true); toast('Income deleted');
        });
        break;
      }
      case 'edit-opening':
        amountSheet('Opening balance', 'Opening balance (PHP)', calc(key).opening, true, 'Overrides the automatic carry-over from last month. Tap Auto to go back.', function (n) { ensureMonth(key).opening = n; });
        break;
      case 'auto-opening': ensureMonth(key).opening = null; save(); render(true); toast('Opening balance set to automatic'); break;
      case 'nt-plan':
        amountSheet('Planned No-Touch deposit', 'Planned deposit for ' + monthLabel(key) + ' (PHP)', getMonth(key).ntPlanned || '', false, 'How much you plan to lock away this month.', function (n) { ensureMonth(key).ntPlanned = n; });
        break;
      case 'nt-add': depositSheet(null); break;
      case 'nt-edit': depositSheet(id); break;
      case 'nt-del': {
        var dep = arr(getMonth(key).deposits).filter(function (x) { return x.id === id; })[0]; if (!dep) break;
        confirmBox('Delete this deposit?', (dep.note || 'Deposit') + ' - ' + peso(dep.amount) + '. The locked total will go down.', 'Delete', function () {
          var m = ensureMonth(key); m.deposits = arr(m.deposits).filter(function (x) { return x.id !== id; }); save(); render(true); toast('Deposit deleted');
        });
        break;
      }
      case 'nt-goal':
        amountSheet('Savings goal', 'Goal for No-Touch Savings (PHP)', data.noTouch.goal || '', false, 'Optional. Enter 0 to remove the goal.', function (n) { data.noTouch.goal = n; });
        break;
      case 'nt-details': view.tab = 'budget'; render(); setTimeout(function () { var el = $('#ntMonth'); if (el) el.scrollIntoView({ block: 'start' }); }, 0); break;
      case 'nt-withdraw': withdrawDialog(); break;
      case 'wd-del': {
        var wd = data.noTouch.withdrawals.filter(function (x) { return x.id === id; })[0]; if (!wd) break;
        confirmBox('Delete this withdrawal record?', 'The ' + peso(wd.amount) + ' goes back into No-Touch Savings.', 'Delete', function () {
          data.noTouch.withdrawals = data.noTouch.withdrawals.filter(function (x) { return x.id !== id; }); save(); render(true); toast('Withdrawal record deleted');
        });
        break;
      }
      case 'add-debt': debtSheet(null); break;
      case 'edit-debt': debtSheet(id); break;
      case 'del-debt': {
        var d = data.debts.filter(function (x) { return x.id === id; })[0]; if (!d) break;
        confirmBox('Delete "' + d.name + '"?', 'This removes the debt from the tracker.', 'Delete', function () {
          data.debts = data.debts.filter(function (x) { return x.id !== id; }); save(); render(true); toast('Debt deleted');
        });
        break;
      }
      case 'export-csv': exportCsv(); break;
      case 'export-all-csv': exportAllCsv(); break;
      case 'export-json': exportJson(); break;
      case 'import-json': $('#importFile').click(); break;
      case 'sample':
        if (isEmptyAll()) loadSample();
        else confirmBox('Load sample data?', 'This replaces everything currently saved on this phone with example data.', 'Replace', loadSample);
        break;
      case 'clear':
        confirmBox('Erase all data?', 'All months, expenses, income and debts on this phone will be deleted. Export a backup first if unsure.', 'Erase', function () {
          data = emptyData(); view.filter = ''; save(); render(); toast('All data erased');
        });
        break;
    }
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.id === 'monthSelect') { view.month = t.value; render(); }
    else if (t.id === 'filterSelect') { view.filter = t.value; render(); }
    else if (t.id === 'importFile') {
      var f = t.files && t.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var parsed;
        try { parsed = sanitize(JSON.parse(String(rd.result))); } catch (e) { toast('Import failed: ' + (e && e.message ? e.message : 'invalid file')); t.value = ''; return; }
        confirmBox('Import this backup?', 'This replaces everything currently on this phone (' + Object.keys(parsed.months).length + ' month(s), ' + parsed.debts.length + ' debt(s) in the file).', 'Import', function () {
          data = parsed; view.filter = ''; save(); render(); toast('Backup imported');
        });
        t.value = '';
      };
      rd.onerror = function () { toast('Could not read that file'); };
      rd.readAsText(f);
    }
  });

  /* ---------- start ---------- */
  try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); } catch (e) { storageOk = false; }
  data = load();
  if (monthKeys().length) {
    var ks = monthKeys(), cur = todayStr().slice(0, 7);
    if (!data.months[cur]) { /* stay on the current month; it is created on first edit */ }
    if (ks.indexOf(cur) < 0 && ks[ks.length - 1] > cur) view.month = ks[ks.length - 1];
  }
  render();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* optional */ }

  function setOffline(t) { offlineStatus = t; var el = $('#offlineStatus'); if (el) el.textContent = t; }
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; })
        .then(function () { return caches.keys(); })
        .then(function (ks) { setOffline(ks.length ? 'Ready (works without internet)' : 'Not ready yet'); })
        .catch(function () { setOffline('Not available in this browser'); });
    });
  } else setOffline(/^https?:$/.test(location.protocol) ? 'Not available in this browser' : 'Running from a local file');
  window.__budget = { calc: calc, locked: lockedTotal, get data() { return data; } };
})();
