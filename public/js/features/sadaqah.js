// Sadaqah (/sadaqah, /sadaqah/palestine, /sadaqah/charity, /sadaqah/gift).
// Every hadith below was checked against the fawazahmed0 hadith-api (book + number; Tirmidhi grades from the API).
// Ayat are from the bundled Clear Quran text. Charity links go straight to each charity's own site: Shukr takes nothing.
import { $, $$, esc, escAttr, I, api, toast, shell, state } from '../core.js';
import { checkout } from '../views-money.js';

const VIRTUES = [
  ['Allah grows it like a mountain', '“If one gives in charity what equals one date-fruit from honestly earned money… Allah takes it in His right hand and then enlarges its reward… so much so that it becomes as big as a mountain.”', 'Sahih al-Bukhari 1410'],
  ['Even half a date', '“Save yourself from the Fire even by giving half a date-fruit in charity.”', 'Sahih al-Bukhari 1417'],
  ['Seven hundred times over', '“The parable of those who spend their wealth in Allah’s way is that of a grain that produces seven spikes; in each spike is a hundred grains. Allah multiplies for whom He wills.”', 'Qur’an 2:261'],
  ['The angels pray for the giver', '“Every day two angels come down; one says: O Allah, compensate every person who spends in Your cause.”', 'Sahih al-Bukhari 1442'],
  ['It keeps going after you', '“When a man dies, his deeds come to an end except for three: a continuing charity, knowledge that benefits, or a righteous child who prays for him.”', 'Sahih Muslim 1631'],
];
const FREE = ['Smiling at your brother', 'Guiding someone who is lost', 'Helping someone who can’t see well', 'Removing a stone, thorn or bone from the road', 'Pouring water from your bucket into your brother’s'];

// Palestine: well-known registered organisations working in Gaza and the West Bank. Links open their own pages.
const PAL = [
  ['Islamic Relief Worldwide', 'Food, water, medical aid and shelter in Gaza', 'https://islamic-relief.org/appeals/palestine-emergency-appeal/', 'Worldwide'],
  ['UNRWA', 'UN agency for Palestine refugees: food, health, shelter, schools', 'https://donate.unrwa.org/', 'United Nations'],
  ['Medical Aid for Palestinians', 'Doctors, medicines and emergency care', 'https://www.map.org.uk/', 'UK'],
  ['Palestine Children’s Relief Fund', 'Medical care and surgery for children', 'https://www.pcrf.net/', 'USA'],
  ['Anera', 'Food, clean water and medical supplies in Gaza', 'https://www.anera.org/where-we-work/gaza/', 'USA'],
  ['UNICEF', 'Water, nutrition and protection for children in Gaza', 'https://www.unicef.org/emergencies/children-gaza-need-lifesaving-support', 'United Nations'],
  ['Doctors Without Borders (MSF)', 'Emergency surgery and field hospitals', 'https://www.msf.org/palestine', 'Worldwide'],
  ['World Food Programme', 'Emergency food parcels and bread', 'https://www.wfp.org/countries/palestine', 'United Nations'],
];
// More charities, grouped.
const CHAR = [
  ['muslim', 'Islamic Relief Worldwide', 'Emergencies, orphans, water, Qurbani, zakat', 'https://www.islamicrelief.org/'],
  ['muslim', 'Muslim Hands', 'Schools, water wells, orphan sponsorship', 'https://muslimhands.org.uk/'],
  ['muslim', 'Penny Appeal', 'Small, regular giving: water, food, orphans', 'https://pennyappeal.org/'],
  ['muslim', 'Human Appeal', 'Emergency relief, health, orphans', 'https://humanappeal.org.uk/'],
  ['zakat', 'National Zakat Foundation (UK)', 'Zakat given to people in need in the UK', 'https://nzf.org.uk/'],
  ['zakat', 'Zakat Foundation of America', 'Zakat and sadaqah, worldwide projects', 'https://www.zakat.org/'],
  ['zakat', 'ICNA Relief (USA)', 'Food pantries, shelters and disaster relief in the US', 'https://icnarelief.org/'],
  ['world', 'UNICEF', 'Children in emergencies worldwide', 'https://www.unicef.org/'],
  ['world', 'Doctors Without Borders (MSF)', 'Medical care in war and disaster zones', 'https://www.msf.org/'],
  ['world', 'International Committee of the Red Cross', 'Help for people caught up in war', 'https://www.icrc.org/'],
  ['world', 'World Food Programme', 'Food in famines and emergencies', 'https://www.wfp.org/'],
  ['water', 'charity: water', 'Clean water projects, 100% of public donations fund water', 'https://www.charitywater.org/'],
];
const CATS = [['all', 'All'], ['muslim', 'Muslim relief'], ['zakat', 'Zakat'], ['world', 'Humanitarian'], ['water', 'Water']];
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const ext = (name, sub, url, tag) => `<a class="sdq-org" href="${escAttr(url)}" target="_blank" rel="noopener noreferrer"><span class="sdq-org-ic">${esc(name[0])}</span><div class="grow"><b>${esc(name)}</b><small>${esc(sub)}</small><em>${esc(host(url))}${tag ? ' · ' + esc(tag) : ''}</em></div>${I.external || I.chevron}</a>`;
const honest = `<p class="sdq-fine">${I.info}<span>Links open each charity’s own website. Shukr takes no cut and isn’t paid by them. Check a charity is registered in your country, and whether it accepts zakat, before you give.</span></p>`;

