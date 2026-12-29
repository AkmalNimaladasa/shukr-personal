// Budget Pro (/budget): envelopes, income sources, transactions (recurring), cash-flow SVG, goals, interest-free
// debt payoff (snowball/avalanche), bills & subscriptions, sadaqah goal, zakat link, insights, CSV export.
import { $, $$, esc, escAttr, I, api, toast, shell, bindGo, go, sheet, confirmSheet, loadingHTML, LS } from '../core.js';

const TABS = [['overview', 'Overview'], ['envelopes', 'Envelopes'], ['tx', 'Transactions'], ['goals', 'Goals'], ['debts', 'Debts'], ['bills', 'Bills'], ['giving', 'Giving'], ['insights', 'Insights']];
const GRP = { needs: ['Needs', '50%'], wants: ['Wants', '30%'], savings: ['Savings + sadaqah', '20%'] };
const CURS = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'PKR', 'INR', 'BDT', 'LKR', 'MYR', 'IDR', 'SGD', 'TRY', 'EGP', 'MAD', 'NGN', 'KES', 'ZAR', 'JOD'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mLabel = m => MONTHS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
const shiftM = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };

export const routes = [[/^\/budget$/, (m, q) => viewBudget(q), 'wealth']];

export async function viewBudget(query) {
  const p = shell('Budget', { back: '/wealth', right: `<button class="iconbtn" id="bgpCsv" aria-label="Export CSV">${I.download}</button>` });
  p.innerHTML = loadingHTML();
  let alive = true; const off = () => { alive = false; window.removeEventListener('hashchange', off); }; window.addEventListener('hashchange', off);
  let tab = TABS.some(t => t[0] === query?.get('tab')) ? query.get('tab') : LS.get('bgp.tab', 'overview'), s, month = null, extra = 0, debtMethod = LS.get('bgp.debt', 'snowball');
  const fmt = (n, cur) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || s.currency, maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }).format(+n || 0); } catch { return (s?.currency || '') + ' ' + (+n || 0).toFixed(2); } };
  const catName = id => s.envelopes.find(e => e.id === id)?.name || 'Uncategorised';
  const qs = () => `?month=${month || ''}&extra=${extra || 0}`;
  async function load(path = '/budget', opts) { const r = await api(path + qs(), opts); if (!alive) return; s = r; month = s.month; paint(); }
  const act = async (path, opts, msg) => { try { await load(path, opts); if (msg) toast(msg); } catch (e) { toast(e.message); } };

  function bar(spent, avail) { const pc = avail > 0 ? Math.min(100, spent / avail * 100) : spent > 0 ? 100 : 0; const cls = avail > 0 && spent > avail ? 'over' : pc > 85 ? 'warn' : ''; return `<div class="bgp-bar ${cls}"><i style="width:${pc}%"></i></div>`; }

  function flowSVG() { // cash flow: income vs spending bars per month + net line
    const F = s.flow, W = 340, H = 150, pad = 24, n = F.length, mx = Math.max(1, ...F.map(f => Math.max(f.inc, f.exp))), bw = (W - pad) / n;
    const y = v => H - 18 - (v / mx) * (H - 34);
    const net = F.map((f, i) => `${pad + i * bw + bw / 2},${y(Math.max(0, f.inc - f.exp))}`).join(' ');
    return `<svg class="bgp-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cash flow by month">
      <line x1="${pad}" x2="${W}" y1="${H - 18}" y2="${H - 18}" class="bgp-ax"/>
      ${F.map((f, i) => { const x = pad + i * bw; return `<rect x="${x + bw * .14}" y="${y(f.inc)}" width="${bw * .34}" height="${H - 18 - y(f.inc)}" rx="3" class="bgp-inc"><title>${esc(mLabel(f.m))} income ${esc(fmt(f.inc))}</title></rect>
        <rect x="${x + bw * .52}" y="${y(f.exp)}" width="${bw * .34}" height="${H - 18 - y(f.exp)}" rx="3" class="bgp-exp"><title>${esc(mLabel(f.m))} spending ${esc(fmt(f.exp))}</title></rect>
        <text x="${x + bw / 2}" y="${H - 4}" text-anchor="middle" class="bgp-tx">${MONTHS[+f.m.slice(5, 7) - 1].slice(0, n > 8 ? 1 : 3)}</text>`; }).join('')}
      <polyline points="${net}" class="bgp-net"/>
      <text x="2" y="12" class="bgp-tx">${esc(fmt(mx))}</text></svg>
      <div class="bgp-leg"><span><i class="bgp-inc"></i>Income</span><span><i class="bgp-exp"></i>Spending</span><span><i class="bgp-netk"></i>Saved</span></div>`;
  }
  function dailySVG() { // cumulative spending vs even pace of the total limit
    const D = s.daily, W = 340, H = 110, n = D.length; let c = 0; const cum = D.map(v => (c += v));
    const upto = s.dayOfMonth || 0, mx = Math.max(1, s.totalLimit, c), x = i => 6 + i * (W - 12) / Math.max(1, n - 1), y = v => H - 8 - v / mx * (H - 20);
    const pts = cum.slice(0, Math.max(1, upto)).map((v, i) => `${x(i)},${y(v)}`).join(' ');
    return `<svg class="bgp-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending this month">
      ${s.totalLimit ? `<line x1="${x(0)}" y1="${y(0)}" x2="${x(n - 1)}" y2="${y(s.totalLimit)}" class="bgp-pace"/>` : ''}
      <polyline points="${pts}" class="bgp-cum"/></svg><div class="bgp-leg"><span><i class="bgp-cumk"></i>Spent so far</span>${s.totalLimit ? '<span><i class="bgp-pacek"></i>Even pace of your limits</span>' : ''}</div>`;
  }

  function overview() {
    const left = s.totalLimit - s.spent, inc = s.earned || s.plannedIncome;
    const sad = s.sadaqahGoal > 0 ? Math.min(100, Math.round(s.sadaqah / s.sadaqahGoal * 100)) : null;
    const nextBill = s.bills.find(b => b.active);
    return `${s.legacyAvailable ? `<div class="card bgp-note"><b>${I.download} Bring over your earlier budget?</b><p>We found transactions from the older Wealth budget. Copy them here — the originals stay untouched.</p><button class="btn soft sm" id="bgpImp">Import (read-only copy)</button></div>` : ''}
      <div class="bgp-hero"><div class="bgp-k">Left to spend in ${esc(mLabel(s.month))}</div><div class="bgp-big">${esc(fmt(left))}</div>
        ${bar(s.spent, s.totalLimit)}<div class="bgp-sub">${esc(fmt(s.spent))} spent of ${esc(fmt(s.totalLimit))} planned${s.uncategorised ? ` · ${esc(fmt(s.uncategorised))} uncategorised` : ''}</div></div>
      <div class="bgp-kpis"><div><small>Income</small><b>${esc(fmt(inc))}</b><em>${s.earned ? 'received' : 'planned'}</em></div><div><small>Spent</small><b>${esc(fmt(s.spent))}</b></div><div><small>Saved</small><b class="${inc - s.spent < 0 ? 'bgp-neg' : 'bgp-pos'}">${esc(fmt(inc - s.spent))}</b></div></div>
      ${!s.plannedIncome ? `<div class="card bgp-note"><b>Start with your income</b><p>Add salary, business or family support, then apply the Islamic 50/30/20 template to fill your envelopes.</p><button class="btn accent sm" data-edit-inc>Add income</button></div>` : ''}
      <div class="card"><div class="bgp-h">Income sources <button class="btn ghost sm" data-edit-inc>${I.plus} Add</button></div>
        ${s.income.length ? s.income.map(i => `<div class="bgp-row" data-inc="${i.id}"><span class="bgp-ic">${I.coin}</span><div class="grow"><b>${esc(i.name)}</b>${i.active ? '' : ' <small class="bgp-muted">paused</small>'}</div><b>${esc(fmt(i.amount))}</b></div>`).join('') : '<p class="bgp-muted">No income sources yet.</p>'}
        ${s.income.length ? `<div class="bgp-row bgp-tot"><div class="grow">Planned monthly income</div><b>${esc(fmt(s.plannedIncome))}</b></div>` : ''}</div>
      <div class="card"><div class="bgp-h">Islamic 50/30/20 template</div>
        <p class="bgp-muted">Needs 50% · Wants 30% · Savings and sadaqah 20%. A simple starting point, not a rule — adjust any envelope after.</p>
        <div class="bgp-split">${Object.entries(GRP).map(([g, [l, pc]]) => `<div><small>${l}</small><b>${esc(fmt(s.groups[g].spent))}</b><em>of ${esc(fmt(s.groups[g].limit))} · target ${pc}</em>${bar(s.groups[g].spent, s.groups[g].limit)}</div>`).join('')}</div>
        <button class="btn soft sm block" id="bgpTpl">${I.sliders} Apply template to my income</button></div>
      <div class="card"><div class="bgp-h">This month</div>${dailySVG()}</div>
      <div class="card"><div class="bgp-h">Cash flow ${s.pro ? '· 12 months' : '· 6 months'}</div>${flowSVG()}${s.pro ? '' : `<p class="bgp-muted small">Premium shows 12 months. <a href="#/premium">See Premium</a></p>`}</div>
      <div class="bgp-two">
        <button class="card bgp-mini" data-tab="giving"><small>Sadaqah this month</small><b>${esc(fmt(s.sadaqah))}</b>${sad != null ? `${bar(s.sadaqah, s.sadaqahGoal)}<em>${sad}% of goal</em>` : '<em>Set a giving goal</em>'}</button>
        <button class="card bgp-mini" data-tab="bills"><small>Next bill</small><b>${nextBill ? esc(nextBill.name) : '—'}</b><em>${nextBill ? `${esc(fmt(nextBill.amount))} · ${nextBill.inDays === 0 ? 'today' : nextBill.inDays === 1 ? 'tomorrow' : 'in ' + nextBill.inDays + ' days'}` : 'Add bills & subscriptions'}</em></button></div>
      <p class="bgp-disc">Display currency only — no conversion. Not financial advice; consult a qualified advisor or scholar for your situation.</p>`;
  }

  function envelopes() {
    return `<div class="bgp-hint">${I.info} Rollover carries an unspent limit into next month.</div>
      ${Object.keys(GRP).map(g => { const list = s.envelopes.filter(e => e.grp === g); if (!list.length) return '';
        return `<div class="bgp-gh">${GRP[g][0]} <small>${esc(fmt(s.groups[g].spent))} / ${esc(fmt(s.groups[g].limit))}</small></div>` + list.map(e => `<button class="card bgp-env ${e.over ? 'over' : ''}" data-cat="${e.id}">
          <div class="bgp-row"><span class="bgp-ic">${I[e.icon] || I.tag}</span><div class="grow"><b>${esc(e.name)}</b>${e.rollover ? ` <small class="bgp-chip">rollover${e.carry ? ' +' + esc(fmt(e.carry)) : ''}</small>` : ''}</div>
          <div class="bgp-amt"><b>${esc(fmt(e.spent))}</b><small>of ${esc(fmt(e.available))}</small></div></div>${bar(e.spent, e.available)}
          <div class="bgp-sub">${e.available ? (e.left >= 0 ? `${esc(fmt(e.left))} left` : `${esc(fmt(-e.left))} over`) : 'No limit set'}${e.prev ? ` · last month ${esc(fmt(e.prev))}` : ''}</div></button>`).join(''); }).join('')}
      <button class="btn ghost block" data-cat="new">${I.plus} New category</button>`;
  }

  function txList() {
    const T = s.tx;
    if (!T.length) return `<div class="empty"><div class="big">${I.wallet}</div>No transactions in ${esc(mLabel(s.month))} yet.<br><button class="btn accent sm" data-tx="new" style="margin-top:12px">${I.plus} Add one</button></div>`;
    let last = '';
    return T.map(t => { const h = t.day !== last ? `<div class="bgp-gh">${esc(new Date(t.day + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</div>` : ''; last = t.day;
      return h + `<button class="bgp-row bgp-txr" data-tx="${t.id}"><span class="bgp-ic ${t.kind === 'income' ? 'in' : ''}">${t.kind === 'income' ? I.coin : I[s.envelopes.find(e => e.id === t.cat_id)?.icon] || I.tag}</span>
        <div class="grow"><b>${t.kind === 'income' ? 'Income' : esc(catName(t.cat_id))}</b>${t.note ? `<small>${esc(t.note)}</small>` : ''}</div>
        ${t.recurring || t.recur_of ? `<span class="bgp-rec" title="Recurring">${I.retry}</span>` : ''}<b class="${t.kind === 'income' ? 'bgp-pos' : ''}">${t.kind === 'income' ? '+' : '−'}${esc(fmt(t.amount))}</b></button>`; }).join('');
  }

  function goals() {
    return (s.goals.length ? s.goals.map(g => `<div class="card bgp-goal"><div class="bgp-row"><span class="bgp-ic">${/hajj|umrah/i.test(g.name) ? I.kaaba : I.target}</span><div class="grow"><b>${esc(g.name)}</b><small>${esc(fmt(g.saved))} of ${esc(fmt(g.target))}${g.target_date ? ' · by ' + esc(new Date(g.target_date + 'T12:00').toLocaleDateString(undefined, { month: 'short', year: 'numeric' })) : ''}</small></div><b>${g.pct}%</b></div>
        ${bar(g.saved, g.target)}${g.perMonth ? `<div class="bgp-sub">Save about ${esc(fmt(g.perMonth))} a month to reach it on time.</div>` : g.pct >= 100 ? '<div class="bgp-sub">Reached — alhamdulillah.</div>' : ''}
        <div class="bgp-acts"><button class="btn soft sm" data-gadd="${g.id}">${I.plus} Add money</button><button class="btn ghost sm" data-goal="${g.id}">${I.edit} Edit</button></div></div>`).join('')
      : `<div class="empty"><div class="big">${I.target}</div>Save for Hajj, an emergency fund, a wedding or a home — without interest.</div>`) + `<button class="btn accent block" data-goal="new">${I.plus} New savings goal</button>`;
  }

  function debts() {
    const P = s.plans[debtMethod], byId = Object.fromEntries(s.debts.map(d => [d.id, d])), total = s.debts.reduce((a, d) => a + d.balance, 0);
    return `<div class="card bgp-riba"><b>${I.scale} Debt without riba</b><p>The Qur’an prohibits riba (interest), e.g. 2:275–279. Where you can, prefer halal routes: a qard hasan (interest-free loan) from family or a community fund, paying a seller in instalments at an agreed fixed price, or Islamic finance products such as murabaha or ijarah. Arrangements and their details vary — please ask a qualified scholar about your own case.</p></div>
      ${s.debts.length ? `<div class="bgp-kpis"><div><small>Total owed</small><b>${esc(fmt(total))}</b></div><div><small>Debt-free in</small><b>${P.months ? P.months + ' mo' : '—'}</b></div><div><small>Monthly</small><b>${esc(fmt(s.debts.reduce((a, d) => a + d.min_payment, 0) + extra))}</b></div></div>
        <div class="seg bgp-seg"><button class="${debtMethod === 'snowball' ? 'on' : ''}" data-dm="snowball">Snowball · smallest first</button><button class="${debtMethod === 'avalanche' ? 'on' : ''}" data-dm="avalanche">Avalanche · highest fee first</button></div>
        <label class="bgp-lbl">Extra each month <input class="input" id="bgpExtra" type="number" inputmode="decimal" min="0" step="1" value="${extra || ''}" placeholder="0"></label>
        ${P.order.map((id, i) => { const d = byId[id]; return `<div class="card bgp-debt"><div class="bgp-row"><span class="bgp-n">${i + 1}</span><div class="grow"><b>${esc(d.name)}</b><small>${d.lender ? esc(d.lender) + ' · ' : ''}min ${esc(fmt(d.min_payment))}${d.rate ? ` · fee ${d.rate}%/yr` : ' · interest-free'}${P.payoff[id] ? ` · paid off in ~${P.payoff[id]} mo` : ''}</small></div><b>${esc(fmt(d.balance))}</b></div>
          <div class="bgp-acts"><button class="btn soft sm" data-dpay="${d.id}">${I.check} Log payment</button><button class="btn ghost sm" data-debt="${d.id}">${I.edit} Edit</button></div></div>`; }).join('')}
        ${s.debts.filter(d => d.balance <= 0).map(d => `<div class="bgp-row bgp-done"><span class="bgp-ic">${I.check}</span><div class="grow"><b>${esc(d.name)}</b><small>Paid off — alhamdulillah</small></div><button class="btn ghost sm" data-debt="${d.id}">${I.edit}</button></div>`).join('')}
        <p class="bgp-muted small">Snowball builds momentum with quick wins; avalanche clears the costliest debt first. The Prophet ﷺ sought refuge from the burden of debt (reported by al-Bukhari).</p>`
      : `<div class="empty"><div class="big">${I.scale}</div>No debts tracked. Add one to get a payoff order and a debt-free date.</div>`}
      <button class="btn accent block" data-debt="new">${I.plus} Add a debt</button>`;
  }

  function bills() {
    return `<div class="bgp-hint">${I.clock} We send one reminder the day before each bill is due (turn on notifications in Settings).</div>
      ${s.bills.length ? `<div class="bgp-kpis"><div><small>Bills per month</small><b>${esc(fmt(s.monthlyBills))}</b></div><div><small>Subscriptions</small><b>${s.bills.filter(b => b.kind === 'subscription').length}</b></div><div><small>Due in 7 days</small><b>${s.bills.filter(b => b.active && b.inDays <= 7).length}</b></div></div>` : ''}
      ${s.bills.map(b => `<div class="card bgp-bill ${b.active ? '' : 'off'}"><div class="bgp-row"><span class="bgp-ic">${b.kind === 'subscription' ? I.retry : I.cal}</span><div class="grow"><b>${esc(b.name)}</b><small>${b.kind === 'subscription' ? 'Subscription' : 'Bill'} · ${b.cycle} · next ${esc(new Date(b.next + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}${b.remind ? '' : ' · no reminder'}</small></div><div class="bgp-amt"><b>${esc(fmt(b.amount))}</b><small class="${b.inDays <= 1 ? 'bgp-neg' : ''}">${b.inDays === 0 ? 'today' : b.inDays === 1 ? 'tomorrow' : b.inDays + ' days'}</small></div></div>
        <div class="bgp-acts"><button class="btn soft sm" data-bpaid="${b.id}">${I.check} Mark paid</button><button class="btn ghost sm" data-bill="${b.id}">${I.edit} Edit</button></div></div>`).join('') || `<div class="empty"><div class="big">${I.cal}</div>Track rent, phone, internet and subscriptions so nothing surprises you.</div>`}
      <button class="btn accent block" data-bill="new">${I.plus} Add bill or subscription</button>`;
  }

  function giving() {
    const g = s.sadaqahGoal, pc = g > 0 ? Math.min(100, Math.round(s.sadaqah / g * 100)) : 0, sadCat = s.envelopes.find(e => /^sadaqah/i.test(e.name));
    const hist = s.flow.slice(-6);
    return `<div class="bgp-hero bgp-give"><div class="bgp-k">Sadaqah in ${esc(mLabel(s.month))}</div><div class="bgp-big">${esc(fmt(s.sadaqah))}</div>${g ? `${bar(s.sadaqah, g)}<div class="bgp-sub">${pc}% of your ${esc(fmt(g))} monthly goal</div>` : '<div class="bgp-sub">Set a monthly giving goal below</div>'}</div>
      <div class="card"><label class="bgp-lbl">Monthly giving goal (${esc(s.currency)})<input class="input" id="bgpSG" type="number" inputmode="decimal" min="0" value="${g || ''}" placeholder="e.g. 50"></label><button class="btn soft sm" id="bgpSGs">Save goal</button></div>
      ${sadCat ? `<button class="btn accent block" data-tx="new" data-cat-pre="${sadCat.id}">${I.heart} Log sadaqah</button>` : ''}
      <div class="card"><p>“The likeness of those who spend their wealth in Allah’s way is as the likeness of a grain which groweth seven ears, in every ear a hundred grains.” — Qur’an 2:261 (Pickthall)</p><p class="bgp-muted small">The Prophet ﷺ said charity does not decrease wealth (reported by Muslim).</p></div>
      <div class="card"><div class="bgp-h">Zakat</div><p class="bgp-muted">Zakat is a separate obligation from voluntary sadaqah. Use the Zakat calculator for your nisab and amount due, then log payments here under Sadaqah and Zakat.</p><button class="btn ghost sm" data-go="/zakat">${I.scale} Open Zakat calculator</button></div>
      ${hist.length ? `<p class="bgp-muted small">Giving totals per month come from the “Sadaqah and Zakat” envelope.</p>` : ''}`;
  }

  function insights() {
    const N = s.insights, mom = N.mom;
    return `<div class="card"><div class="bgp-h">Top categories</div>${N.top.length ? N.top.map(t => `<div class="bgp-row"><div class="grow"><b>${esc(t.name)}</b>${bar(t.pct, 100)}</div><div class="bgp-amt"><b>${esc(fmt(t.spent))}</b><small>${t.pct}%</small></div></div>`).join('') : '<p class="bgp-muted">Add spending to see where your money goes.</p>'}</div>
      <div class="card"><div class="bgp-h">Month over month</div><p>${mom.prev ? `You spent <b>${esc(fmt(mom.spent))}</b> vs <b>${esc(fmt(mom.prev))}</b> last month (${mom.change > 0 ? '+' : ''}${mom.change}%).` : 'No spending last month to compare yet.'}</p>
        ${mom.byCat.map(c => `<div class="bgp-row"><div class="grow">${esc(c.name)}</div><small class="${c.diff > 0 ? 'bgp-neg' : 'bgp-pos'}">${c.diff > 0 ? '▲' : '▼'} ${esc(fmt(Math.abs(c.diff)))}</small></div>`).join('')}</div>
      ${N.locked ? `<div class="card bgp-lock"><b>${I.lock} Unusual spending alerts</b><p>Premium compares each category with your 3-month average and flags spikes and unusually large payments.</p><button class="btn accent sm" data-go="/premium">See Shukr Premium</button></div>`
      : `<div class="card"><div class="bgp-h">Unusual spending</div>${N.unusual.length ? N.unusual.map(u => `<div class="bgp-row"><span class="bgp-ic warn">${I.alert}</span><div class="grow"><b>${esc(u.name)}</b><small>${u.times}× your 3-month average (${esc(fmt(u.avg))})</small></div><b>${esc(fmt(u.spent))}</b></div>`).join('') : '<p class="bgp-muted">Nothing unusual this month.</p>'}
        ${N.largeTx.length ? `<div class="bgp-gh">Large payments</div>` + N.largeTx.map(t => `<div class="bgp-row"><div class="grow">${esc(catName(t.cat_id))}${t.note ? ` · ${esc(t.note)}` : ''}<small>${esc(t.day)}</small></div><b>${esc(fmt(t.amount))}</b></div>`).join('') : ''}</div>`}
      <button class="btn ghost block" id="bgpCsv2">${I.download} Export ${esc(mLabel(s.month))} as CSV</button>`;
  }

  function paint() {
    if (!alive) return;
    const body = { overview, envelopes, tx: txList, goals, debts, bills, giving, insights }[tab]();
    p.innerHTML = `<div class="bgp">
      <div class="bgp-top"><button class="iconbtn" data-mon="-1" aria-label="Previous month">${I.back}</button><b>${esc(mLabel(s.month))}</b><button class="iconbtn bgp-fwd" data-mon="1" aria-label="Next month" ${s.month >= s.thisMonth ? 'disabled' : ''}>${I.back}</button>
        <select class="bgp-cur" id="bgpCur" aria-label="Display currency">${[...new Set([s.currency, ...CURS])].map(c => `<option ${c === s.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="bgp-tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="bgp-body">${body}</div>
      <button class="bgp-fab" data-tx="new" aria-label="Add transaction">${I.plus}</button></div>`;
    bindGo(p); wire();
  }

  function wire() {
    $$('[data-tab]', p).forEach(b => b.onclick = () => { tab = b.dataset.tab; LS.set('bgp.tab', tab); paint(); $('.bgp-tabs .on', p)?.scrollIntoView({ inline: 'center', block: 'nearest' }); });
    $$('[data-mon]', p).forEach(b => b.onclick = () => { month = shiftM(s.month, +b.dataset.mon); if (month > s.thisMonth) month = s.thisMonth; load().catch(e => toast(e.message)); });
    $('#bgpCur', p).onchange = e => act('/budget/settings', { method: 'PUT', body: { currency: e.target.value } }, 'Display currency updated');
    $('#bgpImp', p)?.addEventListener('click', async () => { try { const r = await api('/budget/import' + qs(), { body: {} }); s = r; paint(); toast(`Copied ${r.importedCount} transactions`); } catch (e) { toast(e.message); } });
    $('#bgpTpl', p)?.addEventListener('click', async () => { if (await confirmSheet('Apply the 50/30/20 template?', 'This sets every envelope limit from your planned income. You can change any limit afterwards.', 'Apply')) act('/budget/template', { body: {} }, 'Envelopes filled'); });
    $$('[data-edit-inc]', p).forEach(b => b.onclick = () => incomeSheet({}));
    $$('[data-inc]', p).forEach(b => b.onclick = () => incomeSheet(s.income.find(i => i.id === +b.dataset.inc)));
    $$('[data-cat]', p).forEach(b => b.onclick = () => catSheet(b.dataset.cat === 'new' ? {} : s.envelopes.find(e => e.id === +b.dataset.cat)));
    $$('[data-tx]', p).forEach(b => b.onclick = () => txSheet(b.dataset.tx === 'new' ? { cat_id: b.dataset.catPre ? +b.dataset.catPre : undefined } : s.tx.find(t => t.id === +b.dataset.tx)));
    $$('[data-goal]', p).forEach(b => b.onclick = () => goalSheet(b.dataset.goal === 'new' ? {} : s.goals.find(g => g.id === +b.dataset.goal)));
    $$('[data-gadd]', p).forEach(b => b.onclick = () => amountSheet('Add to goal', 'Use a minus sign to withdraw.', a => act(`/budget/goals/${b.dataset.gadd}/add`, { body: { amount: a } }, 'Goal updated'), true));
    $$('[data-debt]', p).forEach(b => b.onclick = () => debtSheet(b.dataset.debt === 'new' ? {} : s.debts.find(d => d.id === +b.dataset.debt)));
    $$('[data-dpay]', p).forEach(b => b.onclick = () => amountSheet('Log a payment', 'It is also added to your Debt repayment envelope.', a => act(`/budget/debts/${b.dataset.dpay}/pay`, { body: { amount: a } }, 'Payment logged')));
    $$('[data-dm]', p).forEach(b => b.onclick = () => { debtMethod = b.dataset.dm; LS.set('bgp.debt', debtMethod); paint(); });
    const ex = $('#bgpExtra', p); if (ex) ex.onchange = () => { extra = Math.max(0, +ex.value || 0); load().catch(e => toast(e.message)); };
    $$('[data-bill]', p).forEach(b => b.onclick = () => billSheet(b.dataset.bill === 'new' ? {} : s.bills.find(x => x.id === +b.dataset.bill)));
    $$('[data-bpaid]', p).forEach(b => b.onclick = () => act(`/budget/bills/${b.dataset.bpaid}/paid`, { body: {} }, 'Logged as paid'));
    $('#bgpSGs', p)?.addEventListener('click', () => act('/budget/settings', { method: 'PUT', body: { sadaqahGoal: +$('#bgpSG', p).value || 0 } }, 'Giving goal saved'));
    $('#bgpCsv2', p)?.addEventListener('click', () => { location.href = '/api/budget/export.csv?month=' + s.month; });
  }
  $('#bgpCsv')?.addEventListener('click', () => { location.href = '/api/budget/export.csv' + (s ? '?month=' + s.month : ''); });

  // ---------- sheets ----------
  const field = (id, label, attrs) => `<label class="bgp-lbl">${label}<input class="input" id="${id}" ${attrs}></label>`;
  const delBtn = (has, id = 'fDel') => has ? `<button class="btn danger sm" id="${id}">${I.trash} Delete</button>` : '';
  function form(title, inner, onSave, onDel) {
    sheet(`<h3>${esc(title)}</h3><div class="bgp-form">${inner}</div><div class="bgp-acts">${onDel ? delBtn(true) : ''}<span class="grow"></span><button class="btn accent" id="fSave">Save</button></div>`, (sh, close) => {
      $('#fSave', sh).onclick = async () => { const b = $('#fSave', sh); b.disabled = true; try { if (await onSave(sh) !== false) close(); } catch (e) { toast(e.message); } finally { b.disabled = false; } };
      if (onDel) $('#fDel', sh).onclick = async () => { if (await confirmSheet('Delete?', 'This cannot be undone.', 'Delete', true)) { close(); onDel(); } };
    });
  }
  const v = (sh, id) => $('#' + id, sh).value;
  function incomeSheet(i) {
    form(i.id ? 'Edit income' : 'Add income', field('fN', 'Name', `maxlength="50" value="${escAttr(i.name || '')}" placeholder="Salary, business, family support…"`) + field('fA', `Monthly amount (${esc(s.currency)})`, `type="number" inputmode="decimal" min="0" step="0.01" value="${i.amount ?? ''}"`)
      + (i.id ? `<label class="bgp-chk"><input type="checkbox" id="fOn" ${i.active ? 'checked' : ''}> Active</label>` : ''),
      async sh => load('/budget/income', { body: { id: i.id, name: v(sh, 'fN'), amount: v(sh, 'fA'), active: i.id ? $('#fOn', sh).checked : true } }),
      i.id && (() => act('/budget/income/' + i.id, { method: 'DELETE' })));
  }
  function catSheet(c) {
    const icons = ['tag', 'heart', 'users', 'home', 'leaf', 'route', 'bulb', 'cap', 'shield', 'scale', 'wallet', 'kaaba', 'smile', 'gift', 'bag', 'phone', 'book', 'coin', 'star'];
    form(c.id ? 'Edit envelope' : 'New category', field('fN', 'Name', `maxlength="40" value="${escAttr(c.name || '')}"`) + field('fL', `Monthly limit (${esc(s.currency)})`, `type="number" inputmode="decimal" min="0" value="${c.lim ?? ''}"`)
      + `<label class="bgp-lbl">Group<select class="input" id="fG">${Object.entries(GRP).map(([k, [l]]) => `<option value="${k}" ${c.grp === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="bgp-chk"><input type="checkbox" id="fR" ${c.rollover ? 'checked' : ''}> Roll unspent money into next month</label>
      <div class="bgp-icons">${icons.map(k => `<button type="button" data-ic="${k}" class="${(c.icon || 'tag') === k ? 'on' : ''}" aria-label="${k}">${I[k] || ''}</button>`).join('')}</div>`,
      async sh => load('/budget/cats', { body: { id: c.id, name: v(sh, 'fN'), limit: v(sh, 'fL') || 0, grp: v(sh, 'fG'), rollover: $('#fR', sh).checked, icon: $('.bgp-icons .on', sh)?.dataset.ic } }),
      c.id && (() => act('/budget/cats/' + c.id, { method: 'DELETE' })));
    setTimeout(() => $$('[data-ic]').forEach(b => b.onclick = () => { $$('[data-ic]').forEach(x => x.classList.remove('on')); b.classList.add('on'); }), 0);
  }
  function txSheet(t) {
    const kind = t.kind || 'expense', day = t.day || (s.month === s.thisMonth ? s.today : s.month + '-01');
    form(t.id ? 'Edit transaction' : 'Add transaction', `<div class="seg bgp-seg" id="fK"><button type="button" data-k="expense" class="${kind === 'expense' ? 'on' : ''}">Spending</button><button type="button" data-k="income" class="${kind === 'income' ? 'on' : ''}">Income</button></div>`
      + field('fA', `Amount (${esc(s.currency)})`, `type="number" inputmode="decimal" min="0.01" step="0.01" value="${t.amount ?? ''}" autofocus`)
      + `<label class="bgp-lbl" id="fCw">Category<select class="input" id="fC">${s.envelopes.map(e => `<option value="${e.id}" ${t.cat_id === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}<option value="" ${t.id && t.cat_id == null && kind === 'expense' ? 'selected' : ''}>Uncategorised</option></select></label>`
      + field('fD', 'Date', `type="date" value="${escAttr(day)}" max="${escAttr(s.today)}"`) + field('fNo', 'Note', `maxlength="140" value="${escAttr(t.note || '')}" placeholder="Optional"`)
      + `<label class="bgp-chk"><input type="checkbox" id="fRc" ${t.recurring ? 'checked' : ''}> Repeats every month</label>`,
      async sh => load('/budget/tx', { body: { id: t.id, kind: $('#fK .on', sh).dataset.k, amount: v(sh, 'fA'), catId: v(sh, 'fC') || null, day: v(sh, 'fD'), note: v(sh, 'fNo'), recurring: $('#fRc', sh).checked } }),
      t.id && (() => act('/budget/tx/' + t.id, { method: 'DELETE' }, 'Deleted')));
    setTimeout(() => { const K = $('#fK'); if (!K) return; const sync = () => { $('#fCw').style.display = $('#fK .on').dataset.k === 'income' ? 'none' : ''; }; sync(); $$('[data-k]', K).forEach(b => b.onclick = () => { $$('[data-k]', K).forEach(x => x.classList.remove('on')); b.classList.add('on'); sync(); }); }, 0);
  }
  function goalSheet(g) {
    form(g.id ? 'Edit goal' : 'New savings goal', field('fN', 'Goal', `maxlength="50" value="${escAttr(g.name || '')}" placeholder="Hajj, emergency fund, home…"`) + field('fT', `Target (${esc(s.currency)})`, `type="number" inputmode="decimal" min="1" value="${g.target ?? ''}"`)
      + field('fS', 'Saved so far', `type="number" inputmode="decimal" min="0" value="${g.saved ?? 0}"`) + field('fD', 'Target date (optional)', `type="date" value="${escAttr(g.target_date || '')}" min="${escAttr(s.today)}"`),
      async sh => load('/budget/goals', { body: { id: g.id, name: v(sh, 'fN'), target: v(sh, 'fT'), saved: v(sh, 'fS') || 0, targetDate: v(sh, 'fD') || null } }),
      g.id && (() => act('/budget/goals/' + g.id, { method: 'DELETE' })));
  }
  function debtSheet(d) {
    form(d.id ? 'Edit debt' : 'Add a debt', field('fN', 'Name', `maxlength="50" value="${escAttr(d.name || '')}" placeholder="Loan from brother, car instalments…"`) + field('fL', 'Owed to (optional)', `maxlength="50" value="${escAttr(d.lender || '')}"`)
      + field('fB', `Balance (${esc(s.currency)})`, `type="number" inputmode="decimal" min="0" value="${d.balance ?? ''}"`) + field('fM', 'Minimum monthly payment', `type="number" inputmode="decimal" min="0" value="${d.min_payment ?? ''}"`)
      + field('fR', 'Yearly fee/markup % (0 if interest-free)', `type="number" inputmode="decimal" min="0" max="100" step="0.1" value="${d.rate ?? 0}"`),
      async sh => load('/budget/debts', { body: { id: d.id, name: v(sh, 'fN'), lender: v(sh, 'fL'), balance: v(sh, 'fB'), minPayment: v(sh, 'fM') || 0, rate: v(sh, 'fR') || 0 } }),
      d.id && (() => act('/budget/debts/' + d.id, { method: 'DELETE' })));
  }
  function billSheet(b) {
    form(b.id ? 'Edit bill' : 'Add bill or subscription', `<div class="seg bgp-seg" id="fK"><button type="button" data-k="bill" class="${b.kind !== 'subscription' ? 'on' : ''}">Bill</button><button type="button" data-k="subscription" class="${b.kind === 'subscription' ? 'on' : ''}">Subscription</button></div>`
      + field('fN', 'Name', `maxlength="50" value="${escAttr(b.name || '')}" placeholder="Rent, phone, internet…"`) + field('fA', `Amount (${esc(s.currency)})`, `type="number" inputmode="decimal" min="0" value="${b.amount ?? ''}"`)
      + `<label class="bgp-lbl">Repeats<select class="input" id="fCy"><option value="monthly">Monthly</option><option value="yearly" ${b.cycle === 'yearly' ? 'selected' : ''}>Yearly</option></select></label>`
      + field('fDd', 'Due day of month', `type="number" min="1" max="31" value="${b.due_day ?? ''}"`) + `<label class="bgp-lbl" id="fMw">Due month<select class="input" id="fM">${MONTHS.map((m, i) => `<option value="${i + 1}" ${b.due_month === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></label>`
      + `<label class="bgp-lbl">Envelope<select class="input" id="fC"><option value="">None</option>${s.envelopes.map(e => `<option value="${e.id}" ${b.cat_id === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
      <label class="bgp-chk"><input type="checkbox" id="fRm" ${b.remind !== false ? 'checked' : ''}> Remind me the day before</label>${b.id ? `<label class="bgp-chk"><input type="checkbox" id="fOn" ${b.active ? 'checked' : ''}> Active</label>` : ''}`,
      async sh => load('/budget/bills', { body: { id: b.id, kind: $('#fK .on', sh).dataset.k, name: v(sh, 'fN'), amount: v(sh, 'fA'), cycle: v(sh, 'fCy'), dueDay: v(sh, 'fDd'), dueMonth: v(sh, 'fM'), catId: v(sh, 'fC') || null, remind: $('#fRm', sh).checked, active: b.id ? $('#fOn', sh).checked : true } }),
      b.id && (() => act('/budget/bills/' + b.id, { method: 'DELETE' })));
    setTimeout(() => { const K = $('#fK'); if (!K) return; $$('[data-k]', K).forEach(x => x.onclick = () => { $$('[data-k]', K).forEach(y => y.classList.remove('on')); x.classList.add('on'); }); const sync = () => { $('#fMw').style.display = $('#fCy').value === 'yearly' ? '' : 'none'; }; sync(); $('#fCy').onchange = sync; }, 0);
  }
  function amountSheet(title, hint, cb, allowNeg) {
    sheet(`<h3>${esc(title)}</h3><p class="bgp-muted small">${esc(hint)}</p><input class="input" id="fA" type="number" inputmode="decimal" step="0.01" ${allowNeg ? '' : 'min="0.01"'} placeholder="${esc(s.currency)}"><button class="btn accent block" id="fOk" style="margin-top:12px">Save</button>`, (sh, close) => {
      $('#fOk', sh).onclick = () => { const a = +$('#fA', sh).value; if (!a || (!allowNeg && a < 0)) return toast('Enter an amount'); close(); cb(a); };
    });
  }

  try { await load(); } catch (e) { if (alive) p.innerHTML = `<div class="empty"><div class="big">${I.alert}</div>${esc(e.message)}</div>`; }
}
