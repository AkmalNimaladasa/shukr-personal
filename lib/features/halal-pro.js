// Halal Pro (server): halal food & drink finder on OpenStreetMap (Overpass), with certificate evidence, community verification,
// user-added places, an optional certification-registry table (admin import of an openly licensed list), "open now", Nominatim city search.
// Routes: GET /api/halal-pro/search, POST /api/halal-pro/warm, GET /api/halal-pro/geocode, POST /api/halal-pro/verify, POST /api/halal-pro/places,
//         POST /api/halal-pro/registry (admin)
// Speed (measured from the server, Nov 2026, 3 km bbox): overpass.openstreetmap.fr 0.8–1.9 s with the single compact query below;
// overpass-api.de "at capacity" (502) or 30 s+, kumi/private.coffee mostly time out, maps.mail.ru 504, overpass.osm.ch is a Swiss-only extract.
// So mirrors are tried in health order with a stagger (best first, next after 1.5 s) instead of hammering all at once.
// overpass.openstreetmap.fr only serves white-listed User-Agents: 'ShukrApp/2.0 (+<site url>)' passes, 'Mozilla/…' or '… halal finder)' get a text refusal.
const UA = 'ShukrApp/2.0 (+https://shukr-1467.roarai.app)';
const MIRRORS = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const AMEN = ['restaurant', 'fast_food', 'cafe', 'food_court', 'ice_cream', 'juice_bar'];
const SHOPS = ['bakery', 'pastry', 'confectionery', 'beverages', 'tea', 'coffee', 'butcher', 'deli', 'supermarket', 'convenience'];
const TYPES = [...AMEN, ...SHOPS];
const DRINKS = ['cafe', 'ice_cream', 'juice_bar', 'bakery', 'pastry', 'confectionery', 'beverages', 'tea', 'coffee'];
const HINTS = ['turkish', 'lebanese', 'pakistani', 'arab', 'arabic', 'persian', 'iranian', 'afghan', 'malaysian', 'indonesian', 'middle_eastern', 'kebab', 'shawarma', 'doner', 'kabab', 'syrian', 'bangladeshi', 'somali', 'uzbek', 'yemeni', 'egyptian', 'moroccan'];
const CERT_TAGS = ['diet:halal:certification:certifier', 'halal:certification:body', 'halal:certifier', 'cert:halal', 'halal:certified', 'diet:halal:certification', 'halal:certification', 'diet:halal:certified', 'ref:halal:mui'];
const GRID = 0.01; // ~1.1 km cells
const TTL_MS = 24 * 3600 * 1000;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS hlp_cells (cell TEXT PRIMARY KEY, data JSONB NOT NULL, fetched_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS hlp_votes (place_id TEXT NOT NULL, user_id INT REFERENCES users(id) ON DELETE CASCADE, vote TEXT NOT NULL, photo TEXT, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(place_id, user_id))`,
  `CREATE INDEX IF NOT EXISTS idx_hlp_votes_place ON hlp_votes(place_id)`,
  `CREATE TABLE IF NOT EXISTS hlp_places (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE SET NULL, name TEXT NOT NULL, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,
    kind TEXT NOT NULL, cuisine TEXT, cert_body TEXT, address TEXT, phone TEXT, website TEXT, hours TEXT, status TEXT NOT NULL DEFAULT 'active', created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS idx_hlp_places_ll ON hlp_places(lat, lng)`,
  `CREATE TABLE IF NOT EXISTS hlp_geocode (qkey TEXT PRIMARY KEY, data JSONB NOT NULL, fetched_at TIMESTAMPTZ DEFAULT now())`,
  // Public certification registries (only lists that are free, openly licensed and machine-readable; imported by an admin).
  `CREATE TABLE IF NOT EXISTS hlp_registry (id SERIAL PRIMARY KEY, source TEXT NOT NULL, ref TEXT, name TEXT NOT NULL, address TEXT, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,
    certifier TEXT NOT NULL, expiry DATE, url TEXT, imported_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS idx_hlp_registry_ll ON hlp_registry(lat, lng)`
];
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\b(the|restaurant|cafe|café|halal|ltd|limited|sdn|bhd|pte|llc)\b/g, ' ').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
const sameName = (a, b) => { const x = norm(a), y = norm(b); if (!x || !y) return false; if (x === y || x.includes(y) || y.includes(x)) return true;
  const A = new Set(x.split(' ')), B = y.split(' '); const hit = B.filter(w => w.length > 2 && A.has(w)).length; return hit >= Math.max(1, Math.min(A.size, B.length) - 1); };

const clean = (v, n) => typeof v === 'string' ? v.replace(/[<>\u0000-\u0008]/g, '').trim().slice(0, n) : '';
const LINK = u => typeof u === 'string' && /^https?:\/\/[^\s<>"]{3,300}$/.test(u);
const PHOTO = u => typeof u === 'string' && (/^\/ugc\/[a-f0-9-]{36}\.(jpg|jpeg|png|webp)$/.test(u) || /^https:\/\/[^\s<>"]{3,300}$/.test(u));
const rad = d => d * Math.PI / 180;
const dist = (a, b, c, d) => { const R = 6371000, x = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); };
const dirLink = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${(+lat).toFixed(6)},${(+lng).toFixed(6)}`;

// ---------- Opening hours (common subset of the OSM opening_hours syntax) ----------
const DN = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
function openNow(spec, date) {
  if (!spec || typeof spec !== 'string') return null;
  const s = spec.trim(); if (s === '24/7') return true;
  if (/PH|SH|week|easter|sunrise|sunset|dawn|dusk|\[|"|\|\||[A-Z][a-z]{2}\s?\d/.test(s)) return null;
  const wd = (date.getDay() + 6) % 7, mins = date.getHours() * 60 + date.getMinutes();
  const per = Array(7).fill(null); // per weekday: array of [open, close] in minutes (close may exceed 1440); later rules override
  for (const rule0 of s.split(';')) {
    const rule = rule0.trim(); if (!rule) continue;
    const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?\s*)*)(.*)$/);
    const days = [];
    if (m[1].trim()) { for (const part of m[1].replace(/\s/g, '').split(',').filter(Boolean)) { const [a, b] = part.split('-'); const i = DN.indexOf(a), j = b ? DN.indexOf(b) : i; if (i < 0 || j < 0) return null; for (let k = i; ; k = (k + 1) % 7) { days.push(k); if (k === j) break; } } }
    else for (let k = 0; k < 7; k++) days.push(k);
    const rest = m[2].trim();
    if (/^(off|closed)$/i.test(rest)) { days.forEach(d => { per[d] = []; }); continue; }
    const ranges = [];
    for (const r of rest.split(',').map(x => x.trim()).filter(Boolean)) {
      const t = r.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/); if (!t) return null;
      const o = +t[1] * 60 + +t[2]; let c = +t[3] * 60 + +t[4]; if (c <= o) c += 1440; ranges.push([o, c]);
    }
    if (!ranges.length) return null; days.forEach(d => { per[d] = ranges; });
  }
  if (per.every(x => x === null)) return null;
  const today = per[wd] || [], prev = per[(wd + 6) % 7] || [];
  return today.some(([o, c]) => mins >= o && mins < c) || prev.some(([, c]) => c > 1440 && mins < c - 1440);
}
// Local time at a longitude when no tz: approximate by solar offset (good enough for "open now" hints).
const localDate = (lng, tzOffsetMin) => { const now = Date.now(); const off = Number.isFinite(tzOffsetMin) ? -tzOffsetMin : Math.round(lng / 15) * 60; const d = new Date(now + off * 60000);
  return { getDay: () => d.getUTCDay(), getHours: () => d.getUTCHours(), getMinutes: () => d.getUTCMinutes() }; };

// ---------- Classification ----------
function classify(t) {
  const name = String(t.name || ''), cuisine = String(t.cuisine || '').toLowerCase();
  const diet = String(t['diet:halal'] || '').toLowerCase(), halal = String(t.halal || '').toLowerCase();
  let body = null; for (const k of CERT_TAGS) if (t[k] && !/^(no|yes)$/i.test(t[k])) { body = String(t[k]).slice(0, 120); break; }
  const certYes = CERT_TAGS.some(k => t[k] && !/^no$/i.test(t[k]));
  if (diet === 'no' || halal === 'no') return null;
  if (body && /^ref:/.test(CERT_TAGS.find(k => t[k]) || '')) body = 'MUI';
  if (certYes) return { level: 'certified', body, only: diet === 'only' || halal === 'only' };
  if (['yes', 'only'].includes(diet) || ['yes', 'only'].includes(halal) || /halal/.test(cuisine) || /halal|حلال/i.test(name)) return { level: 'halal', body: null, only: diet === 'only' || halal === 'only' };
  const cu = cuisine.split(/[;,]/).map(s => s.trim());
  if (cu.some(c => HINTS.includes(c)) || /\b(kebab|kebap|shawarma|doner|döner)\b/i.test(name)) return { level: 'likely', body: null, only: false };
  return null;
}
const RANK = { certified: 0, halal: 1, likely: 2 };

// One compact query (key-regex filters run in a single pass; ~3–10x faster than a union of 20 selectors on the same mirror).
// Matches food/drink places whose halal/cert/cuisine/name tags look halal; classify() then drops diet:halal=no etc.
function overpassQuery(s, w, n, e) {
  const sel = `[~"^(amenity|shop)$"~"^(${TYPES.join('|')})$"]`;
  return `[out:json][timeout:15][maxsize:67108864][bbox:${s},${w},${n},${e}];(nwr${sel}[~"^(diet:halal|halal|cuisine|name|name:en)$"~"halal|حلال|^yes$|^only$|${HINTS.join('|')}",i];nwr${sel}[~"^(${CERT_TAGS.join('|')})$"~"."];);out center tags qt 2000;`;
}
function shape(el) {
  const t = el.tags || {}; const c = classify(t); if (!c) return null;
  const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon; if (lat == null || lng == null) return null;
  const kind = TYPES.includes(t.amenity) ? t.amenity : TYPES.includes(t.shop) ? t.shop : 'restaurant';
  const addr = [t['addr:housenumber'], t['addr:street'], t['addr:city']].filter(Boolean).join(' ');
  return { id: `osm:${el.type[0]}${el.id}`, name: String(t.name || t['name:en'] || 'Halal ' + kind.replace('_', ' ')).slice(0, 120), lat: +lat, lng: +lng, kind,
    cuisine: String(t.cuisine || '').split(';').map(s => s.trim().replace(/_/g, ' ')).filter(Boolean).slice(0, 4), level: c.level, certBody: c.body, only: c.only,
    hours: t.opening_hours ? String(t.opening_hours).slice(0, 200) : null, phone: (t.phone || t['contact:phone'] || '').slice(0, 40) || null,
    website: (t.website || t['contact:website'] || '').slice(0, 300) || null, address: addr.slice(0, 160) || null, src: 'osm' };
}

module.exports = function halalPro(ctx) {
  const { app, q, auth, wrap } = ctx;
  let ready = null;
  const ensure = () => ready || (ready = SCHEMA.reduce((p, s) => p.then(() => q(s)), Promise.resolve()).catch(e => { ready = null; throw e; }));
  const fail = (res, s, e) => res.status(s).json({ error: e });
  const hits = new Map();
  const limited = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); a.push(now); hits.set(key, a); if (hits.size > 5000) hits.clear(); return a.length > max; };
  const inflight = new Map(), failed = new Map();

  // Mirrors are tried best-first with a 1.5 s stagger (a slow mirror never blocks a fast one); failures push a mirror to the back for 10 min.
  const health = new Map(MIRRORS.map((m, i) => [m, { bad: 0, ms: 1500 + i * 500 }]));
  const order = () => [...MIRRORS].sort((a, b) => { const x = health.get(a), y = health.get(b), now = Date.now(); return ((x.bad > now) - (y.bad > now)) || x.ms - y.ms; });
  async function overpass(ql) {
    const ctl = new AbortController(); const eps = order(); let n = 0, fails = 0, stag = null;
    const all = setTimeout(() => ctl.abort(), 20000);
    try {
      return await new Promise((ok, bad) => {
        const launch = () => { clearTimeout(stag); if (n >= eps.length || ctl.signal.aborted) return; const ep = eps[n++]; const t0 = Date.now();
          fetch(ep, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA, Accept: 'application/json' }, body: 'data=' + encodeURIComponent(ql), signal: ctl.signal })
            .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(j => { if (!Array.isArray(j?.elements) || /runtime error|timed out|out of memory/i.test(j.remark || '')) throw new Error('bad ' + String(j?.remark || '').slice(0, 60));
              const h = health.get(ep); h.ms = Math.round(h.ms * 0.6 + (Date.now() - t0) * 0.4); h.bad = 0; ok(j); })
            .catch(e => { if (ctl.signal.aborted) return bad(e); health.get(ep).bad = Date.now() + 600000; if (++fails >= eps.length) bad(e); else launch(); }); // failed fast → next mirror now
          stag = setTimeout(launch, 1500); };
        ctl.signal.addEventListener('abort', () => bad(new Error('timeout')));
        launch();
      });
    } finally { clearTimeout(all); clearTimeout(stag); ctl.abort(); }
  }
  // Fetch one bbox covering the cells, then split results into per-cell cache rows (cells with no results are cached as empty).
  async function fill(cells) {
    const key = cells.join('|'); if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      const ys = cells.map(c => +c.split(':')[0]), xs = cells.map(c => +c.split(':')[1]);
      const s = Math.min(...ys) * GRID, w = Math.min(...xs) * GRID, n = (Math.max(...ys) + 1) * GRID, e = (Math.max(...xs) + 1) * GRID;
      const j = await overpass(overpassQuery(s.toFixed(4), w.toFixed(4), n.toFixed(4), e.toFixed(4)));
      const by = Object.fromEntries(cells.map(c => [c, []])); const seen = new Set();
      for (const el of j.elements) { const x = shape(el); if (!x || seen.has(x.id)) continue; seen.add(x.id); const c = `${Math.floor(x.lat / GRID)}:${Math.floor(x.lng / GRID)}`; if (by[c]) by[c].push(x); }
      for (const c of cells) await q(`INSERT INTO hlp_cells(cell,data,fetched_at) VALUES($1,$2,now()) ON CONFLICT(cell) DO UPDATE SET data=EXCLUDED.data,fetched_at=now()`, [c, JSON.stringify(by[c])]);
      failed.delete(key);
    })().catch(e => { failed.set(key, Date.now()); if (failed.size > 2000) failed.clear(); console.log('halal-pro overpass', e.message); throw e; }).finally(() => inflight.delete(key));
    inflight.set(key, p); return p;
  }

  // Last-resort fallback when every Overpass mirror is down: Photon (komoot, OSM-based, free) name search for "halal" in the area.
  // Name matches only (no certificate tags), so these show as "Halal (tagged)" at best; not cached in hlp_cells so Overpass data replaces them.
  const photonCache = new Map();
  async function photon(lat, lng, dLat, dLng) {
    const k = `${lat.toFixed(2)}:${lng.toFixed(2)}`, hit = photonCache.get(k); if (hit && Date.now() - hit.t < 600000) return hit.v;
    const bb = [lng - dLng, lat - dLat, lng + dLng, lat + dLat].map(x => x.toFixed(4)).join(',');
    const v = await fetch(`https://photon.komoot.io/api/?q=halal&lat=${lat}&lon=${lng}&limit=50&bbox=${bb}&osm_tag=amenity&osm_tag=shop`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(4000) })
      .then(r => r.ok ? r.json() : { features: [] }).then(j => (j.features || []).map(f => { const t = f.properties || {}, [x, y] = f.geometry?.coordinates || [];
        const kind = TYPES.includes(t.osm_value) ? t.osm_value : null; if (!kind || !/halal|حلال/i.test(t.name || '') || !isFinite(x) || !isFinite(y)) return null;
        return { id: `osm:${String(t.osm_type || 'n').toLowerCase()[0]}${t.osm_id}`, name: String(t.name).slice(0, 120), lat: +y, lng: +x, kind, cuisine: [], level: 'halal', certBody: null, only: false, hours: null, phone: null, website: null,
          address: [t.housenumber, t.street, t.city].filter(Boolean).join(' ').slice(0, 160) || null, src: 'osm' }; }).filter(Boolean)).catch(() => []);
    photonCache.set(k, { t: Date.now(), v }); if (photonCache.size > 500) photonCache.clear(); return v;
  }

  app.get('/api/halal-pro/search', auth, wrap(async (req, res) => { await ensure();
    const lat = +req.query.lat, lng = +req.query.lng;
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180 || req.query.lat === '' || req.query.lng === '') return fail(res, 400, 'Share your location or search for a city.');
    const radius = Math.min(10000, Math.max(500, +req.query.radius || 3000));
    const text = clean(req.query.q, 60).toLowerCase(), certOnly = req.query.certified === '1', openOnly = req.query.open === '1';
    const kind = TYPES.includes(req.query.type) || req.query.type === 'drinks' ? req.query.type : '', cuisineF = clean(req.query.cuisine, 30).toLowerCase(), minLevel = ['certified', 'halal', 'likely'].includes(req.query.level) ? req.query.level : 'likely';
    const tz = req.query.tz !== undefined && isFinite(+req.query.tz) ? +req.query.tz : NaN;
    const dLat = radius / 111320, dLng = radius / (111320 * Math.max(0.2, Math.cos(rad(lat))));
    const cells = []; for (let y = Math.floor((lat - dLat) / GRID); y <= Math.floor((lat + dLat) / GRID); y++) for (let x = Math.floor((lng - dLng) / GRID); x <= Math.floor((lng + dLng) / GRID); x++) cells.push(`${y}:${x}`);
    const rows = (await q('SELECT cell,data,fetched_at FROM hlp_cells WHERE cell = ANY($1::text[])', [cells])).rows;
    const have = new Map(rows.map(r => [r.cell, r])); const stale = cells.filter(c => !have.has(c) || Date.now() - new Date(have.get(c).fetched_at) > TTL_MS);
    // Progressive: answer from cache at once; fetch missing cells in the background (client polls with a short wait).
    let pending = false, source = have.size ? 'cache' : 'none', busy = false;
    if (stale.length) {
      const missing = stale.filter(c => !have.has(c)), key = stale.join('|');
      if (!inflight.has(key) && Date.now() - (failed.get(key) || 0) < 20000) busy = !!missing.length; // just failed: don't hammer; tell the client
      else {
        const job = fill(stale); job.catch(() => {});
        if (missing.length) {
          const wait = Math.min(8000, Math.max(0, req.query.wait === undefined ? 3500 : +req.query.wait || 0));
          try { await Promise.race([job, new Promise((_, rj) => setTimeout(() => rj(new Error('slow')), wait))]); source = 'live';
            for (const r of (await q('SELECT cell,data,fetched_at FROM hlp_cells WHERE cell = ANY($1::text[])', [missing])).rows) have.set(r.cell, r); }
          catch (e) { if (e.message === 'slow') pending = true; else busy = true; }
        }
      }
    }
    let places = []; for (const r of have.values()) places.push(...(r.data || []));
    if (!places.length && (pending || busy) && (busy || +req.query.wait < 2000)) { const fb = await photon(lat, lng, dLat, dLng); if (fb.length) { places.push(...fb); source = 'fallback'; } }
    // user-added places
    const added = (await q(`SELECT * FROM hlp_places WHERE status='active' AND lat BETWEEN $1 AND $2 AND lng BETWEEN $3 AND $4 LIMIT 300`, [lat - dLat, lat + dLat, lng - dLng, lng + dLng])).rows;
    for (const a of added) places.push({ id: 'usr:' + a.id, name: a.name, lat: a.lat, lng: a.lng, kind: a.kind, cuisine: a.cuisine ? a.cuisine.split(',').map(s => s.trim()).filter(Boolean) : [], level: a.cert_body ? 'certified' : 'halal',
      certBody: a.cert_body, only: false, hours: a.hours, phone: a.phone, website: a.website, address: a.address, src: 'community' });
    const seen = new Set(); places = places.filter(p => !seen.has(p.id) && seen.add(p.id));
    // Public certification registry rows (if any were imported): upgrade the matching OSM place (same name within 150 m) or add the outlet.
    const reg = (await q(`SELECT * FROM hlp_registry WHERE lat BETWEEN $1 AND $2 AND lng BETWEEN $3 AND $4 AND (expiry IS NULL OR expiry >= CURRENT_DATE) LIMIT 400`, [lat - dLat, lat + dLat, lng - dLng, lng + dLng])).rows;
    for (const g of reg) {
      const m = places.find(p => dist(p.lat, p.lng, g.lat, g.lng) <= 150 && sameName(p.name, g.name));
      const ev = { level: 'certified', certBody: g.certifier, certSrc: 'registry', certExpiry: g.expiry ? new Date(g.expiry).toISOString().slice(0, 10) : null, certUrl: g.url || null };
      if (m) Object.assign(m, ev);
      else places.push({ id: 'reg:' + g.id, name: g.name, lat: g.lat, lng: g.lng, kind: 'restaurant', cuisine: [], only: false, hours: null, phone: null, website: g.url || null, address: g.address, src: 'registry', ...ev });
    }
    places.forEach(p => { p.dist = dist(lat, lng, p.lat, p.lng); if (p.certBody && !p.certSrc) p.certSrc = p.src === 'community' ? 'community' : 'osm'; });
    places = places.filter(p => p.dist <= radius);
    // community votes
    const ids = places.map(p => p.id);
    const votes = ids.length ? (await q(`SELECT place_id, vote, count(*)::int n, max(photo) photo FROM hlp_votes WHERE place_id = ANY($1::text[]) GROUP BY place_id, vote`, [ids])).rows : [];
    const mine = ids.length ? (await q(`SELECT place_id, vote FROM hlp_votes WHERE user_id=$1 AND place_id = ANY($2::text[])`, [req.user.id, ids])).rows : [];
    const vmap = {}; for (const v of votes) { (vmap[v.place_id] ||= { certified: 0, not_halal: 0, closed: 0, photo: null })[v.vote] = v.n; if (v.photo && v.vote === 'certified') vmap[v.place_id].photo = v.photo; }
    const mmap = Object.fromEntries(mine.map(m => [m.place_id, m.vote]));
    places.forEach(p => {
      const v = vmap[p.id] || { certified: 0, not_halal: 0, closed: 0, photo: null }; p.votes = { certified: v.certified, notHalal: v.not_halal, closed: v.closed }; p.certPhoto = v.photo; p.myVote = mmap[p.id] || null;
      if (p.level !== 'certified' && v.certified >= 2 && v.certified > v.not_halal) { p.level = 'certified'; p.communityCertified = true; }
      p.flagged = v.not_halal >= 2 && v.not_halal > v.certified; p.maybeClosed = v.closed >= 2;
      p.openNow = openNow(p.hours, localDate(p.lng, tz));
      p.directions = dirLink(p.lat, p.lng);
      // Evidence label, strongest first: named certifier (registry / OSM certificate tag) > community-confirmed certificate > halal tag > cuisine guess.
      p.badge = p.level === 'certified' ? (p.certBody ? 'Certified by ' + p.certBody : p.communityCertified ? 'Certified (community-confirmed)' : 'Certified') : p.level === 'halal' ? 'Halal (tagged)' : 'Likely halal — verify';
      p.drink = DRINKS.includes(p.kind);
    });
    const all = places.length, cuisines = [...new Set(places.flatMap(p => p.cuisine))].sort().slice(0, 40);
    const levels = { certified: 0, halal: 0, likely: 0 }; places.forEach(p => { if (!p.maybeClosed) levels[p.level]++; });
    places = places.filter(p => RANK[p.level] <= RANK[minLevel] && (!certOnly || p.level === 'certified') && (!openOnly || p.openNow === true) && (!kind || (kind === 'drinks' ? p.drink : p.kind === kind))
      && (!cuisineF || p.cuisine.some(c => c.toLowerCase().includes(cuisineF))) && (!text || p.name.toLowerCase().includes(text) || p.cuisine.join(' ').toLowerCase().includes(text)) && !p.maybeClosed);
    const sort = req.query.sort === 'distance' ? 'distance' : 'rank';
    places.sort((a, b) => sort === 'distance' ? a.dist - b.dist : (RANK[a.level] - RANK[b.level]) + (a.flagged - b.flagged) * 3 || a.dist - b.dist);
    res.json({ places: places.slice(0, 150), total: all, levels, pending, busy, source, radius, center: { lat, lng }, cuisines, types: TYPES, disclaimer: 'Always confirm halal status with the restaurant.' });
  }));

  // Lightweight cache warm for the user's saved location (called once after login / app open). Never waits on Overpass.
  app.post('/api/halal-pro/warm', auth, wrap(async (req, res) => { await ensure();
    const s = req.user.settings || {}, lat = +s.lat, lng = +s.lng; if (s.lat == null || !isFinite(lat) || !isFinite(lng)) return res.json({ ok: false });
    if (limited('warm' + req.user.id, 3, 600000)) return res.json({ ok: true, skipped: true });
    const r = 3000, dLat = r / 111320, dLng = r / (111320 * Math.max(0.2, Math.cos(rad(lat)))), cells = [];
    for (let y = Math.floor((lat - dLat) / GRID); y <= Math.floor((lat + dLat) / GRID); y++) for (let x = Math.floor((lng - dLng) / GRID); x <= Math.floor((lng + dLng) / GRID); x++) cells.push(`${y}:${x}`);
    const fresh = (await q(`SELECT count(*)::int n FROM hlp_cells WHERE cell = ANY($1::text[]) AND fetched_at > now() - interval '20 hours'`, [cells])).rows[0].n;
    if (fresh < cells.length && !inflight.has(cells.join('|'))) fill(cells).catch(() => {});
    res.json({ ok: true, warming: fresh < cells.length });
  }));
  // Admin import of an openly licensed certification list (JSON rows). We never scrape registries whose terms/robots forbid it.
  app.post('/api/halal-pro/registry', auth, wrap(async (req, res) => { await ensure();
    if (!ctx.isAdmin?.(req.user)) return fail(res, 403, 'Admins only.');
    const src = clean(req.body?.source, 60), rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 20000) : [];
    if (!src || !rows.length) return fail(res, 400, 'Send {source, rows:[{name,lat,lng,certifier,address?,expiry?,ref?,url?}]}.');
    if (req.body.replace) await q('DELETE FROM hlp_registry WHERE source=$1', [src]);
    let n = 0;
    for (const r of rows) { const name = clean(r.name, 120), cert = clean(r.certifier, 120), la = +r.lat, ln = +r.lng, exp = /^\d{4}-\d{2}-\d{2}$/.test(r.expiry || '') ? r.expiry : null, url = LINK(r.url) ? r.url : null;
      if (name.length < 2 || !cert || !isFinite(la) || !isFinite(ln) || Math.abs(la) > 85 || Math.abs(ln) > 180) continue;
      await q('INSERT INTO hlp_registry(source,ref,name,address,lat,lng,certifier,expiry,url) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [src, clean(r.ref, 60) || null, name, clean(r.address, 200) || null, la, ln, cert, exp, url]); n++; }
    res.json({ ok: true, imported: n });
  }));

  app.post('/api/halal-pro/verify', auth, wrap(async (req, res) => { await ensure();
    const id = clean(req.body?.placeId, 40), vote = req.body?.vote;
    if (!/^(osm:[nwr]\d{1,14}|usr:\d{1,10}|reg:\d{1,10})$/.test(id)) return fail(res, 400, 'Unknown place.');
    if (!['certified', 'not_halal', 'closed', 'clear'].includes(vote)) return fail(res, 400, 'Choose certified, not halal or closed.');
    if (limited('v' + req.user.id, 40, 3600000)) return fail(res, 429, 'Slow down a little.');
    if (vote === 'clear') await q('DELETE FROM hlp_votes WHERE place_id=$1 AND user_id=$2', [id, req.user.id]);
    else { const photo = clean(req.body?.photo, 300); if (photo && !PHOTO(photo)) return fail(res, 400, 'Certificate photo must be an uploaded image or https:// link.');
      await q(`INSERT INTO hlp_votes(place_id,user_id,vote,photo) VALUES($1,$2,$3,$4) ON CONFLICT(place_id,user_id) DO UPDATE SET vote=EXCLUDED.vote,photo=COALESCE(EXCLUDED.photo,hlp_votes.photo),created_at=now()`, [id, req.user.id, vote, vote === 'certified' ? (photo || null) : null]); }
    const r = (await q('SELECT vote, count(*)::int n FROM hlp_votes WHERE place_id=$1 GROUP BY vote', [id])).rows; const v = Object.fromEntries(r.map(x => [x.vote, x.n]));
    res.json({ ok: true, votes: { certified: v.certified || 0, notHalal: v.not_halal || 0, closed: v.closed || 0 }, myVote: vote === 'clear' ? null : vote });
  }));

  app.post('/api/halal-pro/places', auth, wrap(async (req, res) => { await ensure();
    const b = req.body || {}, name = clean(b.name, 120), lat = +b.lat, lng = +b.lng, kind = TYPES.includes(b.kind) ? b.kind : null;
    if (name.length < 2) return fail(res, 400, 'Add the place name.');
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180 || b.lat === '' || b.lng === '' || b.lat == null) return fail(res, 400, 'Add the location.');
    if (!kind) return fail(res, 400, 'Choose a place type.');
    if (limited('add' + req.user.id, 10, 86400000)) return fail(res, 429, 'You have added a lot of places today. Thank you! Try again tomorrow.');
    const website = clean(b.website, 300);
    const dup = (await q(`SELECT id FROM hlp_places WHERE status='active' AND lower(name)=lower($1) AND abs(lat-$2)<0.0008 AND abs(lng-$3)<0.0008`, [name, lat, lng])).rows[0];
    if (dup) return res.json({ id: 'usr:' + dup.id, duplicate: true });
    const r = await q(`INSERT INTO hlp_places(user_id,name,lat,lng,kind,cuisine,cert_body,address,phone,website,hours) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [req.user.id, name, lat, lng, kind, clean(b.cuisine, 80) || null, clean(b.certBody, 120) || null, clean(b.address, 160) || null, clean(b.phone, 40) || null, LINK(website) ? website : null, clean(b.hours, 200) || null]);
    const pid = 'usr:' + r.rows[0].id;
    if (b.certBody) await q(`INSERT INTO hlp_votes(place_id,user_id,vote,photo) VALUES($1,$2,'certified',$3) ON CONFLICT DO NOTHING`, [pid, req.user.id, PHOTO(clean(b.photo, 300)) ? clean(b.photo, 300) : null]);
    res.json({ id: pid });
  }));
  app.delete('/api/halal-pro/places/:id', auth, wrap(async (req, res) => { await ensure();
    const r = await q(`UPDATE hlp_places SET status='removed' WHERE id=$1 AND (user_id=$2 OR $3) RETURNING id`, [+req.params.id, req.user.id, !!ctx.isAdmin?.(req.user)]); r.rows[0] ? res.json({ ok: true }) : fail(res, 404, 'Not found'); }));

  app.get('/api/halal-pro/geocode', auth, wrap(async (req, res) => { await ensure();
    const text = clean(req.query.q, 100); if (text.length < 2) return fail(res, 400, 'Type a city or area.');
    const key = text.toLowerCase().replace(/\s+/g, ' ');
    const c = (await q(`SELECT data FROM hlp_geocode WHERE qkey=$1 AND fetched_at > now() - interval '30 days'`, [key])).rows[0]; if (c) return res.json({ results: c.data, cached: true });
    if (limited('geo' + req.user.id, 20, 60000) || limited('geo-all', 50, 60000)) return fail(res, 429, 'Too many searches — wait a moment.');
    let results = [];
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(text)}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      results = (await r.json()).slice(0, 5).map(x => ({ name: String(x.display_name || '').slice(0, 160), lat: +(+x.lat).toFixed(5), lng: +(+x.lon).toFixed(5) })).filter(x => isFinite(x.lat) && isFinite(x.lng));
    } catch (e) { return fail(res, 503, 'City search is unavailable right now. Try “Use my location”.'); }
    await q(`INSERT INTO hlp_geocode(qkey,data,fetched_at) VALUES($1,$2,now()) ON CONFLICT(qkey) DO UPDATE SET data=EXCLUDED.data,fetched_at=now()`, [key, JSON.stringify(results)]);
    res.json({ results });
  }));
};
module.exports._test = { classify, openNow, shape, overpassQuery, sameName };
