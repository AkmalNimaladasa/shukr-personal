// Halal Pro (client): find halal-certified places to eat or drink near you. Routes: /halal-places, /halal
// Server: lib/features/halal-pro.js (OpenStreetMap/Overpass + community verification). Map via MapLibre (lazy, optional).
import { $, $$, esc, escAttr, I, api, state, shell, sheet, toast, onCleanup, LS } from '../core.js';

const TYPE_L = { restaurant: 'Restaurant', fast_food: 'Fast food', cafe: 'Café', food_court: 'Food court', ice_cream: 'Ice cream & desserts', juice_bar: 'Juice bar', bakery: 'Bakery', pastry: 'Pastry & cakes', confectionery: 'Sweets', beverages: 'Drinks shop', tea: 'Tea & bubble tea', coffee: 'Coffee shop', butcher: 'Butcher', deli: 'Deli', supermarket: 'Supermarket', convenience: 'Convenience store' };
const DRINK = new Set(['cafe', 'ice_cream', 'juice_bar', 'bakery', 'pastry', 'confectionery', 'beverages', 'tea', 'coffee']);
const SHOPK = new Set(['butcher', 'supermarket', 'convenience', 'deli']);
const skeleton = (t = 'Searching nearby…') => `<div class="hlp-pending" role="status"><span class="spin"></span>${esc(t)}</div>` + Array.from({ length: 4 }, () => `<div class="hlp-card hlp-skel" aria-hidden="true"><div class="hlp-top"><span class="hlp-ic"></span><div class="hlp-b"><i></i><i class="s"></i><i class="x"></i></div></div></div>`).join('');
// Warm the server cache for the saved location once per session (cheap: the server never waits on the map service).
setTimeout(() => { try { if (sessionStorage.getItem('hlp.w') || state.user?.settings?.lat == null) return; sessionStorage.setItem('hlp.w', '1'); fetch('/api/halal-pro/warm', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {}); } catch {} }, 6000);
const KEY = 'hlp.where';
const loading = t => `<div class="loading"><span class="spin"></span>${esc(t || '')}</div>`;
const km = d => d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(d < 10000 ? 1 : 0) + ' km';

