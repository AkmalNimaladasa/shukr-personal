// Tahajjud (/tahajjud, /tahajjud/guide, /tahajjud/buddies). Every source below was checked against the
// fawazahmed0 hadith/quran API (book + number + grade) before being added. Weak (da‘if) reports are not used.
import { $, $$, esc, I, api, toast, shell, sheet, confirmSheet, computeTimes, state, fmtTime, onCleanup } from '../core.js';

const SRC = {
  descends: 'Sahih al-Bukhari 1145 · Sahih Muslim 758',
  hour: 'Sahih Muslim 757',
  best: 'Sunan an-Nasa’i 1614 (sahih) · Sahih Muslim 1163',
  closest: 'Jami‘ at-Tirmidhi 3579 (sahih)',
  dua: 'Jami‘ at-Tirmidhi 3499 (hasan)',
  chambers: 'Jami‘ at-Tirmidhi 1984 (hasan)',
  salam: 'Jami‘ at-Tirmidhi 2485 · Sunan Ibn Majah 1334 (sahih)',
  couple: 'Sunan Abi Dawud 1309 · Sunan Ibn Majah 1335 (sahih)',
  sprinkle: 'Sunan Abi Dawud 1308 · Sunan an-Nasa’i 1610 (hasan sahih)',
  intend: 'Sunan an-Nasa’i 1787 · Sunan Ibn Majah 1344 (sahih)',
  knots: 'Sahih al-Bukhari 1142',
  dawud: 'Sahih al-Bukhari 1131',
  eleven: 'Sahih al-Bukhari 1147',
  twobytwo: 'Sahih al-Bukhari 990',
  witr: 'Sahih al-Bukhari 998',
  wake: 'Sahih al-Bukhari 1154',
  opening: 'Sahih al-Bukhari 1120',
  verses: 'Sunan Abi Dawud 1398 (sahih)',
  distress: 'Sunan Abi Dawud 1319 (hasan)',
};
// [title, text, source]
const WHY = {
  jannah: [
    ['Rooms in Jannah you can see through', '“In Paradise there are chambers whose outside can be seen from inside and inside from outside.” Asked who they are for, he ﷺ said: “For those who speak well, feed others, fast regularly and pray at night while people sleep.”', SRC.chambers],
    ['Enter Jannah in peace', 'The first words Abdullah ibn Salam heard from the Prophet ﷺ in Madinah: “Spread salam, feed people, and pray at night while people are asleep — you will enter Paradise in peace.”', SRC.salam],
    ['A reward no one can imagine', '“Their sides forsake their beds; they call on their Lord in fear and hope… No soul knows what delight is kept hidden for them as a reward for what they used to do.”', 'Qur’an 32:16–17'],
    ['A praised station', '“And rise at night, praying as an extra for you; perhaps your Lord will raise you to a praised station.”', 'Qur’an 17:79'],
    ['The people of the night', 'Allah describes the people of Jannah: “They used to sleep but little of the night, and before dawn they would seek forgiveness.”', 'Qur’an 51:17–18'],
  ],
  wealth: [
    ['Ask in the hour that is always answered', '“There is an hour in the night in which no Muslim asks Allah for any good of this world or the next except that He gives it to him — and that is every night.” Ask for halal provision, a job, a debt cleared.', SRC.hour],
    ['Allah asks: who wants to be given?', '“Our Lord descends every night to the lowest heaven when the last third remains, saying: Who is calling Me, that I may answer? Who is asking Me, that I may give him? Who is seeking forgiveness, that I may forgive him?”', SRC.descends],
    ['Istighfar before dawn opens provision', 'Tahajjud is the time of istighfar (Qur’an 3:17, 51:18). Nuh عليه السلام said: “Seek your Lord’s forgiveness… He will send rain upon you in abundance and give you wealth and children, and gardens and rivers.”', 'Qur’an 71:10–12'],
    ['The most likely du‘a to be heard', 'Asked which du‘a is most heard, he ﷺ said: “In the last part of the night, and after the obligatory prayers.”', SRC.dua],
    ['Honest note', 'Tahajjud is not a transaction. Work hard, earn halal, and ask Allah at night — He provides “from where you do not expect” (Qur’an 65:2–3) in the way that is best for you.', ''],
  ],
  relationships: [
    ['Wake each other — Allah’s mercy on you both', '“May Allah have mercy on a man who gets up at night and prays and wakes his wife… and may Allah have mercy on a woman who gets up at night and prays and wakes her husband.”', SRC.sprinkle],
    ['Pray two rak‘ahs together', '“If a man wakes his wife at night and they both pray two rak‘ahs together, they are written among the men and women who remember Allah much.”', SRC.couple],
    ['Pray for the people you love', 'The night is when du‘a is most answered. Name your parents, spouse, children and friends — and the person you’re struggling with. Ask for love, mercy and healing between you.', SRC.descends],
    ['Bring your worries to Allah first', '“Whenever something distressed the Prophet ﷺ, he prayed.” Before you text in anger, stand at night and talk to Allah.', SRC.distress],
    ['Good company keeps you going', 'Tahajjud buddies are friends who wake and remind each other — the same spirit as the couple in the hadith above.', ''],
  ],
  heart: [
    ['Best prayer after the obligatory', '“The best prayer after the obligatory prayers is the prayer at night.”', SRC.best],
    ['Closest to Allah', '“The closest the Lord is to His servant is in the last part of the night. If you can be among those who remember Allah at that hour, then do so.”', SRC.closest],
    ['Words that land', '“Indeed, worship at night is more impactful and better for recitation.”', 'Qur’an 73:6'],
    ['Untie Shaytan’s three knots', 'Shaytan ties three knots while you sleep. Remember Allah when you wake — one is untied; make wudu — the second; pray — the third, and you wake “energetic and in good spirits”.', SRC.knots],
  ],
};
const HOW = [
  ['When', 'Any time after Isha until Fajr, ideally after some sleep. The last third of the night is best — Shukr calculates it for your location.'],
  ['How many', 'Pray in twos: “two rak‘ahs, then two” (' + SRC.twobytwo + '). The Prophet ﷺ usually prayed eleven including witr (' + SRC.eleven + '). Even two rak‘ahs count.'],
  ['End with witr', '“Make witr your last prayer at night.” (' + SRC.witr + ') If you prayed witr after Isha, you can still pray Tahajjud in twos — just don’t repeat witr.'],
  ['Start small', '“Whoever prays at night with ten verses is not written among the heedless.” (' + SRC.verses + ') Short surahs are fine.'],
  ['When you wake', 'Say: “Lā ilāha illallāhu waḥdahu lā sharīka lah, lahul-mulku wa lahul-ḥamd, wa huwa ‘alā kulli shay’in qadīr. Al-ḥamdu lillāh, wa subḥānallāh, wa lā ilāha illallāh, wallāhu akbar, wa lā ḥawla wa lā quwwata illā billāh” — then ask; it is answered, and if you pray, your prayer is accepted. (' + SRC.wake + ')'],
  ['If you oversleep', '“Whoever goes to bed intending to pray at night but sleep overcomes him until morning, what he intended is written for him, and his sleep is charity from his Lord.” (' + SRC.intend + ')'],
];
const TIPS = ['Sleep early — right after Isha if you can.', 'Make your intention and set an alarm before sleeping.', 'Have a light dinner; heavy meals make waking hard.', 'Take a short afternoon nap (qaylulah).', 'Keep water by your bed and splash your face on waking.', 'Ask a Tahajjud buddy to wake you.'];