export function viewSadaqah() {
  const p = shell('Sadaqah', { back: '/today' });
  p.innerHTML = `
    <div class="sdq-hero"><small>Give for the sake of Allah</small><h2>Charity never shrinks wealth</h2><p>“Charity does not decrease wealth.” <span>Sahih Muslim 2588</span></p></div>
    <div class="sdq-menu">
      <a href="#/sadaqah/palestine" class="sdq-item"><span style="--c:#15803D">${I.heart}</span><div class="grow"><b>Palestine</b><small>Trusted charities for Gaza, and a du‘a for its people</small></div>${I.chevron}</a>
      <a href="#/sadaqah/charity" class="sdq-item"><span style="--c:#0EA5E9">${I.globe}</span><div class="grow"><b>Charity</b><small>More charities: relief, zakat, water, orphans</small></div>${I.chevron}</a>
      <a href="#/sadaqah/gift" class="sdq-item"><span style="--c:#D97706">${I.gift}</span><div class="grow"><b>Gift Shukr to a friend</b><small>Give Premium, or share Shukr for free</small></div>${I.chevron}</a>
      <a href="#/zakat" class="sdq-item"><span style="--c:#64748B">${I.coin}</span><div class="grow"><b>Zakat calculator</b><small>Work out what you owe this year</small></div>${I.chevron}</a>
    </div>
    <h3 class="sdq-h">Why give</h3>
    ${VIRTUES.map(([t, x, s]) => `<div class="sdq-card"><b>${esc(t)}</b><p>${esc(x)}</p><small>${esc(s)}</small></div>`).join('')}
    <h3 class="sdq-h">Sadaqah that costs nothing</h3>
    <div class="sdq-card"><ul class="sdq-free">${FREE.map(f => `<li>${I.check}<span>${esc(f)}</span></li>`).join('')}</ul><small>Each of these is charity: Jami‘ at-Tirmidhi 1956 (sahih)</small></div>`;
}

export function viewPalestine() {
  const p = shell('Palestine', { back: '/sadaqah' });
  p.innerHTML = `
    <div class="sdq-hero sdq-hpal"><small>Al-Aqsa · Gaza · the West Bank</small><h2>Stand with Palestine</h2><p>“The believers in their mutual love, mercy and kindness are like one body: when one limb aches, the whole body responds with sleeplessness and fever.” <span>Sahih Muslim 2586 · Sahih al-Bukhari 6011</span></p></div>
    <h3 class="sdq-h">Give to trusted charities</h3>
    <div class="sdq-list">${PAL.map(([n, s, u, t]) => ext(n, s, u, t)).join('')}</div>
    ${honest}
    <h3 class="sdq-h">A du‘a for them</h3>
    <div class="sdq-card sdq-dua"><p class="sdq-ar" lang="ar" dir="rtl">رَبَّنَآ أَفْرِغْ عَلَيْنَا صَبْرًۭا وَثَبِّتْ أَقْدَامَنَا وَٱنصُرْنَا عَلَى ٱلْقَوْمِ ٱلْكَٰفِرِينَ</p><p>“Our Lord, pour down patience on us, and strengthen our foothold, and support us against the faithless people.”</p><small>Qur’an 2:250</small></div>
    <h3 class="sdq-h">The blessed land</h3>
    <div class="sdq-card"><p>“Glory to Him who journeyed His servant by night, from the Sacred Mosque, to the Farthest Mosque, whose precincts We have blessed…”</p><small>Qur’an 17:1</small></div>
    <h3 class="sdq-h">Other ways to help</h3>
    <div class="sdq-card"><ul class="sdq-free">
      <li>${I.check}<span>Make du‘a for them, especially in the last third of the night and after the obligatory prayers.</span></li>
      <li>${I.check}<span>Give regularly, even a little. “The most beloved deeds to Allah are the most consistent, even if small.”</span></li>
      <li>${I.check}<span>Share a charity link with family and friends. Whoever leads to good gets a reward like the one who does it.</span></li>
    </ul><small>Sahih al-Bukhari 6464 · Jami‘ at-Tirmidhi 2670 (hasan sahih)</small></div>
    <button class="btn accent block" id="sdqShareP">${I.share} Share these charities</button>`;
  $('#sdqShareP', p).onclick = () => share(`Help the people of Gaza: trusted charities and a du‘a, on Shukr. ${location.origin}/#/sadaqah/palestine`);
}

