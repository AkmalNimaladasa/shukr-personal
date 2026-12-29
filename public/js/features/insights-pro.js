// Insights Pro (/insights): detailed, period-based view of the user's own logged worship and habits.
// Data: /api/insights-pro?days=7|30|90. AI weekly summary reuses /api/insights/ai (cached daily on the server; no new AI cost).
import { $, $$, esc, I, api, toast, shell, bindGo, loadingHTML, LS, askAlim } from '../core.js';

const P = { fajr: 'Fajr', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };
const PHR = { subhanallah: 'SubhanAllah', alhamdulillah: 'Alhamdulillah', allahuakbar: 'Allahu Akbar', astaghfirullah: 'Astaghfirullah', tahlil: 'La ilaha illa Allah', subhanallahwabihamdihi: 'SubhanAllahi wa bihamdihi', salawat: 'Salawat', hawqala: 'La hawla wa la quwwata', hasbunallah: 'HasbunAllah', yunus: 'Dua of Yunus' };
const n0 = n => (+n || 0).toLocaleString();

export const routes = [[/^\/insights$/, (m, q) => viewInsightsPro(q), 'insights']];

export async function viewInsightsPro(query) {
  const p = shell('Insights', { right: `<button class="iconbtn" id="inpRef" aria-label="Refresh">${I.retry}</button>` });
  let alive = true; const off = () => { alive = false; window.removeEventListener('hashchange', off); }; window.addEventListener('hashchange', off);
  let days = [7, 30, 90].includes(+query?.get('days')) ? +query.get('days') : LS.get('inp.days', 30), d = null;
  p.innerHTML = loadingHTML('Reading your journey…');

  const ring = (v, size = 92, c = 'var(--accent)') => { const r = size / 2 - 7, C = 2 * Math.PI * r; return `<svg class="inp-ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="inp-rbg"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${c}" stroke-dasharray="${C * Math.min(100, v) / 100} ${C}" transform="rotate(-90 ${size / 2} ${size / 2})" class="inp-rfg"/></svg>`; };
  const bar = (v, cls = '') => `<div class="inp-bar ${cls}"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></div>`;
  const streak = s => `<span class="inp-st">${I.flame} ${s.current}<small> now · best ${s.best}</small></span>`;
  const delta = (a, b, unit = '') => { if (b == null) return ''; const df = a - b; return df === 0 ? '<small class="inp-mut">same as before</small>' : `<small class="${df > 0 ? 'inp-up' : 'inp-down'}">${df > 0 ? '▲' : '▼'} ${n0(Math.abs(df))}${unit} vs previous ${days} days</small>`; };

  function heatmap(H) { // SVG calendar: columns = weeks, rows = weekdays
    const cell = days > 30 ? 13 : 18, gap = 3, first = new Date(H[0].d + 'T12:00:00Z').getUTCDay(), cols = Math.ceil((H.length + first) / 7);
    const W = cols * (cell + gap) + 22, Hh = 7 * (cell + gap);
    const lv = h => h.n === 0 ? 0 : h.n < 3 ? 1 : h.n < 5 ? 2 : h.on === 5 ? 4 : 3;
    return `<div class="inp-heatw"><svg class="inp-heat" viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" role="img" aria-label="Prayer calendar">
      ${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((l, i) => i % 2 ? `<text x="0" y="${i * (cell + gap) + cell - 3}" class="inp-hl">${l}</text>` : '').join('')}
      ${H.map((h, i) => { const k = i + first, x = 22 + Math.floor(k / 7) * (cell + gap), y = (k % 7) * (cell + gap); return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" class="inp-h${lv(h)}"><title>${h.d}: ${h.n}/5 prayed, ${h.on} on time</title></rect>`; }).join('')}</svg></div>
      <div class="inp-leg"><span>Less</span>${[0, 1, 2, 3, 4].map(i => `<i class="inp-h${i}"></i>`).join('')}<span>All 5 on time</span></div>`;
  }
  function spark(series, cls) { const W = 320, H = 70, mx = Math.max(1, ...series.map(v => v || 0)), n = series.length, x = i => 4 + i * (W - 8) / Math.max(1, n - 1);
    return `<svg class="inp-spark ${cls}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${series.map((v, i) => v ? `<rect x="${x(i) - Math.max(1.5, (W / n) * .32)}" y="${H - 4 - v / mx * (H - 10)}" width="${Math.max(3, (W / n) * .64)}" height="${v / mx * (H - 10)}" rx="2"/>` : '').join('')}</svg>`; }
  function moodLine(series) { const pts = series.map((v, i) => v == null ? null : [4 + i * 312 / Math.max(1, series.length - 1), 66 - (v - 1) / 4 * 58]).filter(Boolean);
    if (pts.length < 2) return ''; return `<svg class="inp-mood" viewBox="0 0 320 70" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.map(p => p.join(',')).join(' ')}"/>${pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="2.5"/>`).join('')}</svg>`; }

  function paint() {
    if (!alive) return;
    const pr = d.prayer, J = d.jannah;
    p.innerHTML = `<div class="inp">
      <div class="inp-periods" role="tablist">${[7, 30, 90].map(n => `<button role="tab" class="${n === days ? 'on' : ''}" data-days="${n}">${n} days${n === 90 && !d.pro ? ` ${I.lock}` : ''}</button>`).join('')}</div>
      ${d.empty ? `<div class="card inp-empty"><div class="big">${I.chart}</div><h3>Your insights start with one log</h3><p>Mark a prayer, read a page, say some dhikr or write a gratitude entry — this page fills in from what you track.</p>
        <div class="inp-links"><button class="btn accent sm" data-go="/">${I.mosque} Log a prayer</button><button class="btn ghost sm" data-go="/dhikr">${I.beads} Dhikr</button><button class="btn ghost sm" data-go="/journal">${I.edit} Journal</button></div></div>` : ''}
      <div class="inp-hero"><div class="inp-score">${ring(J.score, 108, '#fff')}<div><b>${J.score}</b><small>/100</small></div></div>
        <div class="grow"><div class="inp-k">Jannah-prep score · ${days} days</div><p>${esc(J.note)}</p><button class="inp-how" id="inpHow">How it’s calculated ${I.info}</button></div></div>
      <div class="card inp-comp" id="inpComp" hidden>${J.components.map(c => `<div class="inp-crow"><div class="grow"><b>${esc(c.label)}</b><small>${esc(c.detail)}</small>${bar(c.value)}</div><div class="inp-cpts"><b>${c.points}</b><small>of ${c.weight}</small></div></div>`).join('')}
        <p class="inp-mut small">Score = sum of (component % × weight). Weights: prayer 40, Quran 15, dhikr 15, journal 10, habits 10, fasting 10. Only days since you joined count.</p></div>

      <div class="card" id="inpAi"><div class="inp-h">${I.sparkle} Weekly reflection from Alim</div><div class="loading"><span class="spin"></span>Reading your week…</div></div>

      <div class="card"><div class="inp-h">${I.mosque} Prayer</div>
        <div class="inp-kpis"><div>${ring(pr.onTimePct, 74)}<b>${pr.onTimePct}%</b><small>on time</small></div><div>${ring(pr.jamaahPct, 74, 'var(--inp-teal)')}<b>${pr.jamaahPct}%</b><small>in jamaah</small></div><div>${ring(pr.prayedPct, 74, 'var(--inp-gold)')}<b>${pr.prayedPct}%</b><small>prayed</small></div></div>
        <div class="inp-row"><span>All five prayed</span>${streak(pr.streak)}</div><div class="inp-row"><span>All five on time</span>${streak(pr.onTimeStreak)}</div>
        ${pr.weakest ? `<div class="inp-tip">${I.target} <div>Weakest prayer: <b>${P[pr.weakest]}</b>. Small fix: set its reminder and decide where you’ll pray it before it’s due.</div></div>` : ''}
        <div class="inp-gh">Per prayer</div>
        ${pr.perPrayer.map(x => `<div class="inp-pp"><b>${P[x.prayer]}</b><div class="inp-stack" title="on time ${x.ontime}, jamaah ${x.jamaah}, late ${x.late}, missed ${x.missed}">${['jamaah', 'ontime', 'late', 'missed'].map(k => x[k] ? `<i class="inp-${k}" style="flex:${x[k]}"></i>` : '').join('')}${x.unlogged ? `<i class="inp-unl" style="flex:${x.unlogged}"></i>` : ''}</div><small>${x.prayedPct}%</small></div>`).join('')}
        <div class="inp-leg2"><span><i class="inp-jamaah"></i>Jamaah</span><span><i class="inp-ontime"></i>On time</span><span><i class="inp-late"></i>Late</span><span><i class="inp-missed"></i>Missed</span><span><i class="inp-unl"></i>Not logged</span></div>
        <div class="inp-gh">Calendar</div>${heatmap(pr.heat)}</div>

      <div class="inp-grid">
        <div class="card"><div class="inp-h">${I.quran} Quran</div><div class="inp-big">${n0(d.quran.pages)}<small> ${+d.quran.pages===1?'page':'pages'}</small></div><small class="inp-mut">${d.quran.perDay}/day · ${n0(d.quran.ayahs)} ${+d.quran.ayahs===1?'ayah':'ayahs'} marked · ${d.quran.days} ${d.quran.days===1?'day':'days'}</small>${spark(d.quran.series, 'q')}${streak(d.quran.streak)}</div>
        <div class="card"><div class="inp-h">${I.brain} Hifz</div>${d.hifz.total ? `<div class="inp-big">${n0(d.hifz.memorised)}<small> memorised</small></div>${bar(d.hifz.total ? d.hifz.memorised / d.hifz.total * 100 : 0, 'g')}<small class="inp-mut">${n0(d.hifz.learning)} learning · ${n0(d.hifz.needs_review || 0)} to strengthen · ${n0(d.hifz.due)} due · ${n0(d.hifz.reviewedInPeriod)} reviewed</small>` : `<p class="inp-mut">Start memorising to track progress.</p><button class="btn ghost sm" data-go="/hifz">Open Hifz</button>`}</div>
        <div class="card"><div class="inp-h">${I.cap} Learn Arabic</div><div class="inp-big">${n0(d.arabic.periodXp)}<small> XP</small></div><small class="inp-mut">${n0(d.arabic.totalXp)} total · ${d.arabic.activeDays} active days</small>${delta(d.arabic.periodXp, d.mom ? d.arabic.prevXp : null)}</div>
        <div class="card"><div class="inp-h">${I.beads} Dhikr</div><div class="inp-big">${n0(d.dhikr.total)}</div><small class="inp-mut">${n0(d.dhikr.istighfar)} istighfar · ${d.dhikr.days} days</small>${d.dhikr.top.length ? `<div class="inp-tags">${d.dhikr.top.map(t => `<span>${esc(PHR[t.phrase] || t.phrase)} <b>${n0(t.n)}</b></span>`).join('')}</div>` : ''}${streak(d.dhikr.streak)}</div>
        <div class="card"><div class="inp-h">${I.smile} Journal & mood</div><div class="inp-big">${n0(d.journal.gratitude)}<small> gratitude</small></div><small class="inp-mut">${n0(d.journal.entries)} entries · ${n0(d.journal.blessings)} blessings${d.journal.mood.avg ? ` · mood ${d.journal.mood.avg}/5` : ''}</small>
          ${moodLine(d.journal.mood.series)}${d.journal.mood.firstHalf && d.journal.mood.secondHalf ? `<small class="${d.journal.mood.secondHalf >= d.journal.mood.firstHalf ? 'inp-up' : 'inp-down'}">Mood ${d.journal.mood.secondHalf >= d.journal.mood.firstHalf ? 'rising' : 'dipping'}: ${d.journal.mood.firstHalf} → ${d.journal.mood.secondHalf}</small>` : ''}</div>
        <div class="card"><div class="inp-h">${I.check} Habits & fasting</div>${d.habits.active ? `<div class="inp-big">${d.habits.rate}%<small> habits</small></div>${bar(d.habits.rate)}<small class="inp-mut">${n0(d.habits.completions)} check-ins · ${d.habits.active} active</small>` : '<p class="inp-mut">No habits yet.</p>'}
          <div class="inp-row"><span>${I.fast} Fasting days</span><b>${d.fasting.days}</b></div></div>
      </div>

      <div class="card"><div class="inp-h">${I.cal} Best day of the week</div>${d.bestDay ? `<p>You’re most consistent on <b>${esc(d.bestDay)}</b>.</p>` : '<p class="inp-mut">Not enough activity yet.</p>'}
        <div class="inp-wd">${d.weekday.map(w => { const mx = Math.max(1, ...d.weekday.map(x => x.score)); return `<div class="${w.day === d.bestDay ? 'best' : ''}"><i style="height:${Math.max(4, w.score / mx * 100)}%"></i><span>${w.day[0]}</span></div>`; }).join('')}</div>
        <small class="inp-mut">Average daily activity: prayers prayed plus one point each for Quran, dhikr and journal.</small></div>

      ${d.mom ? `<div class="card"><div class="inp-h">${I.chart} Compared with the previous ${days} days</div>
        ${[['On-time prayers', d.mom.prayerOnTimePct, '%'], ['Prayers prayed', d.mom.prayedPct, '%'], ['Quran pages', d.mom.quranPages, ''], ['Dhikr', d.mom.dhikr, ''], ['Arabic XP', d.mom.arabicXp, '']].map(([l, [a, b], u]) => `<div class="inp-row"><span>${l}</span><span><b>${n0(a)}${u}</b> <small class="${a > b ? 'inp-up' : a < b ? 'inp-down' : 'inp-mut'}">${a === b ? '=' : a > b ? '▲' : '▼'} ${n0(b)}${u}</small></span></div>`).join('')}</div>
      <div class="card"><div class="inp-h">${I.star} Personal records</div><div class="inp-recs">
        ${[['Longest 5-prayer streak', d.records.bestPrayerStreak + (d.records.bestPrayerStreak===1?' day':' days')], ['Longest on-time streak', d.records.bestOnTimeStreak + (d.records.bestOnTimeStreak===1?' day':' days')], ['Most Quran in a day', d.records.bestQuranDay ? d.records.bestQuranDay.n + ' pages' : '—'], ['Most dhikr in a day', d.records.bestDhikrDay ? n0(d.records.bestDhikrDay.n) : '—'], ['Longest journal streak', d.records.bestJournalStreak + ' days'], ['Total fasts logged', d.records.totalFasts], ['Ayahs memorised', d.records.memorisedAyahs], ['Arabic XP', n0(d.records.arabicXp)]].map(([l, v]) => `<div><small>${l}</small><b>${esc(String(v))}</b></div>`).join('')}</div></div>`
      : `<div class="card inp-lock"><b>${I.lock} Month-over-month, personal records and 90 days</b><p>Shukr Premium adds comparisons with your previous period, all-time personal records and the 90-day view.</p><button class="btn accent sm" data-go="/premium">See Shukr Premium</button></div>`}
      <button class="btn ghost block" id="inpAsk">${I.chat} Talk these insights through with Alim</button>
      <p class="inp-mut small inp-foot">Built only from what you logged in Shukr. Your data stays private to you.</p></div>`;
    bindGo(p);
    $$('[data-days]', p).forEach(b => b.onclick = () => { const n = +b.dataset.days; if (n === 90 && !d.pro) { toast('The 90-day view is part of Shukr Premium'); return; } days = n; LS.set('inp.days', n); load(); });
    $('#inpHow', p).onclick = () => { const c = $('#inpComp', p); c.hidden = !c.hidden; };
    $('#inpAsk', p).onclick = () => askAlim(`Here are my last ${days} days: prayers on time ${pr.onTimePct}%, prayed ${pr.prayedPct}%, weakest prayer ${pr.weakest ? P[pr.weakest] : 'none'}, Quran ${d.quran.pages} pages, dhikr ${d.dhikr.total}, gratitude entries ${d.journal.gratitude}. Give me two gentle, practical steps for next week.`);
    loadAi(false);
  }

  async function loadAi(refresh) {
    const box = $('#inpAi', p); if (!box) return;
    try {
      const a = await api('/insights/ai' + (refresh ? '?refresh=1' : ''));
      if (!alive || !$('#inpAi', p)) return;
      box.innerHTML = `<div class="inp-h">${I.sparkle} Weekly reflection from Alim</div>${a.headline ? `<p class="inp-head">${esc(a.headline)}</p>` : ''}
        ${(a.insights || []).slice(0, 5).map(x => `<div class="inp-ai inp-ai-${['win', 'nudge', 'warning', 'pattern'].includes(x.type) ? x.type : 'pattern'}"><b>${esc(x.title || '')}</b><p>${esc(x.body || '')}</p></div>`).join('')}
        ${a.focus ? `<div class="inp-tip">${I.target}<div><b>Focus:</b> ${esc(a.focus)}</div></div>` : ''}${a.ayah?.text ? `<p class="inp-mut small">${esc(a.ayah.text)} ${a.ayah.ref ? '— ' + esc(a.ayah.ref) : ''}</p>` : ''}
        <small class="inp-mut">AI-generated from your stats; refreshed once a day.</small>`;
    } catch (e) { if (alive && $('#inpAi', p)) box.innerHTML = `<div class="inp-h">${I.sparkle} Weekly reflection from Alim</div><p class="inp-mut">Not available right now. Your numbers below are still up to date.</p>`; }
  }

  async function load() {
    try { const r = await api('/insights-pro?days=' + days); if (!alive) return; d = r; paint(); }
    catch (e) { if (days === 90) { days = 30; LS.set('inp.days', 30); return load(); } if (alive) p.innerHTML = `<div class="empty"><div class="big">${I.alert}</div>${esc(e.message)}</div>`; }
  }
  $('#inpRef')?.addEventListener('click', () => { load().then(() => loadAi(true)); });
  await load();
}