function nightTimes() {
  const s = state.user?.settings || {}; if (s.lat == null) return null;
  try { const now = new Date(); const t0 = computeTimes(s, new Date(now.getTime() - (now.getHours() < 12 ? 864e5 : 0))); const t1 = computeTimes(s, new Date(now.getTime() + (now.getHours() < 12 ? 0 : 864e5)));
    const m = +new Date(t0.maghrib), f = +new Date(t1.fajr); return { maghrib: m, fajr: f, third: m + (f - m) * 2 / 3, half: m + (f - m) / 2 }; } catch { return null; }
}
const t = ms => fmtTime ? fmtTime(new Date(ms)) : new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export async function viewTahajjud() {
  const p = shell('Tahajjud', { back: '/today' });
  const n = nightTimes();
  let d = null; try { d = await api('/tahajjud'); } catch {}
  const me = d?.me || { prayed: false, streak: 0, last30: 0 };
  const active = (d?.buddies || []).filter(b => b.status === 'active'), up = active.filter(b => b.prayed).length;
  p.innerHTML = `
    <div class="thj-hero"><div class="thj-stars"></div><small>The night prayer</small><h2>Stand while the world sleeps</h2>
      ${n ? `<div class="thj-win"><div><span>Last third begins</span><b>${t(n.third)}</b></div><div><span>Fajr</span><b>${t(n.fajr)}</b></div></div>` : `<a class="thj-set" href="#/prayer">Set your location to see tonight’s best time</a>`}
      <button class="thj-check ${me.prayed ? 'done' : ''} ${!me.prayed && d?.window && !d.window.open ? 'thj-lock' : ''}" id="thjCheck" ${!me.prayed && d?.window && !d.window.open ? 'aria-disabled="true"' : ''}>${me.prayed ? `${I.check} You prayed Tahajjud tonight` : d?.window && !d.window.open ? `${I.moon} Opens after Isha${d.window.opensAt ? ' · ' + t(Date.parse(d.window.opensAt)) : ''}` : `${I.moon} I prayed Tahajjud`}</button>
      <div class="thj-stats"><div><b>${me.streak}</b><span>night streak</span></div><div><b>${me.last30}</b><span>of last 30 nights</span></div><div><b>${active.length ? `${up}/${active.length}` : '0'}</b><span>buddies up</span></div></div></div>
    <div class="thj-menu">
      <a href="#/tahajjud/buddies" class="thj-item thj-bud"><span>${I.users}</span><div class="grow"><b>Tahajjud buddies</b><small>${active.length ? `${active.length} buddies · wake and remind each other` : 'Add friends to wake and remind each other'}</small></div>${(d?.buddies || []).some(b => b.incoming) ? '<em class="thj-dot">New</em>' : ''}${I.chevron}</a>
      <a href="#/tahajjud/guide?tab=jannah" class="thj-item"><span style="--c:#10B981">${I.sparkle}</span><div class="grow"><b>Tahajjud for Jannah</b><small>Rooms of light and a reward no one can imagine</small></div>${I.chevron}</a>
      <a href="#/tahajjud/guide?tab=wealth" class="thj-item"><span style="--c:#F59E0B">${I.wallet}</span><div class="grow"><b>Tahajjud for provision & wealth</b><small>The hour every request is answered</small></div>${I.chevron}</a>
      <a href="#/tahajjud/guide?tab=relationships" class="thj-item"><span style="--c:#EC4899">${I.heart}</span><div class="grow"><b>Tahajjud for relationships</b><small>Wake your spouse, pray for those you love</small></div>${I.chevron}</a>
      <a href="#/tahajjud/guide?tab=heart" class="thj-item"><span style="--c:#6366F1">${I.moon}</span><div class="grow"><b>Why it changes you</b><small>The best prayer after the obligatory</small></div>${I.chevron}</a>
      <a href="#/tahajjud/guide?tab=how" class="thj-item"><span style="--c:#0EA5E9">${I.book}</span><div class="grow"><b>How to pray Tahajjud</b><small>When, how many, witr, what to say on waking</small></div>${I.chevron}</a>
      <a href="#/settings" class="thj-item"><span style="--c:#64748B">${I.alarm || I.clock}</span><div class="grow"><b>Tahajjud alarm</b><small>Settings → Reminders → Tahajjud</small></div>${I.chevron}</a>
    </div>`;
  $('#thjCheck', p).onclick = async () => {
    if (me.prayed) { if (!(await confirmSheet('Undo tonight’s check-in?', 'Only do this if you tapped by mistake.', 'Undo', true))) return; await api('/tahajjud/checkin', { body: { undo: true } }); return viewTahajjud(); }
    if (d?.window && !d.window.open) return toast('Tahajjud is the night prayer. You can log it after Isha' + (d.window.opensAt ? ' (' + t(Date.parse(d.window.opensAt)) + ')' : '') + '.');
    sheet(`<h3>${I.moon} Alhamdulillah!</h3><p class="muted">How many rak‘ahs did you pray? (optional)</p><div class="thj-rk">${[2, 4, 6, 8, 11].map(k => `<button class="chip" data-rk="${k}">${k}</button>`).join('')}</div><button class="btn accent block" id="thjSave" style="margin-top:12px">Save</button>`, (el, close) => {
      let rk = null; $$('[data-rk]', el).forEach(b => b.onclick = () => { rk = +b.dataset.rk; $$('[data-rk]', el).forEach(x => x.classList.toggle('on', x === b)); });
      $('#thjSave', el).onclick = async () => { try { const r = await api('/tahajjud/checkin', { body: { rakahs: rk } }); toast(`May Allah accept it 🤍 ${r.streak > 1 ? r.streak + '-night streak' : ''}`); close(); viewTahajjud(); } catch (e) { toast(e.message); } };
    });
  };
}