export function viewCharity(qs) {
  const p = shell('Charity', { back: '/sadaqah' });
  let cat = CATS.some(c => c[0] === qs?.get?.('cat')) ? qs.get('cat') : 'all';
  const draw = () => {
    p.innerHTML = `
      <div class="sdq-hero sdq-hchar"><small>Sadaqah · zakat · relief</small><h2>Give where it’s needed</h2><p>“You will not attain virtuous conduct until you give of what you cherish.” <span>Qur’an 3:92</span></p></div>
      <div class="sdq-chips">${CATS.map(([k, l]) => `<button class="chip ${k === cat ? 'on' : ''}" data-cat="${k}">${esc(l)}</button>`).join('')}</div>
      <div class="sdq-list">${CHAR.filter(c => cat === 'all' || c[0] === cat).map(([, n, s, u]) => ext(n, s, u)).join('')}</div>
      <a href="#/sadaqah/palestine" class="sdq-item" style="margin-top:10px"><span style="--c:#15803D">${I.heart}</span><div class="grow"><b>Palestine appeals</b><small>Charities working in Gaza right now</small></div>${I.chevron}</a>
      ${honest}
      <div class="sdq-card"><b>Give it in secret, or openly</b><p>“Those who spend their wealth by night and day, privately and publicly, will receive their reward from their Lord. They have nothing to fear, nor shall they grieve.”</p><small>Qur’an 2:274</small></div>`;
    $$('[data-cat]', p).forEach(b => b.onclick = () => { cat = b.dataset.cat; draw(); });
  };
  draw();
}

async function share(text) {
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Copied to share'); } catch { prompt('Copy', text); }
}

