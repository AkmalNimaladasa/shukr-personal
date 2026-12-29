// Freelance Pro (client): Fiverr-style services + Upwork-style projects, freelancer profiles, orders with milestones and two-way reviews.
// Routes: /freelance, /freelance/new, /freelance/(service|project)/:id, /freelance/u/:username, /freelance/orders, /freelance/orders/:id. Server: lib/features/freelance-pro.js
import { $, $$, esc, escAttr, I, api, state, shell, go, sheet, toast, onCleanup, confirmSheet } from '../core.js';
import { checkout } from '../views-money.js';

const CATL = { clipping: 'Clipping', 'video-editing': 'Video editing', design: 'Design', writing: 'Writing', 'social-media': 'Social media', translation: 'Translation', tutoring: 'Tutoring',
  'quran-teaching': 'Quran teaching', development: 'Web & apps', marketing: 'Marketing', 'voice-over': 'Voice-over', photography: 'Photography', data: 'Data & admin', business: 'Business', other: 'Other' };
const LVL = { entry: 'Entry level', intermediate: 'Intermediate', expert: 'Expert' };
const ST = { requirements: 'Needs requirements', in_progress: 'In progress', delivered: 'Delivered', revision: 'Revision requested', completed: 'Completed', cancelled: 'Cancelled', pending_payment: 'Awaiting payment' };
const usd = n => '$' + (+n || 0).toLocaleString(undefined, { maximumFractionDigits: (+n % 1) ? 2 : 0 });
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 3600 ? Math.max(1, Math.floor(s / 60)) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h' : s < 604800 ? Math.floor(s / 86400) + ' d' : Math.floor(s / 604800) + ' w'; };
const cat = c => CATL[c] || 'Other';
const stars = (n, cls = '') => `<span class="flp-stars ${cls}">${[1, 2, 3, 4, 5].map(i => i <= Math.round(n) ? I.starFill : I.star).join('')}</span>`;
const rating = (r, n) => n ? `<span class="flp-rt">${I.starFill}<b>${(+r).toFixed(1)}</b><small>(${n})</small></span>` : '<span class="flp-rt new">New</span>';
const av = (u, cls = '') => `<img class="flp-av ${cls}" src="${escAttr(u?.avatar || (u?.id ? '/api/avatar/' + u.id : '/icons/icon-192.png'))}" alt="" loading="lazy">`;
const days = n => `${n} day${n === 1 ? '' : 's'}`;
const rev = n => n < 0 ? 'Unlimited revisions' : `${n} revision${n === 1 ? '' : 's'}`;
const loadingHTML = '<div class="loading"><span class="spin"></span></div>';
async function uploadFile(f) {
  const r = await fetch('/api/social/media', { method: 'POST', headers: { 'Content-Type': f.type }, body: f, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed'); return j.media; }
const openChat = async orderId => { try { const r = await api(`/freelance-pro/orders/${orderId}/chat`, { body: {} }); go('/messages?id=' + encodeURIComponent(r.conversationId)); } catch (e) { toast(e.message); } };
const paid = (r, then) => { if (r.checkout) checkout(r.checkout, then); else then(); };
const tabs = cur => `<nav class="flp-tabs"><a href="#/freelance" ${cur === 'find' ? 'aria-current="page"' : ''}>Find</a><a href="#/freelance/new" ${cur === 'new' ? 'aria-current="page"' : ''}>${I.plus}Post</a><a href="#/freelance/orders" ${cur === 'orders' ? 'aria-current="page"' : ''}>Orders</a></nav>`;

function svcCard(s) {
  return `<a class="flp-svc" href="#/freelance/service/${+s.id}"><span class="flp-cover">${s.image ? `<img src="${escAttr(s.image)}" alt="" loading="lazy">` : `<i>${I.briefcase}</i>`}</span>
    <span class="flp-sv-b"><span class="flp-by">${av({ id: s.user_id, avatar: s.avatar }, 'xs')}<small>${esc(s.seller || 'Freelancer')}</small></span><b class="flp-st">${esc(s.title)}</b>
    <span class="flp-sv-f">${rating(s.rating, s.reviews)}<span class="flp-from"><small>From</small> <b>${usd(s.price)}</b></span></span></span></a>`;
}
function projCard(g) {
  return `<a class="flp-proj" href="#/freelance/project/${+g.id}"><span class="flp-pj-h"><b>${esc(g.title)}</b>${g.applied ? '<span class="flp-pill ok">Applied</span>' : ''}</span>
    <small class="flp-meta">${g.budget_type === 'hourly' ? 'Hourly' : 'Fixed price'} · <b>${usd(g.budget)}${g.budget_max ? '–' + usd(g.budget_max) : ''}${g.budget_type === 'hourly' ? '/hr' : ''}</b>${g.level ? ' · ' + esc(LVL[g.level]) : ''} · ${ago(g.created_at)} ago</small>
    <p>${esc(g.description.slice(0, 180))}${g.description.length > 180 ? '…' : ''}</p>
    <span class="flp-skills">${(g.skills || []).slice(0, 5).map(s => `<i>${esc(s)}</i>`).join('')}</span><small class="flp-meta">${I.users}${g.proposals} proposal${g.proposals === 1 ? '' : 's'} · ${esc(cat(g.category))}</small></a>`;
}

// ================= FIND =================
export async function viewFreelance(query) {
  const lt = query?.get?.('tab'); if (lt === 'post') return go('/freelance/new'); if (lt === 'mine') return go('/freelance/orders'); // legacy ?tab links
  const p = shell('Freelance'); p.classList.add('flp-page');
  let alive = true; onCleanup(() => { alive = false; });
  const f = { mode: query?.get?.('mode') === 'projects' ? 'projects' : 'services', q: query?.get?.('q') || '', cat: query?.get?.('cat') || '' };
  p.innerHTML = `${tabs('find')}<div class="flp-hero"><b>${f.mode === 'services' ? 'Hire trusted freelancers' : 'Find work you’re good at'}</b><span>${f.mode === 'services' ? 'Ready-made services with clear prices and delivery times.' : 'Clients post projects — send a proposal with your price.'}</span></div>
    <div class="flp-seg" role="tablist"><button data-m="services" class="${f.mode === 'services' ? 'on' : ''}">Services</button><button data-m="projects" class="${f.mode === 'projects' ? 'on' : ''}">Projects</button></div>
    <form class="flp-search" id="flpF"><span>${I.search}</span><input class="input" type="search" name="q" maxlength="80" placeholder="Search skills or services" value="${escAttr(f.q)}" aria-label="Search"><button class="flp-ibtn" type="button" id="flpFil" aria-label="Filters">${I.sliders}</button></form>
    <div class="chips flp-chips"><button class="chip ${!f.cat ? 'on' : ''}" data-c="">All</button>${Object.entries(CATL).map(([k, l]) => `<button class="chip ${f.cat === k ? 'on' : ''}" data-c="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="flp-act" id="flpAct"></div><div id="flpL">${loadingHTML}</div><button class="btn ghost block" id="flpMore" hidden>Load more</button>`;
  const L = $('#flpL', p); let off = 0;
  const qs = () => { const u = new URLSearchParams(); ['q', 'cat', 'min', 'max', 'days', 'rating', 'sort', 'type', 'level'].forEach(k => f[k] && u.set(k, f[k])); u.set('offset', off); return u; };
  const act = () => { const a = []; if (f.min || f.max) a.push(['price', `${f.min ? usd(f.min) : '$0'} – ${f.max ? usd(f.max) : 'any'}`]); if (f.days) a.push(['days', `Within ${days(+f.days)}`]); if (f.rating) a.push(['rating', `${f.rating}+ stars`]);
    if (f.type) a.push(['type', f.type === 'hourly' ? 'Hourly' : 'Fixed']); if (f.level) a.push(['level', LVL[f.level]]);
    $('#flpAct', p).innerHTML = a.map(([k, l]) => `<button class="flp-fchip" data-rm="${k}">${esc(l)} ${I.x}</button>`).join('');
    $$('[data-rm]', p).forEach(b => b.onclick = () => { if (b.dataset.rm === 'price') { delete f.min; delete f.max; } else delete f[b.dataset.rm]; load(true); }); };
  async function load(reset) {
    if (reset) { off = 0; L.innerHTML = loadingHTML; act(); }
    let d; try { d = await api(`/freelance-pro/${f.mode}?` + qs()); } catch (e) { if (alive) L.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    if (!alive) return;
    const items = f.mode === 'services' ? d.services : d.projects, html = items.map(f.mode === 'services' ? svcCard : projCard).join('');
    if (reset) L.innerHTML = html ? `<div class="${f.mode === 'services' ? 'flp-grid' : 'flp-list'}">${html}</div>` : `<div class="flp-empty">${I.briefcase}<b>${f.mode === 'services' ? 'No services here yet' : 'No open projects yet'}</b><span>${f.mode === 'services' ? 'Offer what you’re good at and be the first one people find.' : 'Need something done? Post it and freelancers will send proposals.'}</span><a class="btn accent sm" href="#/freelance/new?type=${f.mode === 'services' ? 'service' : 'project'}">${f.mode === 'services' ? 'Offer a service' : 'Post a project'}</a></div>`;
    else $('.flp-grid,.flp-list', L)?.insertAdjacentHTML('beforeend', html);
    off += items.length; $('#flpMore', p).hidden = !d.more;
  }
  $('#flpMore', p).onclick = () => load(false);
  $$('[data-m]', p).forEach(b => b.onclick = () => { f.mode = b.dataset.m; ['min', 'max', 'days', 'rating', 'sort', 'type', 'level'].forEach(k => delete f[k]); $$('[data-m]', p).forEach(x => x.classList.toggle('on', x === b));
    $('.flp-hero', p).innerHTML = f.mode === 'services' ? '<b>Hire trusted freelancers</b><span>Ready-made services with clear prices and delivery times.</span>' : '<b>Find work you’re good at</b><span>Clients post projects — send a proposal with your price.</span>'; load(true); });
  $$('[data-c]', p).forEach(b => b.onclick = () => { f.cat = b.dataset.c; $$('[data-c]', p).forEach(x => x.classList.toggle('on', x === b)); load(true); });
  $('#flpF', p).onsubmit = e => { e.preventDefault(); f.q = $('#flpF', p).q.value.trim(); load(true); };
  $('#flpFil', p).onclick = () => filters(f, () => load(true));
  load(true);
}
function filters(f, done) {
  const svc = f.mode === 'services';
  const grp = (key, opts) => `<div class="chips wrap" data-g="${key}">${opts.map(([v, l]) => `<button class="chip ${(f[key] || '') === v ? 'on' : ''}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;
  sheet(`<h3>Filters</h3><label class="lbl">Budget (USD)</label><div class="flp-row2"><input class="input" id="fMin" type="number" min="0" placeholder="Min" value="${escAttr(f.min || '')}"><input class="input" id="fMax" type="number" min="0" placeholder="Max" value="${escAttr(f.max || '')}"></div>
    ${svc ? `<label class="lbl">Delivery time</label>${grp('days', [['', 'Any'], ['1', '24 hours'], ['3', 'Up to 3 days'], ['7', 'Up to 7 days']])}
      <label class="lbl">Seller rating</label>${grp('rating', [['', 'Any'], ['4', '4+ stars'], ['4.5', '4.5+ stars']])}
      <label class="lbl">Sort by</label>${grp('sort', [['', 'Best match'], ['rating', 'Top rated'], ['low', 'Price: low'], ['high', 'Price: high'], ['new', 'Newest']])}`
    : `<label class="lbl">Budget type</label>${grp('type', [['', 'Any'], ['fixed', 'Fixed price'], ['hourly', 'Hourly']])}
      <label class="lbl">Experience level</label>${grp('level', [['', 'Any'], ['entry', 'Entry'], ['intermediate', 'Intermediate'], ['expert', 'Expert']])}
      <label class="lbl">Sort by</label>${grp('sort', [['', 'Newest'], ['budget', 'Highest budget']])}`}
    <div class="flp-row2"><button class="btn ghost" id="fClr">Clear</button><button class="btn accent" id="fGo">Show results</button></div>`, (sh, close) => {
    $$('[data-g]', sh).forEach(g => $$('.chip', g).forEach(b => b.onclick = () => { $$('.chip', g).forEach(x => x.classList.toggle('on', x === b)); }));
    $('#fClr', sh).onclick = () => { ['min', 'max', 'days', 'rating', 'sort', 'type', 'level'].forEach(k => delete f[k]); close(); done(); };
    $('#fGo', sh).onclick = () => { f.min = $('#fMin', sh).value; f.max = $('#fMax', sh).value; $$('[data-g]', sh).forEach(g => { f[g.dataset.g] = $('.chip.on', g)?.dataset.v || ''; });
      Object.keys(f).forEach(k => { if (f[k] === '' && k !== 'q' && k !== 'cat') delete f[k]; }); close(); done(); };
  });
}

// ================= SERVICE DETAIL =================
export async function viewService(id) {
  const p = shell('Service', { back: '/freelance' }); p.classList.add('flp-page');
  let alive = true; onCleanup(() => { alive = false; }); p.innerHTML = loadingHTML;
  let d; try { d = await api('/freelance-pro/services/' + (+id)); } catch (e) { p.innerHTML = `<div class="flp-empty">${I.alert}<b>${esc(e.message)}</b><a class="btn ghost sm" href="#/freelance">Back</a></div>`; return; }
  if (!alive) return;
  const s = d.service, u = d.seller, st = d.stats, pk = s.packages || []; let sel = Math.min(1, pk.length - 1);
  const pkgHTML = i => { const x = pk[i]; return `<div class="flp-pkg"><div class="flp-pkg-h"><b>${esc(x.title || x.name)}</b><span>${usd(x.price)}</span></div>
    <div class="flp-pkg-m"><span>${I.clock}${days(x.days)} delivery</span><span>${I.retry}${rev(x.revisions)}</span></div>
    <ul>${(x.features || []).map(f => `<li>${I.check}${esc(f)}</li>`).join('')}</ul>
    ${d.mine ? '' : `<button class="btn accent block" data-order="${i}">Continue (${usd(x.price)})</button>`}</div>`; };
  p.innerHTML = `<div class="flp-gal">${(s.gallery || []).map(g => `<img src="${escAttr(g)}" alt="" loading="lazy">`).join('') || `<span class="flp-gal0">${I.briefcase}</span>`}</div>
    <div class="flp-body"><h2 class="flp-h2">${esc(s.title)}</h2>
    <a class="flp-sellerrow" href="${u.username ? '#/freelance/u/' + escAttr(u.username) : '#/freelance'}">${av(u)}<span class="grow"><b>${esc(u.name || 'Freelancer')}</b>${st.topRated ? `<i class="flp-top">${I.starFill}Top rated</i>` : ''}<small>${esc(u.headline || cat(s.category))}</small></span>${rating(st.rating, st.reviews)}</a>
    ${s.status !== 'active' ? `<p class="flp-note">${I.info}This service is paused.</p>` : ''}
    ${pk.length > 1 ? `<div class="flp-pkgtabs">${pk.map((x, i) => `<button data-pk="${i}" class="${i === sel ? 'on' : ''}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    <div id="flpPkg">${pk.length ? pkgHTML(sel) : ''}</div>
    ${!d.mine ? `<button class="btn ghost block" id="flpAskS">${I.chat}Contact ${esc((u.name || 'seller').split(' ')[0])}</button>` : `<div class="flp-row2"><a class="btn ghost" href="#/freelance/new?type=service&edit=${s.id}">${I.edit}Edit</a><button class="btn ghost" id="flpPause">${s.status === 'active' ? 'Pause' : 'Activate'}</button></div><p class="muted small">${s.views || 0} views</p>`}
    ${pk.length > 1 ? `<h4 class="flp-sh">Compare packages</h4><div class="flp-cmp"><table><tr><th></th>${pk.map(x => `<th>${esc(x.name)}</th>`).join('')}</tr><tr><td>Price</td>${pk.map(x => `<td><b>${usd(x.price)}</b></td>`).join('')}</tr>
      <tr><td>Delivery</td>${pk.map(x => `<td>${days(x.days)}</td>`).join('')}</tr><tr><td>Revisions</td>${pk.map(x => `<td>${x.revisions < 0 ? 'Unlimited' : x.revisions}</td>`).join('')}</tr></table></div>` : ''}
    <h4 class="flp-sh">About this service</h4><p class="flp-desc">${esc(s.description)}</p>
    ${(s.faq || []).length ? `<h4 class="flp-sh">FAQ</h4>${s.faq.map(x => `<details class="flp-faq"><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join('')}` : ''}
    <h4 class="flp-sh">About the seller</h4><div class="flp-stats">${statCells(st, u)}</div>
    <h4 class="flp-sh">Reviews ${d.reviews.length ? `<small>${stars(st.rating, 'sm')} ${st.rating.toFixed(1)}</small>` : ''}</h4>${reviewsHTML(d.reviews)}
    ${d.more.length ? `<h4 class="flp-sh">More from this seller</h4><div class="flp-hs">${d.more.map(svcCard).join('')}</div>` : ''}
    <div class="flp-safe">${I.shield}<span>Keep chat and payment inside Shukr. Never share passwords or pay outside the app.</span></div>
    ${!d.mine ? `<button class="flp-report" data-report-kind="gig" data-report-id="${+s.id}">${I.flag}Report this service</button>` : ''}</div>`;
  const bindOrder = () => $$('[data-order]', p).forEach(b => b.onclick = () => orderSheet(s, +b.dataset.order));
  bindOrder();
  $$('[data-pk]', p).forEach(b => b.onclick = () => { sel = +b.dataset.pk; $$('[data-pk]', p).forEach(x => x.classList.toggle('on', x === b)); $('#flpPkg', p).innerHTML = pkgHTML(sel); bindOrder(); });
  $('#flpAskS', p)?.addEventListener('click', async () => { if (!u.username) return toast('This seller has no profile yet'); go('/u/' + u.username); });
  $('#flpPause', p)?.addEventListener('click', async () => { try { await api('/freelance-pro/services/' + s.id, { method: 'PUT', body: { status: s.status === 'active' ? 'paused' : 'active' } }); viewService(id); } catch (e) { toast(e.message); } });
}
function statCells(st, u) {
  return `<span><b>${st.completed}</b><small>Orders done</small></span><span><b>${st.responseHours ? (st.responseHours < 24 ? st.responseHours + ' h' : Math.round(st.responseHours / 24) + ' d') : '—'}</b><small>Avg. response</small></span>
    <span><b>${st.onTime == null ? '—' : st.onTime + '%'}</b><small>On time</small></span><span><b>${u?.since ? new Date(u.since).getFullYear() : '—'}</b><small>Member since</small></span>`;
}
const reviewsHTML = r => r.length ? `<div class="flp-revs">${r.map(x => `<div class="flp-rev"><div>${stars(x.stars, 'sm')}<b>${esc(x.name || 'Member')}</b><small>${ago(x.created_at)} ago</small></div>${x.title ? `<small class="muted">${esc(x.title)}</small>` : ''}${x.review ? `<p>${esc(x.review)}</p>` : ''}</div>`).join('')}</div>` : '<p class="muted small">No reviews yet.</p>';
function orderSheet(s, i) {
  const x = s.packages[i];
  sheet(`<h3>Order ${esc(x.name)}</h3><p class="muted small">${esc(s.title)}</p><div class="flp-sum"><span>${days(x.days)} delivery</span><span>${rev(x.revisions)}</span><b>${usd(x.price)}</b></div>
    <label class="lbl">Your requirements</label><textarea class="input" id="orR" rows="4" maxlength="3000" placeholder="What do you need? Links, files, style, deadline… You can also send these after ordering."></textarea>
    <p class="faint small">${I.shield} Your payment is held until you accept the delivery.</p><button class="btn accent block" id="orGo">Continue to checkout</button>`, (sh, close) => {
    $('#orGo', sh).onclick = async () => { const b = $('#orGo', sh); b.disabled = true;
      try { const r = await api(`/freelance-pro/services/${s.id}/order`, { body: { pkg: i, requirements: $('#orR', sh).value } }); close();
        paid(r, () => { toast('Order placed'); go('/freelance/orders/' + r.id); }); } catch (e) { toast(e.message); b.disabled = false; } }; });
}

// ================= PROJECT DETAIL =================
export async function viewProject(id) {
  const p = shell('Project', { back: '/freelance?mode=projects' }); p.classList.add('flp-page');
  let alive = true; onCleanup(() => { alive = false; }); p.innerHTML = loadingHTML;
  let d; try { d = await api('/freelance-pro/projects/' + (+id)); } catch (e) { p.innerHTML = `<div class="flp-empty">${I.alert}<b>${esc(e.message)}</b><a class="btn ghost sm" href="#/freelance?mode=projects">Back</a></div>`; return; }
  if (!alive) return;
  const g = d.project, mineP = d.proposals.find(x => !d.mine), hourly = g.budget_type === 'hourly';
  p.innerHTML = `<div class="flp-body"><span class="flp-pill ${g.status === 'open' ? 'ok' : ''}">${g.status === 'open' ? 'Open' : g.status === 'hired' ? 'In progress' : g.status === 'done' ? 'Completed' : 'Closed'}</span>
    <h2 class="flp-h2">${esc(g.title)}</h2><small class="muted">Posted ${ago(g.created_at)} ago · ${esc(cat(g.category))}</small>
    <div class="flp-facts"><span>${I.dollar}<b>${usd(g.budget)}${g.budget_max ? '–' + usd(g.budget_max) : ''}${hourly ? '/hr' : ''}</b><small>${hourly ? 'Hourly' : 'Fixed price'}</small></span>
      <span>${I.cap}<b>${esc(LVL[g.level] || 'Any level')}</b><small>Experience</small></span>${g.duration ? `<span>${I.clock}<b>${esc(g.duration)}</b><small>Duration</small></span>` : ''}<span>${I.users}<b>${g.proposals}</b><small>Proposals</small></span></div>
    <h4 class="flp-sh">Details</h4><p class="flp-desc">${esc(g.description)}</p>
    ${(g.skills || []).length ? `<h4 class="flp-sh">Skills</h4><div class="flp-skills">${g.skills.map(s => `<i>${esc(s)}</i>`).join('')}</div>` : ''}
    <h4 class="flp-sh">About the client</h4><div class="flp-client">${I.user}<span><b>${esc(g.client_name || 'Client')}</b><small>${d.client.posted} project${d.client.posted === 1 ? '' : 's'} posted · ${d.client.hired} hired${d.client.reviews ? ` · ${d.client.rating.toFixed(1)}★ from freelancers` : ''}</small></span></div>
    ${d.order ? `<a class="btn accent block" href="#/freelance/orders/${d.order.id}">${I.briefcase}Open the contract</a>` : ''}
    ${d.mine ? ownerProposals(d) : proposalBox(g, mineP)}
    ${!d.mine ? `<button class="flp-report" data-report-kind="gig" data-report-id="${+g.id}">${I.flag}Report this project</button>` : ''}</div>`;
  const reload = () => viewProject(id);
  $('#flpProp', p)?.addEventListener('submit', async e => { e.preventDefault(); const F = e.target, b = $('button', F); b.disabled = true;
    try { await api(`/freelance-pro/projects/${g.id}/proposals`, { body: { amount: F.amount.value, days: F.days.value, cover: F.cover.value, portfolio: F.portfolio.value } }); toast('Proposal sent'); reload(); } catch (er) { if (er.status === 402) { premiumNudge(er.message); } else toast(er.message); b.disabled = false; } });
  $('#flpWdP', p)?.addEventListener('click', async () => { if (!await confirmSheet('Withdraw proposal?', 'The client will no longer see it.', 'Withdraw', true)) return; try { await api(`/freelance-pro/proposals/${mineP.id}/withdraw`, { body: {} }); reload(); } catch (e) { toast(e.message); } });
  $$('[data-hire]', p).forEach(b => b.onclick = () => hireSheet(g, d.proposals.find(x => x.id === +b.dataset.hire)));
  $$('[data-decl]', p).forEach(b => b.onclick = async () => { try { await api(`/freelance-pro/proposals/${b.dataset.decl}/decline`, { body: {} }); reload(); } catch (e) { toast(e.message); } });
  $('#flpClose', p)?.addEventListener('click', async () => { if (!await confirmSheet('Close project?', 'It stops taking proposals.', 'Close', true)) return; await api(`/freelance-pro/projects/${g.id}/close`, { body: {} }).catch(e => toast(e.message)); reload(); });
}
function proposalBox(g, mine) {
  if (mine) return `<h4 class="flp-sh">Your proposal</h4><div class="flp-prop"><div class="flp-prop-h"><b>${usd(mine.amount)}${g.budget_type === 'hourly' ? '/hr' : ''}</b><span>${days(mine.days || 1)}</span><span class="flp-pill ${mine.status === 'hired' || mine.status === 'done' ? 'ok' : ''}">${esc(mine.status === 'sent' ? 'Sent' : mine.status)}</span></div><p>${esc(mine.cover || '')}</p>
    ${mine.status === 'sent' ? '<button class="btn ghost sm" id="flpWdP">Withdraw</button>' : ''}</div>`;
  if (g.status !== 'open') return '<p class="flp-note">This project is no longer taking proposals.</p>';
  return `<h4 class="flp-sh">Send a proposal</h4><form class="flp-form" id="flpProp"><div class="flp-row2"><div><label class="lbl">Your ${g.budget_type === 'hourly' ? 'hourly rate' : 'bid'} (USD)</label><input class="input" name="amount" type="number" min="1" step="0.01" required></div>
    <div><label class="lbl">Delivery (days)</label><input class="input" name="days" type="number" min="1" max="180" value="7" required></div></div>
    <label class="lbl">Cover letter</label><textarea class="input" name="cover" rows="5" maxlength="3000" required placeholder="Why you’re a good fit, similar work you’ve done, and how you’d approach it."></textarea>
    <label class="lbl">Portfolio link (optional)</label><input class="input" name="portfolio" type="url" maxlength="300" placeholder="https://"><button class="btn accent block">Send proposal</button></form>`;
}
function ownerProposals(d) {
  const g = d.project, hourly = g.budget_type === 'hourly';
  return `${g.status === 'open' ? '<button class="btn ghost sm" id="flpClose">Close project</button>' : ''}<h4 class="flp-sh">Proposals (${d.proposals.length})</h4>${d.proposals.map(x => `<div class="flp-prop">
    <a class="flp-prop-u" href="${x.username ? '#/freelance/u/' + escAttr(x.username) : '#'}">${av({ id: x.freelancer })}<span class="grow"><b>${esc(x.name || 'Freelancer')}</b>${x.stats?.topRated ? `<i class="flp-top">${I.starFill}Top rated</i>` : ''}<small>${esc(x.headline || '')}</small></span>${rating(x.stats?.rating, x.stats?.reviews)}</a>
    <div class="flp-prop-h"><b>${usd(x.amount)}${hourly ? '/hr' : ''}</b><span>${days(x.days || 1)}</span><span>${x.stats?.completed || 0} done</span><span class="flp-pill ${x.status === 'hired' || x.status === 'done' ? 'ok' : ''}">${esc(x.status === 'sent' ? 'New' : x.status)}</span></div>
    <p>${esc(x.cover || '')}</p>${x.portfolio ? `<a class="flp-link" href="${escAttr(x.portfolio)}" target="_blank" rel="noopener nofollow">${I.link}Portfolio</a>` : ''}
    ${x.status === 'sent' && g.status === 'open' ? `<div class="flp-row2"><button class="btn ghost sm" data-decl="${x.id}">Decline</button><button class="btn accent sm" data-hire="${x.id}">Hire</button></div>` : ''}</div>`).join('') || '<p class="muted small">No proposals yet. Freelancers usually reply within a day.</p>'}`;
}
function hireSheet(g, x) {
  const hourly = g.budget_type === 'hourly';
  sheet(`<h3>Hire ${esc(x.name || 'freelancer')}</h3><p class="muted small">${esc(g.title)}</p>
    ${hourly ? `<label class="lbl">Hours to fund first</label><input class="input" id="hH" type="number" min="1" max="160" value="10"><p class="faint small">At ${usd(x.amount)}/hr. Add more later as milestones.</p>` : `<div class="flp-sum"><span>${days(x.days || 1)}</span><b>${usd(x.amount)}</b></div>`}
    <p class="faint small">${I.shield} Payment is held until you approve the work.</p><button class="btn accent block" id="hGo">Hire and fund</button>`, (sh, close) => {
    $('#hGo', sh).onclick = async () => { const b = $('#hGo', sh); b.disabled = true;
      try { const r = await api(`/freelance-pro/proposals/${x.id}/hire`, { body: { hours: $('#hH', sh)?.value } }); close(); paid(r, () => { toast('Hired'); go('/freelance/orders/' + r.id); }); } catch (e) { toast(e.message); b.disabled = false; } }; });
}

// ================= FREELANCER PROFILE =================
export async function viewFreelancer(username) {
  const p = shell('Freelancer', { back: '/freelance' }); p.classList.add('flp-page');
  let alive = true; onCleanup(() => { alive = false; }); p.innerHTML = loadingHTML;
  let d; try { d = await api('/freelance-pro/u/' + encodeURIComponent(username)); } catch (e) { p.innerHTML = `<div class="flp-empty">${I.alert}<b>${esc(e.message)}</b></div>`; return; }
  if (!alive) return;
  const u = d.user, pr = d.profile, st = d.stats;
  p.innerHTML = `<div class="flp-prof"><div class="flp-ph">${av(u, 'lg')}<div><h2>${esc(u.name || 'Freelancer')}</h2>${st.topRated ? `<i class="flp-top">${I.starFill}Top rated</i>` : ''}<small>@${esc(u.username || '')}</small></div></div>
    ${pr.headline ? `<p class="flp-headline">${esc(pr.headline)}</p>` : ''}
    <div class="flp-pfacts">${rating(st.rating, st.reviews)}${pr.hourly ? `<span><b>${usd(pr.hourly)}</b>/hr</span>` : ''}${(pr.languages || []).length ? `<span>${I.globe}${esc(pr.languages.join(', '))}</span>` : ''}</div>
    ${d.mine ? `<a class="btn ghost block" href="#/freelance/new?type=profile">${I.edit}Edit freelancer profile</a>` : u.username ? `<a class="btn accent block" href="#/u/${escAttr(u.username)}">${I.chat}Contact</a>` : ''}</div>
    <div class="flp-body"><div class="flp-stats">${statCells(st, u)}</div>
    ${pr.bio ? `<h4 class="flp-sh">About</h4><p class="flp-desc">${esc(pr.bio)}</p>` : ''}
    ${(pr.skills || []).length ? `<h4 class="flp-sh">Skills</h4><div class="flp-skills">${pr.skills.map(s => `<i>${esc(s)}</i>`).join('')}</div>` : ''}
    ${(pr.portfolio || []).length ? `<h4 class="flp-sh">Portfolio</h4><div class="flp-port">${pr.portfolio.map(x => `<a ${x.url ? `href="${escAttr(x.url)}" target="_blank" rel="noopener nofollow"` : ''}>${x.image ? `<img src="${escAttr(x.image)}" alt="" loading="lazy">` : `<i>${I.link}</i>`}<span>${esc(x.title)}</span></a>`).join('')}</div>` : ''}
    <h4 class="flp-sh">Services</h4>${d.services.length ? `<div class="flp-grid">${d.services.map(svcCard).join('')}</div>` : '<p class="muted small">No services yet.</p>'}
    <h4 class="flp-sh">Reviews</h4>${reviewsHTML(d.reviews)}
    ${!d.mine ? `<button class="flp-report" data-report-kind="user" data-report-id="${+u.id}">${I.flag}Report this profile</button>` : ''}</div>`;
}

// ================= POST (service / project / profile) =================
export async function viewFreelanceNew(query) {
  const type = query?.get?.('type') || '', edit = +(query?.get?.('edit') || 0);
  const p = shell(type === 'service' ? (edit ? 'Edit service' : 'Offer a service') : type === 'project' ? 'Post a project' : type === 'profile' ? 'Freelancer profile' : 'Freelance', { back: type ? '/freelance/new' : '/freelance' }); p.classList.add('flp-page');
  let alive = true; onCleanup(() => { alive = false; });
  if (!type) { p.innerHTML = `${tabs('new')}<div class="flp-choose"><a href="#/freelance/new?type=service">${I.briefcase}<b>Offer a service</b><span>Set 3 packages with clear prices — clients order in one tap.</span></a>
    <a href="#/freelance/new?type=project">${I.megaphone}<b>Post a project</b><span>Describe what you need and get proposals from freelancers.</span></a>
    <a href="#/freelance/new?type=profile">${I.user}<b>Your freelancer profile</b><span>Headline, skills, hourly rate, languages and portfolio.</span></a></div>`; return; }
  p.innerHTML = loadingHTML;
  if (type === 'profile') return profileForm(p, () => alive);
  if (type === 'project') return projectForm(p);
  let cur = null; if (edit) { try { cur = (await api('/freelance-pro/services/' + edit)).service; } catch (e) { p.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; } }
  if (!alive) return; serviceForm(p, cur);
}
function serviceForm(p, cur) {
  const gallery = [...(cur?.gallery || [])], pk = cur?.packages || [];
  const pkRow = i => { const x = pk[i] || {}; return `<div class="flp-pkgf"><b>${['Basic', 'Standard', 'Premium'][i]}${i ? ' <small class="muted">(optional)</small>' : ''}</b>
    <div class="flp-row3"><label>Price $<input class="input" data-p="${i}" data-k="price" type="number" min="5" max="10000" value="${escAttr(x.price ?? '')}"></label><label>Days<input class="input" data-p="${i}" data-k="days" type="number" min="1" max="90" value="${escAttr(x.days ?? '')}"></label>
    <label>Revisions<select class="input" data-p="${i}" data-k="revisions">${[0, 1, 2, 3, 5, -1].map(n => `<option value="${n}" ${(x.revisions ?? 1) === n ? 'selected' : ''}>${n < 0 ? 'Unlimited' : n}</option>`).join('')}</select></label></div>
    <textarea class="input" data-p="${i}" data-k="features" rows="2" maxlength="600" placeholder="What’s included — one per line">${esc((x.features || []).join('\n'))}</textarea></div>`; };
  p.innerHTML = `<form class="flp-form" id="flpS"><label class="lbl">Title</label><input class="input" name="title" maxlength="100" required placeholder="I will…" value="${escAttr(cur?.title || '')}">
    <label class="lbl">Category</label><select class="input" name="category">${Object.entries(CATL).map(([k, l]) => `<option value="${k}" ${cur?.category === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <label class="lbl">Gallery</label><div class="flp-galf" id="flpG"></div>
    <label class="lbl">Description</label><textarea class="input" name="description" rows="6" maxlength="5000" required placeholder="What you do, your process, what you need from the client.">${esc(cur?.description || '')}</textarea>
    <label class="lbl">Packages</label>${[0, 1, 2].map(pkRow).join('')}
    <label class="lbl">FAQ <small class="muted">(optional)</small></label><div id="flpFaq">${(cur?.faq?.length ? cur.faq : [{ q: '', a: '' }]).map(faqRow).join('')}</div><button type="button" class="btn ghost sm" id="flpFaqAdd">${I.plus}Add question</button>
    <label class="lbl">Search tags</label><input class="input" name="tags" maxlength="200" placeholder="e.g. reels, captions, nasheed-free" value="${escAttr((cur?.tags || []).join(', '))}">
    <p class="faint small">${I.info} Keep it halal: no music production, no haram content, no fake reviews.</p>
    <button class="btn accent block">${cur ? 'Save changes' : 'Publish service'}</button></form>`;
  const drawG = () => { $('#flpG', p).innerHTML = gallery.map((u, i) => `<div class="flp-th"><img src="${escAttr(u)}" alt=""><button type="button" data-rm="${i}" aria-label="Remove">${I.x}</button></div>`).join('')
    + (gallery.length < 6 ? `<label class="flp-add">${I.camera}<span>Add image</span><input type="file" accept="image/*" multiple hidden id="flpGF"></label>` : '');
    $$('[data-rm]', p).forEach(b => b.onclick = () => { gallery.splice(+b.dataset.rm, 1); drawG(); });
    const inp = $('#flpGF', p); if (inp) inp.onchange = async e => { for (const file of [...e.target.files].slice(0, 6 - gallery.length)) { try { const m = await uploadFile(file); if (m.kind && m.kind !== 'image') throw new Error('Images only'); gallery.push(m.url); } catch (er) { toast(er.message); } } drawG(); }; };
  drawG();
  $('#flpFaqAdd', p).onclick = () => { if ($$('.flp-faqf', p).length < 8) $('#flpFaq', p).insertAdjacentHTML('beforeend', faqRow({ q: '', a: '' })); };
  $('#flpS', p).onsubmit = async e => { e.preventDefault(); const F = e.target, b = $('button.accent', F);
    const packages = [0, 1, 2].map(i => { const o = {}; $$(`[data-p="${i}"]`, p).forEach(x => { o[x.dataset.k] = x.dataset.k === 'features' ? x.value.split('\n').map(s => s.trim()).filter(Boolean) : x.value; }); return o; }).filter(x => x.price && x.days);
    const faq = $$('.flp-faqf', p).map(r => ({ q: $('[data-fq]', r).value, a: $('[data-fa]', r).value })).filter(x => x.q.trim() && x.a.trim());
    const body = { title: F.title.value, category: F.category.value, description: F.description.value, gallery, packages, faq, tags: F.tags.value };
    b.disabled = true;
    try { if (cur) { await api('/freelance-pro/services/' + cur.id, { method: 'PUT', body }); go('/freelance/service/' + cur.id); } else { const r = await api('/freelance-pro/services', { body }); toast('Service published'); go('/freelance/service/' + r.id); } } catch (er) { toast(er.message); b.disabled = false; } };
}
const faqRow = x => `<div class="flp-faqf"><input class="input" data-fq maxlength="160" placeholder="Question" value="${escAttr(x.q)}"><textarea class="input" data-fa rows="2" maxlength="800" placeholder="Answer">${esc(x.a)}</textarea></div>`;
function projectForm(p) {
  p.innerHTML = `<form class="flp-form" id="flpP"><label class="lbl">Title</label><input class="input" name="title" maxlength="120" required placeholder="e.g. Edit 10 short reminder videos">
    <label class="lbl">Category</label><select class="input" name="category">${Object.entries(CATL).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
    <label class="lbl">Describe the work</label><textarea class="input" name="description" rows="6" maxlength="5000" required placeholder="Goals, deliverables, examples, deadline."></textarea>
    <label class="lbl">Skills needed</label><input class="input" name="skills" maxlength="300" placeholder="e.g. Premiere Pro, Arabic captions">
    <label class="lbl">Budget</label><div class="flp-seg sm" id="flpBT"><button type="button" class="on" data-t="fixed">Fixed price</button><button type="button" data-t="hourly">Hourly</button></div>
    <div class="flp-row2"><div><label class="lbl" id="flpBL">Budget from ($)</label><input class="input" name="budget" type="number" min="1" required></div><div><label class="lbl">Up to ($, optional)</label><input class="input" name="budgetMax" type="number" min="1"></div></div>
    <label class="lbl">Experience level</label><div class="chips wrap" id="flpLv">${Object.entries(LVL).map(([k, l], i) => `<button type="button" class="chip ${i === 1 ? 'on' : ''}" data-l="${k}">${esc(l)}</button>`).join('')}</div>
    <label class="lbl">Expected duration</label><select class="input" name="duration"><option value="">Not sure</option><option>Less than a week</option><option>1–4 weeks</option><option>1–3 months</option><option>Ongoing</option></select>
    <button class="btn accent block">Post project</button></form>`;
  let bt = 'fixed';
  $$('#flpBT button', p).forEach(b => b.onclick = () => { bt = b.dataset.t; $$('#flpBT button', p).forEach(x => x.classList.toggle('on', x === b)); $('#flpBL', p).textContent = bt === 'hourly' ? 'Rate from ($/hr)' : 'Budget from ($)'; });
  $$('#flpLv .chip', p).forEach(b => b.onclick = () => $$('#flpLv .chip', p).forEach(x => x.classList.toggle('on', x === b)));
  $('#flpP', p).onsubmit = async e => { e.preventDefault(); const F = e.target, b = $('button.accent', F); b.disabled = true;
    try { const r = await api('/freelance-pro/projects', { body: { title: F.title.value, category: F.category.value, description: F.description.value, skills: F.skills.value, budgetType: bt, budget: F.budget.value, budgetMax: F.budgetMax.value, level: $('#flpLv .chip.on', p)?.dataset.l, duration: F.duration.value } });
      toast('Project posted'); go('/freelance/project/' + r.id); } catch (er) { toast(er.message); b.disabled = false; } };
}
async function profileForm(p, alive) {
  let d; try { d = await api('/freelance-pro/profile'); } catch (e) { p.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  if (!alive()) return;
  const pr = d.profile, port = [...(pr.portfolio || [])];
  p.innerHTML = `<form class="flp-form" id="flpPr"><label class="lbl">Headline</label><input class="input" name="headline" maxlength="120" placeholder="e.g. Quran tutor & Arabic translator" value="${escAttr(pr.headline || '')}">
    <label class="lbl">About you</label><textarea class="input" name="bio" rows="5" maxlength="3000">${esc(pr.bio || '')}</textarea>
    <label class="lbl">Skills</label><input class="input" name="skills" maxlength="400" placeholder="Comma separated" value="${escAttr((pr.skills || []).join(', '))}">
    <div class="flp-row2"><div><label class="lbl">Hourly rate ($)</label><input class="input" name="hourly" type="number" min="1" max="1000" value="${escAttr(pr.hourly ?? '')}"></div><div><label class="lbl">Languages</label><input class="input" name="languages" maxlength="200" placeholder="English, Arabic" value="${escAttr((pr.languages || []).join(', '))}"></div></div>
    <label class="lbl">Portfolio</label><div id="flpPo"></div><div class="flp-row2"><input class="input" id="poT" maxlength="80" placeholder="Title"><input class="input" id="poU" type="url" maxlength="300" placeholder="https:// link"></div>
    <div class="flp-row2"><label class="btn ghost sm">${I.camera}Add image<input type="file" accept="image/*" hidden id="poI"></label><button type="button" class="btn ghost sm" id="poAdd">${I.plus}Add item</button></div>
    <button class="btn accent block">Save profile</button>${d.me?.username ? `<a class="btn ghost block" href="#/freelance/u/${escAttr(d.me.username)}">View public profile</a>` : ''}</form>`;
  let img = '';
  const draw = () => { $('#flpPo', p).innerHTML = port.map((x, i) => `<div class="flp-poi">${x.image ? `<img src="${escAttr(x.image)}" alt="">` : I.link}<span class="grow">${esc(x.title)}</span><button type="button" data-rm="${i}" aria-label="Remove">${I.x}</button></div>`).join('');
    $$('[data-rm]', p).forEach(b => b.onclick = () => { port.splice(+b.dataset.rm, 1); draw(); }); };
  draw();
  $('#poI', p).onchange = async e => { try { img = (await uploadFile(e.target.files[0])).url; toast('Image ready — add a title and tap Add item'); } catch (er) { toast(er.message); } };
  $('#poAdd', p).onclick = () => { const t = $('#poT', p).value.trim(), u = $('#poU', p).value.trim(); if (!t || (!u && !img)) return toast('Add a title and a link or image'); if (u && !/^https:\/\//.test(u)) return toast('Links must start with https://');
    if (port.length >= 12) return toast('Up to 12 items'); port.push({ title: t, url: u, image: img }); img = ''; $('#poT', p).value = ''; $('#poU', p).value = ''; draw(); };
  $('#flpPr', p).onsubmit = async e => { e.preventDefault(); const F = e.target;
    try { await api('/freelance-pro/profile', { method: 'PUT', body: { headline: F.headline.value, bio: F.bio.value, skills: F.skills.value, hourly: F.hourly.value, languages: F.languages.value, portfolio: port } }); toast('Profile saved');
      if (d.me?.username) go('/freelance/u/' + d.me.username); } catch (er) { toast(er.message); } };
}

// ================= ORDERS =================
export async function viewFreelanceOrders(query) {
  const p = shell('Orders', { back: '/freelance' }); p.classList.add('flp-page');
  let alive = true; onCleanup(() => { alive = false; });
  const tab = query?.get?.('tab') || 'buying';
  p.innerHTML = `${tabs('orders')}<div class="flp-seg">${[['buying', 'Buying'], ['selling', 'Selling'], ['posted', 'Posted'], ['mine', 'My work']].map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="flpO">${loadingHTML}</div>`;
  let d; try { d = await api('/freelance-pro/orders'); } catch (e) { $('#flpO', p).innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  if (!alive) return;
  const ord = (o, role) => `<a class="flp-ord" href="#/freelance/orders/${o.id}">${o.image ? `<img src="${escAttr(o.image)}" alt="" loading="lazy">` : `<span class="flp-oi">${o.kind === 'project' ? I.megaphone : I.briefcase}</span>`}
    <span class="grow"><b>${esc(o.title)}</b><small>${esc(role === 'buyer' ? o.seller_name : o.buyer_name)} · ${usd(o.amount)}</small><span class="flp-ost ${escAttr(o.status)}">${esc(ST[o.status] || o.status)}</span></span></a>`;
  const empty = (t, href, l) => `<div class="flp-empty">${I.briefcase}<b>${t}</b>${href ? `<a class="btn accent sm" href="${href}">${l}</a>` : ''}</div>`;
  const draw = t => { const O = $('#flpO', p);
    if (t === 'buying') O.innerHTML = d.buying.map(o => ord(o, 'buyer')).join('') || empty('No orders yet', '#/freelance', 'Browse services');
    if (t === 'selling') O.innerHTML = d.selling.map(o => ord(o, 'seller')).join('') || empty('No client orders yet', '#/freelance/new?type=service', 'Offer a service');
    if (t === 'posted') O.innerHTML = d.projects.map(g => `<a class="flp-ord" href="#/freelance/project/${g.id}"><span class="flp-oi">${I.megaphone}</span><span class="grow"><b>${esc(g.title)}</b><small>${usd(g.budget)}${g.budget_type === 'hourly' ? '/hr' : ''} · ${g.proposals} new proposal${g.proposals === 1 ? '' : 's'}</small><span class="flp-ost ${escAttr(g.status)}">${esc(g.status)}</span></span></a>`).join('') || empty('You haven’t posted a project', '#/freelance/new?type=project', 'Post a project');
    if (t === 'mine') O.innerHTML = `<h4 class="flp-sh">Your services</h4>${d.services.map(s => `<a class="flp-ord" href="#/freelance/service/${s.id}">${s.image ? `<img src="${escAttr(s.image)}" alt="">` : `<span class="flp-oi">${I.briefcase}</span>`}<span class="grow"><b>${esc(s.title)}</b><small>From ${usd(s.price)} · ${s.views} views · ${s.orders} orders</small><span class="flp-ost ${escAttr(s.status)}">${esc(s.status)}</span></span></a>`).join('') || '<p class="muted small">No services yet.</p>'}
      <h4 class="flp-sh">Your proposals</h4>${d.proposals.map(x => `<a class="flp-ord" href="#/freelance/project/${x.gig_id}"><span class="flp-oi">${I.send}</span><span class="grow"><b>${esc(x.title)}</b><small>${usd(x.amount)} · ${ago(x.created_at)} ago</small><span class="flp-ost ${escAttr(x.status)}">${esc(x.status === 'sent' ? 'Sent' : x.status)}</span></span></a>`).join('') || '<p class="muted small">No proposals yet.</p>'}
      <a class="btn ghost block" href="#/freelance/new?type=profile">${I.user}Edit freelancer profile</a>`; };
  draw(tab);
  $$('[data-t]', p).forEach(b => b.onclick = () => { $$('[data-t]', p).forEach(x => x.classList.toggle('on', x === b)); draw(b.dataset.t); });
}
const STEPS = ['Ordered', 'Requirements', 'In progress', 'Delivered', 'Completed'];
const stepOf = s => ({ requirements: 1, in_progress: 2, revision: 2, delivered: 3, completed: 4 })[s] ?? 0;
export async function viewFreelanceOrder(id) {
  const p = shell('Order', { back: '/freelance/orders' }); p.classList.add('flp-page');
  let alive = true; onCleanup(() => { alive = false; }); p.innerHTML = loadingHTML;
  let d; try { d = await api('/freelance-pro/orders/' + (+id)); } catch (e) { p.innerHTML = `<div class="flp-empty">${I.alert}<b>${esc(e.message)}</b></div>`; return; }
  if (!alive) return;
  const o = d.order, buyer = d.role === 'buyer', step = stepOf(o.status), mineRev = d.reviews.find(r => r.role === (buyer ? 'client' : 'freelancer'));
  const other = buyer ? { n: o.seller_name, u: o.seller_username } : { n: o.buyer_name, u: o.buyer_username };
  const revLeft = o.revisions < 0 ? 'unlimited' : Math.max(0, o.revisions - o.revisions_used);
  p.innerHTML = `<div class="flp-body"><span class="flp-ost ${escAttr(o.status)}">${esc(ST[o.status] || o.status)}</span><h2 class="flp-h2">${esc(o.title)}</h2>
    <small class="muted">#${o.id} · ${usd(o.amount)} · ${buyer ? 'Seller' : 'Client'}: ${other.u ? `<a href="#/freelance/u/${escAttr(other.u)}">${esc(other.n)}</a>` : esc(other.n)}${o.due_at && !['completed', 'cancelled'].includes(o.status) ? ` · due ${new Date(o.due_at).toLocaleDateString()}` : ''}</small>
    ${o.status !== 'cancelled' ? `<ol class="flp-steps">${STEPS.map((s, i) => `<li class="${i < step ? 'done' : i === step ? 'cur' : ''}"><i></i><span>${s}</span></li>`).join('')}</ol>` : ''}
    <button class="btn ghost block" id="flpChat">${I.chat}Message ${esc((other.n || '').split(' ')[0] || 'them')}</button>
    ${action(o, buyer, revLeft)}
    ${o.requirements ? `<h4 class="flp-sh">Requirements</h4><p class="flp-desc">${esc(o.requirements)}</p>` : ''}
    ${o.revision_note && ['revision', 'in_progress'].includes(o.status) ? `<h4 class="flp-sh">Revision request</h4><p class="flp-desc">${esc(o.revision_note)}</p>` : ''}
    ${o.delivery ? `<h4 class="flp-sh">Delivery</h4><div class="flp-deliv">${linkify(o.delivery)}</div>` : ''}
    ${o.kind === 'project' ? milestonesHTML(d.milestones, buyer, o) : ''}
    ${d.reviews.length ? `<h4 class="flp-sh">Reviews</h4>${d.reviews.map(r => `<div class="flp-rev"><div>${stars(r.stars, 'sm')}<b>${r.role === 'client' ? 'Client' : 'Freelancer'}</b></div>${r.review ? `<p>${esc(r.review)}</p>` : ''}</div>`).join('')}` : ''}
    ${o.status === 'completed' && !mineRev ? `<button class="btn accent block" id="flpRv">${I.star}Review the ${buyer ? 'seller' : 'client'}</button>` : ''}
    <div class="flp-safe">${I.shield}<span>Problem with this order? Talk to the other side first. If you can’t agree, open a dispute and our team will look at the chat and delivery.</span></div>
    <button class="flp-report" data-report-kind="gig" data-report-id="${+(o.gig_id || o.service_id || o.id)}">${I.flag}Open a dispute</button></div>`;
  const reload = () => viewFreelanceOrder(id);
  const post = async (path, body, msg) => { try { await api(`/freelance-pro/orders/${o.id}/${path}`, { body }); toast(msg); reload(); } catch (e) { toast(e.message); } };
  $('#flpChat', p).onclick = () => openChat(o.id);
  $('#flpReq', p)?.addEventListener('click', () => post('requirements', { text: $('#flpReqT', p).value }, 'Requirements sent — the clock has started'));
  $('#flpDel', p)?.addEventListener('click', () => post('deliver', { message: $('#flpDelT', p).value, link: $('#flpDelL', p).value }, 'Delivered'));
  $('#flpAcc', p)?.addEventListener('click', async () => { if (await confirmSheet('Accept delivery?', 'This completes the order and releases payment to the seller.', 'Accept')) post('accept', {}, 'Order completed'); });
  $('#flpRevB', p)?.addEventListener('click', () => sheet(`<h3>Ask for a revision</h3><p class="muted small">${revLeft} left on this order.</p><textarea class="input" id="rvN" rows="4" maxlength="2000" placeholder="What should change?"></textarea><button class="btn accent block" id="rvGo">Send</button>`,
    (sh, close) => { $('#rvGo', sh).onclick = async () => { try { await api(`/freelance-pro/orders/${o.id}/revision`, { body: { note: $('#rvN', sh).value } }); close(); toast('Revision requested'); reload(); } catch (e) { toast(e.message); } }; }));
  $('#flpCan', p)?.addEventListener('click', async () => { if (await confirmSheet('Cancel order?', 'This can’t be undone.', 'Cancel order', true)) post('cancel', {}, 'Order cancelled'); });
  $('#flpRv', p)?.addEventListener('click', () => reviewSheet(o, buyer, reload));
  $('#flpMsA', p)?.addEventListener('click', () => sheet(`<h3>Add a milestone</h3><input class="input" id="msT" maxlength="120" placeholder="e.g. First draft"><input class="input" id="msA" type="number" min="5" placeholder="Amount ($)"><button class="btn accent block" id="msGo">Add and fund</button>`,
    (sh, close) => { $('#msGo', sh).onclick = async () => { try { const r = await api(`/freelance-pro/orders/${o.id}/milestones`, { body: { title: $('#msT', sh).value, amount: $('#msA', sh).value } }); close(); paid(r, () => { toast('Milestone added'); reload(); }); } catch (e) { toast(e.message); } }; }));
  $$('[data-ms]', p).forEach(b => b.onclick = async () => { try { const r = await api(`/freelance-pro/milestones/${b.dataset.ms}/${b.dataset.a}`, { body: {} }); paid(r, () => { toast('Updated'); reload(); }); } catch (e) { toast(e.message); } });
}
const linkify = t => esc(t).replace(/(https:\/\/[^\s<]+)/g, u => `<a href="${u}" target="_blank" rel="noopener nofollow">${u}</a>`).replace(/\n/g, '<br>');
function action(o, buyer, revLeft) {
  const s = o.status;
  if (buyer && s === 'requirements') return `<div class="flp-box"><b>Send your requirements to start</b><textarea class="input" id="flpReqT" rows="4" maxlength="3000" placeholder="Links, files, style, anything the seller needs."></textarea><button class="btn accent block" id="flpReq">Start order</button><button class="flp-link" id="flpCan">Cancel order</button></div>`;
  if (!buyer && s === 'requirements') return `<div class="flp-box"><b>Waiting for the client’s requirements.</b><small>The delivery clock starts once they send them.</small><button class="flp-link" id="flpCan">Cancel order</button></div>`;
  if (!buyer && (s === 'in_progress' || s === 'revision')) return `<div class="flp-box"><b>${s === 'revision' ? 'Deliver the revision' : 'Deliver your work'}</b><textarea class="input" id="flpDelT" rows="3" maxlength="3000" placeholder="Message to the client"></textarea><input class="input" id="flpDelL" type="url" maxlength="300" placeholder="https:// link to the files (optional)"><button class="btn accent block" id="flpDel">Deliver</button></div>`;
  if (buyer && (s === 'in_progress' || s === 'revision')) return `<div class="flp-box"><b>${s === 'revision' ? 'Revision in progress' : 'Work in progress'}</b><small>You’ll be notified when it’s delivered.</small></div>`;
  if (buyer && s === 'delivered') return `<div class="flp-box"><b>Review the delivery</b><small>Accept to complete the order, or ask for changes (${revLeft} revision${revLeft === 1 ? '' : 's'} left).</small><div class="flp-row2"><button class="btn ghost" id="flpRevB" ${revLeft === 0 ? 'disabled' : ''}>Ask for revision</button><button class="btn accent" id="flpAcc">Accept</button></div></div>`;
  if (!buyer && s === 'delivered') return `<div class="flp-box"><b>Delivered — waiting for the client to accept.</b></div>`;
  return '';
}
function milestonesHTML(ms, buyer, o) {
  const lbl = { pending: 'Not funded', funded: 'Funded', submitted: 'Submitted', approved: 'Approved' };
  const open = !['completed', 'cancelled'].includes(o.status);
  return `<h4 class="flp-sh">Milestones</h4>${ms.map(m => `<div class="flp-ms"><span class="grow"><b>${esc(m.title)}</b><small>${usd(m.amount)} · ${lbl[m.status] || m.status}${m.note ? ' · ' + esc(m.note) : ''}</small></span>
    ${buyer && m.status === 'pending' ? `<button class="btn ghost sm" data-ms="${m.id}" data-a="fund">Fund</button>` : ''}${!buyer && m.status === 'funded' ? `<button class="btn accent sm" data-ms="${m.id}" data-a="submit">Submit</button>` : ''}
    ${buyer && m.status === 'submitted' ? `<button class="btn accent sm" data-ms="${m.id}" data-a="approve">Approve</button>` : ''}</div>`).join('') || '<p class="muted small">Split bigger projects into milestones and approve each one.</p>'}
    ${buyer && open ? `<button class="btn ghost sm" id="flpMsA">${I.plus}Add milestone</button>` : ''}`;
}
function reviewSheet(o, buyer, done) {
  let n = 0;
  sheet(`<h3>Review the ${buyer ? 'seller' : 'client'}</h3><div class="flp-rate">${[1, 2, 3, 4, 5].map(i => `<button data-n="${i}" aria-label="${i} stars">${I.star}</button>`).join('')}</div>
    <textarea class="input" id="rwT" rows="3" maxlength="1500" placeholder="How was it working together?"></textarea><button class="btn accent block" id="rwGo">Submit review</button>`, (sh, close) => {
    $$('[data-n]', sh).forEach(b => b.onclick = () => { n = +b.dataset.n; $$('[data-n]', sh).forEach(x => { x.innerHTML = +x.dataset.n <= n ? I.starFill : I.star; x.classList.toggle('on', +x.dataset.n <= n); }); });
    $('#rwGo', sh).onclick = async () => { if (!n) return toast('Tap the stars'); try { await api(`/freelance-pro/orders/${o.id}/review`, { body: { stars: n, review: $('#rwT', sh).value } }); close(); toast('Thanks for your review'); done(); } catch (e) { toast(e.message); } }; });
}

export const routes = [
  [/^\/freelance$/, (m, q) => viewFreelance(q)],
  [/^\/freelance\/new$/, (m, q) => viewFreelanceNew(q)],
  [/^\/freelance\/service\/(\d+)$/, m => viewService(m[1])],
  [/^\/freelance\/project\/(\d+)$/, m => viewProject(m[1])],
  [/^\/freelance\/u\/([A-Za-z0-9_.-]{1,40})$/, m => viewFreelancer(m[1])],
  [/^\/freelance\/orders$/, (m, q) => viewFreelanceOrders(q)],
  [/^\/freelance\/orders\/(\d+)$/, m => viewFreelanceOrder(m[1])],
];
function premiumNudge(msg) {
  sheet(`<div class="flp-prem"><span class="flp-prem-ic">${I.crown || I.sparkle}</span><h3>Unlimited proposals with Premium</h3><p class="muted">${esc(msg)}</p>
    <ul class="flp-prem-l"><li>${I.check} Unlimited freelance proposals</li><li>${I.check} Apply to every job on Shukr</li><li>${I.check} Everything else in Shukr Premium</li></ul>
    <a class="btn accent block" href="#/premium" data-close>See Premium</a><button class="btn ghost block" data-close style="margin-top:8px">Not now</button></div>`, (el, close) => { el.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close)); });
}
