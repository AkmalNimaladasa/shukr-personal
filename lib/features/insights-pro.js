// Feature: insights-pro — detailed /insights: 7/30/90-day periods; prayer on-time/jamaah %, per-prayer breakdown,
// streaks, weakest prayer, heatmap; Quran, hifz, Arabic XP, dhikr/istighfar, journal mood + gratitude, habits, fasting,
// best weekday, month-over-month, personal records and a transparent "Jannah-prep" composite. Read-only over existing
// tables; every source is optional (missing table -> empty). AI summary reuses /api/insights/ai on the client (no new AI cost).
module.exports = function insightsPro(ctx) {
  const { app, q, auth, wrap, todayFor } = ctx;
  const FARD = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  const PRAYED = new Set(['ontime', 'jamaah', 'late']);
  const addDays = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const safe = async (sql, p) => { try { return (await q(sql, p)).rows; } catch { return []; } };
  const pct = (a, b) => b > 0 ? Math.min(100, Math.round(a / b * 100)) : 0;
  const r1 = n => Math.round((+n || 0) * 10) / 10;
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const wd = d => new Date(d + 'T12:00:00Z').getUTCDay();

  function streaks(daysSet, today) { // current (ending today or yesterday) and best run of consecutive days in a set
    const sorted = [...daysSet].sort(); let best = 0, run = 0, prev = null;
    for (const d of sorted) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
    let cur = 0, d = daysSet.has(today) ? today : addDays(today, -1); while (daysSet.has(d)) { cur++; d = addDays(d, -1); }
    return { current: cur, best };
  }

  async function compute(user, days) {
    const uid = user.id, today = todayFor(user), from = addDays(today, -(days - 1)), prevFrom = addDays(from, -days);
    const created = (await safe(`SELECT to_char((created_at AT TIME ZONE 'UTC')::date,'YYYY-MM-DD') d FROM users WHERE id=$1`, [uid]))[0]?.d || from;
    const firstLog = (await safe(`SELECT to_char(min(day),'YYYY-MM-DD') d FROM prayer_logs WHERE user_id=$1`, [uid]))[0]?.d;
    const startD = firstLog && firstLog < created ? firstLog : created;
    const effFrom = startD > from ? startD : from, effDays = Math.max(1, Math.round((Date.parse(today) - Date.parse(effFrom)) / 864e5) + 1);
    const range = []; for (let d = from; d <= today; d = addDays(d, 1)) range.push(d);
    const pro = ctx.isPremium ? !!(await ctx.isPremium(user).catch(() => false)) : false;

    // ---- prayers (all history once: needed for records/streaks) ----
    const pl = await safe(`SELECT to_char(day,'YYYY-MM-DD') d, prayer, status FROM prayer_logs WHERE user_id=$1 AND prayer = ANY($2)`, [uid, FARD]);
    const byDay = {}; for (const r of pl) (byDay[r.d] ||= {})[r.prayer] = r.status;
    const inR = (d, a = from, b = today) => d >= a && d <= b;
    const per = Object.fromEntries(FARD.map(p => [p, { ontime: 0, jamaah: 0, late: 0, missed: 0 }]));
    let ontime = 0, jamaah = 0, prayed = 0, logged = 0, pOn = 0, pPrayed = 0;
    for (const r of pl) {
      if (inR(r.d)) { per[r.prayer][r.status] = (per[r.prayer][r.status] || 0) + 1; logged++; if (r.status === 'ontime' || r.status === 'jamaah') ontime++; if (r.status === 'jamaah') jamaah++; if (PRAYED.has(r.status)) prayed++; }
      else if (inR(r.d, prevFrom, addDays(from, -1))) { if (r.status === 'ontime' || r.status === 'jamaah') pOn++; if (PRAYED.has(r.status)) pPrayed++; }
    }
    const expected = effDays * 5;
    const perPrayer = FARD.map(p => { const x = per[p], done = x.ontime + x.jamaah + x.late; return { prayer: p, ...x, unlogged: Math.max(0, effDays - done - x.missed), prayedPct: pct(done, effDays), onTimePct: pct(x.ontime + x.jamaah, effDays) }; });
    const weakest = logged ? [...perPrayer].sort((a, b) => a.prayedPct - b.prayedPct || a.onTimePct - b.onTimePct)[0].prayer : null;
    const allFive = new Set(Object.entries(byDay).filter(([, v]) => FARD.every(p => PRAYED.has(v[p]))).map(([d]) => d));
    const anyPrayer = new Set(Object.entries(byDay).filter(([, v]) => FARD.some(p => PRAYED.has(v[p]))).map(([d]) => d));
    const onTimeAll = new Set(Object.entries(byDay).filter(([, v]) => FARD.every(p => v[p] === 'ontime' || v[p] === 'jamaah')).map(([d]) => d));
    const heat = range.map(d => { const v = byDay[d] || {}; return { d, n: FARD.filter(p => PRAYED.has(v[p])).length, on: FARD.filter(p => v[p] === 'ontime' || v[p] === 'jamaah').length }; });

    // ---- Quran ----
    const dl = await safe(`SELECT to_char(day,'YYYY-MM-DD') d, quran_pages, fasting, mood FROM day_logs WHERE user_id=$1`, [uid]);
    const qr = await safe(`SELECT to_char(day,'YYYY-MM-DD') d, count(*)::int n FROM quran_read WHERE user_id=$1 AND day >= $2 GROUP BY 1`, [uid, prevFrom]);
    const pagesBy = {}; for (const r of dl) if (r.quran_pages > 0) pagesBy[r.d] = r.quran_pages;
    const ayahBy = Object.fromEntries(qr.map(r => [r.d, r.n]));
    const pagesSeries = range.map(d => pagesBy[d] || 0), pages = pagesSeries.reduce((s, n) => s + n, 0);
    const ayahs = range.reduce((s, d) => s + (ayahBy[d] || 0), 0);
    const quranDays = new Set([...Object.keys(pagesBy), ...Object.keys(ayahBy)]);
    const prevPages = Object.entries(pagesBy).filter(([d]) => inR(d, prevFrom, addDays(from, -1))).reduce((s, [, n]) => s + n, 0);

    // ---- hifz ----
    const hz = await safe(`SELECT status, count(*)::int n, count(*) FILTER (WHERE last_review >= $2)::int reviewed FROM hifz_items WHERE user_id=$1 GROUP BY status`, [uid, from]);
    const hifz = { memorised: 0, learning: 0, needs_review: 0, new: 0, total: 0, reviewedInPeriod: 0 };
    for (const r of hz) { hifz[r.status] = (hifz[r.status] || 0) + r.n; hifz.total += r.n; hifz.reviewedInPeriod += r.reviewed; }
    const due = await safe(`SELECT count(*)::int n FROM hifz_items WHERE user_id=$1 AND due <= $2 AND status <> 'memorised'`, [uid, today]); hifz.due = due[0]?.n || 0;

    // ---- Arabic ----
    const la = (await safe('SELECT xp FROM la_state WHERE user_id=$1', [uid]))[0];
    const lad = await safe(`SELECT to_char(day,'YYYY-MM-DD') d, xp FROM la_days WHERE user_id=$1 AND day >= $2`, [uid, prevFrom]);
    const arabic = { totalXp: la?.xp || 0, periodXp: lad.filter(r => inR(r.d)).reduce((s, r) => s + r.xp, 0), prevXp: lad.filter(r => !inR(r.d)).reduce((s, r) => s + r.xp, 0), activeDays: lad.filter(r => inR(r.d) && r.xp > 0).length };

    // ---- dhikr & istighfar ----
    const dk = await safe(`SELECT to_char(day,'YYYY-MM-DD') d, phrase, count FROM dhikr_logs WHERE user_id=$1 AND count > 0`, [uid]);
    const ist = await safe(`SELECT to_char(day,'YYYY-MM-DD') d, n FROM wp_istighfar WHERE user_id=$1 AND n > 0`, [uid]);
    const dhikrBy = {}; let dhikr = 0, istighfar = 0, prevDhikr = 0; const phrases = {};
    for (const r of dk) { dhikrBy[r.d] = (dhikrBy[r.d] || 0) + r.count; if (inR(r.d)) { dhikr += r.count; phrases[r.phrase] = (phrases[r.phrase] || 0) + r.count; if (r.phrase === 'astaghfirullah') istighfar += r.count; } else if (inR(r.d, prevFrom, addDays(from, -1))) prevDhikr += r.count; }
    for (const r of ist) { dhikrBy[r.d] = (dhikrBy[r.d] || 0) + r.n; if (inR(r.d)) { istighfar += r.n; dhikr += r.n; } else if (inR(r.d, prevFrom, addDays(from, -1))) prevDhikr += r.n; }
    const dhikrDays = new Set(Object.keys(dhikrBy));
    const topPhrases = Object.entries(phrases).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([phrase, n]) => ({ phrase, n }));

    // ---- journal, mood, gratitude ----
    const en = await safe(`SELECT to_char(day,'YYYY-MM-DD') d, mood, kind FROM entries WHERE user_id=$1`, [uid]);
    const bl = await safe(`SELECT count(*)::int n FROM blessings WHERE user_id=$1 AND day >= $2`, [uid, from]);
    const moodBy = {}; for (const r of dl) if (r.mood) (moodBy[r.d] ||= []).push(r.mood);
    let entries = 0, gratitude = 0; const journalDays = new Set();
    for (const r of en) { journalDays.add(r.d); if (inR(r.d)) { entries++; if ((r.kind || 'gratitude') === 'gratitude') gratitude++; if (r.mood) (moodBy[r.d] ||= []).push(r.mood); } }
    const moodSeries = range.map(d => moodBy[d] ? r1(moodBy[d].reduce((s, n) => s + n, 0) / moodBy[d].length) : null);
    const moodVals = moodSeries.filter(v => v != null), half = Math.floor(moodSeries.length / 2);
    const avg = a => a.length ? r1(a.reduce((s, n) => s + n, 0) / a.length) : null;
    const mood = { avg: avg(moodVals), firstHalf: avg(moodSeries.slice(0, half).filter(v => v != null)), secondHalf: avg(moodSeries.slice(half).filter(v => v != null)), series: moodSeries, logged: moodVals.length };

    // ---- habits ----
    const hb = await safe(`SELECT count(*)::int n FROM habits WHERE user_id=$1 AND active`, [uid]);
    const hl = await safe(`SELECT to_char(day,'YYYY-MM-DD') d, count(*) FILTER (WHERE completed)::int n FROM habit_logs WHERE user_id=$1 AND day >= $2 GROUP BY 1`, [uid, from]);
    const habitsActive = hb[0]?.n || 0, habitDone = hl.reduce((s, r) => s + r.n, 0);
    const habits = { active: habitsActive, completions: habitDone, rate: habitsActive ? pct(habitDone, habitsActive * effDays) : null };

    // ---- fasting ----
    const fs1 = await safe(`SELECT to_char(day,'YYYY-MM-DD') d FROM fasting WHERE user_id=$1`, [uid]);
    const fastDays = new Set([...fs1.map(r => r.d), ...dl.filter(r => r.fasting).map(r => r.d)]);
    const fasting = { days: [...fastDays].filter(d => inR(d)).length, total: fastDays.size };

    // ---- best weekday (avg prayers prayed + any dhikr/quran/journal) ----
    const wsum = Array(7).fill(0), wcnt = Array(7).fill(0);
    for (const d of range) { if (d < effFrom) continue; const i = wd(d); wcnt[i]++; wsum[i] += (heat.find(h => h.d === d)?.n || 0) + (dhikrBy[d] ? 1 : 0) + (quranDays.has(d) ? 1 : 0) + (journalDays.has(d) ? 1 : 0); }
    const weekday = WD.map((n, i) => ({ day: n, score: wcnt[i] ? r1(wsum[i] / wcnt[i]) : 0 }));
    const anyActivity = weekday.some(w => w.score > 0);
    const bestDay = anyActivity ? [...weekday].sort((a, b) => b.score - a.score)[0].day : null;

    // ---- Jannah-prep composite (transparent: every component and weight is returned) ----
    const pd = d => range.filter(x => x >= effFrom && d.has(x)).length;
    const comp = [
      { key: 'prayer', label: 'Prayers on time', weight: 40, value: pct(ontime, expected) + Math.round(pct(prayed - ontime, expected) / 2), detail: `${ontime} on time + ${prayed - ontime} late (half credit) of ${expected}` },
      { key: 'quran', label: 'Days with Quran', weight: 15, value: pct(pd(quranDays), effDays), detail: `${pd(quranDays)} of ${effDays} days` },
      { key: 'dhikr', label: 'Days with dhikr', weight: 15, value: pct(pd(dhikrDays), effDays), detail: `${pd(dhikrDays)} of ${effDays} days` },
      { key: 'journal', label: 'Days with gratitude journal', weight: 10, value: pct(pd(journalDays), effDays), detail: `${pd(journalDays)} of ${effDays} days` },
      { key: 'habits', label: 'Habits completed', weight: 10, value: habits.rate == null ? 0 : Math.min(100, habits.rate), detail: habitsActive ? `${habitDone} of ${habitsActive * effDays} check-ins` : 'no active habits yet' },
      { key: 'fasting', label: 'Voluntary fasts (goal: 2 a week)', weight: 10, value: Math.min(100, pct(fasting.days, Math.max(1, Math.round(effDays / 7 * 2)))), detail: `${fasting.days} of ${Math.max(1, Math.round(effDays / 7 * 2))} days` }
    ].map(c => ({ ...c, value: Math.min(100, c.value), points: r1(Math.min(100, c.value) * c.weight / 100) }));
    const score = Math.round(comp.reduce((s, c) => s + c.points, 0));

    const out = {
      days, from, today, effectiveDays: effDays, pro, lockedDays: pro ? [] : [90],
      prayer: { expected, logged, prayed, ontime, jamaah, onTimePct: pct(ontime, expected), jamaahPct: pct(jamaah, expected), prayedPct: pct(prayed, expected), perPrayer, weakest,
        streak: streaks(allFive, today), onTimeStreak: streaks(onTimeAll, today), anyStreak: streaks(anyPrayer, today), heat },
      quran: { pages, ayahs, perDay: r1(pages / effDays), days: pd(quranDays), series: pagesSeries, streak: streaks(quranDays, today) },
      hifz, arabic, dhikr: { total: dhikr, istighfar, days: pd(dhikrDays), top: topPhrases, streak: streaks(dhikrDays, today) },
      journal: { entries, gratitude, blessings: bl[0]?.n || 0, mood, streak: streaks(journalDays, today) }, habits, fasting,
      weekday, bestDay, jannah: { score, components: comp, note: 'A personal self-check built only from what you logged. It is not a measure of anyone’s standing with Allah — only He knows and accepts deeds.' },
      empty: !logged && !pages && !ayahs && !dhikr && !entries && !habitDone && !fasting.days && !arabic.periodXp && !hifz.total
    };
    if (pro) {
      out.mom = { prayerOnTimePct: [pct(ontime, expected), pct(pOn, days * 5)], prayedPct: [pct(prayed, expected), pct(pPrayed, days * 5)], quranPages: [pages, prevPages], dhikr: [dhikr, prevDhikr], arabicXp: [arabic.periodXp, arabic.prevXp] };
      const maxOf = obj => { let best = null; for (const [d, n] of Object.entries(obj)) if (!best || n > best.n) best = { d, n }; return best; };
      out.records = { bestPrayerStreak: out.prayer.streak.best, bestOnTimeStreak: out.prayer.onTimeStreak.best, bestQuranDay: maxOf(pagesBy), bestDhikrDay: maxOf(dhikrBy), bestJournalStreak: out.journal.streak.best, bestQuranStreak: out.quran.streak.best, totalFasts: fasting.total, arabicXp: arabic.totalXp, memorisedAyahs: hifz.memorised || 0 };
    } else { out.mom = null; out.records = null; }
    return out;
  }
  ctx.insightsPro = compute;

  app.get('/api/insights-pro', auth, wrap(async (req, res) => {
    let days = [7, 30, 90].includes(+req.query.days) ? +req.query.days : 30;
    const pro = ctx.isPremium ? !!(await ctx.isPremium(req.user).catch(() => false)) : false;
    if (days === 90 && !pro) return res.status(402).json({ error: 'The 90-day view is part of Shukr Premium.', locked: true });
    res.json(await compute(req.user, days));
  }));
};