export function viewGift(qs) {
  const p = shell('Gift Shukr', { back: '/sadaqah' });
  let alive = true; const off = () => { alive = false; window.removeEventListener('hashchange', off); }; window.addEventListener('hashchange', off);
  let kind = 'year';
  const pre = (qs?.get?.('code') || '').slice(0, 20);
  const load = async () => {
    let d, ref = null;
    try { [d, ref] = await Promise.all([api('/sadaqah/gifts'), api('/referrals').catch(() => null)]); } catch (e) { if (alive) p.innerHTML = `<div class="empty"><p>${esc(e.message)}</p></div>`; return; }
    if (!alive) return;
    const o = d.options, perMo = (o.year.usd / 12).toFixed(2);
    const invite = ref?.code ? `${location.origin}/?ref=${encodeURIComponent(ref.code)}` : location.origin;
    p.innerHTML = `
      <div class="sdq-hero sdq-hgift"><small>The gift of a good habit</small><h2>Gift Shukr to a friend</h2><p>“Whoever leads to good is like the one who does it.” <span>Jami‘ at-Tirmidhi 2670</span></p></div>
      <div class="sdq-card sdq-redeem"><b>Got a gift code?</b><form id="sdqRed" class="sdq-row"><input class="input" name="code" placeholder="GIFT-XXXX-XXXX" maxlength="20" autocomplete="off" autocapitalize="characters" value="${escAttr(pre)}"><button class="btn accent">Open gift</button></form></div>
      <div class="sdq-buyblk"><h3 class="sdq-h">Give Shukr Premium</h3>
      <div class="sdq-buy">
        <div class="sdq-opts">
          <button class="sdq-opt ${kind === 'year' ? 'on' : ''}" data-k="year"><b>1 year</b><span>$${o.year.usd}</span><small>$${perMo}/month</small></button>
          <button class="sdq-opt ${kind === 'month' ? 'on' : ''}" data-k="month"><b>1 month</b><span>$${o.month.usd}</span><small>one month</small></button>
        </div>
        <input class="input" id="sdqTo" placeholder="Friend’s name (optional)" maxlength="60">
        <textarea class="input" id="sdqMsg" rows="2" placeholder="A short message (optional)" maxlength="280"></textarea>
        <button class="btn accent block" id="sdqGo">${I.gift} Buy gift</button>
        <p class="sdq-fine">${I.info}<span>You get a code to send your friend. It never renews, and nobody’s card is charged again. A gift isn’t zakat.</span></p>
      </div></div>
      ${d.gifts.length ? `<h3 class="sdq-h">Gifts you’ve bought</h3>${d.gifts.map(g => `<div class="sdq-gift ${g.status}"><div class="grow"><b>${g.kind === 'year' ? '1 year' : '1 month'} of Premium${g.toName ? ' for ' + esc(g.toName) : ''}</b><small>${g.status === 'redeemed' ? 'Opened by your friend' : esc(g.code)}</small></div>${g.status === 'ready' ? `<button class="btn soft sm" data-send="${escAttr(g.code)}" data-to="${escAttr(g.toName || '')}" data-msg="${escAttr(g.message || '')}">${I.share} Send</button>` : `<span class="sdq-ok">${I.check}</span>`}</div>`).join('')}` : ''}
      ${d.received.length ? `<h3 class="sdq-h">Gifts you’ve received</h3>${d.received.map(g => `<div class="sdq-gift"><div class="grow"><b>${g.kind === 'year' ? '1 year' : '1 month'} of Premium from ${esc(g.from || 'a friend')}</b>${g.message ? `<small>“${esc(g.message)}”</small>` : ''}</div></div>`).join('')}` : ''}
      <h3 class="sdq-h">Or share Shukr for free</h3>
      <div class="sdq-card"><p>Prayer times, the tracker, Qur’an and adhan are free forever. Send your invite link: every prayer they track because of you is a good you led them to.</p>
        <button class="btn accent block" id="sdqInv" style="margin-top:10px">${I.share} Share my invite link</button></div>`;
    $$('[data-k]', p).forEach(b => b.onclick = () => { kind = b.dataset.k; $$('[data-k]', p).forEach(x => x.classList.toggle('on', x === b)); });
    $('#sdqGo', p).onclick = async e => { const b = e.currentTarget; b.disabled = true;
      try { checkout(await api('/sadaqah/gifts', { body: { kind, toName: $('#sdqTo', p).value, message: $('#sdqMsg', p).value } }), () => { toast('Gift ready. Tap Send to share the code.'); load(); }); } catch (er) { toast(er.message); } finally { b.disabled = false; } };
    $$('[data-send]', p).forEach(b => b.onclick = () => { const c = b.dataset.send, to = b.dataset.to, m = b.dataset.msg;
      share(`${to ? 'Assalamu alaykum ' + to + '! ' : ''}I’ve gifted you Shukr Premium.${m ? ' “' + m + '”' : ''} Open Shukr → Menu → Sadaqah → Gift Shukr and enter ${c}, or tap: ${location.origin}/#/sadaqah/gift?code=${c}`); });
    $('#sdqInv', p).onclick = () => share(`I use Shukr for prayer times, Qur’an and daily reminders. It’s free: ${invite}`);
    $('#sdqRed', p).onsubmit = async e => { e.preventDefault(); const code = e.target.code.value.trim(); if (!code) return;
      try { const g = await api('/sadaqah/gift/' + encodeURIComponent(code));
        if (g.mine) return toast('This is a gift you bought. Send it to your friend.');
        if (g.redeemed) return toast('This gift has already been used.');
        const r = await api('/sadaqah/redeem', { body: { code } });
        toast(`${g.from ? g.from + ' gifted you' : 'You’ve got'} ${r.period} of Shukr Premium`);
        if (state.user) state.user.premium = true; load();
      } catch (er) { toast(er.message); } };
  };
  p.innerHTML = '<div class="loading"><span class="spin"></span></div>';
  load();
}

export const routes = [
  [/^\/sadaqah$/, () => viewSadaqah(), 'sadaqah'],
  [/^\/sadaqah\/palestine$/, () => viewPalestine(), 'sadaqah'],
  [/^\/sadaqah\/charity$/, (m, q) => viewCharity(q), 'sadaqah'],
  [/^\/sadaqah\/gift$/, (m, q) => viewGift(q), 'sadaqah'],
];
