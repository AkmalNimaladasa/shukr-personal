// Feature: budget-pro — detailed monthly budget at /budget: income sources, envelope categories with limits and
// rollovers, transactions (recurring, notes), savings goals, interest-free debt tracker (snowball/avalanche),
// bills & subscriptions with a once-only push the day before due, sadaqah goal, insights, CSV export,
// Islamic 50/30/20 template, one-shot read-only import from the older /wealth budget (wealth_* tables).
module.exports = function budgetPro(ctx) {
  const { app, q, auth, wrap, todayFor } = ctx;
  const DEFAULT_CATS = [
    ['Sadaqah and Zakat', 'savings', 'heart'], ['Family support', 'needs', 'users'], ['Rent/Housing', 'needs', 'home'], ['Food', 'needs', 'leaf'],
    ['Transport', 'needs', 'route'], ['Utilities', 'needs', 'bulb'], ['Education', 'needs', 'cap'], ['Health', 'needs', 'shield'],
    ['Debt repayment', 'needs', 'scale'], ['Savings', 'savings', 'wallet'], ['Hajj/Umrah fund', 'savings', 'kaaba'], ['Entertainment', 'wants', 'smile'], ['Other', 'wants', 'tag']];
  // Islamic 50/30/20-style split inside each group (weights sum to 1 per group)
  const TEMPLATE = { needs: { 'Rent/Housing': .40, Food: .22, Transport: .10, Utilities: .08, 'Family support': .08, Health: .05, Education: .04, 'Debt repayment': .03 },
    wants: { Entertainment: .5, Other: .5 }, savings: { Savings: .45, 'Sadaqah and Zakat': .30, 'Hajj/Umrah fund': .25 } };
  const SPLIT = { needs: .5, wants: .3, savings: .2 };
  const GROUPS = ['needs', 'wants', 'savings'];
  const ICONS = new Set(['heart', 'users', 'home', 'leaf', 'route', 'bulb', 'cap', 'shield', 'scale', 'wallet', 'kaaba', 'smile', 'tag', 'gift', 'bag', 'phone', 'book', 'coin', 'star']);
  const SQL = [
    `CREATE TABLE IF NOT EXISTS bgp_settings (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, currency TEXT NOT NULL DEFAULT 'USD', sadaqah_goal NUMERIC NOT NULL DEFAULT 0, imported BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS bgp_income (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, amount NUMERIC NOT NULL, active BOOLEAN NOT NULL DEFAULT true)`,
    `CREATE TABLE IF NOT EXISTS bgp_cats (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, grp TEXT NOT NULL DEFAULT 'needs', lim NUMERIC NOT NULL DEFAULT 0, rollover BOOLEAN NOT NULL DEFAULT false, icon TEXT NOT NULL DEFAULT 'tag', sort INT NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS bgp_tx (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, day DATE NOT NULL, amount NUMERIC NOT NULL, kind TEXT NOT NULL DEFAULT 'expense', cat_id INT, note TEXT, recurring BOOLEAN NOT NULL DEFAULT false, recur_of INT, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE INDEX IF NOT EXISTS bgp_tx_user_day ON bgp_tx(user_id, day)`,
    `CREATE TABLE IF NOT EXISTS bgp_goals (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, target NUMERIC NOT NULL, saved NUMERIC NOT NULL DEFAULT 0, target_date DATE, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS bgp_debts (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, balance NUMERIC NOT NULL, min_payment NUMERIC NOT NULL DEFAULT 0, rate NUMERIC NOT NULL DEFAULT 0, lender TEXT, created_at TIMESTAMPTZ DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS bgp_bills (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, amount NUMERIC NOT NULL, kind TEXT NOT NULL DEFAULT 'bill', cycle TEXT NOT NULL DEFAULT 'monthly', due_day INT NOT NULL, due_month INT, cat_id INT, remind BOOLEAN NOT NULL DEFAULT true, pushed_for TEXT, active BOOLEAN NOT NULL DEFAULT true)`
  ];
  let ready;
  const ensure = () => ready || (ready = SQL.reduce((p, s) => p.then(() => q(s)), Promise.resolve()).catch(e => { ready = null; throw e; }));
  ctx.budgetProReady = ensure;

  const rows = async (s, p) => (await q(s, p)).rows;
  const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : null; };
  const str = (v, n) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, n);
  const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
  const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
  const shiftMonth = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const daysIn = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
  const r2 = n => Math.round((+n || 0) * 100) / 100;
  const fail = (res, code, error) => res.status(code).json({ error });
  const premium = async u => { try { return ctx.isPremium ? !!(await ctx.isPremium(u)) : false; } catch { return false; } };

  async function settings(uid) {
    let s = (await rows('SELECT currency, sadaqah_goal::float sadaqah_goal, imported FROM bgp_settings WHERE user_id=$1', [uid]))[0];
    if (!s) {
      await q('INSERT INTO bgp_settings(user_id) VALUES($1) ON CONFLICT DO NOTHING', [uid]);
      const n = (await rows('SELECT count(*)::int n FROM bgp_cats WHERE user_id=$1', [uid]))[0].n;
      if (!n) for (let i = 0; i < DEFAULT_CATS.length; i++) await q('INSERT INTO bgp_cats(user_id,name,grp,icon,sort) VALUES($1,$2,$3,$4,$5)', [uid, DEFAULT_CATS[i][0], DEFAULT_CATS[i][1], DEFAULT_CATS[i][2], i]);
      s = { currency: 'USD', sadaqah_goal: 0, imported: false };
    }
    return s;
  }

  // Recurring transactions: the latest recurring copy of each series is carried into later months (up to today).
  async function materialise(uid, month, today) {
    const thisMonth = today.slice(0, 7); if (month > thisMonth) return;
    const from = month + '-01', lastDay = month === thisMonth ? +today.slice(8) : daysIn(month);
    const src = await rows(`SELECT DISTINCT ON (COALESCE(recur_of,id)) id, COALESCE(recur_of,id) series, to_char(day,'YYYY-MM-DD') d, amount, kind, cat_id, note, recurring
      FROM bgp_tx WHERE user_id=$1 AND day < $2 AND (recurring OR recur_of IS NOT NULL) ORDER BY COALESCE(recur_of,id), day DESC, id DESC`, [uid, from]);
    for (const t of src) {
      if (!t.recurring) continue;
      const dom = Math.min(+t.d.slice(8), daysIn(month)); if (dom > lastDay) continue;
      const have = await rows(`SELECT 1 FROM bgp_tx WHERE user_id=$1 AND COALESCE(recur_of,id)=$2 AND to_char(day,'YYYY-MM')=$3 LIMIT 1`, [uid, t.series, month]);
      if (!have.length) await q('INSERT INTO bgp_tx(user_id,day,amount,kind,cat_id,note,recurring,recur_of) VALUES($1,$2,$3,$4,$5,$6,true,$7)', [uid, `${month}-${String(dom).padStart(2, '0')}`, t.amount, t.kind, t.cat_id, t.note, t.series]);
    }
  }

  const nextDue = (b, today) => { // next due date (>= today) for a bill
    const y = +today.slice(0, 4), m = +today.slice(5, 7);
    const mk = (yy, mm) => { const dim = new Date(Date.UTC(yy, mm, 0)).getUTCDate(); return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(b.due_day, dim)).padStart(2, '0')}`; };
    if (b.cycle === 'yearly') { let d = mk(y, b.due_month || 1); if (d < today) d = mk(y + 1, b.due_month || 1); return d; }
    let d = mk(y, m); if (d < today) d = m === 12 ? mk(y + 1, 1) : mk(y, m + 1); return d;
  };

  function payoffPlan(debts, extra, method) {
    const list = debts.map(d => ({ id: d.id, name: d.name, bal: +d.balance, min: +d.min_payment, rate: +d.rate || 0 })).filter(d => d.bal > 0);
    list.sort(method === 'avalanche' ? (a, b) => b.rate - a.rate || a.bal - b.bal : (a, b) => a.bal - b.bal || b.rate - a.rate);
    const order = list.map(d => d.id), done = {}; let month = 0;
    const budget = list.reduce((s, d) => s + d.min, 0) + extra;
    if (budget <= 0) return { order, months: null, payoff: {} };
    while (list.some(d => d.bal > 0.005) && month < 600) {
      month++; let pool = budget;
      for (const d of list) if (d.bal > 0) d.bal += d.bal * d.rate / 1200; // any fee/markup the lender charges
      for (const d of list) if (d.bal > 0) { const p = Math.min(d.min, d.bal, pool); d.bal -= p; pool -= p; }
      for (const d of list) if (d.bal > 0 && pool > 0) { const p = Math.min(d.bal, pool); d.bal -= p; pool -= p; }
      for (const d of list) if (d.bal <= 0.005 && !done[d.id]) done[d.id] = month;
    }
    return { order, months: month >= 600 ? null : month, payoff: done };
  }

  async function state(user, month, opts = {}) {
    await ensure(); const uid = user.id, today = todayFor(user), thisMonth = today.slice(0, 7);
    month = isMonth(month) ? month : thisMonth;
    const st = await settings(uid);
    await materialise(uid, month, today);
    const pro = await premium(user);
    const from = month + '-01', to = shiftMonth(month, 1) + '-01', pm = shiftMonth(month, -1);
    const cats = await rows('SELECT id, name, grp, lim::float lim, rollover, icon, sort FROM bgp_cats WHERE user_id=$1 ORDER BY sort, id', [uid]);
    const income = await rows('SELECT id, name, amount::float amount, active FROM bgp_income WHERE user_id=$1 ORDER BY id', [uid]);
    const tx = await rows(`SELECT id, to_char(day,'YYYY-MM-DD') AS day, amount::float amount, kind, cat_id, note, recurring, recur_of FROM bgp_tx WHERE user_id=$1 AND day >= $2 AND day < $3 ORDER BY day DESC, id DESC LIMIT 2000`, [uid, from, to]);
    const prevBy = Object.fromEntries((await rows(`SELECT cat_id, sum(amount)::float v FROM bgp_tx WHERE user_id=$1 AND kind='expense' AND day >= $2 AND day < $3 GROUP BY cat_id`, [uid, pm + '-01', from])).map(r => [r.cat_id, r.v]));
    const hist = shiftMonth(month, pro ? -11 : -5);
    const flowRows = await rows(`SELECT to_char(day,'YYYY-MM') m, COALESCE(sum(amount) FILTER (WHERE kind='income'),0)::float inc, COALESCE(sum(amount) FILTER (WHERE kind='expense'),0)::float exp FROM bgp_tx WHERE user_id=$1 AND day >= $2 AND day < $3 GROUP BY 1`, [uid, hist + '-01', to]);
    const flowBy = Object.fromEntries(flowRows.map(r => [r.m, r]));
    const flow = []; for (let m = hist; m <= month; m = shiftMonth(m, 1)) flow.push({ m, inc: r2(flowBy[m]?.inc), exp: r2(flowBy[m]?.exp) });
    const spentBy = {}, daily = Array(daysIn(month)).fill(0), dailyIn = Array(daysIn(month)).fill(0); let spent = 0, earned = 0;
    for (const t of tx) { const i = +t.day.slice(8) - 1; if (t.kind === 'income') { earned += t.amount; dailyIn[i] += t.amount; } else { spent += t.amount; spentBy[t.cat_id] = (spentBy[t.cat_id] || 0) + t.amount; daily[i] += t.amount; } }
    const planned = income.filter(i => i.active).reduce((s, i) => s + i.amount, 0);
    const envelopes = cats.map(c => { const carry = c.rollover ? Math.max(0, c.lim - (prevBy[c.id] || 0)) : 0, avail = c.lim + carry, sp = r2(spentBy[c.id]);
      return { ...c, carry: r2(carry), available: r2(avail), spent: sp, left: r2(avail - sp), prev: r2(prevBy[c.id]), over: avail > 0 && sp > avail }; });
    const uncat = r2(spentBy.null || spentBy[undefined] || 0);
    const groups = Object.fromEntries(GROUPS.map(g => [g, { limit: r2(envelopes.filter(e => e.grp === g).reduce((s, e) => s + e.lim, 0)), spent: r2(envelopes.filter(e => e.grp === g).reduce((s, e) => s + e.spent, 0)) }]));
    const sadCat = cats.find(c => /^sadaqah/i.test(c.name));
    const sadaqah = r2(sadCat ? spentBy[sadCat.id] || 0 : 0);
    const goals = (await rows(`SELECT id, name, target::float target, saved::float saved, to_char(target_date,'YYYY-MM-DD') target_date FROM bgp_goals WHERE user_id=$1 ORDER BY id`, [uid])).map(g => {
      let perMonth = null; if (g.target_date && g.saved < g.target) { const ms = Math.max(1, (+g.target_date.slice(0, 4) - +today.slice(0, 4)) * 12 + (+g.target_date.slice(5, 7) - +today.slice(5, 7))); perMonth = r2((g.target - g.saved) / ms); }
      return { ...g, pct: g.target > 0 ? Math.min(100, Math.round(g.saved / g.target * 100)) : 0, perMonth }; });
    const debts = await rows('SELECT id, name, balance::float balance, min_payment::float min_payment, rate::float rate, lender FROM bgp_debts WHERE user_id=$1 ORDER BY id', [uid]);
    const extra = num(opts.extra ?? 0, 0, 1e9) || 0;
    const plans = { snowball: payoffPlan(debts, extra, 'snowball'), avalanche: payoffPlan(debts, extra, 'avalanche'), extra };
    const bills = (await rows('SELECT id, name, amount::float amount, kind, cycle, due_day, due_month, cat_id, remind, active FROM bgp_bills WHERE user_id=$1 ORDER BY id', [uid]))
      .map(b => { const nd = nextDue(b, today); return { ...b, next: nd, inDays: Math.round((Date.parse(nd) - Date.parse(today)) / 864e5) }; }).sort((a, b) => a.next < b.next ? -1 : 1);
    const monthlyBills = r2(bills.filter(b => b.active).reduce((s, b) => s + (b.cycle === 'yearly' ? b.amount / 12 : b.amount), 0));
    // insights
    const top = envelopes.filter(e => e.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, 5).map(e => ({ id: e.id, name: e.name, spent: e.spent, pct: spent ? Math.round(e.spent / spent * 100) : 0 }));
    const prevTotal = r2(Object.values(prevBy).reduce((s, v) => s + v, 0));
    const insights = { top, mom: { spent: r2(spent), prev: prevTotal, change: prevTotal ? Math.round((spent - prevTotal) / prevTotal * 100) : null,
      byCat: envelopes.filter(e => e.spent || e.prev).map(e => ({ name: e.name, now: e.spent, prev: e.prev, diff: r2(e.spent - e.prev) })).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 5) } };
    if (pro) {
      const back = await rows(`SELECT cat_id, to_char(day,'YYYY-MM') m, sum(amount)::float v FROM bgp_tx WHERE user_id=$1 AND kind='expense' AND day >= $2 AND day < $3 GROUP BY 1,2`, [uid, shiftMonth(month, -3) + '-01', from]);
      const avg = {}; for (const r of back) avg[r.cat_id] = (avg[r.cat_id] || 0) + r.v / 3;
      const unusual = [];
      for (const e of envelopes) if (avg[e.id] > 0 && e.spent > avg[e.id] * 1.5 && e.spent - avg[e.id] >= 10) unusual.push({ name: e.name, spent: e.spent, avg: r2(avg[e.id]), times: Math.round(e.spent / avg[e.id] * 10) / 10 });
      const big = tx.filter(t => t.kind === 'expense').map(t => t.amount).sort((a, b) => a - b), med = big.length ? big[Math.floor(big.length / 2)] : 0;
      const largeTx = tx.filter(t => t.kind === 'expense' && big.length >= 5 && t.amount >= med * 4 && t.amount >= 20).slice(0, 5).map(t => ({ id: t.id, day: t.day, amount: t.amount, note: t.note, cat_id: t.cat_id }));
      insights.unusual = unusual; insights.largeTx = largeTx;
    } else insights.locked = true;
    let legacy = false;
    if (!st.imported) { try { legacy = !!(await rows(`SELECT 1 FROM wealth_tx WHERE user_id=$1 LIMIT 1`, [uid])).length || !!(await rows(`SELECT 1 FROM wealth_settings WHERE user_id=$1 AND (income>0 OR budget<>'{}'::jsonb)`, [uid])).length; } catch { legacy = false; } }
    return { month, thisMonth, today, currency: st.currency, sadaqahGoal: st.sadaqah_goal, pro, legacyAvailable: legacy, imported: st.imported,
      income, plannedIncome: r2(planned), earned: r2(earned), spent: r2(spent), net: r2(earned - spent), uncategorised: uncat,
      totalLimit: r2(envelopes.reduce((s, e) => s + e.lim, 0)), envelopes, groups, split: SPLIT, tx, daily: daily.map(r2), dailyIn: dailyIn.map(r2), flow,
      sadaqah, goals, debts, plans, bills, monthlyBills, insights, daysInMonth: daysIn(month), dayOfMonth: month === thisMonth ? +today.slice(8) : month < thisMonth ? daysIn(month) : 0 };
  }
  ctx.budgetSummary = async user => { const s = await state(user); return { month: s.month, currency: s.currency, spent: s.spent, earned: s.earned, limit: s.totalLimit, sadaqah: s.sadaqah, sadaqahGoal: s.sadaqahGoal, overspent: s.envelopes.filter(e => e.over).map(e => e.name) }; };

  const ok = async (req, res, month) => res.json(await state(req.user, month || req.query.month, { extra: req.query.extra }));
  const ownCat = async (uid, id) => id == null || id === '' ? null : (await rows('SELECT id FROM bgp_cats WHERE id=$1 AND user_id=$2', [+id, uid]))[0]?.id ?? undefined;

  app.get('/api/budget', auth, wrap(async (req, res) => ok(req, res)));
  app.put('/api/budget/settings', auth, wrap(async (req, res) => {
    await ensure(); const b = req.body || {}; await settings(req.user.id);
    const cur = b.currency != null ? String(b.currency).trim().toUpperCase() : null; if (cur != null && !/^[A-Z]{3}$/.test(cur)) return fail(res, 400, 'Use a 3-letter currency code, e.g. USD, GBP, PKR');
    const goal = b.sadaqahGoal != null ? num(b.sadaqahGoal, 0, 1e10) : null; if (b.sadaqahGoal != null && goal == null) return fail(res, 400, 'Enter a valid giving goal');
    await q('UPDATE bgp_settings SET currency=COALESCE($2,currency), sadaqah_goal=COALESCE($3,sadaqah_goal) WHERE user_id=$1', [req.user.id, cur, goal]);
    ok(req, res);
  }));
  // income sources
  app.post('/api/budget/income', auth, wrap(async (req, res) => {
    await ensure(); const b = req.body || {}, uid = req.user.id, name = str(b.name, 50), amount = num(b.amount, 0, 1e10);
    if (!name || amount == null) return fail(res, 400, 'Name and amount are required');
    if (b.id) { const r = await q('UPDATE bgp_income SET name=$3, amount=$4, active=$5 WHERE id=$1 AND user_id=$2 RETURNING id', [+b.id, uid, name, amount, b.active !== false]); if (!r.rows.length) return fail(res, 404, 'Not found'); }
    else { if ((await rows('SELECT count(*)::int n FROM bgp_income WHERE user_id=$1', [uid]))[0].n >= 20) return fail(res, 400, 'Up to 20 income sources'); await q('INSERT INTO bgp_income(user_id,name,amount) VALUES($1,$2,$3)', [uid, name, amount]); }
    ok(req, res);
  }));
  app.delete('/api/budget/income/:id', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM bgp_income WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); ok(req, res); }));
  // categories / envelopes
  app.post('/api/budget/cats', auth, wrap(async (req, res) => {
    await ensure(); const b = req.body || {}, uid = req.user.id; await settings(uid);
    const name = str(b.name, 40), lim = num(b.limit ?? 0, 0, 1e10), grp = GROUPS.includes(b.grp) ? b.grp : 'needs', icon = ICONS.has(b.icon) ? b.icon : 'tag';
    if (!name || lim == null) return fail(res, 400, 'Name and a valid limit are required');
    if (b.id) { const r = await q('UPDATE bgp_cats SET name=$3, lim=$4, grp=$5, rollover=$6, icon=$7 WHERE id=$1 AND user_id=$2 RETURNING id', [+b.id, uid, name, lim, grp, !!b.rollover, icon]); if (!r.rows.length) return fail(res, 404, 'Not found'); }
    else { if ((await rows('SELECT count(*)::int n FROM bgp_cats WHERE user_id=$1', [uid]))[0].n >= 40) return fail(res, 400, 'Up to 40 categories'); await q('INSERT INTO bgp_cats(user_id,name,grp,lim,rollover,icon,sort) VALUES($1,$2,$3,$4,$5,$6,100)', [uid, name, grp, lim, !!b.rollover, icon]); }
    ok(req, res);
  }));
  app.put('/api/budget/limits', auth, wrap(async (req, res) => { // bulk limits {limits:{catId:amount}}
    await ensure(); const L = req.body?.limits || {}; let n = 0;
    for (const [id, v] of Object.entries(L).slice(0, 40)) { const lim = num(v, 0, 1e10); if (lim == null) return fail(res, 400, 'Bad limit'); await q('UPDATE bgp_cats SET lim=$3 WHERE id=$1 AND user_id=$2', [+id, req.user.id, lim]); n++; }
    ok(req, res);
  }));
  app.delete('/api/budget/cats/:id', auth, wrap(async (req, res) => {
    await ensure(); const uid = req.user.id, id = +req.params.id;
    await q('UPDATE bgp_tx SET cat_id=NULL WHERE user_id=$1 AND cat_id=$2', [uid, id]); await q('UPDATE bgp_bills SET cat_id=NULL WHERE user_id=$1 AND cat_id=$2', [uid, id]);
    await q('DELETE FROM bgp_cats WHERE id=$1 AND user_id=$2', [id, uid]); ok(req, res);
  }));
  app.post('/api/budget/template', auth, wrap(async (req, res) => { // Islamic 50/30/20: needs / wants / savings + sadaqah
    await ensure(); const uid = req.user.id; await settings(uid);
    const income = num(req.body?.income ?? 0, 0, 1e10) || (await rows('SELECT COALESCE(sum(amount) FILTER (WHERE active),0)::float s FROM bgp_income WHERE user_id=$1', [uid]))[0].s;
    if (!(income > 0)) return fail(res, 400, 'Add your monthly income first');
    const cats = await rows('SELECT id, name, grp FROM bgp_cats WHERE user_id=$1', [uid]);
    for (const g of GROUPS) {
      const inG = cats.filter(c => c.grp === g); const known = inG.filter(c => TEMPLATE[g][c.name] != null), wsum = known.reduce((s, c) => s + TEMPLATE[g][c.name], 0);
      for (const c of inG) { const w = TEMPLATE[g][c.name] != null && wsum ? TEMPLATE[g][c.name] / wsum : (known.length ? 0 : 1 / inG.length); await q('UPDATE bgp_cats SET lim=$3 WHERE id=$1 AND user_id=$2', [c.id, uid, Math.round(income * SPLIT[g] * w)]); }
    }
    ok(req, res);
  }));
  // transactions
  app.post('/api/budget/tx', auth, wrap(async (req, res) => {
    await ensure(); const b = req.body || {}, uid = req.user.id; await settings(uid);
    const amount = num(b.amount, 0.01, 1e10), kind = b.kind === 'income' ? 'income' : 'expense', day = isDay(b.day) ? b.day : todayFor(req.user);
    if (amount == null) return fail(res, 400, 'Enter an amount');
    const cat = kind === 'income' ? null : await ownCat(uid, b.catId); if (cat === undefined) return fail(res, 400, 'Unknown category');
    const note = str(b.note, 140) || null;
    if (b.id) { const r = await q('UPDATE bgp_tx SET day=$3, amount=$4, kind=$5, cat_id=$6, note=$7, recurring=$8 WHERE id=$1 AND user_id=$2 RETURNING id', [+b.id, uid, day, amount, kind, cat, note, !!b.recurring]); if (!r.rows.length) return fail(res, 404, 'Not found'); }
    else {
      const n = (await rows(`SELECT count(*)::int n FROM bgp_tx WHERE user_id=$1 AND created_at > now() - interval '1 day'`, [uid]))[0].n; if (n >= 500) return fail(res, 429, 'Daily limit reached');
      await q('INSERT INTO bgp_tx(user_id,day,amount,kind,cat_id,note,recurring) VALUES($1,$2,$3,$4,$5,$6,$7)', [uid, day, amount, kind, cat, note, !!b.recurring]);
    }
    ok(req, res, req.query.month || day.slice(0, 7));
  }));
  app.delete('/api/budget/tx/:id', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM bgp_tx WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); ok(req, res); }));
  // goals
  app.post('/api/budget/goals', auth, wrap(async (req, res) => {
    await ensure(); const b = req.body || {}, uid = req.user.id, name = str(b.name, 50), target = num(b.target, 1, 1e11), saved = num(b.saved ?? 0, 0, 1e11), td = b.targetDate ? (isDay(b.targetDate) ? b.targetDate : 'bad') : null;
    if (!name || target == null || saved == null || td === 'bad') return fail(res, 400, 'Name, target and a valid date are required');
    if (b.id) { const r = await q('UPDATE bgp_goals SET name=$3, target=$4, saved=$5, target_date=$6 WHERE id=$1 AND user_id=$2 RETURNING id', [+b.id, uid, name, target, saved, td]); if (!r.rows.length) return fail(res, 404, 'Not found'); }
    else { if ((await rows('SELECT count(*)::int n FROM bgp_goals WHERE user_id=$1', [uid]))[0].n >= 20) return fail(res, 400, 'Up to 20 goals'); await q('INSERT INTO bgp_goals(user_id,name,target,saved,target_date) VALUES($1,$2,$3,$4,$5)', [uid, name, target, saved, td]); }
    ok(req, res);
  }));
  app.post('/api/budget/goals/:id/add', auth, wrap(async (req, res) => {
    await ensure(); const a = num(req.body?.amount, -1e11, 1e11); if (a == null || a === 0) return fail(res, 400, 'Enter an amount');
    await q('UPDATE bgp_goals SET saved=GREATEST(0,saved+$3) WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id, a]); ok(req, res);
  }));
  app.delete('/api/budget/goals/:id', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM bgp_goals WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); ok(req, res); }));
  // debts
  app.post('/api/budget/debts', auth, wrap(async (req, res) => {
    await ensure(); const b = req.body || {}, uid = req.user.id, name = str(b.name, 50), bal = num(b.balance, 0, 1e11), min = num(b.minPayment ?? 0, 0, 1e10), rate = num(b.rate ?? 0, 0, 100), lender = str(b.lender, 50) || null;
    if (!name || bal == null || min == null || rate == null) return fail(res, 400, 'Name and balance are required');
    if (b.id) { const r = await q('UPDATE bgp_debts SET name=$3, balance=$4, min_payment=$5, rate=$6, lender=$7 WHERE id=$1 AND user_id=$2 RETURNING id', [+b.id, uid, name, bal, min, rate, lender]); if (!r.rows.length) return fail(res, 404, 'Not found'); }
    else { if ((await rows('SELECT count(*)::int n FROM bgp_debts WHERE user_id=$1', [uid]))[0].n >= 30) return fail(res, 400, 'Up to 30 debts'); await q('INSERT INTO bgp_debts(user_id,name,balance,min_payment,rate,lender) VALUES($1,$2,$3,$4,$5,$6)', [uid, name, bal, min, rate, lender]); }
    ok(req, res);
  }));
  app.post('/api/budget/debts/:id/pay', auth, wrap(async (req, res) => {
    await ensure(); const uid = req.user.id, a = num(req.body?.amount, 0.01, 1e11); if (a == null) return fail(res, 400, 'Enter an amount');
    const d = (await rows('SELECT id, name FROM bgp_debts WHERE id=$1 AND user_id=$2', [+req.params.id, uid]))[0]; if (!d) return fail(res, 404, 'Not found');
    await q('UPDATE bgp_debts SET balance=GREATEST(0,balance-$3) WHERE id=$1 AND user_id=$2', [d.id, uid, a]);
    if (req.body?.log !== false) { const cat = (await rows(`SELECT id FROM bgp_cats WHERE user_id=$1 AND name='Debt repayment' LIMIT 1`, [uid]))[0]?.id || null; await q('INSERT INTO bgp_tx(user_id,day,amount,kind,cat_id,note) VALUES($1,$2,$3,$4,$5,$6)', [uid, todayFor(req.user), a, 'expense', cat, ('Payment: ' + d.name).slice(0, 140)]); }
    ok(req, res);
  }));
  app.delete('/api/budget/debts/:id', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM bgp_debts WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); ok(req, res); }));
  // bills & subscriptions
  app.post('/api/budget/bills', auth, wrap(async (req, res) => {
    await ensure(); const b = req.body || {}, uid = req.user.id, name = str(b.name, 50), amount = num(b.amount, 0, 1e10), dueDay = Math.floor(+b.dueDay), cycle = b.cycle === 'yearly' ? 'yearly' : 'monthly';
    const dueMonth = cycle === 'yearly' ? Math.floor(+b.dueMonth) : null, kind = b.kind === 'subscription' ? 'subscription' : 'bill';
    if (!name || amount == null || !(dueDay >= 1 && dueDay <= 31) || (cycle === 'yearly' && !(dueMonth >= 1 && dueMonth <= 12))) return fail(res, 400, 'Name, amount and a due day (1–31) are required');
    const cat = await ownCat(uid, b.catId); if (cat === undefined) return fail(res, 400, 'Unknown category');
    if (b.id) { const r = await q('UPDATE bgp_bills SET name=$3, amount=$4, kind=$5, cycle=$6, due_day=$7, due_month=$8, cat_id=$9, remind=$10, active=$11, pushed_for=NULL WHERE id=$1 AND user_id=$2 RETURNING id', [+b.id, uid, name, amount, kind, cycle, dueDay, dueMonth, cat, b.remind !== false, b.active !== false]); if (!r.rows.length) return fail(res, 404, 'Not found'); }
    else { if ((await rows('SELECT count(*)::int n FROM bgp_bills WHERE user_id=$1', [uid]))[0].n >= 50) return fail(res, 400, 'Up to 50 bills'); await q('INSERT INTO bgp_bills(user_id,name,amount,kind,cycle,due_day,due_month,cat_id,remind) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [uid, name, amount, kind, cycle, dueDay, dueMonth, cat, b.remind !== false]); }
    ok(req, res);
  }));
  app.post('/api/budget/bills/:id/paid', auth, wrap(async (req, res) => { // log this bill as a transaction today
    await ensure(); const uid = req.user.id, b = (await rows('SELECT name, amount, cat_id FROM bgp_bills WHERE id=$1 AND user_id=$2', [+req.params.id, uid]))[0]; if (!b) return fail(res, 404, 'Not found');
    await q('INSERT INTO bgp_tx(user_id,day,amount,kind,cat_id,note) VALUES($1,$2,$3,$4,$5,$6)', [uid, todayFor(req.user), b.amount, 'expense', b.cat_id, b.name]); ok(req, res);
  }));
  app.delete('/api/budget/bills/:id', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM bgp_bills WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); ok(req, res); }));
  // CSV export (month or all)
  app.get('/api/budget/export.csv', auth, wrap(async (req, res) => {
    await ensure(); const m = isMonth(req.query.month) ? req.query.month : null;
    const list = await rows(`SELECT to_char(t.day,'YYYY-MM-DD') AS day, t.kind, t.amount::float amount, c.name cat, t.note, t.recurring FROM bgp_tx t LEFT JOIN bgp_cats c ON c.id=t.cat_id WHERE t.user_id=$1 ${m ? `AND to_char(t.day,'YYYY-MM')=$2` : ''} ORDER BY t.day, t.id`, m ? [req.user.id, m] : [req.user.id]);
    const cur = (await rows('SELECT currency FROM bgp_settings WHERE user_id=$1', [req.user.id]))[0]?.currency || 'USD';
    const e = v => `"${String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@\t\r]/, "'$&")}"`;
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="shukr-budget${m ? '-' + m : ''}.csv"` });
    res.send(['Date,Type,Amount,Currency,Category,Note,Recurring', ...list.map(r => [r.day, r.kind === 'income' ? 'Income' : 'Expense', r.amount, cur, r.cat || (r.kind === 'income' ? 'Income' : 'Uncategorised'), r.note, r.recurring ? 'yes' : ''].map(e).join(','))].join('\n'));
  }));
  // Read-only, one-shot import from the older /wealth budget (wealth_settings + wealth_tx). Source rows are never modified.
  app.post('/api/budget/import', auth, wrap(async (req, res) => {
    await ensure(); const uid = req.user.id; const st = await settings(uid);
    if (st.imported) return fail(res, 409, 'Already imported');
    let ws = null, wtx = [];
    try { ws = (await rows('SELECT currency, income::float income, budget FROM wealth_settings WHERE user_id=$1', [uid]))[0] || null; wtx = await rows(`SELECT to_char(day,'YYYY-MM-DD') AS day, amount::float amount, cat, sub, note, income FROM wealth_tx WHERE user_id=$1 ORDER BY day LIMIT 5000`, [uid]); } catch { return fail(res, 404, 'No earlier budget found'); }
    if (!ws && !wtx.length) return fail(res, 404, 'No earlier budget found');
    const cats = Object.fromEntries((await rows('SELECT id, name FROM bgp_cats WHERE user_id=$1', [uid])).map(c => [c.name, c.id]));
    const MAP = { sadaqah: 'Sadaqah and Zakat', family: 'Family support', savings: 'Savings', wants: 'Entertainment', needs: 'Other' };
    if (ws) {
      if (/^[A-Z]{3}$/.test(ws.currency || '')) await q('UPDATE bgp_settings SET currency=$2 WHERE user_id=$1', [uid, ws.currency]);
      if (ws.income > 0 && !(await rows('SELECT 1 FROM bgp_income WHERE user_id=$1 LIMIT 1', [uid])).length) await q('INSERT INTO bgp_income(user_id,name,amount) VALUES($1,$2,$3)', [uid, 'Monthly income', ws.income]);
      for (const [k, v] of Object.entries(ws.budget || {})) { const id = cats[MAP[k]]; const lim = num(v, 0, 1e10); if (id && lim) await q('UPDATE bgp_cats SET lim=lim+$3 WHERE id=$1 AND user_id=$2', [id, uid, lim]); }
    }
    for (const t of wtx) await q('INSERT INTO bgp_tx(user_id,day,amount,kind,cat_id,note) VALUES($1,$2,$3,$4,$5,$6)', [uid, t.day, t.amount, t.income ? 'income' : 'expense', t.income ? null : cats[MAP[t.cat]] || cats.Other || null, str([t.sub, t.note].filter(Boolean).join(' · '), 140) || null]);
    await q('UPDATE bgp_settings SET imported=true WHERE user_id=$1', [uid]);
    res.json({ ...(await state(req.user)), importedCount: wtx.length });
  }));

  // Bill reminders: one push the day before a bill is due (local time 09:00–09:59), once per due date.
  async function tick() {
    if (!ctx.pushUser || (ctx.pushReady && !ctx.pushReady())) return; await ensure();
    const list = await rows(`SELECT b.id, b.user_id, b.name, b.amount::float amount, b.cycle, b.due_day, b.due_month, b.pushed_for, u.settings, s.currency FROM bgp_bills b JOIN users u ON u.id=b.user_id LEFT JOIN bgp_settings s ON s.user_id=b.user_id
      WHERE b.active AND b.remind AND (EXISTS(SELECT 1 FROM push_subs p WHERE p.user_id=b.user_id) OR EXISTS(SELECT 1 FROM users u9 WHERE u9.id=b.user_id AND u9.settings->'reminders'->>'ntfy' IS NOT NULL)) LIMIT 20000`).catch(() => []);
    for (const b of list) {
      try {
        const lp = ctx.localParts((b.settings || {}).tz); if (lp.hh !== 9) continue;
        const tomorrow = new Date(Date.parse(lp.day + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
        if (nextDue(b, lp.day) !== tomorrow || b.pushed_for === tomorrow) continue;
        const r = await q('UPDATE bgp_bills SET pushed_for=$2 WHERE id=$1 AND (pushed_for IS NULL OR pushed_for<>$2) RETURNING id', [b.id, tomorrow]);
        if (r.rows.length) await ctx.pushUser(b.user_id, { title: `${b.name} is due tomorrow`, body: `${b.currency || 'USD'} ${b.amount.toFixed(2)} · tap to review your budget`, url: '/#/budget?tab=bills', tag: 'bgp-bill-' + b.id });
      } catch {}
    }
  }
  ctx.budgetBillTick = tick;
  if (process.env.NODE_ENV !== 'test') { const h = setInterval(() => tick().catch(e => console.log('budget tick', e.message)), 10 * 60000); h.unref && h.unref(); }
};