export function viewTahajjudGuide(query = {}) {
  const tab = ['jannah', 'wealth', 'relationships', 'heart', 'how'].includes(query.tab) ? query.tab : 'jannah';
  const p = shell('Tahajjud', { back: '/tahajjud' });
  const TABS = [['jannah', 'Jannah'], ['wealth', 'Provision'], ['relationships', 'Relationships'], ['heart', 'Heart'], ['how', 'How to pray']];
  const card = ([h, txt, src]) => `<div class="thj-card"><b>${esc(h)}</b><p>${esc(txt)}</p>${src ? `<small>${esc(src)}</small>` : ''}</div>`;
  const body = tab === 'how' ? `${HOW.map(([h, x]) => card([h, x, ''])).join('')}<h3 class="thj-h">Tips for waking up</h3><ul class="thj-tips">${TIPS.map(x => `<li>${I.check}<span>${esc(x)}</span></li>`).join('')}</ul>
      <div class="thj-card"><b>The Prophet’s ﷺ opening du‘a</b><p>He ﷺ began Tahajjud with: “Allāhumma lakal-ḥamd, anta qayyimus-samāwāti wal-arḍi wa man fīhinn…” — “O Allah, all praise is Yours; You are the Sustainer of the heavens and the earth and all in them…”</p><small>${SRC.opening}</small></div>
      <div class="thj-card"><b>The most beloved night prayer</b><p>“The most beloved prayer to Allah is that of Dawud: he slept half the night, prayed a third, and slept a sixth.”</p><small>${SRC.dawud}</small></div>`
    : WHY[tab].map(card).join('');
  p.innerHTML = `<div class="chips thj-tabs">${TABS.map(([k, l]) => `<a class="chip ${k === tab ? 'on' : ''}" href="#/tahajjud/guide?tab=${k}">${l}</a>`).join('')}</div>${body}
    <a class="btn accent block" href="#/tahajjud/buddies" style="margin:16px 0 28px">${I.users} Find a Tahajjud buddy</a>`;
}

