// Marketplace Pro (client): /market, /market/new, /market/:id, /market/mine. Server: lib/features/market-pro.js (/api/market-pro/*).
import { $, $$, esc, escAttr, I, api, state, shell, go, sheet, toast, onCleanup, confirmSheet } from '../core.js';
import { checkout } from '../views-money.js';

const CAT = { vehicles: ['Vehicles', 'route'], property: ['Property', 'home'], tuition: ['Classes', 'cap'], services: ['Services', 'briefcase'], electronics: ['Electronics', 'bulb'], phones: ['Phones', 'phone'],
  home: ['Home & furniture', 'home'], appliances: ['Appliances', 'settings'], clothing: ['Clothing', 'tag'], 'modest-fashion': ['Modest fashion', 'sparkle'], beauty: ['Beauty', 'heart'], family: ['Baby & family', 'users'],
  hobbies: ['Hobbies', 'star'], books: ['Books', 'book'], islamic: ['Islamic items', 'moon'], sports: ['Sports', 'target'], garden: ['Garden', 'leaf'], pets: ['Pets', 'heart'], food: ['Food', 'gift'],
  tickets: ['Tickets', 'cal'], business: ['Business', 'chart'], toys: ['Toys', 'smile'], free: ['Free stuff', 'gift'], other: ['Other', 'grid'] };
