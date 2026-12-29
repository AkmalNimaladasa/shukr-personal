// Feature: ayah-scroll — a TikTok-style endless feed of single Quran ayat ("scroll the Quran, not your feed").
// Tracks ayat read per day (streak + daily goal), time spent in the scroll (honest, in-app only), saved ayat,
// and sends up to 3 "ayah of the moment" pushes a day at the user's chosen times. No AI calls.
const AYAH_COUNTS = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
const valid = (s, a) => Number.isInteger(s) && Number.isInteger(a) && s >= 1 && s <= 114 && a >= 1 && a <= AYAH_COUNTS[s - 1];
const GOALS = [5, 10, 20, 50];
module.exports = function ayahScroll(ctx) {
  const { app, q, auth, wrap, todayFor, localParts, addDays } = ctx;
  let ready;
  const ensure = () => ready ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS ays_days (user_id INT NOT NULL, day DATE NOT NULL, ayat INT NOT NULL DEFAULT 0, secs INT NOT NULL DEFAULT 0, PRIMARY KEY(user_id, day))`);
    await q(`CREATE TABLE IF NOT EXISTS ays_seen (user_id INT NOT NULL, day DATE NOT NULL, s INT NOT NULL, a INT NOT NULL, PRIMARY KEY(user_id, day, s, a))`);
    await q(`CREATE TABLE IF NOT EXISTS ays_saved (user_id INT NOT NULL, s INT NOT NULL, a INT NOT NULL, at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(user_id, s, a))`);
    await q(`CREATE TABLE IF NOT EXISTS ays_prefs (user_id INT PRIMARY KEY, goal INT NOT NULL DEFAULT 10, times JSONB NOT NULL DEFAULT '[]', on_open BOOLEAN NOT NULL DEFAULT true)`);
    await q(`CREATE TABLE IF NOT EXISTS ays_push (user_id INT NOT NULL, day DATE NOT NULL, slot INT NOT NULL, PRIMARY KEY(user_id, day, slot))`);
  })().catch(e => { ready = null; throw e; });
  const rows = (s, a) => q(s, a).then(r => r.rows);
  async function prefs(uid) { await q('INSERT INTO ays_prefs(user_id) VALUES($1) ON CONFLICT DO NOTHING', [uid]); return (await rows('SELECT goal, times, on_open FROM ays_prefs WHERE user_id=$1', [uid]))[0]; }
  async function stats(user) {
    await ensure(); const day = todayFor(user), p = await prefs(user.id);
    const days = await rows(`SELECT to_char(day,'YYYY-MM-DD') d, ayat, secs FROM ays_days WHERE user_id=$1 AND day >= $2::date - 60 ORDER BY day DESC`, [user.id, day]);
    const by = Object.fromEntries(days.map(r => [r.d, r]));
    const t = by[day] || { ayat: 0, secs: 0 };
    // Streak: consecutive days reaching the goal; today counts once met, and an unfinished today doesn't break it.
    let streak = 0, d = (t.ayat >= p.goal) ? day : addDays(day, -1);
    while (by[d] && by[d].ayat >= p.goal) { streak++; d = addDays(d, -1); }
    const week = []; let weekSecs = 0, weekAyat = 0;
    for (let i = 6; i >= 0; i--) { const k = addDays(day, -i), r = by[k] || { ayat: 0, secs: 0 }; week.push({ day: k, ayat: r.ayat, secs: r.secs }); weekSecs += r.secs; weekAyat += r.ayat; }
    const month = days.filter(r => r.d >= addDays(day, -29)).reduce((n, r) => n + r.ayat, 0);
    const saved = (await rows('SELECT count(*)::int n FROM ays_saved WHERE user_id=$1', [user.id]))[0].n;
    return { day, goal: p.goal, goals: GOALS, today: { ayat: t.ayat, secs: t.secs }, goalMet: t.ayat >= p.goal, streak, week, weekSecs, weekAyat, month, saved, times: p.times, onOpen: p.on_open };
  }
  // Khatam by scrolling: next unread ayah (mushaf order) in the user's current khatam cycle. Reading is recorded by the
  // existing POST /api/quran/read, so the Quran page, Today plan and insights all see the same progress.
  async function khatam(user) {
    let p = (await rows('SELECT khatam_count FROM quran_progress WHERE user_id=$1', [user.id]))[0];
    if (!p) p = (await rows('INSERT INTO quran_progress(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING RETURNING khatam_count', [user.id]))[0] || { khatam_count: 0 };
    const read = await rows('SELECT surah, ayah FROM quran_read WHERE user_id=$1 AND cycle=$2', [user.id, p.khatam_count]);
    const set = new Set(read.map(r => r.surah * 1000 + r.ayah));
    let next = null;
    for (let s = 1; s <= 114 && !next; s++) for (let a = 1; a <= AYAH_COUNTS[s - 1]; a++) if (!set.has(s * 1000 + a)) { next = [s, a]; break; }
    return { read: set.size, total: 6236, pct: +(set.size / 6236 * 100).toFixed(2), next: next || [1, 1], khatams: p.khatam_count };
  }
  app.get('/api/ayat/khatam', auth, wrap(async (req, res) => res.json(await khatam(req.user))));
  ctx.ayahScrollStats = stats;
  app.get('/api/ayat/stats', auth, wrap(async (req, res) => res.json(await stats(req.user))));
  // Batch of ayat read + seconds spent since the last flush. Each ayah counts once per day; seconds are capped.
  app.post('/api/ayat/progress', auth, wrap(async (req, res) => {
    await ensure(); const day = todayFor(req.user);
    const list = (Array.isArray(req.body?.seen) ? req.body.seen : []).slice(0, 60).map(x => [Number(x?.[0]), Number(x?.[1])]).filter(([s, a]) => valid(s, a));
    const secs = Math.max(0, Math.min(600, Math.round(Number(req.body?.secs) || 0)));
    let added = 0;
    for (const [s, a] of list) { const r = await q('INSERT INTO ays_seen(user_id,day,s,a) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING s', [req.user.id, day, s, a]); added += r.rows.length; }
    await q(`INSERT INTO ays_days(user_id,day,ayat,secs) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,day) DO UPDATE SET ayat=ays_days.ayat+$3, secs=LEAST(ays_days.secs+$4, 86400)`, [req.user.id, day, added, secs]);
    res.json(await stats(req.user));
  }));
  app.get('/api/ayat/saved', auth, wrap(async (req, res) => { await ensure(); res.json({ saved: (await rows('SELECT s, a FROM ays_saved WHERE user_id=$1 ORDER BY at DESC LIMIT 500', [req.user.id])).map(r => [r.s, r.a]) }); }));
  app.post('/api/ayat/save', auth, wrap(async (req, res) => {
    await ensure(); const s = Number(req.body?.s), a = Number(req.body?.a); if (!valid(s, a)) return res.status(400).json({ error: 'Unknown ayah' });
    if (req.body?.on === false) await q('DELETE FROM ays_saved WHERE user_id=$1 AND s=$2 AND a=$3', [req.user.id, s, a]);
    else await q('INSERT INTO ays_saved(user_id,s,a) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [req.user.id, s, a]);
    res.json({ ok: true, saved: req.body?.on !== false });
  }));
  app.put('/api/ayat/prefs', auth, wrap(async (req, res) => {
    await ensure(); const p = await prefs(req.user.id); const b = req.body || {};
    const goal = b.goal !== undefined ? (GOALS.includes(+b.goal) ? +b.goal : null) : p.goal; if (goal === null) return res.status(400).json({ error: 'Pick a goal of 5, 10, 20 or 50 ayat' });
    let times = p.times;
    if (b.times !== undefined) {
      if (!Array.isArray(b.times) || b.times.length > 3 || b.times.some(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t)))) return res.status(400).json({ error: 'Choose up to 3 times (HH:MM)' });
      times = [...new Set(b.times.map(String))].sort();
    }
    const onOpen = b.onOpen !== undefined ? !!b.onOpen : p.on_open;
    await q('UPDATE ays_prefs SET goal=$2, times=$3, on_open=$4 WHERE user_id=$1', [req.user.id, goal, JSON.stringify(times), onOpen]);
    res.json(await stats(req.user));
  }));
  ctx.alimData = ctx.alimData || {};
  ctx.alimData.ayah_scroll = async user => { const s = await stats(user); return { ayatToday: s.today.ayat, dailyGoal: s.goal, streakDays: s.streak, ayatThisMonth: s.month, savedAyat: s.saved, page: '/ayat' }; };

  // "Ayah of the moment" pushes at the user's chosen times (max 3/day, once per slot per day, quiet hours respected).
  const POOL = [[13,28],[2,286],[65,3],[94,5],[39,53],[2,186],[50,16],[14,7],[2,152],[3,139],[93,3],[12,87],[2,153],[20,46],[40,60],[3,134],[29,69],[65,2],[11,6],[2,155],[89,27],[25,70],[1,6],[24,35],[2,255],[3,173],[9,40],[57,4],[16,18],[71,10]];
  const inQuiet = (s, m) => { const r = s.reminders || {}; if (!r.quietOn) return false; const f = (r.quietFrom || '23:00').split(':').map(Number), t = (r.quietTo || '05:00').split(':').map(Number); const a = f[0] * 60 + f[1], b = t[0] * 60 + t[1]; return a <= b ? m >= a && m < b : m >= a || m < b; };
  async function tick() {
    if (!ctx.pushUser || (ctx.pushReady && !ctx.pushReady())) return; await ensure();
    const users = await rows(`SELECT DISTINCT u.id, u.settings, p.times FROM users u JOIN ays_prefs p ON p.user_id=u.id WHERE (EXISTS(SELECT 1 FROM push_subs ps9 WHERE ps9.user_id=u.id) OR u.settings->'reminders'->>'ntfy' IS NOT NULL) AND jsonb_array_length(p.times) > 0 LIMIT 20000`);
    for (const u of users) {
      try {
        const s = u.settings || {}, lp = localParts(s.tz), now = lp.hh * 60 + lp.mm; if (inQuiet(s, now)) continue;
        for (const [i, t] of (u.times || []).entries()) {
          const [h, m] = String(t).split(':').map(Number), at = h * 60 + m; if (now < at || now >= at + 10) continue;
          const r = await q('INSERT INTO ays_push(user_id,day,slot) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING slot', [u.id, lp.day, i]); if (!r.rows.length) continue;
          const [ss, aa] = POOL[(new Date(lp.day).getTime() / 864e5 + i * 7 + u.id) % POOL.length | 0];
          const sent = await ctx.pushUser(u.id, { title: 'A moment with the Quran', body: `Before you scroll — read Quran ${ss}:${aa} and its meaning.`, url: `/#/ayat?s=${ss}&a=${aa}`, tag: 'ayah-' + i });
          if (!sent) await q('DELETE FROM ays_push WHERE user_id=$1 AND day=$2 AND slot=$3', [u.id, lp.day, i]);
        }
      } catch (e) { /* one user's failure never stops the loop */ }
    }
  }
  if (process.env.NODE_ENV !== 'test') setInterval(() => tick().catch(e => console.log('ayah-scroll tick', e.message)), 5 * 60000).unref?.();
  ctx.ayahScrollTick = tick;
};
