// Tahajjud: guide (verified sources) + Tahajjud buddies (accountability partners).
// Buddies: invite by username or code → accept → each night either checks in ("I prayed") →
// partners see it; "Wake me" / "Remind" nudges send a push; a nightly push at the last third reminds
// people whose buddy has already prayed. Streaks count consecutive nights. Privacy: buddies only.
const crypto = require('crypto');
module.exports = function (ctx) {
  const { app, q, auth, wrap } = ctx;
  const rows = async (s, p) => (await q(s, p)).rows;
  let ready;
  const ensure = () => ready ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS thj_buddies (id SERIAL PRIMARY KEY, a INT REFERENCES users(id) ON DELETE CASCADE, b INT REFERENCES users(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT now(), UNIQUE(a,b))`);
    await q(`CREATE TABLE IF NOT EXISTS thj_nights (user_id INT REFERENCES users(id) ON DELETE CASCADE, night DATE NOT NULL, rakahs INT, note TEXT, at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(user_id, night))`);
    await q(`CREATE TABLE IF NOT EXISTS thj_codes (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, code TEXT UNIQUE NOT NULL)`);
    await q(`CREATE TABLE IF NOT EXISTS thj_nudges (from_id INT, to_id INT, night DATE, kind TEXT, PRIMARY KEY(from_id, to_id, night, kind))`);
  })().catch(e => { ready = null; throw e; });
  const fail = (res, s, e) => res.status(s).json({ error: e });
  const sett = u => ({ ...(ctx.defaultSettings ? ctx.defaultSettings() : {}), ...(u.settings || {}) });
  // The "night" a check-in belongs to = the date the night started (local). Before noon counts as the previous night.
  const nightOf = u => { const s = sett(u); const day = ctx.todayFor({ ...u, settings: s }); let h = 12;
    try { h = +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: s.tz || 'UTC' }).format(new Date()); } catch {}
    return h < 12 ? ctx.addDays(day, -1) : day; };
  const codeFor = async uid => { const r = (await rows('SELECT code FROM thj_codes WHERE user_id=$1', [uid]))[0]; if (r) return r.code;
    for (;;) { const c = 'T' + crypto.randomInt(10000, 99999); try { await q('INSERT INTO thj_codes(user_id,code) VALUES($1,$2)', [uid, c]); return c; } catch {} } };
  const streak = async uid => { const ds = (await rows(`SELECT to_char(night,'YYYY-MM-DD') d FROM thj_nights WHERE user_id=$1 ORDER BY night DESC LIMIT 400`, [uid])).map(r => r.d);
    if (!ds.length) return 0; let n = 0, cur = ds[0]; const today = new Date().toISOString().slice(0, 10);
    if ((Date.parse(today) - Date.parse(cur)) / 864e5 > 2) return 0;
    for (const d of ds) { if (d === cur) { n++; cur = ctx.addDays(cur, -1); } else break; } return n; };
  const push = (uid, title, body, tag) => ctx.pushUser ? ctx.pushUser(uid, { title, body, tag: 'tahajjud-' + tag, url: '/#/tahajjud/buddies', sound: 'sound' }).catch(() => 0) : 0;
  const pairOf = async (me, other) => (await rows(`SELECT * FROM thj_buddies WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)`, [me, other]))[0];

  app.get('/api/tahajjud', auth, wrap(async (req, res) => { await ensure();
    const me = req.user.id, night = nightOf(req.user);
    const mine = (await rows(`SELECT rakahs FROM thj_nights WHERE user_id=$1 AND night=$2`, [me, night]))[0] || null;
    const last30 = (await rows(`SELECT count(*)::int n FROM thj_nights WHERE user_id=$1 AND night > $2::date - 30`, [me, night]))[0].n;
    const bud = await rows(`SELECT bd.id, bd.status, bd.a, u.id uid, COALESCE(p.display_name,u.name) AS name, p.username, p.avatar,
        EXISTS(SELECT 1 FROM thj_nights n WHERE n.user_id=u.id AND n.night=$2) prayed
      FROM thj_buddies bd JOIN users u ON u.id = CASE WHEN bd.a=$1 THEN bd.b ELSE bd.a END LEFT JOIN profiles p ON p.user_id=u.id
      WHERE (bd.a=$1 OR bd.b=$1) AND bd.status <> 'declined' ORDER BY bd.status DESC, 5`, [me, night]);
    const list = []; for (const b of bud) list.push({ id: b.id, status: b.status, incoming: b.status === 'pending' && b.a !== me, user: { id: b.uid, name: b.name, username: b.username, avatar: b.avatar }, prayed: b.status === 'active' ? b.prayed : null, streak: b.status === 'active' ? await streak(b.uid) : null });
    const win = ctx.tahajjudWindow ? await ctx.tahajjudWindow(req.user) : { open: true };
    res.json({ night, window: win, me: { prayed: !!mine, rakahs: mine?.rakahs ?? null, streak: await streak(me), last30, code: await codeFor(me) }, buddies: list });
  }));
  app.post('/api/tahajjud/checkin', auth, wrap(async (req, res) => { await ensure();
    const night = nightOf(req.user), rk = Math.min(20, Math.max(0, parseInt(req.body?.rakahs, 10) || 0)) || null;
    if (req.body?.undo) { await q('DELETE FROM thj_nights WHERE user_id=$1 AND night=$2', [req.user.id, night]); return res.json({ ok: true, prayed: false }); }
    if (ctx.tahajjudWindow) { const w = await ctx.tahajjudWindow(req.user); if (!w.open) return res.status(400).json({ error: 'Tahajjud is the night prayer. You can log it after Isha.', opensAt: w.opensAt }); }
    const ins = await q(`INSERT INTO thj_nights(user_id,night,rakahs) VALUES($1,$2,$3) ON CONFLICT(user_id,night) DO UPDATE SET rakahs=COALESCE(EXCLUDED.rakahs,thj_nights.rakahs) RETURNING (xmax = 0) fresh`, [req.user.id, night, rk]);
    if (ins.rows[0]?.fresh) { const bs = await rows(`SELECT CASE WHEN a=$1 THEN b ELSE a END o FROM thj_buddies WHERE (a=$1 OR b=$1) AND status='active'`, [req.user.id]);
      for (const { o } of bs) { const done = (await rows('SELECT 1 FROM thj_nights WHERE user_id=$1 AND night=$2', [o, night]))[0]; if (!done) push(o, `${req.user.name || 'Your buddy'} just prayed Tahajjud 🌙`, 'Your buddy is up. Join them — even two rak‘ahs.', 'buddy-prayed'); } }
    res.json({ ok: true, prayed: true, streak: await streak(req.user.id) });
  }));
  app.post('/api/tahajjud/buddies', auth, wrap(async (req, res) => { await ensure();
    const me = req.user.id, raw = String(req.body?.who || '').trim().replace(/^@/, '');
    if (!raw) return fail(res, 400, 'Enter a username or buddy code.');
    const other = /^T\d{5}$/i.test(raw) ? (await rows('SELECT user_id id FROM thj_codes WHERE code=$1', [raw.toUpperCase()]))[0]
      : (await rows('SELECT user_id id FROM profiles WHERE lower(username)=lower($1)', [raw]))[0];
    if (!other) return fail(res, 404, 'We couldn’t find that person. Check the username or code.');
    if (other.id === me) return fail(res, 400, 'That’s you 🙂');
    const n = (await rows(`SELECT count(*)::int n FROM thj_buddies WHERE (a=$1 OR b=$1) AND status<>'declined'`, [me]))[0].n; if (n >= 20) return fail(res, 400, 'You can have up to 20 buddies.');
    const ex = await pairOf(me, other.id);
    if (ex) { if (ex.status === 'active') return res.json({ ok: true, status: 'active' });
      if (ex.status === 'pending' && ex.b === me) { await q(`UPDATE thj_buddies SET status='active' WHERE id=$1`, [ex.id]); push(other.id, `${req.user.name || 'Someone'} is now your Tahajjud buddy`, 'Remind each other to stand at night.', 'accepted'); return res.json({ ok: true, status: 'active' }); }
      if (ex.status === 'declined') await q(`DELETE FROM thj_buddies WHERE id=$1`, [ex.id]); else return res.json({ ok: true, status: 'pending' }); }
    const viaCode = /^T\d{5}$/i.test(raw);
    // A code is shared on purpose by its owner, so joining with a code connects you straight away.
    await q(`INSERT INTO thj_buddies(a,b,status) VALUES($1,$2,$3)`, [me, other.id, viaCode ? 'active' : 'pending']);
    push(other.id, viaCode ? `${req.user.name || 'Someone'} joined you as a Tahajjud buddy` : `${req.user.name || 'Someone'} wants to be your Tahajjud buddy`, viaCode ? 'Remind each other to stand at night.' : 'Open Shukr to accept.', 'invite');
    res.json({ ok: true, status: viaCode ? 'active' : 'pending' });
  }));
  app.post('/api/tahajjud/buddies/:id/:action', auth, wrap(async (req, res) => { await ensure();
    const me = req.user.id, b = (await rows('SELECT * FROM thj_buddies WHERE id=$1 AND (a=$2 OR b=$2)', [+req.params.id, me]))[0];
    if (!b) return fail(res, 404, 'Not found.');
    const other = b.a === me ? b.b : b.a, act = req.params.action;
    if (act === 'accept') { if (b.b !== me || b.status !== 'pending') return fail(res, 400, 'Nothing to accept.'); await q(`UPDATE thj_buddies SET status='active' WHERE id=$1`, [b.id]); push(other, `${req.user.name || 'Your friend'} accepted — you’re Tahajjud buddies 🌙`, 'Remind each other to stand at night.', 'accepted'); return res.json({ ok: true }); }
    if (act === 'decline' || act === 'remove') { await q('DELETE FROM thj_buddies WHERE id=$1', [b.id]); return res.json({ ok: true }); }
    if (act === 'nudge') { if (b.status !== 'active') return fail(res, 400, 'They haven’t accepted yet.');
      const night = nightOf(req.user), kind = String(req.body?.kind || 'remind') === 'wake' ? 'wake' : 'remind';
      const ins = await q(`INSERT INTO thj_nudges(from_id,to_id,night,kind) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING 1`, [me, other, night, kind]);
      if (!ins.rows.length) return fail(res, 429, kind === 'wake' ? 'You already sent a wake-up tonight.' : 'You already reminded them today.');
      const nm = req.user.name || 'Your buddy';
      const sent = await push(other, kind === 'wake' ? `🌙 ${nm} is waking you for Tahajjud` : `${nm} is reminding you about Tahajjud tonight`, kind === 'wake' ? '“Our Lord descends in the last third of the night…” Get up, even for two rak‘ahs.' : 'Set your intention before you sleep — your buddy is counting on you.', 'nudge');
      return res.json({ ok: true, delivered: sent > 0 }); }
    fail(res, 400, 'Unknown action.');
  }));
  // Nightly: at the start of the last third, remind users who have active buddies and haven't checked in.
  let busy = false;
  setInterval(async () => { if (busy || !ctx.pushReady?.()) return; busy = true; try { await ensure();
    const us = await rows(`SELECT DISTINCT u.id, u.settings, u.name FROM users u JOIN thj_buddies b ON (b.a=u.id OR b.b=u.id) AND b.status='active' LIMIT 5000`);
    const now = Date.now();
    for (const u of us) { const s = sett(u); if (s.lat == null) continue;
      const night = nightOf(u), t1 = await ctx.prayerTimesFor(s, night).catch(() => null), t2 = await ctx.prayerTimesFor(s, ctx.addDays(night, 1)).catch(() => null);
      if (!t1?.maghrib || !t2?.fajr) continue; const m = +new Date(t1.maghrib), f = +new Date(t2.fajr), third = m + (f - m) * 2 / 3;
      if (now < third || now - third > 5 * 60000) continue;
      const ins = await q(`INSERT INTO thj_nudges(from_id,to_id,night,kind) VALUES(0,$1,$2,'auto') ON CONFLICT DO NOTHING RETURNING 1`, [u.id, night]); if (!ins.rows.length) continue;
      if ((await rows('SELECT 1 FROM thj_nights WHERE user_id=$1 AND night=$2', [u.id, night]))[0]) continue;
      const up = (await rows(`SELECT count(*)::int n FROM thj_buddies b JOIN thj_nights n ON n.user_id = CASE WHEN b.a=$1 THEN b.b ELSE b.a END AND n.night=$2 WHERE (b.a=$1 OR b.b=$1) AND b.status='active'`, [u.id, night]))[0].n;
      await push(u.id, '🌙 The last third of the night has begun', up ? `${up} of your buddies ${up > 1 ? 'have' : 'has'} already prayed. Join them.` : 'Allah descends to the lowest heaven now. Be the first of your buddies to stand.', 'lastthird');
    }
  } catch {} finally { busy = false; } }, 60000).unref?.();
};
