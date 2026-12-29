// Freelance Pro: Fiverr-style services (3 packages) + Upwork-style projects (extends earn.js `gigs`/`gig_bids`), freelancer profiles,
// orders (requirements → delivery → revision/accept → two-way reviews), project milestones, order chat via ctx.openDm.
// Money only through ctx.createCheckout (respects PAYMENTS_OPEN). While payments are off (demo checkout) orders start without charge and
// only their status is recorded. Platform share is server-side only and never sent to clients.
const TAKE = +(process.env.EARN_PLATFORM_PCT || 20) / 100; // hidden
const CATS = ['clipping', 'video-editing', 'design', 'writing', 'social-media', 'translation', 'tutoring', 'quran-teaching', 'development', 'marketing', 'voice-over', 'photography', 'data', 'business', 'other'];
const LEVELS = ['entry', 'intermediate', 'expert'];
const PKG = ['Basic', 'Standard', 'Premium'];
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS gigs (id SERIAL PRIMARY KEY, client INT REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL, budget_usd NUMERIC(10,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', hired_bid INT, created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS gig_bids (id SERIAL PRIMARY KEY, gig_id INT REFERENCES gigs(id) ON DELETE CASCADE, freelancer INT REFERENCES users(id) ON DELETE CASCADE, amount_usd NUMERIC(10,2) NOT NULL, days INT, note TEXT,
  portfolio TEXT, delivery TEXT, status TEXT NOT NULL DEFAULT 'sent', created_at TIMESTAMPTZ DEFAULT now(), UNIQUE(gig_id, freelancer))`,
  `ALTER TABLE gigs ADD COLUMN IF NOT EXISTS budget_type TEXT NOT NULL DEFAULT 'fixed'`,
  `ALTER TABLE gigs ADD COLUMN IF NOT EXISTS budget_max NUMERIC(10,2)`,
  `ALTER TABLE gigs ADD COLUMN IF NOT EXISTS skills JSONB NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE gigs ADD COLUMN IF NOT EXISTS level TEXT`,
  `ALTER TABLE gigs ADD COLUMN IF NOT EXISTS duration TEXT`,
  `ALTER TABLE gig_bids ADD COLUMN IF NOT EXISTS rate_type TEXT`,
  `CREATE TABLE IF NOT EXISTS flp_profiles (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, headline TEXT, bio TEXT, skills JSONB NOT NULL DEFAULT '[]'::jsonb,
    hourly NUMERIC(10,2), languages JSONB NOT NULL DEFAULT '[]'::jsonb, portfolio JSONB NOT NULL DEFAULT '[]'::jsonb, updated_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS flp_services (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
    gallery JSONB NOT NULL DEFAULT '[]'::jsonb, packages JSONB NOT NULL, faq JSONB NOT NULL DEFAULT '[]'::jsonb, tags JSONB NOT NULL DEFAULT '[]'::jsonb, min_price NUMERIC(10,2), min_days INT,
    status TEXT NOT NULL DEFAULT 'active', views INT NOT NULL DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS idx_flp_services ON flp_services(status, category, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS flp_orders (id SERIAL PRIMARY KEY, kind TEXT NOT NULL, service_id INT, pkg INT, gig_id INT, bid_id INT, buyer INT REFERENCES users(id) ON DELETE CASCADE, seller INT REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL, amount NUMERIC(10,2) NOT NULL, days INT NOT NULL DEFAULT 3, revisions INT NOT NULL DEFAULT 0, revisions_used INT NOT NULL DEFAULT 0, requirements TEXT, delivery TEXT, revision_note TEXT,
    status TEXT NOT NULL DEFAULT 'pending_payment', paid BOOLEAN NOT NULL DEFAULT false, conversation_id TEXT, started_at TIMESTAMPTZ, due_at TIMESTAMPTZ, delivered_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS idx_flp_orders_b ON flp_orders(buyer, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_flp_orders_s ON flp_orders(seller, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS flp_milestones (id SERIAL PRIMARY KEY, order_id INT REFERENCES flp_orders(id) ON DELETE CASCADE, title TEXT NOT NULL, amount NUMERIC(10,2) NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', paid BOOLEAN NOT NULL DEFAULT false, note TEXT, created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS flp_reviews (id SERIAL PRIMARY KEY, order_id INT REFERENCES flp_orders(id) ON DELETE CASCADE, rater INT REFERENCES users(id) ON DELETE CASCADE, ratee INT REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL, stars INT NOT NULL, review TEXT, created_at TIMESTAMPTZ DEFAULT now(), UNIQUE(order_id, rater))`,
  `CREATE INDEX IF NOT EXISTS idx_flp_reviews_ratee ON flp_reviews(ratee, role)`
];
const clean = (v, n) => typeof v === 'string' ? v.replace(/[<>\u0000-\u0008]/g, '').trim().slice(0, n) : '';
const usd = (v, min = 5, max = 50000) => { const n = Math.round(+v * 100) / 100; return v !== '' && v != null && isFinite(n) && n >= min && n <= max ? n : null; };
const int = (v, min, max, d) => { const n = Math.round(+v); return isFinite(n) && n >= min && n <= max ? n : d; };
const list = (a, n, len) => (Array.isArray(a) ? a : typeof a === 'string' ? a.split(',') : []).map(x => clean(String(x), len)).filter(Boolean).slice(0, n);
const IMG = u => typeof u === 'string' && /^\/ugc\/[a-f0-9-]{36}\.(jpg|jpeg|png|webp|gif)$/.test(u);
const LINK = u => typeof u === 'string' && /^https:\/\/[^\s<>"]{3,300}$/.test(u);

module.exports = function freelancePro(ctx) {
  const { app, q, auth, wrap } = ctx;
  let ready = null;
  const ensure = () => ready || (ready = SCHEMA.reduce((p, s) => p.then(() => q(s)), Promise.resolve()).catch(e => { ready = null; throw e; }));
  const fail = (res, s, e, extra) => res.status(s).json({ error: e, ...(extra || {}) });
  const hits = new Map();
  const limited = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); a.push(now); hits.set(key, a); if (hits.size > 5000) hits.clear(); return a.length > max; };
  const R = '/api/freelance-pro';
  const notify = (to, from, ref, text) => ctx.notify?.(to, from, 'freelance', String(ref), text);
  ctx.onPaid = ctx.onPaid || {};

  // ---------- stats (all from real data) ----------
  async function stats(uid) {
    const r = (await q(`SELECT COALESCE(avg(stars),0)::float avg, count(*)::int n FROM flp_reviews WHERE ratee=$1 AND role='client'`, [uid])).rows[0];
    const o = (await q(`SELECT count(*) FILTER (WHERE status='completed')::int done, count(*) FILTER (WHERE status IN ('requirements','in_progress','delivered','revision'))::int active,
      count(*) FILTER (WHERE status='cancelled' AND started_at IS NOT NULL)::int cancelled,
      count(*) FILTER (WHERE status='completed' AND delivered_at<=due_at)::int ontime FROM flp_orders WHERE seller=$1`, [uid])).rows[0];
    const rt = (await q(`SELECT avg(EXTRACT(EPOCH FROM (x.first - x.created_at)))::float s, count(*)::int n FROM (SELECT o.created_at, (SELECT min(m.created_at) FROM social_messages m WHERE m.conversation_id=o.conversation_id AND m.sender=o.seller AND m.created_at>=o.created_at) first
      FROM flp_orders o WHERE o.seller=$1 AND o.conversation_id IS NOT NULL ORDER BY o.created_at DESC LIMIT 50) x WHERE x.first IS NOT NULL`, [uid]).catch(() => ({ rows: [{ s: null, n: 0 }] }))).rows[0];
    const rating = Math.round(r.avg * 10) / 10;
    const topRated = o.done >= 5 && r.n >= 3 && rating >= 4.7 && o.cancelled <= Math.floor(o.done / 10);
    return { rating, reviews: r.n, completed: o.done, active: o.active, onTime: o.done ? Math.round(100 * o.ontime / o.done) : null, responseHours: rt.n >= 2 ? Math.max(1, Math.round(rt.s / 3600)) : null, topRated };
  }
  const who = async uid => (await q(`SELECT u.id, COALESCE(p.display_name,u.name) name, p.username, p.avatar, u.created_at since FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1`, [uid])).rows[0];

  app.get(R + '/meta', auth, (req, res) => res.json({ categories: CATS, levels: LEVELS, packages: PKG }));

  // ---------- profile ----------
  app.get(R + '/profile', auth, wrap(async (req, res) => { await ensure(); await ctx.ensureProfile?.(req.user).catch(() => {});
    const p = (await q('SELECT headline,bio,skills,hourly::float hourly,languages,portfolio FROM flp_profiles WHERE user_id=$1', [req.user.id])).rows[0] || { headline: '', bio: '', skills: [], hourly: null, languages: [], portfolio: [] };
    res.json({ profile: p, me: await who(req.user.id) }); }));
  app.put(R + '/profile', auth, wrap(async (req, res) => { await ensure(); const b = req.body || {};
    const portfolio = (Array.isArray(b.portfolio) ? b.portfolio : []).slice(0, 12).map(x => ({ title: clean(x?.title, 80), url: LINK(x?.url) ? x.url : '', image: IMG(x?.image) ? x.image : '' })).filter(x => x.title && (x.url || x.image));
    const hourly = b.hourly === '' || b.hourly == null ? null : usd(b.hourly, 1, 1000); if (b.hourly && hourly == null) return fail(res, 400, 'Hourly rate must be $1–$1000.');
    await q(`INSERT INTO flp_profiles(user_id,headline,bio,skills,hourly,languages,portfolio,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,now())
      ON CONFLICT(user_id) DO UPDATE SET headline=EXCLUDED.headline,bio=EXCLUDED.bio,skills=EXCLUDED.skills,hourly=EXCLUDED.hourly,languages=EXCLUDED.languages,portfolio=EXCLUDED.portfolio,updated_at=now()`,
      [req.user.id, clean(b.headline, 120), clean(b.bio, 3000), JSON.stringify(list(b.skills, 15, 30)), hourly, JSON.stringify(list(b.languages, 8, 30)), JSON.stringify(portfolio)]);
    await ctx.ensureProfile?.(req.user).catch(() => {}); res.json({ ok: true }); }));
  app.get(R + '/u/:username', auth, wrap(async (req, res) => { await ensure();
    const u = (await q(`SELECT user_id FROM profiles WHERE lower(username)=lower($1)`, [clean(req.params.username, 40)])).rows[0]; if (!u) return fail(res, 404, 'Freelancer not found.');
    const base = await who(u.user_id), p = (await q('SELECT headline,bio,skills,hourly::float hourly,languages,portfolio FROM flp_profiles WHERE user_id=$1', [u.user_id])).rows[0] || { headline: '', bio: '', skills: [], hourly: null, languages: [], portfolio: [] };
    const services = (await svcList('s.user_id=$1 AND s.status=\'active\'', [u.user_id], 'ORDER BY s.created_at DESC LIMIT 30'));
    const reviews = (await q(`SELECT r.stars,r.review,r.created_at,r.role,COALESCE(p.display_name,uu.name) name, o.title FROM flp_reviews r JOIN flp_orders o ON o.id=r.order_id JOIN users uu ON uu.id=r.rater LEFT JOIN profiles p ON p.user_id=r.rater WHERE r.ratee=$1 ORDER BY r.created_at DESC LIMIT 30`, [u.user_id])).rows;
    res.json({ user: { ...base, avatar: base.avatar || `/api/avatar/${base.id}` }, profile: p, stats: await stats(u.user_id), services, reviews, mine: u.user_id === req.user.id }); }));

  // ---------- services ----------
  const pkgsOf = arr => (Array.isArray(arr) ? arr : []).slice(0, 3).map((x, i) => ({ name: PKG[i], title: clean(x?.title, 60) || PKG[i], price: usd(x?.price, 5, 10000), days: int(x?.days, 1, 90, 0), revisions: int(x?.revisions, -1, 20, 0), features: list(x?.features, 8, 80) }));
  async function svcList(where, args, tail) {
    return (await q(`SELECT s.id,s.title,s.category,s.gallery->>0 image,s.min_price::float price,s.min_days days,s.user_id,s.created_at,COALESCE(p.display_name,u.name) seller,p.username,p.avatar,
      r.avg::float rating, COALESCE(r.n,0)::int reviews FROM flp_services s JOIN users u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=s.user_id
      LEFT JOIN LATERAL (SELECT round(avg(stars)::numeric,1) avg, count(*) n FROM flp_reviews rv JOIN flp_orders o ON o.id=rv.order_id WHERE o.service_id=s.id AND rv.role='client') r ON true
      WHERE ${where} ${tail}`, args)).rows;
  }
  app.get(R + '/services', auth, wrap(async (req, res) => { await ensure(); const f = req.query, a = [], w = [`s.status='active'`]; const P = v => { a.push(v); return '$' + a.length; };
    const t = clean(f.q, 80); if (t) { const p = P(t); w.push(`(s.title ILIKE '%'||${p}||'%' OR s.description ILIKE '%'||${p}||'%' OR s.tags::text ILIKE '%'||${p}||'%')`); }
    if (CATS.includes(f.cat)) w.push(`s.category=${P(f.cat)}`);
    const max = usd(f.max, 1, 100000); if (max) w.push(`s.min_price<=${P(max)}`);
    const min = usd(f.min, 1, 100000); if (min) w.push(`s.min_price>=${P(min)}`);
    const days = int(f.days, 1, 90, 0); if (days) w.push(`s.min_days<=${P(days)}`);
    const rating = +f.rating; if (rating >= 1 && rating <= 5) w.push(`COALESCE(r.avg,0)>=${P(rating)}`);
    const sort = { new: 's.created_at DESC', low: 's.min_price ASC', high: 's.min_price DESC', rating: 'COALESCE(r.avg,0) DESC, r.n DESC NULLS LAST, s.created_at DESC' }[f.sort] || 'COALESCE(r.n,0)>0 DESC, COALESCE(r.avg,0) DESC, s.created_at DESC';
    const off = int(f.offset, 0, 2000, 0);
    const rows = await svcList(w.join(' AND '), a, `ORDER BY ${sort} LIMIT 31 OFFSET ${off}`);
    res.json({ services: rows.slice(0, 30), more: rows.length > 30 }); }));
  const svcBody = b => { const packages = pkgsOf(b.packages).filter(p => p.price && p.days);
    return { title: clean(b.title, 100), category: CATS.includes(b.category) ? b.category : 'other', description: clean(b.description, 5000), gallery: (Array.isArray(b.gallery) ? b.gallery : []).filter(IMG).slice(0, 6),
      packages, faq: (Array.isArray(b.faq) ? b.faq : []).slice(0, 8).map(x => ({ q: clean(x?.q, 160), a: clean(x?.a, 800) })).filter(x => x.q && x.a), tags: list(b.tags, 8, 30) }; };
  app.post(R + '/services', auth, wrap(async (req, res) => { await ensure(); const x = svcBody(req.body || {});
    if (x.title.length < 8) return fail(res, 400, 'Give your service a clear title (8+ characters).'); if (x.description.length < 40) return fail(res, 400, 'Describe your service (40+ characters).');
    if (!x.packages.length) return fail(res, 400, 'Add at least one package with a price ($5+) and delivery days.');
    if ((await q(`SELECT count(*)::int n FROM flp_services WHERE user_id=$1 AND status<>'deleted'`, [req.user.id])).rows[0].n >= 20) return fail(res, 400, 'You can offer up to 20 services.');
    await ctx.ensureProfile?.(req.user).catch(() => {});
    const r = await q(`INSERT INTO flp_services(user_id,title,category,description,gallery,packages,faq,tags,min_price,min_days) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [req.user.id, x.title, x.category, x.description, JSON.stringify(x.gallery), JSON.stringify(x.packages), JSON.stringify(x.faq), JSON.stringify(x.tags), Math.min(...x.packages.map(p => p.price)), Math.min(...x.packages.map(p => p.days))]);
    res.json({ id: r.rows[0].id }); }));
  app.put(R + '/services/:id', auth, wrap(async (req, res) => { await ensure(); const b = req.body || {};
    const s = (await q(`SELECT * FROM flp_services WHERE id=$1 AND user_id=$2 AND status<>'deleted'`, [+req.params.id, req.user.id])).rows[0]; if (!s) return fail(res, 404, 'Service not found.');
    if (b.status) { if (!['active', 'paused', 'deleted'].includes(b.status)) return fail(res, 400, 'Bad status'); await q('UPDATE flp_services SET status=$2 WHERE id=$1', [s.id, b.status]); return res.json({ ok: true }); }
    const x = svcBody({ ...s, ...b }); if (x.title.length < 8 || !x.packages.length) return fail(res, 400, 'Add a title and at least one package.');
    await q(`UPDATE flp_services SET title=$2,category=$3,description=$4,gallery=$5,packages=$6,faq=$7,tags=$8,min_price=$9,min_days=$10 WHERE id=$1`,
      [s.id, x.title, x.category, x.description, JSON.stringify(x.gallery), JSON.stringify(x.packages), JSON.stringify(x.faq), JSON.stringify(x.tags), Math.min(...x.packages.map(p => p.price)), Math.min(...x.packages.map(p => p.days))]);
    res.json({ ok: true }); }));
  app.get(R + '/services/:id', auth, wrap(async (req, res) => { await ensure();
    const s = (await q(`SELECT * FROM flp_services WHERE id=$1 AND (status='active' OR (user_id=$2 AND status<>'deleted'))`, [+req.params.id, req.user.id])).rows[0]; if (!s) return fail(res, 404, 'Service not found.');
    const mine = s.user_id === req.user.id; if (!mine) await q('UPDATE flp_services SET views=views+1 WHERE id=$1', [s.id]);
    const reviews = (await q(`SELECT r.stars,r.review,r.created_at,COALESCE(p.display_name,u.name) name FROM flp_reviews r JOIN flp_orders o ON o.id=r.order_id JOIN users u ON u.id=r.rater LEFT JOIN profiles p ON p.user_id=r.rater WHERE o.service_id=$1 AND r.role='client' ORDER BY r.created_at DESC LIMIT 30`, [s.id])).rows;
    const seller = await who(s.user_id), prof = (await q('SELECT headline,skills,languages FROM flp_profiles WHERE user_id=$1', [s.user_id])).rows[0] || {};
    const more = (await svcList(`s.user_id=$1 AND s.status='active' AND s.id<>$2`, [s.user_id, s.id], 'ORDER BY s.created_at DESC LIMIT 6'));
    res.json({ service: { id: s.id, title: s.title, category: s.category, description: s.description, gallery: s.gallery, packages: s.packages, faq: s.faq, tags: s.tags, status: s.status, created_at: s.created_at, user_id: s.user_id, ...(mine ? { views: s.views } : {}) },
      seller: { ...seller, avatar: seller.avatar || `/api/avatar/${seller.id}`, headline: prof.headline || '', languages: prof.languages || [] }, stats: await stats(s.user_id), reviews, more, mine }); }));

  // ---------- payment start (checkout, or record-only while payments are off) ----------
  async function startOrder(id, paid) {
    const o = (await q(`SELECT * FROM flp_orders WHERE id=$1`, [+id])).rows[0]; if (!o || o.status !== 'pending_payment') return;
    const st = o.kind === 'service' && !o.requirements ? 'requirements' : 'in_progress';
    await q(`UPDATE flp_orders SET status=$2,paid=$3,started_at=now(),due_at=CASE WHEN $2='in_progress' THEN now()+(days||' days')::interval ELSE NULL END WHERE id=$1`, [o.id, st, !!paid]);
    if (o.kind === 'project') { await q(`UPDATE gig_bids SET status='hired' WHERE id=$1`, [o.bid_id]); await q(`UPDATE gigs SET status='hired',hired_bid=$2 WHERE id=$1`, [o.gig_id, o.bid_id]);
      await q(`UPDATE gig_bids SET status='declined' WHERE gig_id=$1 AND id<>$2 AND status='sent'`, [o.gig_id, o.bid_id]); }
    notify(o.seller, o.buyer, o.id, o.kind === 'project' ? `hired you for “${o.title.slice(0, 60)}”` : `ordered “${o.title.slice(0, 60)}”`);
  }
  ctx.onPaid['flp-order'] = async ref => { await ensure(); await startOrder(+ref, true); };
  ctx.onPaid['flp-ms'] = async ref => { await ensure(); await q(`UPDATE flp_milestones SET status='funded',paid=true WHERE id=$1 AND status='pending'`, [+ref]); };
  async function checkoutOrStart(req, kind, id, amount, label, start) {
    const co = ctx.createCheckout ? await ctx.createCheckout(req, req.user, kind, id, amount, label) : { demo: true };
    if (co?.demo) { await start(); return { checkout: null, demo: true }; }
    return { checkout: co, demo: false };
  }
  async function openChat(o, from, text) {
    if (!ctx.openDm || !ctx.sendDm) return null;
    try { const cid = o.conversation_id || await ctx.openDm(o.buyer, o.seller); if (!o.conversation_id) await q('UPDATE flp_orders SET conversation_id=$2 WHERE id=$1', [o.id, cid]);
      if (text) await ctx.sendDm(cid, from, { kind: 'text', body: text.slice(0, 1000) }); return cid; } catch { return null; }
  }

  app.post(R + '/services/:id/order', auth, wrap(async (req, res) => { await ensure();
    if (limited('ord:' + req.user.id, 20, 3600e3)) return fail(res, 429, 'Too many orders. Try again later.');
    const s = (await q(`SELECT * FROM flp_services WHERE id=$1 AND status='active'`, [+req.params.id])).rows[0]; if (!s) return fail(res, 404, 'This service isn’t available.');
    if (s.user_id === req.user.id) return fail(res, 400, 'This is your own service.');
    const i = int(req.body?.pkg, 0, 2, 0), p = s.packages[i]; if (!p) return fail(res, 400, 'Choose a package.');
    await ctx.ensureProfile?.(req.user).catch(() => {});
    const reqs = clean(req.body?.requirements, 3000) || null;
    const o = (await q(`INSERT INTO flp_orders(kind,service_id,pkg,buyer,seller,title,amount,days,revisions,requirements) VALUES('service',$1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [s.id, i, req.user.id, s.user_id, `${s.title} — ${p.name}`, p.price, p.days, p.revisions, reqs])).rows[0];
    const out = await checkoutOrStart(req, 'flp-order', o.id, +p.price, `${s.title} (${p.name})`, () => startOrder(o.id, false));
    const conversationId = await openChat(o, req.user.id, `New order: “${s.title}” — ${p.name} package.`);
    res.json({ id: o.id, ...out, conversationId }); }));

  // ---------- projects (Upwork-style; stored in gigs) ----------
  const projSel = `SELECT g.id,g.title,g.description,g.category,g.budget_usd::float budget,g.budget_max::float budget_max,g.budget_type,g.skills,g.level,g.duration,g.status,g.created_at,g.client,
    COALESCE(p.display_name,u.name) client_name,p.username,(SELECT count(*)::int FROM gig_bids b WHERE b.gig_id=g.id) proposals`;
  app.get(R + '/projects', auth, wrap(async (req, res) => { await ensure(); const f = req.query, a = [req.user.id], w = [`g.status='open'`]; const P = v => { a.push(v); return '$' + a.length; };
    const t = clean(f.q, 80); if (t) { const p = P(t); w.push(`(g.title ILIKE '%'||${p}||'%' OR g.description ILIKE '%'||${p}||'%' OR g.skills::text ILIKE '%'||${p}||'%')`); }
    if (CATS.includes(f.cat)) w.push(`g.category=${P(f.cat)}`);
    if (['fixed', 'hourly'].includes(f.type)) w.push(`g.budget_type=${P(f.type)}`);
    if (LEVELS.includes(f.level)) w.push(`g.level=${P(f.level)}`);
    const min = usd(f.min, 1, 100000); if (min) w.push(`COALESCE(g.budget_max,g.budget_usd)>=${P(min)}`);
    const max = usd(f.max, 1, 100000); if (max) w.push(`g.budget_usd<=${P(max)}`);
    const off = int(f.offset, 0, 2000, 0);
    const rows = (await q(`${projSel}, EXISTS(SELECT 1 FROM gig_bids b WHERE b.gig_id=g.id AND b.freelancer=$1) applied FROM gigs g JOIN users u ON u.id=g.client LEFT JOIN profiles p ON p.user_id=g.client
      WHERE ${w.join(' AND ')} ORDER BY ${f.sort === 'budget' ? 'COALESCE(g.budget_max,g.budget_usd) DESC' : 'g.created_at DESC'} LIMIT 31 OFFSET ${off}`, a)).rows;
    res.json({ projects: rows.slice(0, 30), more: rows.length > 30 }); }));
  app.post(R + '/projects', auth, wrap(async (req, res) => { await ensure(); const b = req.body || {};
    if (limited('proj:' + req.user.id, 10, 86400e3)) return fail(res, 429, 'Daily project limit reached.');
    const title = clean(b.title, 120), desc = clean(b.description, 5000), type = b.budgetType === 'hourly' ? 'hourly' : 'fixed';
    const budget = usd(b.budget, type === 'hourly' ? 1 : 5, 50000), bmax = b.budgetMax ? usd(b.budgetMax, 1, 50000) : null;
    if (title.length < 8 || desc.length < 30 || !budget) return fail(res, 400, 'Add a title (8+), a clear brief (30+ characters) and a budget.');
    if (bmax != null && bmax < budget) return fail(res, 400, 'Max budget must be at least the minimum.');
    await ctx.ensureProfile?.(req.user).catch(() => {});
    const r = await q(`INSERT INTO gigs(client,title,description,category,budget_usd,budget_max,budget_type,skills,level,duration) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [req.user.id, title, desc, CATS.includes(b.category) ? b.category : 'other', budget, bmax, type, JSON.stringify(list(b.skills, 10, 30)), LEVELS.includes(b.level) ? b.level : null, clean(b.duration, 40) || null]);
    res.json({ id: r.rows[0].id }); }));
  app.get(R + '/projects/:id', auth, wrap(async (req, res) => { await ensure();
    const g = (await q(`${projSel} FROM gigs g JOIN users u ON u.id=g.client LEFT JOIN profiles p ON p.user_id=g.client WHERE g.id=$1`, [+req.params.id])).rows[0];
    if (!g || (g.status !== 'open' && g.client !== req.user.id && !(await q('SELECT 1 FROM gig_bids WHERE gig_id=$1 AND freelancer=$2', [g?.id || 0, req.user.id])).rows[0])) return fail(res, 404, 'Project not found.');
    const mine = g.client === req.user.id;
    const props = (await q(`SELECT b.id,b.amount_usd::float amount,b.days,b.note cover,b.portfolio,b.status,b.rate_type,b.created_at,b.freelancer,COALESCE(p.display_name,u.name) name,p.username,fp.headline
      FROM gig_bids b JOIN users u ON u.id=b.freelancer LEFT JOIN profiles p ON p.user_id=b.freelancer LEFT JOIN flp_profiles fp ON fp.user_id=b.freelancer WHERE b.gig_id=$1 AND ($2 OR b.freelancer=$3) ORDER BY b.created_at`, [g.id, mine, req.user.id])).rows;
    if (mine) for (const x of props) x.stats = await stats(x.freelancer);
    const client = await q(`SELECT count(*)::int posted, count(*) FILTER (WHERE status IN ('hired','done'))::int hired FROM gigs WHERE client=$1`, [g.client]);
    const cr = (await q(`SELECT COALESCE(avg(stars),0)::float avg, count(*)::int n FROM flp_reviews WHERE ratee=$1 AND role='freelancer'`, [g.client])).rows[0];
    const order = (await q(`SELECT id,status FROM flp_orders WHERE gig_id=$1 AND (buyer=$2 OR seller=$2) ORDER BY id DESC LIMIT 1`, [g.id, req.user.id])).rows[0] || null;
    res.json({ project: g, mine, proposals: props, client: { ...client.rows[0], rating: Math.round(cr.avg * 10) / 10, reviews: cr.n }, order }); }));
  app.post(R + '/projects/:id/proposals', auth, wrap(async (req, res) => { await ensure();
    if (limited('prop:' + req.user.id, 40, 86400e3)) return fail(res, 429, 'Daily proposal limit reached.');
    const g = (await q(`SELECT id,client,title,budget_type FROM gigs WHERE id=$1 AND status='open'`, [+req.params.id])).rows[0]; if (!g) return fail(res, 404, 'This project is closed.');
    if (g.client === req.user.id) return fail(res, 400, 'This is your project.');
    const amt = usd(req.body?.amount, g.budget_type === 'hourly' ? 1 : 5, 50000), cover = clean(req.body?.cover, 3000), pf = clean(req.body?.portfolio, 300);
    if (!amt) return fail(res, 400, 'Enter your bid.'); if (cover.length < 30) return fail(res, 400, 'Write a cover letter (30+ characters).'); if (pf && !LINK(pf)) return fail(res, 400, 'Portfolio link must start with https://');
    const ex = (await q('SELECT status FROM gig_bids WHERE gig_id=$1 AND freelancer=$2', [g.id, req.user.id])).rows[0]; if (ex && ex.status !== 'sent') return fail(res, 400, 'Your proposal was already answered.');
    const freeN = Math.max(0, parseInt(process.env.FREE_PROPOSALS_PER_MONTH ?? '3', 10) || 0);
    if (!ex && !(ctx.isPremium && await ctx.isPremium(req.user).catch(() => false))) {
      const used = (await q(`SELECT count(*)::int n FROM gig_bids WHERE freelancer=$1 AND created_at > date_trunc('month', now())`, [req.user.id]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n;
      if (used >= freeN) return fail(res, 402, freeN ? `You’ve used your ${freeN} free proposals this month. Shukr Premium gives you unlimited proposals.` : 'Sending proposals is part of Shukr Premium.', { locked: true, premium: true, freeLeft: 0 });
    }
    await ctx.ensureProfile?.(req.user).catch(() => {});
    await q(`INSERT INTO gig_bids(gig_id,freelancer,amount_usd,days,note,portfolio,rate_type) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(gig_id,freelancer) DO UPDATE SET amount_usd=EXCLUDED.amount_usd,days=EXCLUDED.days,note=EXCLUDED.note,portfolio=EXCLUDED.portfolio`,
      [g.id, req.user.id, amt, int(req.body?.days, 1, 180, 7), cover, pf || null, g.budget_type]);
    notify(g.client, req.user.id, g.id, `sent a proposal for “${g.title.slice(0, 60)}”`); res.json({ ok: true }); }));
  app.post(R + '/proposals/:id/decline', auth, wrap(async (req, res) => { await ensure();
    const r = await q(`UPDATE gig_bids b SET status='declined' FROM gigs g WHERE b.id=$1 AND g.id=b.gig_id AND g.client=$2 AND b.status='sent' RETURNING b.id`, [+req.params.id, req.user.id]);
    r.rows[0] ? res.json({ ok: true }) : fail(res, 404, 'Proposal not found.'); }));
  app.post(R + '/proposals/:id/withdraw', auth, wrap(async (req, res) => { await ensure();
    const r = await q(`DELETE FROM gig_bids WHERE id=$1 AND freelancer=$2 AND status='sent' RETURNING id`, [+req.params.id, req.user.id]); r.rows[0] ? res.json({ ok: true }) : fail(res, 404, 'Proposal not found.'); }));
  app.post(R + '/proposals/:id/hire', auth, wrap(async (req, res) => { await ensure();
    const b = (await q(`SELECT b.*, g.client, g.title, g.status gstatus, g.budget_type FROM gig_bids b JOIN gigs g ON g.id=b.gig_id WHERE b.id=$1`, [+req.params.id])).rows[0];
    if (!b || b.client !== req.user.id) return fail(res, 404, 'Proposal not found.'); if (b.gstatus !== 'open' || b.status !== 'sent') return fail(res, 400, 'This project already has a hire.');
    const pend = (await q(`SELECT id FROM flp_orders WHERE bid_id=$1 AND status='pending_payment'`, [b.id])).rows[0];
    // Hourly: fund an initial block (hours, default 10) — later work goes through milestones.
    const hours = b.budget_type === 'hourly' ? int(req.body?.hours, 1, 160, 10) : 1, amount = Math.round(+b.amount_usd * hours * 100) / 100;
    const o = pend ? (await q('UPDATE flp_orders SET amount=$2 WHERE id=$1 RETURNING *', [pend.id, amount])).rows[0] : (await q(`INSERT INTO flp_orders(kind,gig_id,bid_id,buyer,seller,title,amount,days,revisions,requirements) VALUES('project',$1,$2,$3,$4,$5,$6,$7,2,$8) RETURNING *`,
      [b.gig_id, b.id, req.user.id, b.freelancer, b.title, amount, b.days || 7, 'See the project brief.'])).rows[0];
    const out = await checkoutOrStart(req, 'flp-order', o.id, amount, `Project: ${b.title}`, () => startOrder(o.id, false));
    const conversationId = await openChat(o, req.user.id, `I’d like to hire you for “${b.title.slice(0, 80)}”.`);
    res.json({ id: o.id, ...out, conversationId }); }));
  app.post(R + '/projects/:id/close', auth, wrap(async (req, res) => { await ensure();
    const r = await q(`UPDATE gigs SET status='closed' WHERE id=$1 AND client=$2 AND status='open' RETURNING id`, [+req.params.id, req.user.id]); r.rows[0] ? res.json({ ok: true }) : fail(res, 404, 'Project not found.'); }));

  // ---------- orders ----------
  const orderSel = `SELECT o.id,o.kind,o.service_id,o.pkg,o.gig_id,o.bid_id,o.buyer,o.seller,o.title,o.amount::float amount,o.days,o.revisions,o.revisions_used,o.requirements,o.delivery,o.revision_note,o.status,o.conversation_id,
    o.started_at,o.due_at,o.delivered_at,o.completed_at,o.created_at, COALESCE(pb.display_name,ub.name) buyer_name, pb.username buyer_username, COALESCE(ps.display_name,us.name) seller_name, ps.username seller_username,
    (SELECT gallery->>0 FROM flp_services s WHERE s.id=o.service_id) image
    FROM flp_orders o JOIN users ub ON ub.id=o.buyer JOIN users us ON us.id=o.seller LEFT JOIN profiles pb ON pb.user_id=o.buyer LEFT JOIN profiles ps ON ps.user_id=o.seller`;
  app.get(R + '/orders', auth, wrap(async (req, res) => { await ensure(); const me = req.user.id;
    const rows = (await q(`${orderSel} WHERE (o.buyer=$1 OR o.seller=$1) AND o.status<>'pending_payment' ORDER BY o.created_at DESC LIMIT 100`, [me])).rows;
    const proposals = (await q(`SELECT b.id,b.amount_usd::float amount,b.status,b.created_at,g.id gig_id,g.title,g.status gig_status FROM gig_bids b JOIN gigs g ON g.id=b.gig_id WHERE b.freelancer=$1 ORDER BY b.created_at DESC LIMIT 50`, [me])).rows;
    const projects = (await q(`SELECT g.id,g.title,g.status,g.created_at,g.budget_usd::float budget,g.budget_type,(SELECT count(*)::int FROM gig_bids b WHERE b.gig_id=g.id AND b.status='sent') proposals FROM gigs g WHERE g.client=$1 ORDER BY g.created_at DESC LIMIT 50`, [me])).rows;
    const services = (await q(`SELECT id,title,status,min_price::float price,views,gallery->>0 image,(SELECT count(*)::int FROM flp_orders o WHERE o.service_id=s.id AND o.status<>'pending_payment') orders FROM flp_services s WHERE user_id=$1 AND status<>'deleted' ORDER BY created_at DESC`, [me])).rows;
    res.json({ buying: rows.filter(o => o.buyer === me), selling: rows.filter(o => o.seller === me), proposals, projects, services }); }));
  const getOrder = async (id, me) => (await q(`${orderSel} WHERE o.id=$1 AND (o.buyer=$2 OR o.seller=$2)`, [+id, me])).rows[0];
  app.get(R + '/orders/:id', auth, wrap(async (req, res) => { await ensure(); const o = await getOrder(req.params.id, req.user.id); if (!o) return fail(res, 404, 'Order not found.');
    const milestones = (await q('SELECT id,title,amount::float amount,status,note,created_at FROM flp_milestones WHERE order_id=$1 ORDER BY id', [o.id])).rows;
    const reviews = (await q('SELECT rater,role,stars,review,created_at FROM flp_reviews WHERE order_id=$1', [o.id])).rows;
    res.json({ order: o, role: o.buyer === req.user.id ? 'buyer' : 'seller', milestones, reviews }); }));
  const act = (path, fn) => app.post(R + '/orders/:id/' + path, auth, wrap(async (req, res) => { await ensure();
    const o = (await q('SELECT * FROM flp_orders WHERE id=$1 AND (buyer=$2 OR seller=$2)', [+req.params.id, req.user.id])).rows[0]; if (!o) return fail(res, 404, 'Order not found.');
    const role = o.buyer === req.user.id ? 'buyer' : 'seller'; const err = await fn(o, role, req, res); if (err) return fail(res, 400, err); if (!res.headersSent) res.json({ ok: true }); }));
  act('requirements', async (o, role, req) => { if (role !== 'buyer' || o.status !== 'requirements') return 'Requirements can’t be sent now.';
    const t = clean(req.body?.text, 3000); if (t.length < 5) return 'Tell the seller what you need.';
    await q(`UPDATE flp_orders SET requirements=$2,status='in_progress',due_at=now()+(days||' days')::interval WHERE id=$1`, [o.id, t]); notify(o.seller, o.buyer, o.id, `sent requirements for “${o.title.slice(0, 60)}” — the clock has started`); });
  act('deliver', async (o, role, req) => { if (role !== 'seller' || !['in_progress', 'revision'].includes(o.status)) return 'Nothing to deliver right now.';
    const t = clean(req.body?.message, 3000), link = clean(req.body?.link, 300); if (t.length < 5) return 'Add a delivery message.'; if (link && !LINK(link) && !IMG(link)) return 'Links must start with https://';
    await q(`UPDATE flp_orders SET delivery=$2,status='delivered',delivered_at=now() WHERE id=$1`, [o.id, link ? `${t}\n${link}` : t]); notify(o.buyer, o.seller, o.id, `delivered “${o.title.slice(0, 60)}” — review it`); });
  act('revision', async (o, role, req) => { if (role !== 'buyer' || o.status !== 'delivered') return 'You can ask for a revision after delivery.';
    if (o.revisions >= 0 && o.revisions_used >= o.revisions) return 'No revisions left on this package.';
    const t = clean(req.body?.note, 2000); if (t.length < 5) return 'Explain what to change.';
    await q(`UPDATE flp_orders SET status='revision',revision_note=$2,revisions_used=revisions_used+1 WHERE id=$1`, [o.id, t]); notify(o.seller, o.buyer, o.id, `asked for a revision on “${o.title.slice(0, 60)}”`); });
  act('accept', async (o, role) => { if (role !== 'buyer' || o.status !== 'delivered') return 'Nothing to accept yet.';
    await q(`UPDATE flp_orders SET status='completed',completed_at=now() WHERE id=$1`, [o.id]);
    if (o.kind === 'project') { await q(`UPDATE gig_bids SET status='done',delivery=$2 WHERE id=$1`, [o.bid_id, (o.delivery || '').slice(0, 500)]); await q(`UPDATE gigs SET status='done' WHERE id=$1`, [o.gig_id]); }
    if (o.paid && ctx.walletCredit) await ctx.walletCredit(o.seller, +o.amount * (1 - TAKE), 'freelance', 'flp-' + o.id, `Order completed: ${o.title.slice(0, 80)}`);
    notify(o.seller, o.buyer, o.id, `accepted your delivery for “${o.title.slice(0, 60)}”`); });
  act('cancel', async (o, role) => {
    if (['completed', 'cancelled'].includes(o.status)) return 'This order is closed.';
    if (role === 'buyer' && !['pending_payment', 'requirements'].includes(o.status)) return 'Work has started. Ask the seller to cancel, or open a dispute.';
    if (o.paid) return 'Paid orders are cancelled by Shukr support — open a dispute.';
    await q(`UPDATE flp_orders SET status='cancelled' WHERE id=$1`, [o.id]);
    if (o.kind === 'project') { await q(`UPDATE gig_bids SET status='sent' WHERE id=$1 AND status='hired'`, [o.bid_id]); await q(`UPDATE gigs SET status='open',hired_bid=NULL WHERE id=$1 AND status='hired'`, [o.gig_id]); }
    notify(role === 'buyer' ? o.seller : o.buyer, req0(o, role), o.id, `cancelled “${o.title.slice(0, 60)}”`); });
  const req0 = (o, role) => role === 'buyer' ? o.buyer : o.seller;
  act('review', async (o, role, req) => { if (o.status !== 'completed') return 'You can review once the order is complete.';
    const stars = Math.round(+req.body?.stars); if (!(stars >= 1 && stars <= 5)) return 'Choose 1 to 5 stars.';
    const r = await q(`INSERT INTO flp_reviews(order_id,rater,ratee,role,stars,review) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(order_id,rater) DO NOTHING RETURNING id`,
      [o.id, req0(o, role), role === 'buyer' ? o.seller : o.buyer, role === 'buyer' ? 'client' : 'freelancer', stars, clean(req.body?.review, 1500) || null]);
    if (!r.rows[0]) return 'You already reviewed this order.'; notify(role === 'buyer' ? o.seller : o.buyer, req0(o, role), o.id, 'left you a review'); });
  act('chat', async (o, role, req, res) => { const cid = await openChat(o, req0(o, role), null); if (!cid) return 'Messaging unavailable.'; res.json({ conversationId: cid }); });

  // ---------- milestones (projects) ----------
  act('milestones', async (o, role, req, res) => { if (role !== 'buyer' || o.kind !== 'project' || ['completed', 'cancelled', 'pending_payment'].includes(o.status)) return 'Only the client can add milestones to an active project.';
    if ((await q('SELECT count(*)::int n FROM flp_milestones WHERE order_id=$1', [o.id])).rows[0].n >= 20) return 'Up to 20 milestones.';
    const title = clean(req.body?.title, 120), amount = usd(req.body?.amount, 5, 50000); if (title.length < 3 || !amount) return 'Add a milestone title and amount ($5+).';
    const m = (await q('INSERT INTO flp_milestones(order_id,title,amount) VALUES($1,$2,$3) RETURNING id', [o.id, title, amount])).rows[0];
    const out = await checkoutOrStart(req, 'flp-ms', m.id, amount, `Milestone: ${title}`, () => q(`UPDATE flp_milestones SET status='funded' WHERE id=$1`, [m.id]));
    notify(o.seller, o.buyer, o.id, `added a milestone “${title.slice(0, 60)}”`); res.json({ id: m.id, ...out }); });
  app.post(R + '/milestones/:id/:action', auth, wrap(async (req, res) => { await ensure();
    const m = (await q(`SELECT m.*, o.buyer, o.seller, o.title otitle, o.id oid FROM flp_milestones m JOIN flp_orders o ON o.id=m.order_id WHERE m.id=$1 AND (o.buyer=$2 OR o.seller=$2)`, [+req.params.id, req.user.id])).rows[0];
    if (!m) return fail(res, 404, 'Milestone not found.'); const a = req.params.action, me = req.user.id;
    if (a === 'submit') { if (me !== m.seller || m.status !== 'funded') return fail(res, 400, 'This milestone isn’t ready to submit.');
      await q(`UPDATE flp_milestones SET status='submitted',note=$2 WHERE id=$1`, [m.id, clean(req.body?.note, 1000) || null]); notify(m.buyer, m.seller, m.oid, `submitted milestone “${m.title.slice(0, 60)}”`); return res.json({ ok: true }); }
    if (a === 'approve') { if (me !== m.buyer || m.status !== 'submitted') return fail(res, 400, 'Nothing to approve.');
      await q(`UPDATE flp_milestones SET status='approved' WHERE id=$1`, [m.id]);
      if (m.paid && ctx.walletCredit) await ctx.walletCredit(m.seller, +m.amount * (1 - TAKE), 'freelance', 'flpm-' + m.id, `Milestone approved: ${m.title.slice(0, 80)}`);
      notify(m.seller, m.buyer, m.oid, `approved milestone “${m.title.slice(0, 60)}”`); return res.json({ ok: true }); }
    if (a === 'fund') { if (me !== m.buyer || m.status !== 'pending') return fail(res, 400, 'Already funded.');
      return res.json(await checkoutOrStart(req, 'flp-ms', m.id, +m.amount, `Milestone: ${m.title}`, () => q(`UPDATE flp_milestones SET status='funded' WHERE id=$1`, [m.id]))); }
    fail(res, 400, 'Unknown action'); }));
};
module.exports.CATS = CATS;