const COND = { new: 'New', 'like-new': 'Used – like new', good: 'Used – good', fair: 'Used – fair', used: 'Used' };
const DELIV = { pickup: 'Local pickup', shipping: 'Delivery / shipping', both: 'Pickup or delivery' };
const CURS = ['USD', 'LKR', 'GBP', 'EUR', 'AED', 'SAR', 'QAR', 'KWD', 'PKR', 'INR', 'BDT', 'MYR', 'IDR', 'TRY', 'EGP', 'NGN', 'KES', 'ZAR', 'AUD', 'CAD'];
const money = (n, c = 'USD') => { n = +n || 0; try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); } catch (e) { return c + ' ' + n; } };
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 3600 ? Math.max(1, Math.floor(s / 60)) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h' : s < 604800 ? Math.floor(s / 86400) + ' d' : Math.floor(s / 604800) + ' w'; };
const catLabel = c => (CAT[c] || CAT.other)[0];
const priceOf = l => l.category === 'free' ? 'Free' : money(l.price, l.currency);
const stars = (n, cls = '') => `<span class="mkp-stars ${cls}" aria-label="${(+n || 0).toFixed(1)} out of 5">${[1, 2, 3, 4, 5].map(i => i <= Math.round(n) ? I.starFill : I.star).join('')}</span>`;
const myLoc = () => { const s = state.user?.settings || {}; return s.lat != null && s.lat !== '' && s.lng != null ? { lat: +s.lat, lng: +s.lng, city: s.city || '' } : null; };
async function uploadFile(f) {
  const r = await fetch('/api/social/media', { method: 'POST', headers: { 'Content-Type': f.type }, body: f, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed'); return j.media; }
const statusPill = s => s === 'sold' ? '<span class="mkp-pill sold">Sold</span>' : s === 'pending' ? '<span class="mkp-pill res">Reserved</span>' : s === 'unpaid' ? '<span class="mkp-pill warn">Not published</span>' : '';

function card(l) {
  return `<a class="mkp-card" href="#/market/${+l.id}"><span class="mkp-img">${l.photo ? `<img src="${escAttr(l.photo)}" alt="" loading="lazy" decoding="async">` : I.image}${statusPill(l.status)}
    ${l.saved ? `<i class="mkp-saved">${I.heartFill}</i>` : ''}</span><b class="mkp-price">${priceOf(l)}</b><span class="mkp-ttl">${esc(l.title)}</span>
    <small class="mkp-sub">${l.dist != null ? (l.dist < 1 ? '<1' : Math.round(l.dist)) + ' km away' : esc(l.location || catLabel(l.category))}</small></a>`;
}
const tabs = cur => `<nav class="mkp-tabs"><a href="#/market" ${cur === 'browse' ? 'aria-current="page"' : ''}>Browse</a><a href="#/market/new" ${cur === 'new' ? 'aria-current="page"' : ''}>${I.plus}Sell</a><a href="#/market/mine" ${cur === 'mine' ? 'aria-current="page"' : ''}>Your listings</a></nav>`;

// ================= BROWSE =================
const FKEYS = ['q', 'cat', 'cond', 'min', 'max', 'delivery', 'km', 'sort'];
export async function viewMarket(query) {
  const lt = query?.get?.('tab'); if (lt === 'sell') return go('/market/new'); if (lt === 'mine') return go('/market/mine'); // legacy ?tab links
  const p = shell('Marketplace'); p.classList.add('mkp-page');
  let alive = true; onCleanup(() => { alive = false; });
  const f = {}; FKEYS.forEach(k => { const v = query?.get?.(k); if (v) f[k] = v; });
  const loc = myLoc();
  p.innerHTML = `${tabs('browse')}<form class="mkp-search" id="mkpF" role="search"><span class="mkp-sicon">${I.search}</span><input class="input" type="search" name="q" placeholder="Search Marketplace" value="${escAttr(f.q || '')}" maxlength="80" aria-label="Search">
    <button class="mkp-ibtn" type="button" id="mkpFil" aria-label="Filters">${I.sliders}<i class="mkp-dot" hidden></i></button></form>
    <div class="chips mkp-chips" id="mkpCats"><button class="chip ${!f.cat ? 'on' : ''}" data-cat="">All</button>${Object.entries(CAT).map(([k, [l, ic]]) => `<button class="chip ${f.cat === k ? 'on' : ''}" data-cat="${k}">${I[ic] || ''}${esc(l)}</button>`).join('')}</div>
    <div class="mkp-bar"><div class="mkp-act" id="mkpAct"></div><button class="mkp-link" id="mkpSave">${I.bookmark}Save search</button></div>
    <div id="mkpSS"></div><div class="mkp-grid" id="mkpG"><div class="loading"><span class="spin"></span></div></div><button class="btn ghost block" id="mkpMore" hidden>Load more</button>`;
  const grid = $('#mkpG', p); let off = 0;
  const params = () => { const u = new URLSearchParams(); FKEYS.forEach(k => f[k] && u.set(k, f[k])); if (loc && (f.km || f.sort === 'near')) { u.set('lat', loc.lat); u.set('lng', loc.lng); } return u; };
  const chipsAct = () => { const a = [];
    if (f.cond) a.push(['cond', f.cond.split(',').map(c => COND[c] || c).join(', ')]); if (f.min || f.max) a.push(['price', `${f.min || 0} – ${f.max || 'any'}`]);
    if (f.delivery) a.push(['delivery', f.delivery === 'shipping' ? 'Delivery' : 'Pickup']); if (f.km) a.push(['km', `Within ${f.km} km`]); if (f.sort && f.sort !== 'new') a.push(['sort', { low: 'Price: low first', high: 'Price: high first', near: 'Nearest' }[f.sort]]);
    $('#mkpAct', p).innerHTML = a.map(([k, l]) => `<button class="mkp-fchip" data-rm="${k}">${esc(l)} ${I.x}</button>`).join('');
    $('.mkp-dot', p).hidden = !a.length;
    $$('[data-rm]', p).forEach(b => b.onclick = () => { const k = b.dataset.rm; if (k === 'price') { delete f.min; delete f.max; } else delete f[k]; load(true); }); };
  async function load(reset) {
    if (reset) { off = 0; grid.innerHTML = '<div class="loading"><span class="spin"></span></div>'; chipsAct(); }
    let d; try { d = await api('/market-pro/search?' + params() + '&offset=' + off); } catch (e) { if (alive) grid.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    if (!alive) return;
    const html = d.listings.map(card).join('');
    if (reset) grid.innerHTML = html || `<div class="mkp-empty">${I.bag}<b>No listings match yet</b><span>Try fewer filters, or be the first to sell something here.</span><a class="btn accent sm" href="#/market/new">Sell an item</a></div>`;
    else grid.insertAdjacentHTML('beforeend', html);
    off += d.listings.length; $('#mkpMore', p).hidden = !d.more;
  }
  $('#mkpMore', p).onclick = () => load(false);
  $('#mkpF', p).onsubmit = e => { e.preventDefault(); f.q = $('#mkpF', p).q.value.trim(); load(true); };
  $$('[data-cat]', p).forEach(b => b.onclick = () => { f.cat = b.dataset.cat; $$('[data-cat]', p).forEach(x => x.classList.toggle('on', x === b)); load(true); });
  $('#mkpFil', p).onclick = () => filterSheet(f, loc, () => load(true));
  $('#mkpSave', p).onclick = async () => { f.q = $('#mkpF', p).q.value.trim(); const o = {}; FKEYS.forEach(k => f[k] && (o[k] = f[k])); if (loc && f.km) { o.lat = loc.lat; o.lng = loc.lng; }
    try { await api('/market-pro/searches', { body: { name: f.q || (f.cat ? catLabel(f.cat) : 'All listings'), params: o } }); toast('Search saved — we’ll count new matches'); loadSS(); } catch (e) { toast(e.message); } };
  async function loadSS() { let d; try { d = await api('/market-pro/searches'); } catch (e) { return; } if (!alive || !d.searches.length) { if (alive) $('#mkpSS', p).innerHTML = ''; return; }
    $('#mkpSS', p).innerHTML = `<div class="mkp-ss">${d.searches.map(s => `<span class="mkp-ssi"><button data-ss="${s.id}">${I.bookmark}${esc(s.name)}${s.newCount ? `<b>${s.newCount > 98 ? '99+' : s.newCount} new</b>` : ''}</button><button class="mkp-ssx" data-ssx="${s.id}" aria-label="Delete saved search">${I.x}</button></span>`).join('')}</div>`;
    $$('[data-ss]', p).forEach(b => b.onclick = () => { const s = d.searches.find(x => x.id === +b.dataset.ss); FKEYS.forEach(k => delete f[k]); Object.assign(f, s.params || {}); $('#mkpF', p).q.value = f.q || '';
      $$('[data-cat]', p).forEach(x => x.classList.toggle('on', x.dataset.cat === (f.cat || ''))); api(`/market-pro/searches/${s.id}/seen`, { body: {} }).then(loadSS).catch(() => {}); load(true); });
    $$('[data-ssx]', p).forEach(b => b.onclick = async () => { await api('/market-pro/searches/' + b.dataset.ssx, { method: 'DELETE' }).catch(() => {}); loadSS(); }); }
  load(true); loadSS();
}
function filterSheet(f, loc, done) {
  const conds = new Set((f.cond || '').split(',').filter(Boolean));
  sheet(`<h3>Filters</h3><div class="mkp-fs">
    <label class="lbl">Price</label><div class="mkp-row2"><input class="input" id="fMin" type="number" min="0" inputmode="decimal" placeholder="Min" value="${escAttr(f.min || '')}"><input class="input" id="fMax" type="number" min="0" inputmode="decimal" placeholder="Max" value="${escAttr(f.max || '')}"></div>
    <label class="lbl">Condition</label><div class="chips wrap">${Object.entries(COND).map(([k, l]) => `<button class="chip ${conds.has(k) ? 'on' : ''}" data-fc="${k}">${esc(l)}</button>`).join('')}</div>
    <label class="lbl">Getting it</label><div class="chips wrap">${[['', 'Any'], ['pickup', 'Local pickup'], ['shipping', 'Delivery']].map(([k, l]) => `<button class="chip ${(f.delivery || '') === k ? 'on' : ''}" data-fd="${k}">${l}</button>`).join('')}</div>
    <label class="lbl">Distance ${loc ? '' : '<small class="muted">(set your location in Settings to use this)</small>'}</label><div class="chips wrap">${[['', 'Any'], ['5', '5 km'], ['20', '20 km'], ['50', '50 km'], ['100', '100 km'], ['300', '300 km']].map(([k, l]) => `<button class="chip ${(f.km || '') === k ? 'on' : ''}" data-fk="${k}" ${!loc && k ? 'disabled' : ''}>${l}</button>`).join('')}</div>
    <label class="lbl">Sort by</label><div class="chips wrap">${[['new', 'Newest'], ['low', 'Price: low to high'], ['high', 'Price: high to low'], ['near', 'Nearest']].map(([k, l]) => `<button class="chip ${(f.sort || 'new') === k ? 'on' : ''}" data-fs="${k}" ${!loc && k === 'near' ? 'disabled' : ''}>${l}</button>`).join('')}</div>
    <div class="mkp-row2"><button class="btn ghost" id="fClr">Clear</button><button class="btn accent" id="fGo">Show results</button></div></div>`, (sh, close) => {
    const one = attr => $$(`[${attr}]`, sh).forEach(b => b.onclick = () => { $$(`[${attr}]`, sh).forEach(x => x.classList.toggle('on', x === b)); });
    one('data-fd'); one('data-fk'); one('data-fs');
    $$('[data-fc]', sh).forEach(b => b.onclick = () => b.classList.toggle('on'));
    $('#fClr', sh).onclick = () => { ['cond', 'min', 'max', 'delivery', 'km', 'sort'].forEach(k => delete f[k]); close(); done(); };
    $('#fGo', sh).onclick = () => { const v = (s, a) => $(s + '.on', sh)?.dataset[a] || '';
      f.min = $('#fMin', sh).value; f.max = $('#fMax', sh).value; f.cond = $$('[data-fc].on', sh).map(b => b.dataset.fc).join(','); f.delivery = v('[data-fd]', 'fd'); f.km = v('[data-fk]', 'fk'); f.sort = v('[data-fs]', 'fs');
      Object.keys(f).forEach(k => { if (!f[k] || f[k] === 'new' && k === 'sort') delete f[k]; }); close(); done(); };
  });
}

// ================= CREATE / EDIT =================
const FIELDS = { vehicles: [['make', 'Make'], ['model', 'Model'], ['year', 'Year'], ['mileage', 'Mileage (km)'], ['fuel', 'Fuel'], ['transmission', 'Transmission']],
  property: [['listingType', 'For sale / For rent'], ['propertyType', 'House, apartment, land…'], ['bedrooms', 'Bedrooms'], ['bathrooms', 'Bathrooms'], ['size', 'Size (sq ft)']],
  tuition: [['subject', 'Subject (e.g. Maths, Quran, Arabic)'], ['level', 'Level / grade'], ['mode', 'Online / in person'], ['rate', 'Rate (per hour / month)']],
  services: [['service', 'Service type'], ['area', 'Area served'], ['availability', 'Availability']], clothing: [['brand', 'Brand'], ['size_label', 'Size']], 'modest-fashion': [['brand', 'Brand'], ['size_label', 'Size']],
  phones: [['brand', 'Brand'], ['model', 'Model']], electronics: [['brand', 'Brand'], ['model', 'Model']] };
export async function viewMarketNew(query) {
  const editId = +(query?.get?.('edit') || 0);
  const p = shell(editId ? 'Edit listing' : 'Sell an item', { back: editId ? '/market/' + editId : '/market' }); p.classList.add('mkp-page');
  let alive = true; onCleanup(() => { alive = false; });
  p.innerHTML = '<div class="loading"><span class="spin"></span></div>';
  let meta, cur = null; try { meta = await api('/market-pro/meta'); if (editId) cur = (await api('/market-pro/listings/' + editId)).listing; } catch (e) { p.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  if (!alive) return;
  const photos = cur ? [...(cur.photos || [])] : []; const loc = myLoc();
  p.innerHTML = `${editId ? '' : tabs('new')}<form class="mkp-form" id="mkpN">
    <div class="mkp-phs" id="mkpPh"></div><small class="muted">Up to 10 photos. The first one is the cover — tap a photo to make it the cover.</small>
    <label class="lbl">Category</label><select class="input" name="category" ${cur ? 'disabled' : ''}>${meta.categories.map(c => `<option value="${c}" ${cur?.category === c ? 'selected' : ''}>${esc(catLabel(c))}</option>`).join('')}</select>
    <label class="lbl">Title</label><input class="input" name="title" required maxlength="100" placeholder="What are you selling?" value="${escAttr(cur?.title || '')}">
    <div class="mkp-row2" id="mkpPr"><div><label class="lbl">Price</label><input class="input" name="price" type="number" min="0" step="0.01" inputmode="decimal" value="${escAttr(cur?.price ?? '')}"></div>
      <div><label class="lbl">Currency</label><select class="input" name="currency">${CURS.map(c => `<option ${(cur?.currency || 'USD') === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
    <label class="lbl">Condition</label><div class="chips wrap" id="mkpCond">${Object.entries(COND).map(([k, l]) => `<button type="button" class="chip ${cur?.condition === k ? 'on' : ''}" data-c="${k}">${esc(l)}</button>`).join('')}</div>
    <div id="mkpDet"></div>
    <label class="lbl">Description</label><textarea class="input" name="description" rows="5" maxlength="5000" placeholder="Brand, size, age, any marks or faults, why you’re selling…">${esc(cur?.description || '')}</textarea>
    <label class="lbl">Getting it to the buyer</label><div class="chips wrap" id="mkpDel">${Object.entries(DELIV).map(([k, l]) => `<button type="button" class="chip ${(cur?.delivery || 'pickup') === k ? 'on' : ''}" data-d="${k}">${esc(l)}</button>`).join('')}</div>
    <label class="lbl">Location</label><div class="mkp-locrow"><input class="input" name="location" maxlength="100" placeholder="Area or city" value="${escAttr(cur?.location || loc?.city || '')}"><button type="button" class="btn ghost sm" id="mkpGeo">${I.pin}Use mine</button></div>
    <small class="muted" id="mkpGeoS">${loc ? 'Your saved location is used for distance search.' : 'Add your location so nearby buyers can find this.'}</small>
    <div class="mkp-fee" id="mkpFee"></div>
    <button class="btn accent block" id="mkpGo">${editId ? 'Save changes' : 'Publish'}</button></form>`;
  const F = $('#mkpN', p); let geo = loc ? { lat: loc.lat, lng: loc.lng } : null;
  const drawPh = () => { $('#mkpPh', p).innerHTML = photos.map((u, i) => `<div class="mkp-th ${i ? '' : 'cover'}" data-cov="${i}"><img src="${escAttr(u)}" alt=""><button type="button" data-rm="${i}" aria-label="Remove photo">${I.x}</button>${i ? '' : '<i>Cover</i>'}</div>`).join('')
      + (photos.length < 10 ? `<label class="mkp-add">${I.camera}<span>Add photos</span><small>${photos.length}/10</small><input type="file" accept="image/*" multiple hidden id="mkpFile"></label>` : '');
    $$('[data-rm]', p).forEach(b => b.onclick = e => { e.stopPropagation(); photos.splice(+b.dataset.rm, 1); drawPh(); });
    $$('[data-cov]', p).forEach(b => b.onclick = () => { const i = +b.dataset.cov; if (i) { photos.unshift(photos.splice(i, 1)[0]); drawPh(); } });
    const inp = $('#mkpFile', p); if (inp) inp.onchange = async e => { const files = [...e.target.files].slice(0, 10 - photos.length); for (const file of files) { const tmp = document.createElement('div'); tmp.className = 'mkp-th busy'; tmp.innerHTML = '<span class="spin"></span>'; $('#mkpPh', p).prepend(tmp);
      try { const m = await uploadFile(file); if (m.kind && m.kind !== 'image') throw new Error('Photos only'); photos.push(m.url); } catch (er) { toast(er.message); } tmp.remove(); } if (alive) drawPh(); }; };
  drawPh();
  const pick = id => $$(`#${id} .chip`, p).forEach(b => b.onclick = () => { const on = !b.classList.contains('on') || id === 'mkpDel'; $$(`#${id} .chip`, p).forEach(x => x.classList.remove('on')); if (on) b.classList.add('on'); });
  pick('mkpCond'); pick('mkpDel');
  const upd = () => { const c = F.category.value, fee = meta.fees[c] ?? meta.fees.other;
    $('#mkpDet', p).innerHTML = (FIELDS[c] || []).map(([k, l]) => `<label class="lbl">${esc(l)}</label><input class="input" data-det="${k}" maxlength="60" value="${escAttr(cur?.details?.[k] || '')}">`).join('');
    $('#mkpPr', p).hidden = c === 'free';
    $('#mkpFee', p).innerHTML = editId ? '' : fee ? `${I.info}<span>One-time listing fee <b>$${fee}</b> for ${esc(catLabel(c))}, paid when you publish.</span>` : `${I.check}<span>Free to list</span>`; };
  F.category.onchange = upd; upd();
  $('#mkpGeo', p).onclick = () => { if (!navigator.geolocation) return toast('Location not available'); $('#mkpGeoS', p).textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition(pos => { geo = { lat: +pos.coords.latitude.toFixed(4), lng: +pos.coords.longitude.toFixed(4) }; $('#mkpGeoS', p).textContent = 'Location added — nearby buyers will see the distance.'; },
      () => { $('#mkpGeoS', p).textContent = 'Couldn’t get your location. Type your area instead.'; }, { timeout: 10000, maximumAge: 600000 }); };
  F.onsubmit = async e => { e.preventDefault(); const btn = $('#mkpGo', p); if (!photos.length) return toast('Add at least one photo');
    const details = {}; $$('[data-det]', p).forEach(i => { if (i.value.trim()) details[i.dataset.det] = i.value.trim(); });
    const body = { title: F.title.value, price: F.price.value, currency: F.currency.value, category: F.category.value, condition: $('#mkpCond .chip.on', p)?.dataset.c || '', description: F.description.value,
      location: F.location.value, delivery: $('#mkpDel .chip.on', p)?.dataset.d || 'pickup', photos, details, lat: geo?.lat, lng: geo?.lng };
    btn.disabled = true;
    try { if (editId) { await api('/market-pro/listings/' + editId, { method: 'PUT', body }); toast('Saved'); go('/market/' + editId); return; }
      const r = await api('/market-pro/listings', { body });
      if (r.checkout) checkout(r.checkout, () => go('/market/mine')); else { toast('Listed!'); go('/market/' + r.id); } } catch (er) { toast(er.message); }
    btn.disabled = false; };
}

// ================= DETAIL =================
export async function viewListing(id) {
  const p = shell('Marketplace', { back: '/market' }); p.classList.add('mkp-page', 'mkp-det');
  let alive = true; onCleanup(() => { alive = false; });
  p.innerHTML = '<div class="loading"><span class="spin"></span></div>';
  let d; try { d = await api('/market-pro/listings/' + (+id)); } catch (e) { p.innerHTML = `<div class="mkp-empty">${I.alert}<b>${esc(e.message)}</b><a class="btn ghost sm" href="#/market">Back to Marketplace</a></div>`; return; }
  if (!alive) return;
  const l = d.listing, s = d.seller, ph = l.photos || [], det = Object.entries(l.details || {});
  const myOffer = !d.mine && d.offers.find(o => o.status === 'sent' || o.status === 'accepted');
  const since = s ? new Date(s.since).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '';
  p.innerHTML = `<div class="mkp-gal" id="mkpGal">${ph.map((u, i) => `<img src="${escAttr(u)}" alt="Photo ${i + 1} of ${ph.length}" ${i ? 'loading="lazy"' : ''} decoding="async">`).join('') || `<span class="mkp-noimg">${I.image}</span>`}</div>
    ${ph.length > 1 ? `<div class="mkp-dots" id="mkpDots">${ph.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div><span class="mkp-count" id="mkpCnt">1/${ph.length}</span>` : ''}
    <div class="mkp-body"><div class="mkp-h"><h2>${esc(l.title)}</h2>${statusPill(l.status)}</div>
    <div class="mkp-bigprice">${priceOf(l)}</div>
    <small class="muted">Listed ${ago(l.created_at)} ago${l.location ? ' · ' + esc(l.location) : ''}</small>
    <div class="mkp-tags">${l.condition ? `<span>${esc(COND[l.condition] || l.condition)}</span>` : ''}<span>${esc(DELIV[l.delivery] || l.delivery)}</span><span>${esc(catLabel(l.category))}</span></div>
    ${d.mine ? ownerPanel(d) : buyerPanel(d, myOffer)}
    ${det.length ? `<h4 class="mkp-sh">Details</h4><dl class="mkp-dl">${det.map(([k, v]) => `<dt>${esc(k.replace(/_label$/, '').replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()))}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
    ${l.description ? `<h4 class="mkp-sh">Description</h4><p class="mkp-desc">${esc(l.description)}</p>` : ''}
    ${l.location ? `<a class="mkp-map" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l.lat != null ? l.lat.toFixed(2) + ',' + l.lng.toFixed(2) : l.location)}">${I.pin}<span><b>${esc(l.location)}</b><small>Approximate area · open map</small></span>${I.external}</a>` : ''}
    ${s ? `<h4 class="mkp-sh">Seller</h4><div class="mkp-seller"><a class="mkp-srow" href="${s.username ? '#/u/' + escAttr(s.username) : '#/market'}"><img class="mkp-av" src="${escAttr(s.avatar)}" alt="" loading="lazy"><span class="grow"><b>${esc(s.name || 'Member')}</b>
      <small>${s.ratings ? `${stars(s.rating)} ${s.rating.toFixed(1)} (${s.ratings})` : 'No ratings yet'}</small></span>${I.back.replace('<svg', '<svg class="mkp-chev"')}</a>
      <div class="mkp-sstats"><span><b>${esc(since)}</b><small>Member since</small></span><span><b>${s.responseRate == null ? '—' : s.responseRate + '%'}</b><small>Response rate</small></span><span><b>${s.sold}</b><small>Sold</small></span></div>
      ${s.ratings ? `<button class="mkp-link" id="mkpRev">${I.star}See reviews</button>` : ''}</div>
      ${s.other.length ? `<h4 class="mkp-sh">More from ${esc((s.name || 'this seller').split(' ')[0])}</h4><div class="mkp-hs">${s.other.map(card).join('')}</div>` : ''}` : ''}
    <div class="mkp-safe">${I.shield}<div><b>Stay safe</b><ul><li>Meet in a busy public place in daylight, ideally with a friend.</li><li>Check the item properly before you pay.</li><li>Never pay a deposit or send money in advance to someone you haven’t met.</li><li>Keep chats in Shukr, and report anything that feels wrong.</li></ul></div></div>
    ${!d.mine ? `<button class="mkp-report" data-report-kind="listing" data-report-id="${+l.id}">${I.flag}Report this listing</button>` : ''}
    ${d.similar.length ? `<h4 class="mkp-sh">Similar listings</h4><div class="mkp-grid">${d.similar.map(card).join('')}</div>` : ''}</div>`;
  // swipe gallery dots
  const gal = $('#mkpGal', p);
  if (gal && ph.length > 1) gal.addEventListener('scroll', () => { const i = Math.round(gal.scrollLeft / Math.max(1, gal.clientWidth)); $$('#mkpDots i', p).forEach((x, j) => x.classList.toggle('on', i === j)); const c = $('#mkpCnt', p); if (c) c.textContent = `${i + 1}/${ph.length}`; }, { passive: true });
  $('#mkpRev', p)?.addEventListener('click', () => reviewsSheet(s));
  const reload = () => viewListing(id);
  $('#mkpAsk', p)?.addEventListener('click', async e => { const b = e.currentTarget; b.disabled = true; try { const r = await api(`/market-pro/listings/${l.id}/ask`, { body: { text: 'Hi, is this still available?' } }); toast('Sent to the seller'); go('/messages?id=' + encodeURIComponent(r.conversationId)); } catch (er) { toast(er.message); b.disabled = false; } });
  $('#mkpMsg', p)?.addEventListener('click', async () => { try { const r = await api(`/market-pro/listings/${l.id}/ask`, { body: { text: $('#mkpMsgT', p).value } }); go('/messages?id=' + encodeURIComponent(r.conversationId)); } catch (er) { toast(er.message); } });
  $('#mkpOffer', p)?.addEventListener('click', () => offerSheet(l, reload));
  $('#mkpWd', p)?.addEventListener('click', async () => { try { await api('/market-pro/offers/' + myOffer.id, { body: { action: 'withdraw' } }); toast('Offer withdrawn'); reload(); } catch (er) { toast(er.message); } });
  $('#mkpSv', p)?.addEventListener('click', async e => { const b = e.currentTarget; l.saved = !l.saved; try { await api(`/market-pro/listings/${l.id}/save`, { body: { save: l.saved } }); b.innerHTML = `${l.saved ? I.heartFill : I.heart}<span>${l.saved ? 'Saved' : 'Save'}</span>`; b.classList.toggle('on', l.saved); } catch (er) { toast(er.message); } });
  $('#mkpSh', p)?.addEventListener('click', () => { const url = location.origin + '/#/market/' + l.id; navigator.share ? navigator.share({ title: l.title, url }).catch(() => {}) : (navigator.clipboard?.writeText(url), toast('Link copied')); });
  $('#mkpRate', p)?.addEventListener('click', () => rateSheet(l, d.mine, reload));
  $$('[data-off]', p).forEach(b => b.onclick = async () => { b.disabled = true; try { const r = await api('/market-pro/offers/' + b.dataset.off, { body: { action: b.dataset.act } }); toast(b.dataset.act === 'accept' ? 'Offer accepted — item reserved' : 'Offer declined');
    if (r.conversationId) go('/messages?id=' + encodeURIComponent(r.conversationId)); else reload(); } catch (er) { toast(er.message); b.disabled = false; } });
  $$('[data-st]', p).forEach(b => b.onclick = () => statusSheet(l, d.buyers, b.dataset.st, reload));
  $('#mkpEdit', p)?.addEventListener('click', () => go('/market/new?edit=' + l.id));
  $('#mkpDel', p)?.addEventListener('click', async () => { if (!await confirmSheet('Delete listing?', 'It disappears from Marketplace for everyone.', 'Delete', true)) return; await api('/market-pro/listings/' + l.id, { method: 'DELETE' }).catch(() => {}); toast('Deleted'); go('/market/mine'); });
  $('#mkpPay', p)?.addEventListener('click', async () => { try { const r = await api(`/market-pro/listings/${l.id}/pay`, { body: {} }); checkout(r.checkout, reload); } catch (er) { toast(er.message); } });
}
function buyerPanel(d, myOffer) {
  const l = d.listing, avail = l.status === 'active';
  const rate = d.canRate ? `<button class="btn accent block" id="mkpRate">${I.star}Rate the seller</button>` : d.myRating ? `<p class="mkp-note">${I.check}You rated this sale ${d.myRating.stars}/5.</p>` : '';
  if (l.status === 'sold') return `<p class="mkp-note">${l.boughtByMe ? 'You bought this item.' : 'This item has been sold.'}</p>${rate}`;
  return `${l.status === 'pending' ? `<p class="mkp-note">${I.clock}${l.reservedForMe ? 'Reserved for you — arrange the meet-up in chat.' : 'Reserved for another buyer. You can still ask the seller.'}</p>` : ''}
    <button class="btn accent block mkp-ask" id="mkpAsk">${I.chat}Is this still available?</button>
    <div class="mkp-msg"><input class="input" id="mkpMsgT" maxlength="500" value="Hi, I’m interested in this. When can I see it?" aria-label="Message to the seller"><button class="mkp-ibtn" id="mkpMsg" aria-label="Send">${I.send}</button></div>
    ${myOffer ? `<div class="mkp-myoffer">${I.tag}<span>Your offer <b>${money(myOffer.amount, l.currency)}</b> · ${myOffer.status === 'accepted' ? 'accepted' : 'waiting for the seller'}</span>${myOffer.status === 'sent' ? '<button class="mkp-link" id="mkpWd">Withdraw</button>' : ''}</div>` : ''}
    <div class="mkp-acts">${avail && l.category !== 'free' && !myOffer ? `<button id="mkpOffer">${I.tag}<span>Make offer</span></button>` : ''}<button id="mkpSv" class="${l.saved ? 'on' : ''}">${l.saved ? I.heartFill : I.heart}<span>${l.saved ? 'Saved' : 'Save'}</span></button><button id="mkpSh">${I.share}<span>Share</span></button></div>`;
}
function ownerPanel(d) {
  const l = d.listing, open = d.offers.filter(o => o.status === 'sent');
  const rate = d.canRate ? `<button class="btn accent block" id="mkpRate">${I.star}Rate the buyer</button>` : '';
  return `<div class="mkp-own"><div class="mkp-kpis"><span><b>${l.views}</b><small>Views</small></span><span><b>${l.saves}</b><small>Saves</small></span><span><b>${open.length}</b><small>Offers</small></span></div>
    ${l.status === 'unpaid' ? `<p class="mkp-note">${I.info}Pay the one-time listing fee to publish this listing.</p><button class="btn accent block" id="mkpPay">Pay $${(+l.fee).toFixed(0)} to publish</button>` : `<div class="mkp-stbtns">
      <button class="${l.status === 'active' ? 'on' : ''}" data-st="active">Available</button><button class="${l.status === 'pending' ? 'on' : ''}" data-st="reserved">Reserved</button><button class="${l.status === 'sold' ? 'on' : ''}" data-st="sold">Sold</button></div>`}
    ${rate}
    ${open.length ? `<h4 class="mkp-sh">Offers</h4>${open.map(o => `<div class="mkp-offer"><span class="grow"><b>${money(o.amount, l.currency)}</b><small>${esc(o.name || 'Buyer')} · ${ago(o.created_at)} ago${o.message ? ' · “' + esc(o.message) + '”' : ''}</small></span>
      <button class="btn ghost sm" data-off="${o.id}" data-act="decline">Decline</button><button class="btn accent sm" data-off="${o.id}" data-act="accept">Accept</button></div>`).join('')}` : ''}
    <div class="mkp-row2"><button class="btn ghost" id="mkpEdit">${I.edit}Edit</button><button class="btn ghost" id="mkpDel">${I.trash}Delete</button></div></div>`;
}
function offerSheet(l, done) {
  const sug = [0.9, 0.8, 0.7].map(f => Math.max(1, Math.round(l.price * f)));
  sheet(`<h3>Make an offer</h3><p class="muted small">Asking price ${money(l.price, l.currency)}. The seller can accept or decline.</p>
    <div class="chips wrap">${sug.map(v => `<button class="chip" data-v="${v}">${money(v, l.currency)}</button>`).join('')}</div>
    <input class="input" id="ofA" type="number" min="1" step="0.01" inputmode="decimal" placeholder="Your offer (${escAttr(l.currency)})"><textarea class="input" id="ofM" rows="2" maxlength="500" placeholder="Add a note (optional)"></textarea>
    <button class="btn accent block" id="ofGo">Send offer</button>`, (sh, close) => {
    $$('[data-v]', sh).forEach(b => b.onclick = () => { $('#ofA', sh).value = b.dataset.v; });
    $('#ofGo', sh).onclick = async () => { try { await api(`/market-pro/listings/${l.id}/offers`, { body: { amount: $('#ofA', sh).value, message: $('#ofM', sh).value } }); close(); toast('Offer sent'); done(); } catch (e) { toast(e.message); } }; });
}
function statusSheet(l, buyers, st, done) {
  const send = async (buyerId, close) => { try { await api(`/market-pro/listings/${l.id}/status`, { body: { status: st, buyerId } }); close && close(); toast(st === 'sold' ? 'Marked as sold' : st === 'reserved' ? 'Marked as reserved' : 'Available again'); done(); } catch (e) { toast(e.message); } };
  if (st === 'active' || !buyers.length) return send(null);
  sheet(`<h3>${st === 'sold' ? 'Who bought it?' : 'Reserve for…'}</h3><p class="muted small">${st === 'sold' ? 'Pick the buyer so you can rate each other.' : 'Pick who you’re holding it for.'}</p>
    <div class="mkp-pick">${buyers.map(b => `<button data-b="${b.id}">${I.user}<span>${esc(b.name || 'Member')}</span></button>`).join('')}<button data-b="">${I.users}<span>Someone outside Shukr</span></button></div>`, (sh, close) => {
    $$('[data-b]', sh).forEach(b => b.onclick = () => send(b.dataset.b ? +b.dataset.b : null, close)); });
}
function rateSheet(l, mine, done) {
  let n = 0;
  sheet(`<h3>${mine ? 'Rate the buyer' : 'Rate the seller'}</h3><p class="muted small">${esc(l.title)}</p><div class="mkp-rate" id="rtS">${[1, 2, 3, 4, 5].map(i => `<button data-n="${i}" aria-label="${i} star${i > 1 ? 's' : ''}">${I.star}</button>`).join('')}</div>
    <textarea class="input" id="rtR" rows="3" maxlength="1000" placeholder="How did it go? (optional)"></textarea><button class="btn accent block" id="rtGo">Submit rating</button>`, (sh, close) => {
    $$('[data-n]', sh).forEach(b => b.onclick = () => { n = +b.dataset.n; $$('[data-n]', sh).forEach(x => { x.innerHTML = +x.dataset.n <= n ? I.starFill : I.star; x.classList.toggle('on', +x.dataset.n <= n); }); });
    $('#rtGo', sh).onclick = async () => { if (!n) return toast('Tap the stars'); try { await api(`/market-pro/listings/${l.id}/rate`, { body: { stars: n, review: $('#rtR', sh).value } }); close(); toast('Thanks for rating'); done(); } catch (e) { toast(e.message); } }; });
}
async function reviewsSheet(s) {
  let d; try { d = await api('/market-pro/seller/' + s.id); } catch (e) { return toast(e.message); }
  sheet(`<h3>${esc(s.name || 'Seller')}’s reviews</h3><p class="muted small">${stars(s.rating)} ${s.rating.toFixed(1)} from ${s.ratings} rating${s.ratings === 1 ? '' : 's'}</p>
    <div class="mkp-revs">${d.seller.reviews.map(r => `<div class="mkp-rev">${stars(r.stars, 'sm')}<b>${esc(r.name || 'Member')}</b><small>${ago(r.created_at)} ago</small>${r.review ? `<p>${esc(r.review)}</p>` : ''}</div>`).join('')}</div>`);
}

// ================= YOUR LISTINGS =================
export async function viewMarketMine() {
  const p = shell('Your listings', { back: '/market' }); p.classList.add('mkp-page');
  let alive = true; onCleanup(() => { alive = false; });
  p.innerHTML = `${tabs('mine')}<div class="loading"><span class="spin"></span></div>`;
  let d; try { d = await api('/market-pro/mine'); } catch (e) { p.innerHTML = tabs('mine') + `<p class="muted">${esc(e.message)}</p>`; return; }
  if (!alive) return;
  const t = d.totals;
  p.innerHTML = `${tabs('mine')}<div class="mkp-dash"><span><b>${t.active}</b><small>Active</small></span><span><b>${t.views}</b><small>Views</small></span><span><b>${t.saves}</b><small>Saves</small></span><span><b>${t.offers}</b><small>Offers</small></span></div>
    <h4 class="mkp-sh">Selling</h4>${d.selling.map(l => `<a class="mkp-mine" href="#/market/${l.id}">${l.photo ? `<img src="${escAttr(l.photo)}" alt="" loading="lazy">` : `<span class="mkp-ph0">${I.image}</span>`}
      <span class="grow"><b>${esc(l.title)}</b><small>${priceOf(l)} ${statusPill(l.status)}</small><span class="mkp-mstats"><i>${I.eye}${l.views}</i><i>${I.heart}${l.saves}</i><i>${I.tag}${l.offers}</i><i>${I.chat}${l.chats}</i></span></span>
      ${l.status === 'unpaid' ? `<button class="btn accent sm" data-pay="${l.id}">Publish</button>` : ''}</a>`).join('') || `<div class="mkp-empty">${I.tag}<b>You’re not selling anything yet</b><a class="btn accent sm" href="#/market/new">Sell an item</a></div>`}
    ${d.offers.length ? `<h4 class="mkp-sh">Your offers</h4>${d.offers.map(o => `<a class="mkp-mine" href="#/market/${o.listing_id}">${o.photo ? `<img src="${escAttr(o.photo)}" alt="" loading="lazy">` : `<span class="mkp-ph0">${I.image}</span>`}<span class="grow"><b>${esc(o.title)}</b><small>${money(o.amount, o.currency)} · <span class="mkp-ost ${escAttr(o.status)}">${esc(o.status === 'sent' ? 'waiting' : o.status)}</span></small></span></a>`).join('')}` : ''}
    ${d.bought.length ? `<h4 class="mkp-sh">Bought</h4>${d.bought.map(o => `<a class="mkp-mine" href="#/market/${o.id}">${o.photo ? `<img src="${escAttr(o.photo)}" alt="" loading="lazy">` : `<span class="mkp-ph0">${I.image}</span>`}<span class="grow"><b>${esc(o.title)}</b><small>${money(o.price, o.currency)}${o.rated ? '' : ' · <b class="mkp-ost accepted">Rate the seller</b>'}</small></span></a>`).join('')}` : ''}
    <h4 class="mkp-sh">Saved items</h4>${d.saved.length ? `<div class="mkp-grid">${d.saved.map(card).join('')}</div>` : `<p class="muted small">Tap Save on a listing to keep it here.</p>`}`;
  $$('[data-pay]', p).forEach(b => b.onclick = async e => { e.preventDefault(); e.stopPropagation(); try { const r = await api(`/market-pro/listings/${b.dataset.pay}/pay`, { body: {} }); checkout(r.checkout, () => viewMarketMine()); } catch (er) { toast(er.message); } });
}

export const routes = [
  [/^\/market$/, (m, q) => viewMarket(q)],
  [/^\/market\/new$/, (m, q) => viewMarketNew(q)],
  [/^\/market\/mine$/, () => viewMarketMine()],
  [/^\/market\/(\d+)$/, m => viewListing(m[1])],
];
