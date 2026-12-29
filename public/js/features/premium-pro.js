// Shukr Premium (/premium): one bundled membership — Premium monthly/yearly, Family monthly/yearly (up to 6), Lifetime (one-time)
// plus the original add-ons. Paywall pattern: benefit-led hero, yearly pre-selected with real "save X%" + per-month equivalent,
// selectable plan cards, one sticky CTA, Free vs Premium comparison, honest social proof (real counts only), FAQ.
// Checkout goes through /api/premium/subscribe -> ctx.createCheckout (respects PAYMENTS_OPEN / demo mode) and the shared
// checkout() sheet from views-money.js. Add-ons keep using /api/pay/subscribe and /api/pay/coins.
import { CHATBOT_ENABLED, $, $$, esc, escAttr, I, api, toast, shell, bindGo, loadingHTML, confirmSheet, state, vibrate } from '../core.js';
import { checkout } from '../views-money.js';

export const routes = [[/^\/premium$/, (m, q) => viewPremiumPro(q)]];

const money = n => '$' + (+n || 0).toFixed(2);
const nice = n => (+n || 0).toLocaleString();
// Outcome-led benefits; every line maps to a real, shipped feature.
const BENEFITS = [
  ['brain', 'A companion that remembers you', 'Alim Life Mentor: remembers your goals, struggles and progress — up to 20,000 memories — spots patterns and coaches you like a mentor who knows your story.'],
  ['chart', 'See how your worship is really growing', '90-day Insights, personal records and month-to-month comparisons for prayer, Quran and dhikr.'],
  ['flame', 'Protect the habits you’ve built', 'A free streak freeze every month, so one hard day doesn’t wipe out weeks of effort.'],
  ['book', 'Learn Arabic without waiting', 'Refill your hearts any time and keep going while the lesson is fresh.'],
  ['shield', 'A calm, ad-free space', 'No sponsored posts in your feed. Just you, your deen and the people you follow.'],
  ['wallet', 'Halal money, made clear', '12-month cash flow and unusual-spend alerts in Budget.'],
  ['briefcase', 'Find work and win clients', 'Search and apply to every job on Shukr, and send unlimited freelance proposals.'],
];
// [feature, free, premium]; true = included, string = detail.
const ROWS = [
  ['Prayer times, adhan & qibla', true, true],
  ['Prayer tracker & reminders', true, true],
  ['Full Quran, translations & audio', true, true],
  ['Hifz, tajweed, dhikr, duas & journal', true, true],
  ['Chat with Alim', 'Starts fresh', true],
  ['Alim remembers your journey', false, '20,000 memories'],
  ['Goal coaching & deep-thinking answers', false, true],
  ['Life Mentor pattern insights', false, true],
  ['Insights', '7 & 30 days', '+ 90 days & records'],
  ['Budget', 'Core tools', '+ 12-month cash flow'],
  ['Streak freeze', false, '1 free each month'],
  ['Learn Arabic hearts', 'Refill over time', 'Refill any time'],
  ['Apply for jobs', false, true],
  ['Freelance proposals', '3 a month', 'Unlimited'],
  ['Ads in the feed', 'Some', 'None'],
];
const FAQ = [
  ['What stays free?', 'Prayer times, the prayer tracker, adhan, qibla and the full Quran are free forever — along with dhikr, duas, the journal, hifz and tajweed practice. Premium adds extras; it never locks your worship basics.'],
  ['Can I cancel?', 'Yes, any time, right here on this page. Premium stays active until the end of the period you paid for, then simply stops.'],
  ['Which plan should I choose?', 'Yearly is the best value for one person. Family covers you and up to 5 others, each on their own private account. Lifetime is a single payment if you never want to think about renewals.'],
  ['How does Family work?', 'The owner subscribes and shares an invite code. Up to 5 more people join and each gets Premium on their own account. Nobody can see anyone else’s data.'],
  ['What does Lifetime include?', 'Everything in Premium for one person, for as long as Shukr runs — including new Premium features as they are added. One payment, no renewals.'],
  ['Is there a free trial?', 'Not at the moment. The free version is fully usable, so you can use Shukr for as long as you like before deciding.'],
  ['Where does the money go?', 'It pays for running Shukr — servers, Alim’s AI and new features — so prayer, Quran and adhan can stay free for everyone.'],
];
const PLAN_LABEL = { premium: 'Premium monthly', premium_year: 'Premium yearly', family: 'Family monthly', family_year: 'Family yearly', lifetime: 'Lifetime' };
// The chatbot is paused: don't advertise (or sell) features that aren't available.
if (!CHATBOT_ENABLED) {
  BENEFITS.splice(0, 1);
  ROWS.splice(4, 4, ['Alim chatbot', 'Coming soon', 'Coming soon']);
  const moneyFAQ = FAQ.find(x => x[0] === 'Where does the money go?');
  if (moneyFAQ) moneyFAQ[1] = moneyFAQ[1].replace('Alim’s AI and ', '');
  FAQ.push(['What happened to Alim?', 'Alim is currently unavailable while we work on it. Chatbot coming soon — the rest of Shukr is unaffected.']);
}