let mlP = null;
function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  return mlP || (mlP = new Promise((res, rej) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/vendor/maplibre/maplibre-gl.css'; document.head.append(l);
    const s = document.createElement('script'); s.src = '/vendor/maplibre/maplibre-gl.js'; s.onload = () => res(window.maplibregl); s.onerror = () => { mlP = null; rej(new Error('Map failed to load')); }; document.head.append(s);
  }));
}
const gps = () => new Promise((res, rej) => {
  if (!navigator.geolocation) return rej(new Error('Location is not available on this device — search for a city instead.'));
  navigator.geolocation.getCurrentPosition(p => res({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5), name: 'Your location' }),
    e => rej(new Error(e.code === 1 ? 'Location permission was denied — search for a city instead.' : 'Could not get your location — search for a city instead.')), { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
});
function startWhere() {
  const saved = LS.get(KEY, null); if (saved?.lat != null) return saved;
  const s = state.user?.settings; return s?.lat != null ? { lat: +s.lat, lng: +s.lng, name: s.city || 'Saved location' } : null;
}

function badge(x) {
  const cls = x.level === 'certified' ? 'cert' : x.level === 'halal' ? 'halal' : 'likely';
  const ic = x.level === 'likely' ? I.info : x.level === 'certified' ? I.shield : I.check;
  return `<span class="hlp-badge ${cls}">${ic}<span>${esc(x.badge)}</span></span>`;
}
function card(x) {
  const open = x.openNow === true ? '<span class="hlp-open">Open now</span>' : x.openNow === false ? '<span class="hlp-closed">Closed now</span>' : '';
  return `<article class="hlp-card ${x.flagged ? 'flag' : ''}" data-id="${escAttr(x.id)}"><div class="hlp-top"><span class="hlp-ic">${DRINK.has(x.kind) ? I.sun : SHOPK.has(x.kind) ? I.bag : I.leaf}</span>
    <div class="hlp-b"><h3>${esc(x.name)}</h3><div class="hlp-sub">${km(x.dist)} · ${esc(TYPE_L[x.kind] || x.kind)}${x.cuisine?.length ? ' · ' + esc(x.cuisine.join(', ')) : ''}</div>
    <div class="hlp-row">${badge(x)}${open}${x.only ? '<span class="hlp-chipx">Fully halal menu</span>' : ''}${x.src === 'community' ? '<span class="hlp-chipx">Added by community</span>' : ''}</div>
    ${x.certSrc === 'registry' ? `<div class="hlp-cert">${I.shield}On the public ${esc(x.certBody)} register${x.certExpiry ? ' · valid to ' + esc(x.certExpiry) : ''}</div>` : x.certBody ? `<div class="hlp-cert">${I.shield}Certificate listed on OpenStreetMap</div>` : ''}
    ${x.communityCertified ? `<div class="hlp-cert">${I.users}Confirmed certified by ${x.votes.certified} people</div>` : ''}
    ${x.flagged ? `<div class="hlp-warn">${I.alert}${x.votes.notHalal} people say this place is not halal</div>` : ''}
    ${x.hours ? `<div class="hlp-hrs">${I.clock}${esc(x.hours)}</div>` : ''}
    ${x.address ? `<div class="hlp-hrs">${I.pin}${esc(x.address)}</div>` : ''}</div></div>
    <div class="hlp-acts"><a class="btn accent sm" href="${escAttr(x.directions)}" target="_blank" rel="noopener">${I.route}Directions</a>
      ${x.phone ? `<a class="btn ghost sm" href="tel:${escAttr(x.phone.replace(/[^\d+]/g, ''))}">${I.phone}Call</a>` : ''}
      ${x.website && /^https?:\/\//.test(x.website) ? `<a class="btn ghost sm" href="${escAttr(x.website)}" target="_blank" rel="noopener nofollow">${I.globe}Website</a>` : ''}
      <button class="btn ghost sm" data-verify="${escAttr(x.id)}">${I.check}Verify${x.votes.certified + x.votes.notHalal + x.votes.closed ? ` <small>${x.votes.certified}·${x.votes.notHalal}·${x.votes.closed}</small>` : ''}</button></div></article>`;
}

export async function viewHalalPro(query) {
  const p = shell('Halal food near me', { back: '/' }); p.classList.add('hlp-page'); let alive = true, seq = 0, map = null, markers = [], poll = null;
  onCleanup(() => { alive = false; clearTimeout(poll); try { map?.remove(); } catch {} });
  const f = { radius: [1000, 3000, 5000, 10000].includes(LS.get('hlp.r', 3000)) ? LS.get('hlp.r', 3000) : 3000, certified: LS.get('hlp.cert2', false) === true, open: false, type: '', cuisine: '', sort: 'rank', q: '', view: LS.get('hlp.v', 'list') };
  let where = startWhere(), data = null;
  if (query?.get?.('q')) f.q = query.get('q').slice(0, 60);

  const shellHTML = () => `<div class="hlp-hero"><div class="hlp-k">${I.pin}<span id="hlpWhere">${esc(where?.name || 'Choose a location')}</span></div><b>Halal places to eat &amp; drink</b>
      <div class="hlp-loc"><button class="btn sm hlp-me" id="hlpMe">${I.compass}Use my location</button><form id="hlpCity" class="hlp-city"><input name="c" placeholder="Search a city or area" maxlength="100" aria-label="City"><button class="btn sm" aria-label="Search">${I.search}</button></form></div></div>
    <div class="hlp-tools"><div class="hlp-seg">${[1000, 3000, 5000, 10000].map(r => `<button data-r="${r}" class="${f.radius === r ? 'on' : ''}">${r / 1000} km</button>`).join('')}</div>
      <div class="hlp-seg hlp-vw"><button data-v="list" class="${f.view === 'list' ? 'on' : ''}">${I.layers}List</button><button data-v="map" class="${f.view === 'map' ? 'on' : ''}">${I.pin}Map</button></div></div>
    <div class="hlp-chips"><button class="hlp-chip ${f.certified ? 'on' : ''}" data-t="certified">${I.shield}Certified only</button><button class="hlp-chip ${f.open ? 'on' : ''}" data-t="open">${I.clock}Open now</button>
      <select class="hlp-chip" id="hlpType"><option value="">All types</option><option value="drinks" ${f.type === 'drinks' ? 'selected' : ''}>Drinks, cafés &amp; desserts</option>${Object.entries(TYPE_L).map(([k, l]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select class="hlp-chip" id="hlpCuisine"><option value="">Any cuisine</option></select>
      <select class="hlp-chip" id="hlpSort"><option value="rank" ${f.sort === 'rank' ? 'selected' : ''}>Best match</option><option value="distance" ${f.sort === 'distance' ? 'selected' : ''}>Nearest</option></select></div>
    <label class="hlp-search">${I.search}<input id="hlpQ" placeholder="Filter by name or cuisine" value="${escAttr(f.q)}" maxlength="60"></label>
    <div id="hlpMap" class="hlp-map" ${f.view === 'map' ? '' : 'hidden'}></div><div id="hlpList"></div>
    <div class="hlp-disc">${I.info}<span>Always confirm halal status with the restaurant. Evidence, strongest first: <b>Certified by …</b> = a named certifier on a public register or OpenStreetMap, or certificates confirmed by the community; <b>Halal (tagged)</b> = marked halal on OpenStreetMap; <b>Likely halal</b> = cuisine suggests it, please verify.</span></div>
    <button class="btn ghost block" id="hlpAdd">${I.plus}Add a missing halal place</button>
    <p class="faint small hlp-credit">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors</p>`;
  p.innerHTML = shellHTML();
  const list = () => $('#hlpList', p);

  const setWhere = w => { where = w; LS.set(KEY, w); $('#hlpWhere', p).textContent = w.name; load(); };
  $('#hlpMe', p).onclick = async e => { const b = e.currentTarget; b.disabled = true; try { setWhere(await gps()); } catch (er) { toast(er.message); } b.disabled = false; };
  $('#hlpCity', p).onsubmit = async e => { e.preventDefault(); const c = e.target.c.value.trim(); if (c.length < 2) return;
    try { const r = await api('/halal-pro/geocode?q=' + encodeURIComponent(c)); if (!r.results.length) return toast('No place found with that name');
      if (r.results.length === 1) return setWhere({ ...r.results[0], name: r.results[0].name.split(',').slice(0, 2).join(',') });
      sheet(`<h3>Which one?</h3>${r.results.map((x, i) => `<button class="hlp-pick" data-i="${i}">${I.pin}<span>${esc(x.name)}</span></button>`).join('')}`, (el, close) => {
        $$('[data-i]', el).forEach(b => b.onclick = () => { const x = r.results[+b.dataset.i]; close(); setWhere({ ...x, name: x.name.split(',').slice(0, 2).join(',') }); }); });
    } catch (er) { toast(er.message); } };
  $$('[data-r]', p).forEach(b => b.onclick = () => { f.radius = +b.dataset.r; LS.set('hlp.r', f.radius); $$('[data-r]', p).forEach(x => x.classList.toggle('on', x === b)); load(); });
  const setCert = v => { f.certified = v; LS.set('hlp.cert2', v); $('[data-t="certified"]', p)?.classList.toggle('on', v); };
  $$('[data-t]', p).forEach(b => b.onclick = () => { if (b.dataset.t === 'certified') setCert(!f.certified); else { f[b.dataset.t] = !f[b.dataset.t]; b.classList.toggle('on', f[b.dataset.t]); } load(); });
  $('#hlpType', p).onchange = e => { f.type = e.target.value; load(); };
  $('#hlpCuisine', p).onchange = e => { f.cuisine = e.target.value; load(); };
  $('#hlpSort', p).onchange = e => { f.sort = e.target.value; load(); };
  let qt; $('#hlpQ', p).oninput = e => { clearTimeout(qt); qt = setTimeout(() => { f.q = e.target.value.trim(); load(); }, 350); };
  $$('[data-v]', p).forEach(b => b.onclick = () => { f.view = b.dataset.v; LS.set('hlp.v', f.view); $$('[data-v]', p).forEach(x => x.classList.toggle('on', x === b)); $('#hlpMap', p).hidden = f.view !== 'map'; if (f.view === 'map') drawMap(); });
  $('#hlpAdd', p).onclick = () => addSheet(where, () => load());

  async function drawMap() {
    if (f.view !== 'map' || !data || !where) return;
    let ML; try { ML = await loadMapLibre(); } catch (e) { toast('Map unavailable — showing the list'); f.view = 'list'; $('#hlpMap', p).hidden = true; return; }
    if (!alive) return;
    if (!map) { map = new ML.Map({ container: $('#hlpMap', p), style: state.flags?.mapStyle || 'https://tiles.openfreemap.org/styles/liberty', center: [where.lng, where.lat], zoom: 13, attributionControl: false });
      map.addControl(new ML.NavigationControl({ showCompass: false }), 'top-right'); }
    else map.jumpTo({ center: [where.lng, where.lat] });
    markers.forEach(m => m.remove()); markers = [];
    const me = document.createElement('div'); me.className = 'hlp-me-dot'; markers.push(new ML.Marker({ element: me }).setLngLat([where.lng, where.lat]).addTo(map));
    for (const x of data.places.slice(0, 120)) {
      const el = document.createElement('button'); el.className = 'hlp-pin ' + x.level; el.setAttribute('aria-label', x.name); el.innerHTML = I.pin;
      el.onclick = ev => { ev.stopPropagation(); const c = list().querySelector(`[data-id="${CSS.escape(x.id)}"]`); if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.classList.add('hl'); setTimeout(() => c.classList.remove('hl'), 1500); } };
      markers.push(new ML.Marker({ element: el }).setLngLat([x.lng, x.lat]).addTo(map));
    }
    setTimeout(() => map?.resize(), 50);
  }

  // Progressive search: the server answers from cache at once and fetches the map data in the background;
  // we poll every 2 s (up to ~20 s) and redraw as soon as results land. Skeleton cards instead of a blank page.
  async function load(retry = 0) {
    clearTimeout(poll);
    if (!where) { list().innerHTML = `<div class="empty"><div class="big">${I.pin}</div>Where are you?<p class="muted">Tap “Use my location” or search for a city to find halal food nearby.</p></div>`; return; }
    const my = retry ? seq : ++seq; if (!retry) list().innerHTML = skeleton();
    const qs = new URLSearchParams({ lat: where.lat, lng: where.lng, radius: f.radius, tz: new Date().getTimezoneOffset(), sort: f.sort, wait: retry ? 1500 : 3000 });
    if (f.certified) qs.set('certified', '1'); if (f.open) qs.set('open', '1'); if (f.type) qs.set('type', f.type); if (f.cuisine) qs.set('cuisine', f.cuisine); if (f.q) qs.set('q', f.q);
    let r; try { r = await api('/halal-pro/search?' + qs); } catch (e) { if (my === seq && alive) { list().innerHTML = `<div class="empty">${esc(e.message)}<div style="margin-top:12px"><button class="btn" id="hlpRetry">Try again</button></div></div>`; $('#hlpRetry', p)?.addEventListener('click', () => load()); } return; }
    if (my !== seq || !alive) return; data = r;
    const waiting = (r.pending || r.busy) && retry < 9;
    const cs = $('#hlpCuisine', p); const cur = f.cuisine; cs.innerHTML = '<option value="">Any cuisine</option>' + [...new Set([...r.cuisines, ...(cur ? [cur] : [])])].map(c => `<option value="${escAttr(c)}" ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('');
    const counts = { certified: 0, halal: 0, likely: 0 }; r.places.forEach(x => counts[x.level]++);
    const lv = r.levels || counts, others = (lv.halal || 0) + (lv.likely || 0);
    const empty = () => f.certified && others ? `<div class="empty"><div class="big">${I.shield}</div>No places with a public halal certificate found within ${f.radius / 1000} km yet.
        <div style="margin-top:12px"><button class="btn accent" id="hlpAllHalal">${I.check}Show all halal-tagged places (${others})</button></div><p class="muted small">Those are marked halal on the map but have no certificate listed — please verify with the restaurant.</p></div>`
      : `<div class="empty"><div class="big">${I.search}</div>No matching halal places within ${f.radius / 1000} km.${f.radius < 10000 ? `<div style="margin-top:12px"><button class="btn" id="hlpWider">Search ${f.radius < 3000 ? 3 : f.radius < 5000 ? 5 : 10} km</button></div>` : ''}<p class="muted small">Know one? Add it below so others can find it.</p></div>`;
    list().innerHTML = (waiting && r.places.length ? `<div class="hlp-pending" role="status"><span class="spin"></span>Searching nearby for more…</div>` : '')
      + (r.places.length ? `<div class="hlp-sum"><b>${r.places.length}</b> place${r.places.length === 1 ? '' : 's'} · <span class="hlp-d cert"></span>${counts.certified} certified · <span class="hlp-d halal"></span>${counts.halal} halal · <span class="hlp-d likely"></span>${counts.likely} likely</div>` + r.places.map(card).join('')
        + (f.certified && others ? `<button class="btn ghost block hlp-more" id="hlpAllHalal">${I.check}Also show ${others} halal-tagged place${others === 1 ? '' : 's'} without a listed certificate</button>` : '')
      : waiting ? skeleton(r.busy ? 'The map service is busy — retrying…' : 'Searching nearby…') : r.pending || r.busy ? `<div class="empty">The map service is slow right now.<div style="margin-top:12px"><button class="btn" id="hlpRetry">Try again</button></div></div>` : empty());
    $('#hlpRetry', p)?.addEventListener('click', () => load());
    $('#hlpAllHalal', p)?.addEventListener('click', () => { setCert(false); load(); });
    $('#hlpWider', p)?.addEventListener('click', () => { f.radius = f.radius < 3000 ? 3000 : f.radius < 5000 ? 5000 : 10000; LS.set('hlp.r', f.radius); $$('[data-r]', p).forEach(x => x.classList.toggle('on', +x.dataset.r === f.radius)); load(); });
    $$('[data-verify]', list()).forEach(b => b.onclick = () => verifySheet(r.places.find(x => x.id === b.dataset.verify), () => load()));
    if (waiting) poll = setTimeout(() => load(retry + 1), 2000);
    drawMap();
  }
  load();
}

function verifySheet(x, done) {
  if (!x) return;
  sheet(`<h3>${esc(x.name)}</h3><p class="muted small">Help others: what did you see at this place? Your report is counted with others.</p>
    <div class="hlp-vote">${[['certified', 'Halal certified', 'shield'], ['not_halal', 'Not halal', 'block'], ['closed', 'Closed down', 'x']].map(([k, l, ic]) => `<button class="hlp-vb ${x.myVote === k ? 'on' : ''}" data-v="${k}">${I[ic]}<b>${l}</b><small>${k === 'certified' ? x.votes.certified : k === 'not_halal' ? x.votes.notHalal : x.votes.closed}</small></button>`).join('')}</div>
    <label class="hlp-form">Certificate photo link (optional)<input id="hlpPh" type="url" maxlength="300" placeholder="https://… photo of the certificate"></label>
    ${x.certPhoto ? `<p class="small"><a href="${escAttr(x.certPhoto)}" target="_blank" rel="noopener nofollow">${I.image} View a certificate photo shared by the community</a></p>` : ''}
    ${x.myVote ? '<button class="btn ghost sm" data-v="clear">Remove my report</button>' : ''}
    <p class="faint small">${I.info} Always confirm halal status with the restaurant.</p>`, (el, close) => {
    $$('[data-v]', el).forEach(b => b.onclick = async () => { try { await api('/halal-pro/verify', { body: { placeId: x.id, vote: b.dataset.v, photo: $('#hlpPh', el).value.trim() || undefined } }); close(); toast('Thank you — report saved'); done(); } catch (e) { toast(e.message); } });
  });
}

function addSheet(where, done) {
  sheet(`<h3>Add a halal place</h3><form class="hlp-form" id="hlpAddF"><label>Name *<input name="name" required maxlength="120"></label>
    <label>Type *<select name="kind" required>${Object.entries(TYPE_L).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label>Cuisine<input name="cuisine" maxlength="80" placeholder="e.g. Turkish, burgers"></label>
    <label>Certification body (if certified)<input name="certBody" maxlength="120" placeholder="Name of the certifying organisation"></label>
    <label>Address<input name="address" maxlength="160"></label>
    <div class="hlp-two"><label>Latitude *<input name="lat" required inputmode="decimal" value="${where ? where.lat : ''}"></label><label>Longitude *<input name="lng" required inputmode="decimal" value="${where ? where.lng : ''}"></label></div>
    <button type="button" class="btn ghost sm" id="hlpHere">${I.compass}I’m at this place now</button>
    <label>Phone<input name="phone" maxlength="40" inputmode="tel"></label><label>Website<input name="website" type="url" maxlength="300" placeholder="https://…"></label>
    <label>Opening hours<input name="hours" maxlength="200" placeholder="Mo-Su 11:00-23:00"></label>
    <button class="btn accent block">${I.plus}Add place</button><p class="faint small">Only add places that serve halal food. False entries can be reported by others.</p></form>`, (el, close) => {
    $('#hlpHere', el).onclick = async () => { try { const g = await gps(); el.querySelector('[name=lat]').value = g.lat; el.querySelector('[name=lng]').value = g.lng; toast('Location set'); } catch (e) { toast(e.message); } };
    $('#hlpAddF', el).onsubmit = async e => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); const btn = e.target.querySelector('.accent'); btn.disabled = true;
      try { const r = await api('/halal-pro/places', { body: { ...b, lat: +b.lat, lng: +b.lng } }); close(); toast(r.duplicate ? 'That place is already listed' : 'Added — jazakAllahu khayran'); done(); } catch (er) { toast(er.message); btn.disabled = false; } };
  });
}

export const routes = [
  [/^\/halal-places$/, (m, q) => viewHalalPro(q), 'halalplaces'],
  [/^\/halal$/, (m, q) => viewHalalPro(q), 'halalplaces']
];
