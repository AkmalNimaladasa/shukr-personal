// Jannah & Dunya: 6 pillars, daily ticks, verified hadith motivation. Route /lifeplan
import { $, $$, esc, I, api, toast, vibrate, shell, onCleanup } from '../core.js';

// Each pillar's "why" is a verified narration (checked against the hadith-api) or a Qur'an ayah.
const WHY = {
  deen: ['“The most beloved deeds to Allah are the most regular, even if few.”', 'Sahih al-Bukhari 6465'],
  body: ['“There are two blessings many people are cheated of: health and free time.”', 'Sahih al-Bukhari 6412'],
  mind: ['“Part of the excellence of a person’s Islam is leaving what does not concern him.”', 'Jami‘ at-Tirmidhi 2317 (sahih)'],
  family: ['Asked who most deserves good companionship, he ﷺ said: “Your mother” — three times — “then your father.”', 'Sahih al-Bukhari 5971'],
  ummah: ['“None of you truly believes until he loves for his brother what he loves for himself.”', 'Sahih al-Bukhari 13'],
  work: ['“No one has eaten better food than what he earned with his own hands.”', 'Sahih al-Bukhari 2072'],
};
const COL = { deen: '#0F766E', body: '#E11D48', mind: '#7C3AED', family: '#F59E0B', ummah: '#2563EB', work: '#059669' };
const ICO = { deen: 'mosque', body: 'heart', mind: 'brain', family: 'home', ummah: 'users', work: 'briefcase' };

export async function viewLifePlan() {
  const p = shell('Jannah & Dunya', { back: '/today' });
  p.innerHTML = '<div class="loading"><span class="spin"></span></div>';
  let alive = true; onCleanup(() => { alive = false; });
  let d; try { d = await api('/lifeplan'); } catch (e) { p.innerHTML = `<div class="empty"><p>${esc(e.message)}</p></div>`; return; }
  if (!alive) return;
  const paint = () => {
    const done = new Set(d.done); const keys = Object.keys(d.pillars);
    const total = keys.reduce((n, k) => n + d.pillars[k].items.length, 0), got = keys.reduce((n, k) => n + d.pillars[k].items.filter(i => done.has(i[0])).length, 0);
    const pct = Math.round(got / total * 100);
    const days = [...Array(7)].map((_, i) => { const dt = new Date(); dt.setDate(dt.getDate() - 6 + i); const key = dt.toLocaleDateString('en-CA'); const w = d.week.find(x => x.d === key); return { l: dt.toLocaleDateString(undefined, { weekday: 'narrow' }), n: w ? w.n : 0 }; });
    p.innerHTML = `
      <div class="lp-mercy"><b>Not even the Prophet ﷺ enters Jannah by his deeds alone</b><p>“None of you will enter Paradise by his deeds.” They said: “Not even you, O Messenger of Allah?” He said: “Not even me — unless Allah covers me with His favour and mercy. So be balanced and keep close to what is right.” <i>— Sahih al-Bukhari 5673</i></p><small>We act, and we hope in Allah’s mercy. These daily steps are how we ask for it.</small></div>
      <div class="lp-hero"><div class="lp-ring" style="--p:${pct}"><b>${pct}%</b><small>today</small></div>
        <div class="grow"><small>Today’s steps toward Jannah & a good dunya</small><h2>${got} of ${total} done</h2>
        <p>“Do good deeds properly, sincerely and moderately… the most beloved deed to Allah is the most regular, even if small.” <i>— Sahih al-Bukhari 6464</i></p></div></div>
      <div class="lp-week">${days.map(x => `<div><i style="height:${Math.min(100, x.n * 6) + 6}%"></i><small>${x.l}</small></div>`).join('')}</div>
      ${keys.map(k => { const P = d.pillars[k], n = P.items.filter(i => done.has(i[0])).length; return `
      <section class="lp-p" style="--c:${COL[k]}"><header><span class="lp-ic">${I[ICO[k]] || I.star}</span><b>${esc(P.t)}</b><span class="lp-n">${n}/${P.items.length}</span></header>
        ${P.items.map(([id, label, auto]) => `<button class="lp-it ${done.has(id) ? 'on' : ''}" data-it="${id}" ${auto ? 'data-auto="1"' : ''}><span class="lp-tk">${done.has(id) ? I.check : ''}</span><span class="grow">${esc(label)}${auto ? `<small>${id === 'fard5' ? `${d.prayers}/5 logged — tick prayers in the prayer tracker` : 'Counts automatically when you log Qur’an reading'}</small>` : ''}</span></button>`).join('')}
        <p class="lp-why">${esc(WHY[k][0])} <i>— ${esc(WHY[k][1])}</i></p></section>`; }).join('')}
      <p class="faint small" style="text-align:center;margin:14px 0 28px">Small, consistent steps. Resets every day.</p>`;
    $$('[data-it]', p).forEach(b => b.onclick = async () => {
      const id = b.dataset.it;
      if (b.dataset.auto) { location.hash = id === 'fard5' ? '#/prayer?quick=1' : '#/quran'; return; }
      const on = !done.has(id); vibrate(on ? [10, 30, 10] : 8);
      d.done = on ? [...d.done, id] : d.done.filter(x => x !== id); paint();
      try { const r = await api('/lifeplan/tick', { body: { item: id, on } }); d.done = r.done; const wk = d.week.find(x => x.d === new Date().toLocaleDateString('en-CA')); if (wk) wk.n += on ? 1 : -1; else if (on) d.week.push({ d: new Date().toLocaleDateString('en-CA'), n: 1 }); if (alive) paint(); }
      catch (e) { toast(e.message); }
    });
  };
  paint();
}
export const routes = [[/^\/lifeplan$/, () => viewLifePlan(), 'lifeplan']];
