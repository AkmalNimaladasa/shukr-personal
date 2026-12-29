// Feature: premium-pro — "Shukr Premium" bundle (monthly / yearly / family monthly+yearly up to 6 / lifetime one-time) on top of lib/monetize.js.
// Uses monetize's public hooks only: ctx.createCheckout (respects PAYMENTS_OPEN + demo mode), ctx.onPaid[kind],
// ctx.userPlans / ctx.memoryTier / ctx.hasPlan (wrapped so premium, premium_year and family imply memory_plus + noads).
// Individual add-ons (memory, memory_plus, mentor, noads, coins) stay exactly as they are in monetize.js.
const crypto = require('crypto');
module.exports = function premiumPro(ctx) {
  const { app, q, auth, wrap } = ctx;
  const PRICES = { premium: +(process.env.PREMIUM_USD || 1), premium_year: +(process.env.PREMIUM_YEAR_USD || 10), family: +(process.env.FAMILY_USD || 3), family_year: +(process.env.FAMILY_YEAR_USD || 25) };
  if (process.env.LIFETIME_OFF !== '1') PRICES.lifetime = +(process.env.LIFETIME_USD || 19.99); // one-time, never expires
  const NAMES = { premium: 'Shukr Premium (monthly)', premium_year: 'Shukr Premium (yearly)', family: 'Shukr Premium Family (monthly)', family_year: 'Shukr Premium Family (yearly)', lifetime: 'Shukr Premium Lifetime (one-time)' };
  const PERIOD = { premium: '1 month', premium_year: '1 year', family: '1 month', family_year: '1 year', lifetime: '100 years' };
  const BUNDLE = ['premium', 'premium_year', 'family', 'family_year', 'lifetime'], FAM_PLANS = ['family', 'family_year'], FAMILY_MAX = 6; // owner + 5 members
  const isFam = plan => FAM_PLANS.includes(plan);
  const fail = (res, s, error) => res.status(s).json({ error });
  let ready;
  const ensure = () => ready || (ready = (async () => {
    if (ctx.monetizeReady) await ctx.monetizeReady();
    await q(`CREATE TABLE IF NOT EXISTS prp_family (member_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, owner_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, joined_at TIMESTAMPTZ DEFAULT now())`);
    await q(`CREATE TABLE IF NOT EXISTS prp_invites (owner_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, code TEXT UNIQUE NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`);
    await q(`CREATE TABLE IF NOT EXISTS prp_perks (user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, perk TEXT NOT NULL, period TEXT NOT NULL, at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(user_id, perk, period))`);
  })().catch(e => { ready = null; throw e; }));
  ctx.premiumReady = ensure;
  const uidOf = u => typeof u === 'object' && u ? u.id : +u;
  const rows = async (s, p) => (await q(s, p)).rows;

  // ---- entitlement ----
  async function premiumInfo(userOrId) {
    const uid = uidOf(userOrId); if (!uid) return null;
    await ensure();
    const own = (await rows(`SELECT plan, active_until, cancel_at_end FROM subscriptions WHERE user_id=$1 AND plan = ANY($2) AND active_until>now() ORDER BY array_position($3::text[], plan), active_until DESC`, [uid, BUNDLE, ['lifetime', 'family_year', 'family', 'premium_year', 'premium']]))[0];
    if (own) return { plan: own.plan, until: own.active_until, cancelAtEnd: own.cancel_at_end, owner: true };
    const fam = (await rows(`SELECT f.owner_id, s.active_until FROM prp_family f JOIN subscriptions s ON s.user_id=f.owner_id AND s.plan = ANY($2) AND s.active_until>now() WHERE f.member_id=$1 ORDER BY s.active_until DESC`, [uid, FAM_PLANS]))[0];
    if (fam) return { plan: 'family', until: fam.active_until, owner: false, ownerId: fam.owner_id };
    if (process.env.DEV_PREMIUM === '1' && ctx.isAdmin) { const u = typeof userOrId === 'object' ? userOrId : (await rows('SELECT id,email FROM users WHERE id=$1', [uid]))[0]; if (u && ctx.isAdmin(u)) return { plan: 'premium', until: null, admin: true, owner: true }; }
    return null;
  }
  ctx.premiumInfo = premiumInfo;
  ctx.isPremium = async u => !!(await premiumInfo(u).catch(() => null));

  const origPlans = ctx.userPlans, origTier = ctx.memoryTier, origHas = ctx.hasPlan;
  if (origPlans) ctx.userPlans = async u => {
    const p = { ...(await origPlans(u)) }; const info = await premiumInfo(u).catch(() => null);
    if (info) { if (!p[info.plan]) p[info.plan] = { until: info.until, member: !info.owner }; for (const k of ['memory', 'memory_plus', 'mentor', 'noads']) if (!p[k]) p[k] = { until: info.until, via: 'premium' }; }
    return p;
  };
  if (origTier) ctx.memoryTier = async u => { const t = await origTier(u); return t >= 3 ? t : (await ctx.isPremium(u)) ? 3 : t; };
  if (origHas) ctx.hasPlan = async (u, plan) => {
    if (['memory', 'memory_plus', 'mentor', 'noads'].includes(plan) && await ctx.isPremium(u)) return true;
    if (BUNDLE.includes(plan)) { const i = await premiumInfo(u).catch(() => null); return !!i && i.plan === plan; }
    return origHas(u, plan);
  };

  // ---- checkout (through monetize: PAYMENTS_OPEN / demo rules apply) ----
  ctx.onPaid = ctx.onPaid || {};
  ctx.onPaid['prp-sub'] = async (plan, p) => {
    if (!PRICES[plan]) return; await ensure();
    await q(`INSERT INTO subscriptions(user_id,plan,active_until) VALUES($1,$2,now()+$3::interval)
      ON CONFLICT(user_id,plan) DO UPDATE SET active_until=GREATEST(subscriptions.active_until,now())+$3::interval, cancel_at_end=false`, [p.user_id, plan, PERIOD[plan]]);
    // Switching plans (monthly -> yearly, -> family, -> lifetime): the other bundle plans stop renewing so nobody pays twice.
    await q(`UPDATE subscriptions SET cancel_at_end=true WHERE user_id=$1 AND plan = ANY($2)`, [p.user_id, BUNDLE.filter(k => k !== 'lifetime' && k !== plan)]);
  };
  // Honest social proof: real counts only, cached 10 min; the client hides them below a sensible threshold.
  let statsAt = 0, stats = null;
  async function realStats() {
    if (stats && Date.now() - statsAt < 600000) return stats;
    const n = async sql => { try { return (await rows(sql))[0]?.n || 0; } catch { return 0; } };
    stats = { members: await n('SELECT count(*)::int n FROM users'), prayersLogged: await n(`SELECT count(*)::int n FROM prayer_logs WHERE status<>'missed'`) };
    statsAt = Date.now(); return stats;
  }
  app.get('/api/premium/config', wrap(async (req, res) => {
    const yearlyVsMonthly = Math.round((1 - PRICES.premium_year / (PRICES.premium * 12)) * 100);
    const familyYearlySavePct = Math.round((1 - PRICES.family_year / (PRICES.family * 12)) * 100);
    res.json({ prices: PRICES, familyMax: FAMILY_MAX, yearlySavePct: yearlyVsMonthly, familyYearlySavePct, lifetime: !!PRICES.lifetime, stats: await realStats(), paymentsOpen: process.env.PAYMENTS_OPEN === '1' && !!(process.env.PAYHERE_MERCHANT_ID && process.env.PAYHERE_MERCHANT_SECRET), trial: false });
  }));
  app.get('/api/premium/status', auth, wrap(async (req, res) => {
    await ensure(); const info = await premiumInfo(req.user);
    const plans = ctx.userPlans ? await ctx.userPlans(req.user).catch(() => ({})) : {};
    let family = null;
    if (isFam(info?.plan) && info.owner) {
      const members = await rows(`SELECT u.id, u.name, to_char(f.joined_at,'YYYY-MM-DD') joined FROM prp_family f JOIN users u ON u.id=f.member_id WHERE f.owner_id=$1 ORDER BY f.joined_at`, [req.user.id]);
      const code = (await rows('SELECT code FROM prp_invites WHERE owner_id=$1', [req.user.id]))[0]?.code || null;
      family = { members, code, seats: FAMILY_MAX, used: members.length + 1 };
    } else if (isFam(info?.plan)) family = { member: true, owner: (await rows('SELECT name FROM users WHERE id=$1', [info.ownerId]))[0]?.name || 'Family owner' };
    const month = new Date().toISOString().slice(0, 7);
    const claimed = info ? (await rows('SELECT perk FROM prp_perks WHERE user_id=$1 AND period=$2', [req.user.id, month])).map(r => r.perk) : [];
    let mine = { prayers: 0 }; try { mine.prayers = (await rows(`SELECT count(*)::int n FROM prayer_logs WHERE user_id=$1 AND status<>'missed'`, [req.user.id]))[0]?.n || 0; } catch {}
    res.json({ premium: !!info, info, plans, family, mine, perks: { freezeClaimed: claimed.includes('freeze') }, prices: PRICES, admin: !!(ctx.isAdmin && ctx.isAdmin(req.user)) });
  }));
  app.post('/api/premium/subscribe', auth, wrap(async (req, res) => {
    await ensure(); const plan = req.body?.plan; if (!PRICES[plan]) return fail(res, 400, 'Unknown plan');
    if (!ctx.createCheckout) return fail(res, 503, 'Payments are being set up. Checkout will open soon.');
    const cur = await premiumInfo(req.user); if (cur && cur.owner && cur.plan === plan && !cur.cancelAtEnd && !cur.admin) return fail(res, 409, 'You already have this plan');
    if (cur && cur.owner && cur.plan === 'lifetime' && !cur.admin) return fail(res, 409, 'You already have Premium for life');
    res.json(await ctx.createCheckout(req, req.user, 'prp-sub', plan, PRICES[plan], NAMES[plan]));
  }));
  app.post('/api/premium/cancel', auth, wrap(async (req, res) => {
    await ensure(); const plan = req.body?.plan; if (!PRICES[plan]) return fail(res, 400, 'Unknown plan');
    if (plan === 'lifetime') return fail(res, 400, 'Lifetime is a one-time purchase with nothing to cancel');
    await q('UPDATE subscriptions SET cancel_at_end=true WHERE user_id=$1 AND plan=$2', [req.user.id, plan]); res.json({ ok: true });
  }));

  // ---- family (owner + up to 5) ----
  const familyOwner = async u => { const i = await premiumInfo(u); return i && isFam(i.plan) && i.owner ? i : null; };
  app.post('/api/premium/family/code', auth, wrap(async (req, res) => {
    await ensure(); if (!(await familyOwner(req.user))) return fail(res, 403, 'Only the Family plan owner can invite');
    const code = crypto.randomBytes(5).toString('hex').toUpperCase();
    await q('INSERT INTO prp_invites(owner_id,code) VALUES($1,$2) ON CONFLICT(owner_id) DO UPDATE SET code=$2, created_at=now()', [req.user.id, code]); res.json({ code });
  }));
  app.post('/api/premium/family/join', auth, wrap(async (req, res) => {
    await ensure(); const code = String(req.body?.code || '').trim().toUpperCase().slice(0, 20);
    const inv = (await rows('SELECT owner_id FROM prp_invites WHERE code=$1', [code]))[0]; if (!code || !inv) return fail(res, 404, 'That invite code is not valid');
    if (inv.owner_id === req.user.id) return fail(res, 400, 'You own this family plan');
    if (!(await familyOwner(inv.owner_id))) return fail(res, 410, 'This family plan is not active');
    const n = (await rows('SELECT count(*)::int n FROM prp_family WHERE owner_id=$1', [inv.owner_id]))[0].n;
    const already = (await rows('SELECT owner_id FROM prp_family WHERE member_id=$1', [req.user.id]))[0];
    if (already?.owner_id === inv.owner_id) return res.json({ ok: true });
    if (n >= FAMILY_MAX - 1) return fail(res, 409, `This family is full (${FAMILY_MAX} people)`);
    await q('INSERT INTO prp_family(member_id,owner_id) VALUES($1,$2) ON CONFLICT(member_id) DO UPDATE SET owner_id=$2, joined_at=now()', [req.user.id, inv.owner_id]);
    res.json({ ok: true });
  }));
  app.post('/api/premium/family/leave', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM prp_family WHERE member_id=$1', [req.user.id]); res.json({ ok: true }); }));
  app.delete('/api/premium/family/:memberId', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM prp_family WHERE member_id=$1 AND owner_id=$2', [+req.params.memberId, req.user.id]); res.json({ ok: true }); }));

  // ---- member perks that plug into existing systems ----
  app.post('/api/premium/perks/freeze', auth, wrap(async (req, res) => { // +1 streak freeze per calendar month (engage streak holds max 2)
    await ensure(); if (!(await ctx.isPremium(req.user))) return fail(res, 402, 'Streak freezes each month are part of Shukr Premium');
    const month = new Date().toISOString().slice(0, 7);
    let held; try { held = (await rows('SELECT freezes FROM engage_state WHERE user_id=$1', [req.user.id]))[0]?.freezes ?? 0; } catch { return fail(res, 503, 'Open your streak once, then try again'); }
    if (held >= 2) return fail(res, 409, 'You already hold the maximum of 2 freezes');
    const r = await q(`INSERT INTO prp_perks(user_id,perk,period) VALUES($1,'freeze',$2) ON CONFLICT DO NOTHING RETURNING 1`, [req.user.id, month]);
    if (!r.rows.length) return fail(res, 409, 'Already claimed this month');
    await q(`INSERT INTO engage_state(user_id,freezes) VALUES($1,1) ON CONFLICT(user_id) DO UPDATE SET freezes=LEAST(2,engage_state.freezes+1)`, [req.user.id]);
    res.json({ ok: true });
  }));
  app.post('/api/premium/perks/hearts', auth, wrap(async (req, res) => { // Learn Arabic: refill hearts any time
    await ensure(); if (!(await ctx.isPremium(req.user))) return fail(res, 402, 'Unlimited hearts are part of Shukr Premium');
    try { await q(`INSERT INTO la_state(user_id,hearts) VALUES($1,5) ON CONFLICT(user_id) DO UPDATE SET hearts=5, hearts_at=now()`, [req.user.id]); } catch { return fail(res, 503, 'Open Learn Arabic once, then try again'); }
    res.json({ ok: true, hearts: 5 });
  }));
};
