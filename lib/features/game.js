// Feature: game — the Duolingo-style layer on top of engage/momentum/quests:
//  * Daily path (Fajr → adhkar → ayat → dhikr → … → chest) derived from tables the app already writes.
//  * Barakah gems (earned only — never bought): chest, perfect prayer days, streak milestones. Spent in a shop on
//    streak freezes, streak repair, themes and profile frames. No real money, no randomness bought with money.
//  * Perfect Prayer Day crowns (all 5 fard marked prayed on time / in jamaah).
//  * Friend streaks: two people keep a shared streak by both being active on the same day.
//  * Game mode on/off (default on). Pushes: max one "friend streak at risk" per day, quiet hours respected.
const P5 = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const SHOP = [
  { id: 'freeze', name: 'Streak freeze', desc: 'Protects your streak for one missed day. Hold up to 2.', price: 40, icon: 'shield' },
  { id: 'repair', name: 'Streak repair', desc: 'Missed yesterday? Bring your streak back (within 24 hours).', price: 80, icon: 'flame' },
  { id: 'theme-night', name: 'Theme · Night Garden', desc: 'Deep green-gold app theme.', price: 120, icon: 'moon', theme: 'night' },
  { id: 'theme-sunrise', name: 'Theme · Fajr Sunrise', desc: 'Warm peach-gold theme.', price: 120, icon: 'sun', theme: 'sunrise' },
  { id: 'theme-ocean', name: 'Theme · Zamzam Blue', desc: 'Calm blue theme.', price: 120, icon: 'compass', theme: 'ocean' },
  { id: 'frame-gold', name: 'Gold profile frame', desc: 'A gold ring around your avatar.', price: 150, icon: 'star', frame: 'gold' },
  { id: 'frame-emerald', name: 'Emerald profile frame', desc: 'An emerald ring around your avatar.', price: 150, icon: 'gem', frame: 'emerald' },
  { id: 'frame-night', name: 'Night sky profile frame', desc: 'A starry ring around your avatar.', price: 200, icon: 'moon', frame: 'night' },
];
module.exports = function game(ctx) {
  const { app, q, auth, wrap, todayFor, localParts } = ctx;
  let ready;
  const ensure = () => ready ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS gm_state (user_id INT PRIMARY KEY, gems INT NOT NULL DEFAULT 0, off BOOLEAN NOT NULL DEFAULT false, sound BOOLEAN NOT NULL DEFAULT true,
      themes JSONB NOT NULL DEFAULT '[]', theme TEXT, seen_ms JSONB NOT NULL DEFAULT '[]', league_seen TEXT)`);
    await q(`CREATE TABLE IF NOT EXISTS gm_ledger (user_id INT NOT NULL, key TEXT NOT NULL, gems INT NOT NULL, at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(user_id, key))`);
    await q(`CREATE TABLE IF NOT EXISTS gm_buddies (a INT NOT NULL, b INT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', since DATE, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(a, b))`);
    await q(`CREATE TABLE IF NOT EXISTS gm_push (user_id INT NOT NULL, day DATE NOT NULL, kind TEXT NOT NULL, PRIMARY KEY(user_id, day, kind))`);
  })().catch(e => { ready = null; throw e; });
  const rows = (s, a) => q(s, a).then(r => r.rows).catch(() => []);
  const one = async (s, a) => (await rows(s, a))[0] || {};
  const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  async function st(uid) { await q('INSERT INTO gm_state(user_id) VALUES($1) ON CONFLICT DO NOTHING', [uid]); return (await rows('SELECT * FROM gm_state WHERE user_id=$1', [uid]))[0]; }
  // Idempotent gem grant: each key pays out once ever.
  async function grant(uid, key, gems) {
    const r = await q('INSERT INTO gm_ledger(user_id,key,gems) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING gems', [uid, key, gems]);
    if (r.rows.length) { await q('UPDATE gm_state SET gems=gems+$2 WHERE user_id=$1', [uid, gems]); return gems; } return 0;
  }
  const n = async (sql, a) => (await one(sql, a)).n || 0;

  // ---------- daily path ----------
  async function path(user, day) {
    const uid = user.id, s = user.settings || {}, sec = s.sections || {};
    const prayers = new Map((await rows(`SELECT prayer, status FROM prayer_logs WHERE user_id=$1 AND day=$2`, [uid, day])).map(r => [r.prayer, r.status]));
    const prayed = p => ['ontime', 'jamaah', 'late'].includes(prayers.get(p));
    const adh = new Map((await rows(`SELECT kind, completed FROM adhkar_logs WHERE user_id=$1 AND day=$2`, [uid, day])).map(r => [r.kind, r.completed]));
    const ayat = await n(`SELECT ayat n FROM ays_days WHERE user_id=$1 AND day=$2`, [uid, day]);
    const qr = await n(`SELECT count(*)::int n FROM quran_read WHERE user_id=$1 AND day=$2`, [uid, day]);
    const dh = await n(`SELECT COALESCE(sum(count),0)::int n FROM dhikr_logs WHERE user_id=$1 AND day=$2`, [uid, day]);
    const vids = await n(`SELECT count(*) FILTER (WHERE completed)::int n FROM fyp_views WHERE user_id=$1 AND day=$2`, [uid, day]);
    const la = await n(`SELECT xp n FROM la_days WHERE user_id=$1 AND day=$2`, [uid, day]);
    const bl = await n(`SELECT count(*)::int n FROM blessings WHERE user_id=$1 AND day=$2`, [uid, day]);
    const steps = [
      { id: 'fajr', label: 'Pray Fajr', icon: 'sun', go: '/prayer', done: prayed('fajr'), xp: 10 },
      { id: 'morning', label: 'Morning adhkar', icon: 'leaf', go: '/adhkar/morning', done: !!adh.get('morning'), xp: 10 },
      { id: 'ayat', label: 'Read 10 ayat', icon: 'quran', go: '/ayat', done: ayat + qr >= 10, prog: Math.min(10, ayat + qr), of: 10, xp: 15 },
      { id: 'dhuhr', label: 'Pray Dhuhr', icon: 'mosque', go: '/prayer', done: prayed('dhuhr'), xp: 10 },
      { id: 'dhikr', label: '100 dhikr', icon: 'beads', go: '/dhikr', done: dh >= 100, prog: Math.min(100, dh), of: 100, xp: 10 },
      { id: 'asr', label: 'Pray Asr', icon: 'hourglass', go: '/prayer', done: prayed('asr'), xp: 10 },
      { id: 'learn', label: sec.arabic === false ? 'Watch 3 lessons' : 'Learn: Arabic or 3 lessons', icon: 'brain', go: sec.arabic === false ? '/fyp' : '/arabic', done: la > 0 || vids >= 3, xp: 15 },
      { id: 'maghrib', label: 'Pray Maghrib', icon: 'moon', go: '/prayer', done: prayed('maghrib'), xp: 10 },
      { id: 'evening', label: 'Evening adhkar', icon: 'star', go: '/adhkar/evening', done: !!adh.get('evening'), xp: 10 },
      { id: 'grateful', label: 'Count 3 blessings', icon: 'heart', go: '/blessings', done: bl >= 3, prog: Math.min(3, bl), of: 3, xp: 10 },
      { id: 'isha', label: 'Pray Isha', icon: 'kaaba', go: '/prayer', done: prayed('isha'), xp: 10 },
    ];
    const done = steps.filter(x => x.done).length;
    const perfect = P5.every(p => ['ontime', 'jamaah'].includes(prayers.get(p)));
    return { steps, done, total: steps.length, perfect, chestReady: done === steps.length };
  }
  async function crowns(uid, day) {
    const r = await rows(`SELECT to_char(day,'YYYY-MM-DD') d FROM prayer_logs WHERE user_id=$1 AND day >= $2::date - 34 AND status IN ('ontime','jamaah') GROUP BY day HAVING count(DISTINCT prayer) >= 5`, [uid, day]);
    return r.map(x => x.d);
  }
  async function stateFor(user, { award = true } = {}) {
    await ensure(); const uid = user.id, day = todayFor(user);
    const g = await st(uid), pth = await path(user, day);
    const cr = await crowns(uid, day);
    let earned = [];
    if (award && !g.off) for (const s of pth.steps) if (s.done) await q(`INSERT INTO engage_xp(user_id,day,source,xp) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [uid, day, 'path:' + s.id, s.xp]);
    const eng = ctx.engageCompute ? await ctx.engageCompute(user, { award }) : { streak: 0, freezes: 0 };
    if (award && !g.off) {
      // Perfect prayer day crown: +10 gems, +20 XP, once per day.
      for (const d of cr.filter(d => d >= addDays(day, -1))) { const x = await grant(uid, 'crown:' + d, 10); if (x) { earned.push({ why: 'Perfect Prayer Day', gems: x }); await q(`INSERT INTO engage_xp(user_id,day,source,xp) VALUES($1,$2,'crown',20) ON CONFLICT DO NOTHING`, [uid, d]); } }
      for (const m of [7, 14, 30, 60, 100, 200, 365]) if (eng.streak >= m) { const x = await grant(uid, 'streak:' + m, m >= 100 ? 100 : m >= 30 ? 50 : 20); if (x) earned.push({ why: `${m}-day streak`, gems: x }); }
      // Daily XP goal met (momentum) → 5 gems.
      if (ctx.momentumState) { try { const mo = await ctx.momentumState(user); if (mo?.goalMet) { const x = await grant(uid, 'goal:' + day, 5); if (x) earned.push({ why: 'Daily goal', gems: x }); } } catch {} }
    }
    const g2 = await st(uid);
    const chestOpened = !!(await one(`SELECT 1 x FROM gm_ledger WHERE user_id=$1 AND key=$2`, [uid, 'chest:' + day])).x;
    // Streak repair: available if yesterday was missed, the day before was active and the streak is now 0/1.
    let repairable = false;
    if (ctx.engageActiveDays) {
      const act = await ctx.engageActiveDays(uid, addDays(day, -3)); const y = addDays(day, -1), yy = addDays(day, -2);
      const frozenArr = (await one('SELECT frozen FROM engage_state WHERE user_id=$1', [uid])).frozen || [];
      repairable = !act.has(y) && !frozenArr.includes(y) && (act.has(yy) || frozenArr.includes(yy));
    }
    const hour = localParts(user.settings?.tz).hh;
    return { day, off: g2.off, sound: g2.sound, gems: g2.gems, themes: g2.themes, theme: g2.theme, path: pth, chestOpened, crowns: cr, perfectToday: pth.perfect,
      streak: eng.streak || 0, freezes: eng.freezes || 0, activeToday: !!eng.activeToday, atRisk: !eng.activeToday && (eng.streak || 0) > 0 && hour >= 20,
      level: eng.level, levelTitle: eng.levelTitle, xp: eng.xp, into: eng.into, nextAt: eng.nextAt, levelUp: eng.levelUp, milestone: eng.milestone, newBadges: eng.newBadges || [],
      repairable, earned, shop: SHOP.map(x => ({ ...x, owned: (x.theme && (g2.themes || []).includes(x.theme)) || (x.frame && (eng.frames || []).includes(x.frame)) || false })) };
  }
  ctx.gameState = stateFor;
  app.get('/api/game', auth, wrap(async (req, res) => res.json(await stateFor(req.user))));
  app.put('/api/game/prefs', auth, wrap(async (req, res) => {
    await ensure(); const g = await st(req.user.id), b = req.body || {};
    const off = b.off !== undefined ? !!b.off : g.off, sound = b.sound !== undefined ? !!b.sound : g.sound;
    let theme = g.theme; if (b.theme !== undefined) { if (b.theme && !(g.themes || []).includes(b.theme)) return res.status(400).json({ error: 'Unlock that theme first' }); theme = b.theme || null; }
    await q('UPDATE gm_state SET off=$2, sound=$3, theme=$4 WHERE user_id=$1', [req.user.id, off, sound, theme]);
    res.json(await stateFor(req.user, { award: false }));
  }));
  app.post('/api/game/chest', auth, wrap(async (req, res) => {
    await ensure(); const day = todayFor(req.user), p = await path(req.user, day);
    if (!p.chestReady) return res.status(400).json({ error: `Finish your path first (${p.done}/${p.total})` });
    const gems = 15 + (p.perfect ? 10 : 0), got = await grant(req.user.id, 'chest:' + day, gems);
    if (!got) return res.status(409).json({ error: 'Today’s chest is already open — see you tomorrow!' });
    await q(`INSERT INTO engage_xp(user_id,day,source,xp) VALUES($1,$2,'chest',30) ON CONFLICT DO NOTHING`, [req.user.id, day]);
    res.json({ gems: got, xp: 30, state: await stateFor(req.user) });
  }));
  app.post('/api/game/buy', auth, wrap(async (req, res) => {
    await ensure(); const uid = req.user.id, item = SHOP.find(x => x.id === req.body?.id); if (!item) return res.status(400).json({ error: 'Unknown item' });
    const s = await stateFor(req.user, { award: false });
    if (item.id === 'freeze' && s.freezes >= 2) return res.status(400).json({ error: 'You already hold 2 freezes' });
    if (item.id === 'repair' && !s.repairable) return res.status(400).json({ error: 'Nothing to repair right now' });
    if (item.theme && (s.themes || []).includes(item.theme)) return res.status(400).json({ error: 'Already unlocked' });
    if (item.frame && s.shop.find(x => x.id === item.id)?.owned) return res.status(400).json({ error: 'Already unlocked' });
    const r = await q('UPDATE gm_state SET gems=gems-$2 WHERE user_id=$1 AND gems >= $2 RETURNING gems', [uid, item.price]);
    if (!r.rows.length) return res.status(400).json({ error: `You need ${item.price} gems` });
    const day = todayFor(req.user);
    if (item.id === 'freeze') await q('UPDATE engage_state SET freezes=LEAST(freezes+1,2) WHERE user_id=$1', [uid]);
    if (item.id === 'repair') await q(`UPDATE engage_state SET frozen = frozen || $2::jsonb WHERE user_id=$1`, [uid, JSON.stringify([addDays(day, -1)])]);
    if (item.theme) await q(`UPDATE gm_state SET themes = themes || $2::jsonb, theme=$3 WHERE user_id=$1`, [uid, JSON.stringify([item.theme]), item.theme]);
    if (item.frame) await q(`UPDATE engage_state SET frames = frames || $2::jsonb, frame=$3 WHERE user_id=$1`, [uid, JSON.stringify([item.frame]), item.frame]);
    await q('INSERT INTO gm_ledger(user_id,key,gems) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [uid, 'buy:' + item.id + ':' + Date.now(), -item.price]);
    res.json({ ok: true, item: item.name, state: await stateFor(req.user, { award: false }) });
  }));

  // ---------- friend streaks ----------
  // Requester is always column a, target column b.
  async function buddyList(user) {
    await ensure(); const uid = user.id, day = todayFor(user);
    const bs = await rows(`SELECT a, b, status, to_char(since,'YYYY-MM-DD') since FROM gm_buddies WHERE a=$1 OR b=$1`, [uid]);
    const out = [];
    for (const r of bs) {
      const other = r.a === uid ? r.b : r.a; const p = await one(`SELECT COALESCE(p.display_name, u.name) name, p.username FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1`, [other]);
      let streak = 0, meToday = false, themToday = false;
      if (r.status === 'active' && ctx.engageActiveDays) {
        const [A, B] = await Promise.all([ctx.engageActiveDays(uid, addDays(day, -400)), ctx.engageActiveDays(other, addDays(day, -400))]);
        meToday = A.has(day); themToday = B.has(day);
        let d = meToday && themToday ? day : addDays(day, -1);
        while (A.has(d) && B.has(d) && (!r.since || d >= r.since)) { streak++; d = addDays(d, -1); }
      }
      out.push({ id: other, name: p.name || 'Friend', username: p.username || null, status: r.status, incoming: r.status === 'pending' && r.b === uid, streak, meToday, themToday });
    }
    return out;
  }
  app.get('/api/game/buddies', auth, wrap(async (req, res) => res.json({ buddies: await buddyList(req.user) })));
  app.post('/api/game/buddies', auth, wrap(async (req, res) => {
    await ensure(); const un = String(req.body?.username || '').replace(/^@/, '').toLowerCase().trim();
    const t = await one(`SELECT user_id id FROM profiles WHERE lower(username)=$1`, [un]); if (!t.id) return res.status(404).json({ error: 'No user with that username' });
    if (t.id === req.user.id) return res.status(400).json({ error: 'That’s you!' });
    const ex = await one(`SELECT a, b, status FROM gm_buddies WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)`, [req.user.id, t.id]);
    if (ex.status === 'active') return res.status(409).json({ error: 'Already streak buddies' });
    if (ex.status === 'pending' && ex.a === t.id) { // they asked me → accept
      await q(`UPDATE gm_buddies SET status='active', since=$3 WHERE a=$1 AND b=$2`, [t.id, req.user.id, todayFor(req.user)]); return res.json({ ok: true, accepted: true, buddies: await buddyList(req.user) });
    }
    if (ex.status === 'pending') return res.status(409).json({ error: 'Request already sent' });
    const n0 = await n(`SELECT count(*)::int n FROM gm_buddies WHERE a=$1 OR b=$1`, [req.user.id]); if (n0 >= 20) return res.status(400).json({ error: 'You can have up to 20 streak buddies' });
    await q(`INSERT INTO gm_buddies(a,b,status) VALUES($1,$2,'pending')`, [req.user.id, t.id]);
    if (ctx.pushUser) ctx.pushUser(t.id, { title: 'Friend streak request 🔥', body: `${req.user.name || 'A friend'} wants to keep a streak with you on Shukr.`, url: '/#/game?tab=friends', tag: 'gm-buddy' }).catch(() => {});
    res.json({ ok: true, buddies: await buddyList(req.user) });
  }));
  app.post('/api/game/buddies/:id/accept', auth, wrap(async (req, res) => {
    await ensure(); const other = +req.params.id;
    const r = await q(`UPDATE gm_buddies SET status='active', since=$3 WHERE a=$1 AND b=$2 AND status='pending' RETURNING a`, [other, req.user.id, todayFor(req.user)]);
    if (!r.rows.length) return res.status(404).json({ error: 'No request to accept' });
    res.json({ ok: true, buddies: await buddyList(req.user) });
  }));
  app.delete('/api/game/buddies/:id', auth, wrap(async (req, res) => {
    await ensure(); await q(`DELETE FROM gm_buddies WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)`, [req.user.id, +req.params.id]); res.json({ ok: true, buddies: await buddyList(req.user) });
  }));

  // ---------- Alim + pushes ----------
  ctx.alimData = ctx.alimData || {};
  ctx.alimData.game = async user => { const s = await stateFor(user, { award: false }); return { gems: s.gems, pathDone: `${s.path.done}/${s.path.total}`, perfectPrayerDaysLast35: s.crowns.length, streak: s.streak, page: '/game' }; };
  const inQuiet = (s, m) => { const r = s.reminders || {}; if (!r.quietOn) return false; const f = (r.quietFrom || '23:00').split(':').map(Number), t = (r.quietTo || '05:00').split(':').map(Number); const a = f[0] * 60 + f[1], b = t[0] * 60 + t[1]; return a <= b ? m >= a && m < b : m >= a || m < b; };
  async function tick() {
    if (!ctx.pushUser || (ctx.pushReady && !ctx.pushReady())) return; await ensure();
    const pairs = await rows(`SELECT a, b FROM gm_buddies WHERE status='active' LIMIT 20000`);
    const users = new Map((await rows(`SELECT u.id, u.settings FROM users u JOIN gm_state g ON g.user_id=u.id WHERE NOT g.off AND (EXISTS(SELECT 1 FROM push_subs ps9 WHERE ps9.user_id=u.id) OR u.settings->'reminders'->>'ntfy' IS NOT NULL)`)).map(r => [r.id, r.settings || {}]));
    for (const { a, b } of pairs) for (const [me, other] of [[a, b], [b, a]]) {
      try {
        const s = users.get(me); if (!s) continue; const lp = localParts(s.tz); if (lp.hh !== 20 || lp.mm >= 10 || inQuiet(s, lp.hh * 60 + lp.mm)) continue;
        const act = ctx.engageActiveDays ? await ctx.engageActiveDays(me, lp.day) : new Set(); if (act.has(lp.day)) continue;
        const r = await q(`INSERT INTO gm_push(user_id,day,kind) VALUES($1,$2,'buddy') ON CONFLICT DO NOTHING RETURNING kind`, [me, lp.day]); if (!r.rows.length) continue;
        const nm = (await one(`SELECT COALESCE(p.display_name,u.name) n FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1`, [other])).n || 'your friend';
        await ctx.pushUser(me, { title: 'Your friend streak is at risk 🔥', body: `Do one small thing today to keep your streak with ${nm} alive.`, url: '/#/today', tag: 'gm-buddy-risk' });
      } catch {}
    }
  }
  if (process.env.NODE_ENV !== 'test') setInterval(() => tick().catch(e => console.log('game tick', e.message)), 5 * 60000).unref?.();
};