export async function viewPremiumPro(query) {
  const p = shell('Shukr Premium', { back: '/profile' });
  p.innerHTML = loadingHTML();
  let alive = true; const off = () => { alive = false; window.removeEventListener('hashchange', off); }; window.addEventListener('hashchange', off);
  let cfg, st, addon, cycle = 'month', famCode = null;
  const want = query?.get('plan');
  let sel = ['premium', 'premium_year', 'family', 'family_year', 'lifetime'].includes(want) ? want : 'premium';
  if (sel.endsWith('_year')) cycle = 'year';
  async function load() {
    const r = await Promise.all([api('/premium/config'), api('/premium/status'), api('/pay/config'), api('/me/plans')]);
    if (!alive) return false; [cfg, st, addon] = [r[0], r[1], { cfg: r[2], me: r[3] }];
    if (state.user) state.user.plans = st.plans;
    if (sel === 'lifetime' && !cfg.prices.lifetime) sel = 'premium_year';
    return true;
  }
  const cell = v => v === true ? `<span class="prp-yes" aria-label="Included">${I.check}</span>` : v === false ? `<span class="prp-no" aria-label="Not included">—</span>` : `<span class="prp-txt">${esc(v)}</span>`;
  const isFam = k => k === 'family' || k === 'family_year';

  function planCard(key) {
    const P = cfg.prices, yr = key.endsWith('_year'), on = sel === key;
    const cur = st.info && st.info.owner && st.info.plan === key;
    let name, price, per, sub, tag = '', strike = '';
    if (key === 'premium' || key === 'premium_year') {
      name = 'Premium';
      if (yr) { price = money(P.premium_year / 12); per = '/ month'; sub = `${money(P.premium_year)} billed yearly`; strike = money(P.premium); tag = `Best value · save ${cfg.yearlySavePct}%`; }
      else { price = money(P.premium); per = '/ month'; sub = 'Billed monthly · cancel anytime'; }
    } else if (isFam(key)) {
      name = `Family · up to ${cfg.familyMax}`;
      if (yr) { price = money(P.family_year / 12); per = '/ month'; sub = `${money(P.family_year)} billed yearly · ${money(P.family_year / 12 / cfg.familyMax)} per person`; strike = money(P.family); tag = `Save ${cfg.familyYearlySavePct}%`; }
      else { price = money(P.family); per = '/ month'; sub = `About ${money(P.family / cfg.familyMax)} per person`; }
    } else { name = 'Lifetime'; price = money(P.lifetime); per = 'once'; sub = 'Pay once. Premium for life, no renewals.'; tag = 'Pay once'; }
    return `<button type="button" class="prp-opt${on ? ' on' : ''}${key === 'premium_year' ? ' best' : ''}" data-sel="${key}" role="radio" aria-checked="${on}">
      ${tag ? `<span class="prp-otag">${esc(tag)}</span>` : ''}
      <span class="prp-radio" aria-hidden="true">${on ? I.check : ''}</span>
      <span class="prp-ob"><b>${esc(name)}</b><small>${esc(sub)}</small>${cur ? '<em>Your current plan</em>' : ''}</span>
      <span class="prp-op">${strike ? `<s>${strike}</s>` : ''}<b>${price}</b><small>${per}</small></span></button>`;
  }
  function ctaLabel() {
    const P = cfg.prices, info = st.info;
    if (info && info.owner && info.plan === sel && !info.cancelAtEnd) return null;
    if (info && info.plan === 'lifetime' && !info.admin) return null;
    if (sel === 'lifetime') return `Get Lifetime · ${money(P.lifetime)}`;
    if (sel === 'premium_year') return `Continue · ${money(P.premium_year)}/year`;
    if (sel === 'family_year') return `Continue · ${money(P.family_year)}/year`;
    return `Continue · ${money(P[sel])}/month`;
  }

  function paint() {
    if (!alive) return;
    const info = st.info, open = cfg.paymentsOpen, S = cfg.stats || {};
    const until = info?.plan === 'lifetime' ? 'Yours for life' : info?.admin ? 'Developer account' : !info?.owner ? 'Through your family plan' : info?.until ? `${info.cancelAtEnd ? 'Ends' : 'Active until'} ${new Date(info.until).toLocaleDateString()}` : '';
    const activeBox = info ? `<div class="prp-active">${I.starFill}<div class="grow"><b>${isFam(info.plan) ? 'Premium Family' : info.plan === 'lifetime' ? 'Premium Lifetime' : 'Shukr Premium'} is active</b><small>${esc(until)}</small></div>
      ${info.owner && !info.cancelAtEnd && !info.admin && info.plan !== 'lifetime' ? `<button class="btn ghost sm" id="prpCancel">Cancel</button>` : ''}</div>` : '';
    // Social proof only from real data, only once it is meaningful.
    const proof = [];
    if (S.members >= 1000) proof.push(`<b>${nice(S.members)}</b> Muslims use Shukr`);
    if (S.prayersLogged >= 10000) proof.push(`<b>${nice(S.prayersLogged)}</b> prayers logged`);
    const mine = st.mine?.prayers >= 10 && !info ? `<p class="prp-mine">${I.heart} You’ve logged <b>${nice(st.mine.prayers)}</b> prayers with Shukr. Premium helps you keep that going.</p>` : '';
    const cta = ctaLabel();
    p.innerHTML = `<div class="prp">
      <section class="prp-hero"><span class="prp-badge">${I.starFill} Shukr Premium</span>
        <h1>Everything in Shukr.<br>Just ${money(cfg.prices.premium)} a month.</h1>
        <p>${CHATBOT_ENABLED ? 'A personal companion that remembers your journey, deeper insight into your worship and a calm, ad-free app.' : 'Deeper insight into your worship, more room to learn and a calm, ad-free app.'}</p>
        ${proof.length ? `<div class="prp-proof">${proof.join('<span aria-hidden="true">·</span>')}</div>` : ''}</section>
      ${mine}
      ${!open ? `<div class="prp-soon">${I.clock}<div><b>Payments open soon</b><small>Prices below are final. Nobody is charged while checkout is being set up.</small></div></div>` : ''}
      ${activeBox}
      <ul class="prp-bens">${BENEFITS.map(([ic, h, d]) => `<li><span class="prp-bi">${I[ic] || I.check}</span><div><b>${esc(h)}</b><small>${esc(d)}</small></div></li>`).join('')}</ul>
      <h2 class="prp-h" id="prpPlans">Choose your plan</h2>
      <div class="seg prp-cycle" role="tablist"><button role="tab" aria-selected="${cycle === 'year'}" data-cycle="year" class="${cycle === 'year' ? 'on' : ''}">Yearly <em>save ${cfg.yearlySavePct}%</em></button><button role="tab" aria-selected="${cycle === 'month'}" data-cycle="month" class="${cycle === 'month' ? 'on' : ''}">Monthly</button></div>
      <div class="prp-opts" role="radiogroup" aria-label="Plans">
        ${planCard(cycle === 'year' ? 'premium_year' : 'premium')}
        ${planCard(cycle === 'year' ? 'family_year' : 'family')}
        ${cfg.prices.lifetime ? planCard('lifetime') : ''}
      </div>
      <div class="prp-trust"><span>${I.check} Cancel anytime</span><span>${I.lock} Secure checkout</span><span>${I.heart} Prayer & Quran free forever</span></div>
      <button type="button" class="prp-freelink" data-go="/">Continue with the free version</button>
      ${famSection()}
      ${info ? perkSection() : ''}
      <h2 class="prp-h">Free vs Premium</h2>
      <div class="prp-tablew"><table class="prp-table"><thead><tr><th>Feature</th><th>Free</th><th class="prp-thp">Premium</th></tr></thead>
        <tbody>${ROWS.map(r => `<tr><th scope="row">${esc(r[0])}</th><td>${cell(r[1])}</td><td class="prp-tdp">${cell(r[2])}</td></tr>`).join('')}</tbody></table></div>
      <p class="prp-free">${I.users} Family gives up to ${cfg.familyMax} people their own Premium account.</p>
      <h2 class="prp-h">Questions</h2>
      <div class="prp-faq">${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
      <details class="prp-more" hidden><summary>Prefer just one thing? Individual add-ons</summary>
      <div class="prp-addons">
        ${CHATBOT_ENABLED ? `${addonCard('memory', 'Alim Memory', 'Alim remembers up to 300 things about you.')}
        ${addonCard('memory_plus', 'Alim Memory Plus', 'Up to 2,000 memories, goal coaching and weekly reflections.')}
        ${addonCard('mentor', 'Alim Life Mentor', 'Up to 20,000 memories, pattern recognition and Alim’s most capable model.')}` : ''}
        ${addonCard('noads', 'No Ads', 'No sponsored posts in your feed.')}
      </div></details>
      <div class="prp-addon prp-coins" id="coins"><div class="grow"><b>Coins</b><small>Send gifts to creators you love. Balance: ${nice(addon.me.coins)}</small></div>
        <div class="prp-cgrid">${(addon.cfg.coinPacks || []).map(([c, pr]) => `<button class="btn ghost sm" data-coins="${escAttr(c)}">${nice(c)} · $${esc(pr)}</button>`).join('')}</div></div>
      <p class="prp-fine">Prices in USD. Payments are processed securely by our payment partner. Monthly and yearly plans can be cancelled any time from this page; Lifetime is a one-time payment.</p>
      <div class="prp-cta" role="region" aria-label="Checkout">
        ${cta ? `<button class="btn accent block prp-go" id="prpGo">${esc(cta)}</button><small>${esc(PLAN_LABEL[sel])}${sel === 'lifetime' ? ' · one-time payment' : ' · cancel anytime'}${!open ? ' · payments open soon' : ''}</small>`
          : `<button class="btn ghost block" disabled>${info?.plan === 'lifetime' ? 'You have Premium for life' : 'This is your current plan'}</button>`}
      </div></div>`;
    bindGo(p); wire();
  }
  function addonCard(key, title, text) {
    const on = st.plans?.[key], price = addon.cfg.prices?.[key];
    return `<div class="prp-addon"><div class="grow"><b>${esc(title)}</b><small>${esc(text)}</small>${on ? `<em>${on.via === 'premium' ? 'Included in your Premium' : 'Active'}</em>` : ''}</div>
      ${on ? '' : `<button class="btn ghost sm" data-addon="${key}">${money(price)}/mo</button>`}</div>`;
  }
  function famSection() {
    const f = st.family;
    if (f && f.member) return `<div class="card prp-famc"><b>${I.users} You’re in ${esc(f.owner)}’s family plan</b><button class="btn ghost sm" id="prpLeave">Leave family</button></div>`;
    if (f) return `<div class="card prp-famc"><div class="prp-fh"><b>${I.users} Your family</b><small>${f.used} of ${f.seats} people</small></div>
      ${f.members.map(m => `<div class="prp-mem"><span class="grow">${esc(m.name || 'Member')}</span><button class="btn ghost sm" data-rm="${+m.id}">Remove</button></div>`).join('') || '<p class="prp-mut">No one has joined yet.</p>'}
      ${f.used < f.seats ? `<div class="prp-code">${famCode || f.code ? `<span>Invite code</span><b>${esc(famCode || f.code)}</b><button class="btn ghost sm" id="prpCopy">${I.copy} Copy</button>` : ''}<button class="btn soft sm" id="prpCodeNew">${famCode || f.code ? 'New code' : 'Create invite code'}</button></div>` : ''}</div>`;
    return `<details class="prp-join"><summary>Have a family invite code?</summary><div class="prp-row"><input class="input" id="prpCodeIn" maxlength="20" placeholder="Invite code" autocapitalize="characters"><button class="btn soft" id="prpJoin">Join</button></div></details>`;
  }
  function perkSection() {
    return `<div class="card prp-perks"><b>${I.gift} Your Premium perks</b>
      <div class="prp-perk"><div class="grow"><b>Monthly streak freeze</b><small>Protects your streak on a missed day.</small></div><button class="btn soft sm" id="prpFreeze" ${st.perks.freezeClaimed ? 'disabled' : ''}>${st.perks.freezeClaimed ? 'Claimed' : 'Claim'}</button></div>
      <div class="prp-perk"><div class="grow"><b>Learn Arabic hearts</b><small>Refill to 5 any time.</small></div><button class="btn soft sm" id="prpHearts">Refill</button></div>
      <div class="prp-perk"><div class="grow"><b>Insights & Budget Premium</b><small>90-day insights, records, 12-month cash flow.</small></div><button class="btn ghost sm" data-go="/insights">Open</button></div></div>`;
  }
  function wire() {
    $$('[data-cycle]', p).forEach(b => b.onclick = () => {
      cycle = b.dataset.cycle;
      const base = sel.replace('_year', '');
      if (sel !== 'lifetime') sel = cycle === 'year' ? base + '_year' : base;
      paint();
    });
    $$('[data-sel]', p).forEach(b => b.onclick = () => { if (sel === b.dataset.sel) return; sel = b.dataset.sel; vibrate(8); const sc = document.getElementById('main'), y = sc ? sc.scrollTop : 0; paint(); if (sc) sc.scrollTop = y; });
    $('#prpGo', p)?.addEventListener('click', async e => { const b = e.currentTarget; b.disabled = true; try { checkout(await api('/premium/subscribe', { body: { plan: sel } }), refresh); } catch (er) { toast(er.message); } finally { b.disabled = false; } });
    $$('[data-coins]', p).forEach(b => b.onclick = async () => { try { checkout(await api('/pay/coins', { body: { coins: +b.dataset.coins } }), refresh); } catch (e) { toast(e.message); } });
    $$('[data-addon]', p).forEach(b => b.onclick = async () => { b.disabled = true; try { checkout(await api('/pay/subscribe', { body: { plan: b.dataset.addon } }), refresh); } catch (e) { toast(e.message); } finally { b.disabled = false; } });
    $('#prpCancel', p)?.addEventListener('click', async () => { if (!(await confirmSheet('Cancel Premium?', 'It stays active until the end of the period you paid for.', 'Cancel at period end', true))) return; try { await api('/premium/cancel', { body: { plan: st.info.plan } }); toast('Cancelled — active until the period ends'); refresh(); } catch (e) { toast(e.message); } });
    $('#prpJoin', p)?.addEventListener('click', async () => { try { await api('/premium/family/join', { body: { code: $('#prpCodeIn', p).value } }); toast('Welcome to the family plan'); refresh(); } catch (e) { toast(e.message); } });
    $('#prpLeave', p)?.addEventListener('click', async () => { if (!(await confirmSheet('Leave the family plan?', 'You’ll go back to the free plan.', 'Leave', true))) return; try { await api('/premium/family/leave', { body: {} }); refresh(); } catch (e) { toast(e.message); } });
    $('#prpCodeNew', p)?.addEventListener('click', async () => { try { famCode = (await api('/premium/family/code', { body: {} })).code; paint(); } catch (e) { toast(e.message); } });
    $('#prpCopy', p)?.addEventListener('click', () => { const c = famCode || st.family?.code; navigator.clipboard?.writeText(c).then(() => toast('Copied'), () => toast(c)); });
    $$('[data-rm]', p).forEach(b => b.onclick = async () => { try { await api('/premium/family/' + b.dataset.rm, { method: 'DELETE' }); refresh(); } catch (e) { toast(e.message); } });
    $('#prpFreeze', p)?.addEventListener('click', async () => { try { await api('/premium/perks/freeze', { body: {} }); toast('Streak freeze added'); refresh(); } catch (e) { toast(e.message); } });
    $('#prpHearts', p)?.addEventListener('click', async () => { try { await api('/premium/perks/hearts', { body: {} }); toast('Hearts refilled'); } catch (e) { toast(e.message); } });
  }
  async function refresh() { try { if (await load()) paint(); } catch (e) { toast(e.message); } }
  try { if (await load()) paint(); } catch (e) { if (alive) p.innerHTML = `<div class="empty"><div class="big">${I.alert}</div>${esc(e.message)}</div>`; return; }
  if (query?.get('paid')) toast('Thank you! Your membership will be active in a moment.');
  if (query?.get('coins')) $('#coins', p)?.scrollIntoView({ block: 'center' });
  if (want) $('#prpPlans', p)?.scrollIntoView({ block: 'start' });
}
