// Life plan ("Jannah & Dunya"): a daily, evidence-based plan across 6 pillars of a balanced Muslim life.
// Ticks are the user's own check-ins; prayer + Quran rows read real data. No AI cost.
const PILLARS = {
  deen: { t: 'Deen', items: [['fard5', 'Pray all 5 fard prayers', 'auto'], ['quran', 'Read Qur’an (even 1 page)', 'auto'], ['adhkar', 'Morning & evening adhkar'], ['dua', 'Make one sincere du‘a for yourself and the Ummah']] },
  body: { t: 'Body', items: [['move', '30 minutes of movement'], ['sleep', 'Sleep early (after Isha)'], ['water', 'Drink enough water'], ['eat', 'Eat moderately — a third food, a third drink, a third air']] },
  mind: { t: 'Mind', items: [['learn', 'Learn something beneficial (15 min)'], ['focus', 'One deep-focus block, phone away'], ['less', 'Leave what doesn’t concern you (less scrolling)']] },
  family: { t: 'Family', items: [['parents', 'Call or serve your parents'], ['kin', 'Reach out to a relative'], ['home', 'Help at home / quality time']] },
  ummah: { t: 'Ummah', items: [['sadaqah', 'Give sadaqah (any amount)'], ['kind', 'One act of kindness to a neighbour or stranger'], ['smile', 'Smile and greet with salaam']] },
  work: { t: 'Work & wealth', items: [['halal', 'Earn halal: do your work with excellence'], ['plan', 'Plan tomorrow’s top 3 tasks'], ['budget', 'Log spending / stay in budget']] },
};
const IDS = new Set(Object.values(PILLARS).flatMap(p => p.items.map(i => i[0])));

module.exports = function (ctx) {
  const { app, q, auth, wrap } = ctx;
  let ready; const ensure = () => ready ||= q(`CREATE TABLE IF NOT EXISTS lp_ticks (user_id INT REFERENCES users(id) ON DELETE CASCADE, day DATE NOT NULL, item TEXT NOT NULL, PRIMARY KEY(user_id, day, item))`).catch(e => { ready = null; throw e; });
  async function dayState(uid, day) {
    const [t, pr, dl] = await Promise.all([
      q('SELECT item FROM lp_ticks WHERE user_id=$1 AND day=$2', [uid, day]),
      q(`SELECT count(*)::int n FROM prayer_logs WHERE user_id=$1 AND day=$2 AND prayer IN ('fajr','dhuhr','asr','maghrib','isha') AND status IN ('ontime','jamaah','late')`, [uid, day]).catch(() => ({ rows: [{ n: 0 }] })),
      q('SELECT quran_pages FROM day_logs WHERE user_id=$1 AND day=$2', [uid, day]).catch(() => ({ rows: [] }))]);
    const done = new Set(t.rows.map(r => r.item)); const prayers = pr.rows[0]?.n || 0; const pages = dl.rows[0]?.quran_pages || 0;
    if (prayers >= 5) done.add('fard5'); if (pages > 0) done.add('quran');
    return { done: [...done], prayers, pages };
  }
  app.get('/api/lifeplan', auth, wrap(async (req, res) => { await ensure(); const day = ctx.todayFor(req.user);
    const s = await dayState(req.user.id, day);
    const wk = (await q(`SELECT day::text d, count(*)::int n FROM lp_ticks WHERE user_id=$1 AND day > $2::date - 7 GROUP BY day ORDER BY day`, [req.user.id, day])).rows;
    res.json({ day, pillars: PILLARS, ...s, week: wk }); }));
  app.post('/api/lifeplan/tick', auth, wrap(async (req, res) => { await ensure(); const item = String(req.body?.item || ''); const on = !!req.body?.on;
    if (!IDS.has(item) || item === 'fard5' || item === 'quran') return res.status(400).json({ error: 'Unknown item' });
    const day = ctx.todayFor(req.user);
    if (on) await q('INSERT INTO lp_ticks(user_id,day,item) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [req.user.id, day, item]);
    else await q('DELETE FROM lp_ticks WHERE user_id=$1 AND day=$2 AND item=$3', [req.user.id, day, item]);
    res.json(await dayState(req.user.id, day)); }));
  if (ctx.alimData) ctx.alimData.lifeplan = async (user) => { await ensure(); const s = await dayState(user.id, ctx.todayFor(user)); return { today_done: s.done, prayers: s.prayers }; };
};
