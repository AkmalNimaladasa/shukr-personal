// Marketplace Pro: Facebook-Marketplace-level buying and selling on top of the existing `listings` table (lib/jobs-market.js).
// Adds filters (condition incl. used, delivery, distance, nearest), saved searches, offers, reserved/sold with buyer, seller ratings,
// response rate (from real DM replies), and a seller dashboard. Listing fees keep the original flow: ctx.createCheckout('listing') → ctx.onPaid.listing.
const FEES = (() => { try { return require('../jobs-market').FEES; } catch { return { property: 100, vehicles: 10, other: 1 }; } })();
const CATS = ['vehicles', 'property', 'tuition', 'services', 'electronics', 'phones', 'home', 'appliances', 'clothing', 'modest-fashion', 'beauty', 'family', 'hobbies', 'books', 'islamic', 'sports', 'garden', 'pets', 'food', 'tickets', 'business', 'toys', 'free', 'other'];
const CONDS = ['new', 'like-new', 'good', 'fair', 'used'];
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS listings (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, price NUMERIC(14,2) NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'USD',
  category TEXT NOT NULL, condition TEXT, description TEXT, location TEXT, lat DOUBLE PRECISION, lng DOUBLE PRECISION, photos JSONB NOT NULL DEFAULT '[]'::jsonb, details JSONB NOT NULL DEFAULT '{}'::jsonb,
  delivery TEXT DEFAULT 'pickup', status TEXT NOT NULL DEFAULT 'unpaid', views INT NOT NULL DEFAULT 0, fee_usd NUMERIC(8,2) NOT NULL DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS listing_saved (user_id INT, listing_id INT REFERENCES listings(id) ON DELETE CASCADE, PRIMARY KEY(user_id, listing_id))`,
  `ALTER TABLE listings ADD COLUMN IF NOT EXISTS buyer_id INT`,
  `ALTER TABLE listings ADD COLUMN IF NOT EXISTS reserved_for INT`,
  `ALTER TABLE listings ADD COLUMN IF NOT EXISTS sold_at TIMESTAMPTZ`,
  `CREATE TABLE IF NOT EXISTS mkp_offers (id SERIAL PRIMARY KEY, listing_id INT REFERENCES listings(id) ON DELETE CASCADE, buyer_id INT REFERENCES users(id) ON DELETE CASCADE,
    amount NUMERIC(14,2) NOT NULL, message TEXT, status TEXT NOT NULL DEFAULT 'sent', created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS idx_mkp_offers_l ON mkp_offers(listing_id, status)`,
  `CREATE TABLE IF NOT EXISTS mkp_ratings (id SERIAL PRIMARY KEY, listing_id INT REFERENCES listings(id) ON DELETE CASCADE, rater INT REFERENCES users(id) ON DELETE CASCADE,
    ratee INT REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, stars INT NOT NULL, review TEXT, created_at TIMESTAMPTZ DEFAULT now(), UNIQUE(listing_id, rater))`,
  `CREATE INDEX IF NOT EXISTS idx_mkp_ratings_ratee ON mkp_ratings(ratee)`,
  `CREATE TABLE IF NOT EXISTS mkp_inquiries (listing_id INT REFERENCES listings(id) ON DELETE CASCADE, buyer_id INT, seller_id INT, conversation_id TEXT, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(listing_id, buyer_id))`,
  `CREATE INDEX IF NOT EXISTS idx_mkp_inq_seller ON mkp_inquiries(seller_id)`,
  `CREATE TABLE IF NOT EXISTS mkp_searches (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, params JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_seen TIMESTAMPTZ DEFAULT now(), created_at TIMESTAMPTZ DEFAULT now())`
];
const clean = (v, n) => typeof v === 'string' ? v.replace(/[<>\u0000-\u0008]/g, '').trim().slice(0, n) : '';
const num = (v, min, max) => { const n = +v; return v !== '' && v != null && isFinite(n) && n >= min && n <= max ? n : null; };
const feeFor = cat => cat === 'property' ? FEES.property : cat === 'vehicles' ? FEES.vehicles : cat === 'free' ? 0 : FEES.other;
const PHOTO = /^\/ugc\/[a-f0-9-]{36}\.(jpg|jpeg|png|webp|gif)$/;
const DIST = (a, b) => `(6371*acos(LEAST(1,GREATEST(-1,cos(radians(${a}))*cos(radians(l.lat))*cos(radians(l.lng)-radians(${b}))+sin(radians(${a}))*sin(radians(l.lat))))))`;

module.exports = function marketPro(ctx) {
  const { app, q, auth, wrap } = ctx;
  let ready = null;
  const ensure = () => ready || (ready = SCHEMA.reduce((p, s) => p.then(() => q(s)), Promise.resolve()).catch(e => { ready = null; throw e; }));
  const fail = (res, s, e) => res.status(s).json({ error: e });
  const hits = new Map();
  const limited = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); a.push(now); hits.set(key, a); if (hits.size > 5000) hits.clear(); return a.length > max; };
  const R = '/api/market-pro';

  // ---- search (shared by browse + saved searches) ----
  function searchSql(f, uid, { countSince } = {}) {
    const a = [uid], w = [`l.status IN ('active','pending')`];
    const P = v => { a.push(v); return '$' + a.length; };
    const t = clean(f.q, 80); if (t) { const p = P(t); w.push(`(l.title ILIKE '%'||${p}||'%' OR l.description ILIKE '%'||${p}||'%')`); }
    if (CATS.includes(f.cat)) w.push(`l.category=${P(f.cat)}`);
    const conds = String(f.cond || '').split(',').filter(c => CONDS.includes(c)); if (conds.length) w.push(`l.condition = ANY(string_to_array(${P(conds.join(','))},','))`);
    const min = num(f.min, 0, 1e11), max = num(f.max, 0, 1e11); if (min) w.push(`l.price>=${P(min)}`); if (max) w.push(`l.price<=${P(max)}`);
    if (f.delivery === 'shipping') w.push(`l.delivery IN ('shipping','both')`); else if (f.delivery === 'pickup') w.push(`l.delivery IN ('pickup','both')`);
    const lat = num(f.lat, -90, 90), lng = num(f.lng, -180, 180), km = num(f.km, 1, 20000), geo = lat != null && lng != null;
    let dist = 'NULL::float';
    if (geo) { const pa = P(lat), pb = P(lng); dist = `CASE WHEN l.lat IS NULL THEN NULL ELSE ${DIST(pa + '::float', pb + '::float')} END`; if (km) w.push(`l.lat IS NOT NULL AND ${DIST(pa + '::float', pb + '::float')}<=${P(km)}`); }
    if (countSince) w.push(`l.created_at>${P(countSince)} AND l.user_id<>$1`);
    const sort = { low: 'l.price ASC, l.id DESC', high: 'l.price DESC, l.id DESC', near: geo ? 'dist ASC NULLS LAST, l.id DESC' : 'l.created_at DESC' }[f.sort] || 'l.created_at DESC, l.id DESC';
    return { sql: `SELECT l.id,l.title,l.price::float price,l.currency,l.category,l.condition,l.location,l.photos,l.delivery,l.status,l.created_at,l.user_id, ${dist} dist,
      EXISTS(SELECT 1 FROM listing_saved s WHERE s.listing_id=l.id AND s.user_id=$1) saved FROM listings l WHERE ${w.join(' AND ')} ORDER BY ${sort}`, args: a };
  }
  const shape = r => ({ ...r, photo: r.photos?.[0] || null, photos: undefined, dist: r.dist == null ? null : Math.round(r.dist * 10) / 10 });

  app.get(R + '/meta', auth, (req, res) => res.json({ categories: CATS, conditions: CONDS, fees: { property: FEES.property, vehicles: FEES.vehicles, other: FEES.other, free: 0 } }));
  app.get(R + '/search', auth, wrap(async (req, res) => { await ensure();
    const { sql, args } = searchSql(req.query, req.user.id), off = Math.max(0, Math.min(2000, +req.query.offset || 0) | 0);
    const rows = (await q(sql + ` LIMIT 41 OFFSET ${off}`, args)).rows;
    res.json({ listings: rows.slice(0, 40).map(shape), more: rows.length > 40 }); }));

  // ---- saved searches ----
  app.get(R + '/searches', auth, wrap(async (req, res) => { await ensure();
    const rows = (await q('SELECT id,name,params,last_seen FROM mkp_searches WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20', [req.user.id])).rows;
    for (const s of rows) { const { sql, args } = searchSql(s.params, req.user.id, { countSince: s.last_seen }); s.newCount = (await q(`SELECT count(*)::int n FROM (${sql} LIMIT 99) x`, args)).rows[0].n; }
    res.json({ searches: rows }); }));
  app.post(R + '/searches', auth, wrap(async (req, res) => { await ensure(); const b = req.body || {}, p = {};
    for (const k of ['q', 'cat', 'cond', 'min', 'max', 'delivery', 'km', 'lat', 'lng', 'sort']) if (b.params?.[k] != null && String(b.params[k]).trim()) p[k] = clean(String(b.params[k]), 80);
    if ((await q('SELECT count(*)::int n FROM mkp_searches WHERE user_id=$1', [req.user.id])).rows[0].n >= 20) return fail(res, 400, 'You can keep up to 20 saved searches.');
    const name = clean(b.name, 60) || p.q || p.cat || 'My search';
    const r = await q('INSERT INTO mkp_searches(user_id,name,params) VALUES($1,$2,$3) RETURNING id', [req.user.id, name, JSON.stringify(p)]); res.json({ id: r.rows[0].id }); }));
  app.post(R + '/searches/:id/seen', auth, wrap(async (req, res) => { await ensure(); await q('UPDATE mkp_searches SET last_seen=now() WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); res.json({ ok: true }); }));
  app.delete(R + '/searches/:id', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM mkp_searches WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); res.json({ ok: true }); }));

  // ---- create / edit ----
  const body = b => {
    const category = CATS.includes(b.category) ? b.category : 'other';
    const photos = (Array.isArray(b.photos) ? b.photos : []).filter(u => typeof u === 'string' && PHOTO.test(u)).slice(0, 10);
    const d = b.details && typeof b.details === 'object' ? b.details : {}, details = {};
    for (const k of ['make', 'model', 'year', 'mileage', 'fuel', 'transmission', 'bedrooms', 'bathrooms', 'size', 'listingType', 'propertyType', 'brand', 'size_label', 'subject', 'level', 'mode', 'rate', 'service', 'area', 'availability'])
      if (d[k] != null && String(d[k]).trim()) details[k] = clean(String(d[k]), 60);
    return { title: clean(b.title, 100), price: Math.max(0, Math.min(1e11, +b.price || 0)), currency: /^[A-Z]{3}$/.test(b.currency) ? b.currency : 'USD', category,
      condition: CONDS.includes(b.condition) ? b.condition : null, description: clean(b.description, 5000), location: clean(b.location, 100),
      lat: num(b.lat, -90, 90), lng: num(b.lng, -180, 180), photos, details, delivery: ['pickup', 'shipping', 'both'].includes(b.delivery) ? b.delivery : 'pickup' };
  };
  app.post(R + '/listings', auth, wrap(async (req, res) => { await ensure(); const x = body(req.body || {});
    if (x.title.length < 3) return fail(res, 400, 'Add a title (3+ characters).'); if (!x.photos.length) return fail(res, 400, 'Add at least one photo.');
    if (x.category !== 'free' && !(x.price > 0) && !['services', 'tuition'].includes(x.category)) return fail(res, 400, 'Add a price (or choose the Free category).');
    const recent = (await q(`SELECT count(*)::int n FROM listings WHERE user_id=$1 AND created_at>now()-interval '1 day'`, [req.user.id])).rows[0].n; if (recent >= 20) return fail(res, 429, 'Daily listing limit reached.');
    const fee = feeFor(x.category), free = fee === 0;
    const r = await q(`INSERT INTO listings(user_id,title,price,currency,category,condition,description,location,lat,lng,photos,details,delivery,status,fee_usd) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [req.user.id, x.title, x.category === 'free' ? 0 : x.price, x.currency, x.category, x.condition, x.description, x.location, x.lat, x.lng, JSON.stringify(x.photos), JSON.stringify(x.details), x.delivery, free ? 'active' : 'unpaid', fee]);
    const id = r.rows[0].id;
    const checkout = free || !ctx.createCheckout ? null : await ctx.createCheckout(req, req.user, 'listing', id, fee, `Listing: ${x.title}`);
    res.json({ id, fee, checkout }); }));
  app.put(R + '/listings/:id', auth, wrap(async (req, res) => { await ensure();
    const l = (await q(`SELECT * FROM listings WHERE id=$1 AND user_id=$2 AND status<>'deleted'`, [+req.params.id, req.user.id])).rows[0]; if (!l) return fail(res, 404, 'Listing not found.');
    const x = body({ ...l, ...(req.body || {}), category: l.category });
    if (x.title.length < 3) return fail(res, 400, 'Add a title.');
    await q(`UPDATE listings SET title=$2,price=$3,currency=$4,condition=$5,description=$6,location=$7,photos=$8,details=$9,delivery=$10,lat=COALESCE($11,lat),lng=COALESCE($12,lng),updated_at=now() WHERE id=$1`,
      [l.id, x.title, l.category === 'free' ? 0 : x.price, x.currency, x.condition, x.description, x.location, JSON.stringify(x.photos.length ? x.photos : l.photos), JSON.stringify(x.details), x.delivery, x.lat, x.lng]);
    res.json({ ok: true }); }));
  app.post(R + '/listings/:id/pay', auth, wrap(async (req, res) => { await ensure();
    const l = (await q(`SELECT id,title,fee_usd FROM listings WHERE id=$1 AND user_id=$2 AND status='unpaid'`, [+req.params.id, req.user.id])).rows[0]; if (!l) return fail(res, 404, 'Nothing to pay.');
    res.json({ checkout: ctx.createCheckout ? await ctx.createCheckout(req, req.user, 'listing', l.id, +l.fee_usd, `Listing: ${l.title}`) : null }); }));
  // status: active | reserved | sold (+ optional buyerId from people who asked/offered)
  app.post(R + '/listings/:id/status', auth, wrap(async (req, res) => { await ensure(); const b = req.body || {};
    const l = (await q(`SELECT * FROM listings WHERE id=$1 AND user_id=$2 AND status NOT IN ('deleted','unpaid')`, [+req.params.id, req.user.id])).rows[0]; if (!l) return fail(res, 404, 'Listing not found.');
    const st = { active: 'active', reserved: 'pending', sold: 'sold' }[b.status]; if (!st) return fail(res, 400, 'Choose available, reserved or sold.');
    let buyer = b.buyerId ? +b.buyerId : null;
    if (buyer) { const ok = (await q(`SELECT 1 FROM mkp_inquiries WHERE listing_id=$1 AND buyer_id=$2 UNION SELECT 1 FROM mkp_offers WHERE listing_id=$1 AND buyer_id=$2`, [l.id, buyer])).rows[0]; if (!ok) return fail(res, 400, 'Pick someone who messaged you or made an offer.'); }
    if (st === 'active') await q(`UPDATE listings SET status='active',reserved_for=NULL,buyer_id=NULL,sold_at=NULL,updated_at=now() WHERE id=$1`, [l.id]);
    else if (st === 'pending') await q(`UPDATE listings SET status='pending',reserved_for=COALESCE($2,reserved_for),updated_at=now() WHERE id=$1`, [l.id, buyer]);
    else { buyer = buyer || l.reserved_for || null; await q(`UPDATE listings SET status='sold',buyer_id=$2,sold_at=now(),updated_at=now() WHERE id=$1`, [l.id, buyer]);
      if (buyer) ctx.notify?.(buyer, req.user.id, 'market', String(l.id), `marked “${l.title.slice(0, 60)}” as sold to you — leave a rating`); }
    res.json({ ok: true, status: b.status }); }));
  app.delete(R + '/listings/:id', auth, wrap(async (req, res) => { await ensure(); await q(`UPDATE listings SET status='deleted' WHERE id=$1 AND user_id=$2`, [+req.params.id, req.user.id]); res.json({ ok: true }); }));
  app.post(R + '/listings/:id/save', auth, wrap(async (req, res) => { await ensure(); const on = req.body?.save !== false;
    await q(on ? 'INSERT INTO listing_saved(user_id,listing_id) SELECT $1,id FROM listings WHERE id=$2 ON CONFLICT DO NOTHING' : 'DELETE FROM listing_saved WHERE user_id=$1 AND listing_id=$2', [req.user.id, +req.params.id]); res.json({ saved: on }); }));

  // ---- seller card ----
  async function seller(uid, exceptId) {
    const u = (await q(`SELECT u.id, u.created_at, COALESCE(p.display_name,u.name) name, p.username, p.avatar FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1`, [uid])).rows[0]; if (!u) return null;
    const r = (await q(`SELECT COALESCE(avg(stars),0)::float avg, count(*)::int n FROM mkp_ratings WHERE ratee=$1 AND role='buyer'`, [uid])).rows[0];
    const inq = (await q(`SELECT count(*)::int n, count(*) FILTER (WHERE EXISTS(SELECT 1 FROM social_messages m WHERE m.conversation_id=i.conversation_id AND m.sender=i.seller_id AND m.created_at>=i.created_at))::int replied
      FROM (SELECT * FROM mkp_inquiries WHERE seller_id=$1 ORDER BY created_at DESC LIMIT 100) i`, [uid]).catch(() => ({ rows: [{ n: 0, replied: 0 }] }))).rows[0];
    const sold = (await q(`SELECT count(*)::int n FROM listings WHERE user_id=$1 AND status='sold'`, [uid])).rows[0].n;
    const other = (await q(`SELECT id,title,price::float price,currency,category,photos,status FROM listings WHERE user_id=$1 AND status IN ('active','pending') AND id<>$2 ORDER BY created_at DESC LIMIT 8`, [uid, exceptId || 0])).rows.map(x => ({ ...x, photo: x.photos?.[0] || null, photos: undefined }));
    return { id: u.id, name: u.name, username: u.username, avatar: u.avatar || `/api/avatar/${u.id}`, since: u.created_at, rating: Math.round(r.avg * 10) / 10, ratings: r.n, sold,
      responseRate: inq.n >= 3 ? Math.round(100 * inq.replied / inq.n) : null, other };
  }
  app.get(R + '/seller/:uid', auth, wrap(async (req, res) => { await ensure(); const s = await seller(+req.params.uid, 0); if (!s) return fail(res, 404, 'Not found');
    s.reviews = (await q(`SELECT r.stars,r.review,r.created_at,COALESCE(p.display_name,u.name) name FROM mkp_ratings r JOIN users u ON u.id=r.rater LEFT JOIN profiles p ON p.user_id=r.rater WHERE r.ratee=$1 ORDER BY r.created_at DESC LIMIT 30`, [s.id])).rows;
    res.json({ seller: s }); }));

  // ---- detail ----
  app.get(R + '/listings/:id', auth, wrap(async (req, res) => { await ensure(); const me = req.user.id;
    const l = (await q(`SELECT l.*, l.price::float price, EXISTS(SELECT 1 FROM listing_saved s WHERE s.listing_id=l.id AND s.user_id=$2) saved,
      (SELECT count(*)::int FROM listing_saved s WHERE s.listing_id=l.id) saves FROM listings l WHERE l.id=$1 AND (l.status IN ('active','pending','sold') OR (l.user_id=$2 AND l.status<>'deleted'))`, [+req.params.id, me])).rows[0];
    if (!l) return fail(res, 404, 'Listing not found.');
    const mine = l.user_id === me;
    if (!mine) await q('UPDATE listings SET views=views+1 WHERE id=$1', [l.id]);
    const offers = (await q(`SELECT o.id,o.amount::float amount,o.message,o.status,o.created_at,o.buyer_id,COALESCE(p.display_name,u.name) name,p.username FROM mkp_offers o JOIN users u ON u.id=o.buyer_id LEFT JOIN profiles p ON p.user_id=o.buyer_id
      WHERE o.listing_id=$1 AND ($2 OR o.buyer_id=$3) ORDER BY o.created_at DESC LIMIT 50`, [l.id, mine, me])).rows;
    const buyers = mine ? (await q(`SELECT DISTINCT ON (x.uid) x.uid id, COALESCE(p.display_name,u.name) name FROM (SELECT buyer_id uid FROM mkp_inquiries WHERE listing_id=$1 UNION SELECT buyer_id FROM mkp_offers WHERE listing_id=$1) x JOIN users u ON u.id=x.uid LEFT JOIN profiles p ON p.user_id=x.uid`, [l.id])).rows : [];
    const myRating = (await q('SELECT stars,review FROM mkp_ratings WHERE listing_id=$1 AND rater=$2', [l.id, me])).rows[0] || null;
    const canRate = !myRating && l.status === 'sold' && (mine ? !!l.buyer_id : l.buyer_id === me);
    const similar = (await q(`SELECT id,title,price::float price,currency,category,photos,status FROM listings WHERE category=$1 AND status='active' AND id<>$2 AND user_id<>$3 ORDER BY created_at DESC LIMIT 6`, [l.category, l.id, l.user_id])).rows.map(x => ({ ...x, photo: x.photos?.[0] || null, photos: undefined }));
    const out = { id: l.id, title: l.title, price: l.price, currency: l.currency, category: l.category, condition: l.condition, description: l.description, location: l.location, lat: l.lat, lng: l.lng,
      photos: l.photos, details: l.details, delivery: l.delivery, status: l.status, created_at: l.created_at, saved: l.saved, user_id: l.user_id, reservedForMe: l.reserved_for === me, boughtByMe: l.buyer_id === me };
    if (mine) Object.assign(out, { views: l.views, saves: l.saves, fee: +l.fee_usd, buyer_id: l.buyer_id, reserved_for: l.reserved_for });
    res.json({ listing: out, mine, seller: await seller(l.user_id, l.id), offers, buyers, canRate, myRating, similar }); }));

  // ---- "Is this still available?" one tap → DM ----
  app.post(R + '/listings/:id/ask', auth, wrap(async (req, res) => { await ensure();
    if (limited('ask:' + req.user.id, 30, 3600e3)) return fail(res, 429, 'Too many messages. Try again later.');
    const l = (await q(`SELECT id,title,price,currency,photos,user_id FROM listings WHERE id=$1 AND status IN ('active','pending')`, [+req.params.id])).rows[0]; if (!l) return fail(res, 404, 'Listing not found.');
    if (l.user_id === req.user.id) return fail(res, 400, 'This is your listing.');
    if (!ctx.openDm || !ctx.sendDm) return fail(res, 503, 'Messaging unavailable.');
    await ctx.ensureProfile?.(req.user).catch(() => {});
    const cid = await ctx.openDm(req.user.id, l.user_id);
    await ctx.sendDm(cid, req.user.id, { kind: 'listing', body: clean(req.body?.text, 500) || 'Hi, is this still available?', media: { id: l.id, title: l.title, price: +l.price, currency: l.currency, photo: l.photos?.[0] || null } });
    await q(`INSERT INTO mkp_inquiries(listing_id,buyer_id,seller_id,conversation_id) VALUES($1,$2,$3,$4) ON CONFLICT(listing_id,buyer_id) DO NOTHING`, [l.id, req.user.id, l.user_id, cid]);
    ctx.notify?.(l.user_id, req.user.id, 'market', String(l.id), `asked about “${l.title.slice(0, 60)}”`);
    res.json({ conversationId: cid }); }));

  // ---- offers ----
  app.post(R + '/listings/:id/offers', auth, wrap(async (req, res) => { await ensure();
    if (limited('offer:' + req.user.id, 30, 3600e3)) return fail(res, 429, 'Too many offers. Try again later.');
    const l = (await q(`SELECT id,title,price,currency,user_id,category FROM listings WHERE id=$1 AND status='active'`, [+req.params.id])).rows[0]; if (!l) return fail(res, 404, 'This listing isn’t taking offers.');
    if (l.user_id === req.user.id) return fail(res, 400, 'This is your listing.');
    const amt = num(req.body?.amount, 0.01, 1e11); if (!amt) return fail(res, 400, 'Enter your offer.');
    await q(`UPDATE mkp_offers SET status='withdrawn',updated_at=now() WHERE listing_id=$1 AND buyer_id=$2 AND status='sent'`, [l.id, req.user.id]);
    const r = await q('INSERT INTO mkp_offers(listing_id,buyer_id,amount,message) VALUES($1,$2,$3,$4) RETURNING id', [l.id, req.user.id, amt, clean(req.body?.message, 500) || null]);
    ctx.notify?.(l.user_id, req.user.id, 'market', String(l.id), `made an offer on “${l.title.slice(0, 60)}”`);
    res.json({ id: r.rows[0].id }); }));
  app.post(R + '/offers/:id', auth, wrap(async (req, res) => { await ensure(); const act = req.body?.action;
    const o = (await q(`SELECT o.*, l.user_id seller, l.title, l.status lstatus FROM mkp_offers o JOIN listings l ON l.id=o.listing_id WHERE o.id=$1`, [+req.params.id])).rows[0];
    if (!o || o.status !== 'sent') return fail(res, 404, 'Offer not found.');
    if (act === 'withdraw') { if (o.buyer_id !== req.user.id) return fail(res, 403, 'Not your offer.'); await q(`UPDATE mkp_offers SET status='withdrawn',updated_at=now() WHERE id=$1`, [o.id]); return res.json({ ok: true }); }
    if (o.seller !== req.user.id) return fail(res, 403, 'Only the seller can answer offers.');
    if (act === 'decline') { await q(`UPDATE mkp_offers SET status='declined',updated_at=now() WHERE id=$1`, [o.id]); ctx.notify?.(o.buyer_id, req.user.id, 'market', String(o.listing_id), `declined your offer on “${o.title.slice(0, 60)}”`); return res.json({ ok: true }); }
    if (act !== 'accept') return fail(res, 400, 'Accept or decline.');
    if (!['active', 'pending'].includes(o.lstatus)) return fail(res, 400, 'This listing is no longer available.');
    await q(`UPDATE mkp_offers SET status='accepted',updated_at=now() WHERE id=$1`, [o.id]);
    await q(`UPDATE mkp_offers SET status='declined',updated_at=now() WHERE listing_id=$1 AND id<>$2 AND status='sent'`, [o.listing_id, o.id]);
    await q(`UPDATE listings SET status='pending',reserved_for=$2,updated_at=now() WHERE id=$1`, [o.listing_id, o.buyer_id]);
    ctx.notify?.(o.buyer_id, req.user.id, 'market', String(o.listing_id), `accepted your offer on “${o.title.slice(0, 60)}”`);
    let conversationId = null;
    if (ctx.openDm && ctx.sendDm) { try { conversationId = await ctx.openDm(req.user.id, o.buyer_id); await ctx.sendDm(conversationId, req.user.id, { kind: 'text', body: `I accepted your offer for “${o.title.slice(0, 80)}”. Let’s arrange pickup or delivery.` }); } catch {} }
    res.json({ ok: true, conversationId }); }));

  // ---- ratings after sale ----
  app.post(R + '/listings/:id/rate', auth, wrap(async (req, res) => { await ensure(); const me = req.user.id;
    const l = (await q(`SELECT id,user_id,buyer_id,status FROM listings WHERE id=$1`, [+req.params.id])).rows[0]; if (!l || l.status !== 'sold') return fail(res, 400, 'You can rate after the sale is complete.');
    let ratee, role; if (l.buyer_id === me) { ratee = l.user_id; role = 'buyer'; } else if (l.user_id === me && l.buyer_id) { ratee = l.buyer_id; role = 'seller'; } else return fail(res, 403, 'Only the buyer and seller of this item can rate.');
    const stars = Math.round(+req.body?.stars); if (!(stars >= 1 && stars <= 5)) return fail(res, 400, 'Choose 1 to 5 stars.');
    const r = await q(`INSERT INTO mkp_ratings(listing_id,rater,ratee,role,stars,review) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(listing_id,rater) DO NOTHING RETURNING id`, [l.id, me, ratee, role, stars, clean(req.body?.review, 1000) || null]);
    if (!r.rows[0]) return fail(res, 409, 'You already rated this sale.');
    ctx.notify?.(ratee, me, 'market', String(l.id), 'left you a rating');
    res.json({ ok: true }); }));

  // ---- dashboard ----
  app.get(R + '/mine', auth, wrap(async (req, res) => { await ensure(); const me = req.user.id;
    const selling = (await q(`SELECT l.id,l.title,l.price::float price,l.currency,l.category,l.photos,l.status,l.views,l.fee_usd::float fee,l.created_at,l.buyer_id,
      (SELECT count(*)::int FROM listing_saved s WHERE s.listing_id=l.id) saves, (SELECT count(*)::int FROM mkp_offers o WHERE o.listing_id=l.id AND o.status='sent') offers,
      (SELECT count(*)::int FROM mkp_inquiries i WHERE i.listing_id=l.id) chats FROM listings l WHERE l.user_id=$1 AND l.status<>'deleted' ORDER BY l.created_at DESC LIMIT 100`, [me])).rows.map(x => ({ ...x, photo: x.photos?.[0] || null, photos: undefined }));
    const saved = (await q(`SELECT l.id,l.title,l.price::float price,l.currency,l.category,l.photos,l.status,true saved FROM listing_saved s JOIN listings l ON l.id=s.listing_id WHERE s.user_id=$1 AND l.status IN ('active','pending','sold') ORDER BY l.created_at DESC LIMIT 100`, [me])).rows.map(x => ({ ...x, photo: x.photos?.[0] || null, photos: undefined }));
    const offers = (await q(`SELECT o.id,o.amount::float amount,o.status,o.created_at,l.id listing_id,l.title,l.currency,l.photos->>0 photo FROM mkp_offers o JOIN listings l ON l.id=o.listing_id WHERE o.buyer_id=$1 ORDER BY o.created_at DESC LIMIT 50`, [me])).rows;
    const bought = (await q(`SELECT l.id,l.title,l.price::float price,l.currency,l.photos->>0 photo, EXISTS(SELECT 1 FROM mkp_ratings r WHERE r.listing_id=l.id AND r.rater=$1) rated FROM listings l WHERE l.buyer_id=$1 AND l.status='sold' ORDER BY l.sold_at DESC LIMIT 50`, [me])).rows;
    const tot = selling.reduce((a, x) => ({ views: a.views + x.views, saves: a.saves + x.saves, offers: a.offers + x.offers, active: a.active + (x.status === 'active' ? 1 : 0) }), { views: 0, saves: 0, offers: 0, active: 0 });
    res.json({ selling, saved, offers, bought, totals: tot }); }));
};
module.exports.CONDS = CONDS;
