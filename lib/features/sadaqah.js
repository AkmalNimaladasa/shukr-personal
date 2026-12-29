// Sadaqah: gift Shukr Premium to a friend (gift codes). The Palestine and Charity pages are static, client-only.
// A gift is bought through ctx.createCheckout (kind 'sdq-gift', so PAYMENTS_OPEN / demo / store rules apply).
// The paid gift gets a one-time code; the friend redeems it for a non-renewing Premium period.
const crypto = require('crypto');
module.exports = function sadaqah(ctx) {
  const { app, q, auth, wrap } = ctx;
  const rows = async (s, p) => (await q(s, p)).rows;
  const fail = (res, s, error) => res.status(s).json({ error });
  const GIFTS = {
    month: { plan: 'premium', period: '1 month', usd: +(process.env.PREMIUM_USD || 1), name: 'Gift: Shukr Premium for 1 month' },
    year: { plan: 'premium_year', period: '1 year', usd: +(process.env.PREMIUM_YEAR_USD || 10), name: 'Gift: Shukr Premium for 1 year' },
  };
  let ready;
  const ensure = () => ready || (ready = (async () => {
    if (ctx.monetizeReady) await ctx.monetizeReady();
    await q(`CREATE TABLE IF NOT EXISTS sdq_gifts (id SERIAL PRIMARY KEY, buyer_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL,
      to_name TEXT, message TEXT, code TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'pending', redeemed_by INT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT now(), paid_at TIMESTAMPTZ, redeemed_at TIMESTAMPTZ)`);
  })().catch(e => { ready = null; throw e; }));
  const hits = new Map();
  const limited = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); a.push(now); hits.set(key, a); if (hits.size > 5000) hits.clear(); return a.length > max; };
  const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, n);
  const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  const newCode = () => { let s = ''; for (let i = 0; i < 8; i++) s += ALPH[crypto.randomInt(ALPH.length)]; return 'GIFT-' + s.slice(0, 4) + '-' + s.slice(4); };
  const norm = c => { const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^GIFT/, ''); return s.length === 8 ? 'GIFT-' + s.slice(0, 4) + '-' + s.slice(4) : ''; };
  const pub = g => ({ id: g.id, kind: g.kind, toName: g.to_name, message: g.message, code: g.status === 'pending' ? null : g.code, status: g.status, createdAt: g.created_at, redeemedAt: g.redeemed_at });

  ctx.onPaid = ctx.onPaid || {};
  ctx.onPaid['sdq-gift'] = async ref => { await ensure();
    for (let i = 0; i < 6; i++) { try { await q(`UPDATE sdq_gifts SET status='ready', code=$2, paid_at=now() WHERE id=$1 AND status='pending'`, [+ref, newCode()]); return; } catch {} }
  };

  app.get('/api/sadaqah/gifts', auth, wrap(async (req, res) => { await ensure();
    const mine = await rows(`SELECT * FROM sdq_gifts WHERE buyer_id=$1 AND status<>'pending' ORDER BY id DESC LIMIT 50`, [req.user.id]);
    const got = await rows(`SELECT g.kind, g.message, g.redeemed_at, COALESCE(p.display_name,u.name) AS from_name FROM sdq_gifts g JOIN users u ON u.id=g.buyer_id LEFT JOIN profiles p ON p.user_id=g.buyer_id WHERE g.redeemed_by=$1 ORDER BY g.redeemed_at DESC LIMIT 20`, [req.user.id]);
    res.json({ options: Object.fromEntries(Object.entries(GIFTS).map(([k, v]) => [k, { usd: v.usd, period: v.period }])), gifts: mine.map(pub), received: got.map(g => ({ kind: g.kind, message: g.message, from: g.from_name, at: g.redeemed_at })) });
  }));

  app.post('/api/sadaqah/gifts', auth, wrap(async (req, res) => { await ensure();
    const g = GIFTS[req.body?.kind]; if (!g) return fail(res, 400, 'Choose 1 month or 1 year.');
    if (!ctx.createCheckout) return fail(res, 503, 'Payments are being set up. Gifting will open soon.');
    if (limited('sdqbuy:' + req.user.id, 20, 3600e3)) return fail(res, 429, 'Too many attempts. Try again later.');
    const row = (await rows(`INSERT INTO sdq_gifts(buyer_id,kind,to_name,message) VALUES($1,$2,$3,$4) RETURNING id`, [req.user.id, req.body.kind, clean(req.body.toName, 60) || null, clean(req.body.message, 280) || null]))[0];
    res.json(await ctx.createCheckout(req, req.user, 'sdq-gift', row.id, g.usd, g.name));
  }));

  // Peek (for the redeem screen): what the code is and who sent it. Never reveals other codes.
  app.get('/api/sadaqah/gift/:code', auth, wrap(async (req, res) => { await ensure();
    if (limited('sdqpeek:' + req.user.id, 30, 600e3)) return fail(res, 429, 'Too many attempts. Try again in a few minutes.');
    const code = norm(req.params.code); if (!code) return fail(res, 404, 'That gift code isn’t valid.');
    const g = (await rows(`SELECT g.*, COALESCE(p.display_name,u.name) AS from_name FROM sdq_gifts g JOIN users u ON u.id=g.buyer_id LEFT JOIN profiles p ON p.user_id=g.buyer_id WHERE g.code=$1`, [code]))[0];
    if (!g || g.status === 'pending') return fail(res, 404, 'That gift code isn’t valid.');
    res.json({ kind: g.kind, period: GIFTS[g.kind]?.period, from: g.from_name, message: g.message, redeemed: g.status === 'redeemed', mine: g.buyer_id === req.user.id });
  }));

  app.post('/api/sadaqah/redeem', auth, wrap(async (req, res) => { await ensure();
    if (limited('sdqred:' + req.user.id, 10, 600e3)) return fail(res, 429, 'Too many attempts. Try again in a few minutes.');
    const code = norm(req.body?.code); if (!code) return fail(res, 404, 'That gift code isn’t valid.');
    const g0 = (await rows(`SELECT * FROM sdq_gifts WHERE code=$1`, [code]))[0];
    if (!g0 || g0.status === 'pending') return fail(res, 404, 'That gift code isn’t valid.');
    if (g0.buyer_id === req.user.id) return fail(res, 400, 'This is a gift you bought. Share the code with your friend.');
    if (g0.status === 'redeemed') return fail(res, 409, 'This gift has already been used.');
    const g = (await rows(`UPDATE sdq_gifts SET status='redeemed', redeemed_by=$2, redeemed_at=now() WHERE id=$1 AND status='ready' RETURNING *`, [g0.id, req.user.id]))[0];
    if (!g) return fail(res, 409, 'This gift has already been used.');
    const spec = GIFTS[g.kind];
    // Gifted time never auto-renews (nobody's card is attached). Extending an existing subscription keeps its own renewal setting.
    await q(`INSERT INTO subscriptions(user_id,plan,active_until,cancel_at_end) VALUES($1,$2,now()+$3::interval,true)
      ON CONFLICT(user_id,plan) DO UPDATE SET active_until=GREATEST(subscriptions.active_until,now())+$3::interval`, [req.user.id, spec.plan, spec.period]);
    ctx.notify?.(g.buyer_id, req.user.id, 'gift', null, 'opened the Shukr Premium gift you sent');
    const info = ctx.premiumInfo ? await ctx.premiumInfo(req.user).catch(() => null) : null;
    res.json({ ok: true, period: spec.period, until: info?.until || null });
  }));
};