export async function viewBuddies() {
  const p = shell('Tahajjud buddies', { back: '/tahajjud' });
  p.innerHTML = '<div class="loading"><span class="spin"></span></div>';
  let alive = true; onCleanup(() => { alive = false; });
  const load = async () => {
    let d; try { d = await api('/tahajjud'); } catch (e) { p.innerHTML = `<div class="empty"><p>${esc(e.message)}</p></div>`; return; }
    if (!alive) return;
    const inc = d.buddies.filter(b => b.incoming), act = d.buddies.filter(b => b.status === 'active'), out = d.buddies.filter(b => b.status === 'pending' && !b.incoming);
    const av = u => u.avatar ? `<img class="thj-av" src="${esc(u.avatar)}" alt="">` : `<span class="thj-av">${esc((u.name || u.username || '?')[0].toUpperCase())}</span>`;
    p.innerHTML = `
      <div class="thj-code"><div class="grow"><small>Your buddy code</small><b>${esc(d.me.code)}</b><span>Share it — friends who enter it become your buddy straight away.</span></div><button class="btn accent sm" id="thjShare">${I.share} Share</button></div>
      <form class="thj-add" id="thjAdd"><input class="input" name="who" placeholder="Add by @username or code" autocomplete="off" maxlength="40"><button class="btn accent">Add</button></form>
      ${inc.length ? `<h3 class="thj-h">Requests</h3>${inc.map(b => `<div class="thj-row">${av(b.user)}<div class="grow"><b>${esc(b.user.name || b.user.username)}</b><small>wants to be your Tahajjud buddy</small></div><button class="btn accent sm" data-act="accept" data-id="${b.id}">Accept</button><button class="btn ghost sm" data-act="decline" data-id="${b.id}">${I.x}</button></div>`).join('')}` : ''}
      <h3 class="thj-h">Tonight</h3>
      ${act.length ? act.map(b => `<div class="thj-row ${b.prayed ? 'up' : ''}">${av(b.user)}<div class="grow"><b>${esc(b.user.name || b.user.username)}</b><small>${b.prayed ? '🌙 Prayed tonight' : 'Not yet'}${b.streak ? ` · ${b.streak}-night streak` : ''}</small></div>
          ${b.prayed ? `<span class="thj-ok">${I.check}</span>` : `<button class="btn soft sm" data-nudge="wake" data-id="${b.id}" title="Send a wake-up">${I.alarm || I.clock} Wake</button><button class="btn ghost sm" data-nudge="remind" data-id="${b.id}">Remind</button>`}
          <button class="thj-more" data-rm="${b.id}" aria-label="Remove">${I.x}</button></div>`).join('')
        : `<div class="empty thj-empty">${I.users}<p>No buddies yet. Share your code with a friend, spouse or sibling — you’ll be able to wake and remind each other.</p></div>`}
      ${out.length ? `<h3 class="thj-h">Waiting for them to accept</h3>${out.map(b => `<div class="thj-row">${av(b.user)}<div class="grow"><b>${esc(b.user.name || b.user.username)}</b><small>Invite sent</small></div><button class="btn ghost sm" data-act="remove" data-id="${b.id}">Cancel</button></div>`).join('')}` : ''}
      <div class="thj-card"><b>How buddies work</b><p>When you tap “I prayed”, your buddies who are still asleep get a gentle notification. “Wake” sends a wake-up push; “Remind” sends a reminder for tonight. When the last third of the night begins, Shukr tells you how many of your buddies are already up. Buddies only see whether you prayed — nothing else.</p><small>“May Allah have mercy on one who gets up at night and prays, and wakes [their family]…” — ${SRC.sprinkle}</small></div>`;
    $('#thjShare', p).onclick = async () => { const text = `Be my Tahajjud buddy on Shukr 🌙 Enter my code ${d.me.code} in Menu → Tahajjud → Tahajjud buddies. ${location.origin}`;
      if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } } try { await navigator.clipboard.writeText(text); toast('Invite copied'); } catch { prompt('Copy', text); } };
    $('#thjAdd', p).onsubmit = async e => { e.preventDefault(); const v = e.target.who.value.trim(); if (!v) return; try { const r = await api('/tahajjud/buddies', { body: { who: v } }); toast(r.status === 'active' ? 'You’re now Tahajjud buddies 🌙' : 'Invite sent'); load(); } catch (er) { toast(er.message); } };
    $$('[data-act]', p).forEach(b => b.onclick = async () => { try { await api(`/tahajjud/buddies/${b.dataset.id}/${b.dataset.act}`, { body: {} }); load(); } catch (e) { toast(e.message); } });
    $$('[data-rm]', p).forEach(b => b.onclick = async () => { if (!(await confirmSheet('Remove this buddy?', 'You’ll stop seeing each other’s Tahajjud check-ins.', 'Remove', true))) return; await api(`/tahajjud/buddies/${b.dataset.rm}/remove`, { body: {} }); load(); });
    $$('[data-nudge]', p).forEach(b => b.onclick = async () => { b.disabled = true; try { const r = await api(`/tahajjud/buddies/${b.dataset.id}/nudge`, { body: { kind: b.dataset.nudge } }); toast(r.delivered ? (b.dataset.nudge === 'wake' ? 'Wake-up sent 🌙' : 'Reminder sent') : 'Sent — they’ll see it when notifications are on'); } catch (e) { toast(e.message); } });
  };
  load();
}

export const routes = [
  [/^\/tahajjud$/, () => viewTahajjud(), 'tahajjud'],
  [/^\/tahajjud\/guide$/, (m, q) => viewTahajjudGuide({ tab: q?.get?.('tab') }), 'tahajjud'],
  [/^\/tahajjud\/buddies$/, () => viewBuddies(), 'tahajjud'],
];
