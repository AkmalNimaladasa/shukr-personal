// Ummah Connect (/ummah/connect): halaqah rooms, Question of the Day, Dua circle, Salah buddies, Meet the Ummah, meetups.
import { $, $$, esc, escAttr, I, api, state, shell, go, sheet, toast, every, loadingHTML, empty, confirmSheet } from '../core.js';

const TABS = [['rooms', 'Halaqah', 'chat'], ['qotd', 'Question', 'bulb'], ['dua', 'Dua circle', 'hands'], ['buddies', 'Salah buddies', 'mosque'], ['meet', 'Meet', 'users'], ['events', 'Meetups', 'cal']];
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };
const av = (u = {}) => `<span class="umc-av">${u.avatar && /^data:image\//.test(u.avatar) ? `<img src="${escAttr(u.avatar)}" alt="">` : esc(((u.name || u.username || '?')[0] || '?').toUpperCase())}</span>`;
const reportBtn = (kind, id, label = 'Report') => `<button class="umc-link" data-report-kind="${kind}" data-report-id="${escAttr(id)}" aria-label="${label}">${I.flag} <span>${label}</span></button>`;

async function genderSheet(after) {
  sheet(`<h3>Your Ummah Connect settings</h3><p class="muted small">Sisters-only and brothers-only spaces use this. It stays private to Ummah Connect.</p>
    <div class="seg" id="umcG"><button data-g="female">Sister</button><button data-g="male">Brother</button></div>
    <label class="umc-lbl">City (for your local room, buddies and meetups)</label><input class="input" id="umcCity" maxlength="60" placeholder="e.g. Birmingham">
    <button class="btn accent block" id="umcSave" style="margin-top:12px">Save</button>`, async (sh, close) => {
    let g = ''; try { const r = await api('/umc/me'); g = r.profile.gender; $('#umcCity', sh).value = r.profile.city || state.user?.settings?.city || ''; } catch {}
    const paint = () => $$('[data-g]', sh).forEach(b => b.classList.toggle('on', b.dataset.g === g)); paint();
    $$('[data-g]', sh).forEach(b => b.onclick = () => { g = b.dataset.g; paint(); });
    $('#umcSave', sh).onclick = async () => { try { await api('/umc/me', { method: 'PUT', body: { gender: g, city: $('#umcCity', sh).value } }); close(); toast('Saved'); after && after(); } catch (e) { toast(e.message); } };
  });
}

export async function viewConnect(query = {}) {
  const want = query && typeof query.get === 'function' ? query.get('tab') : query?.tab;
  const tab = TABS.some(t => t[0] === want) ? want : 'rooms';
  const p = shell('Ummah Connect', { back: '/ummah', right: `<button class="iconbtn" id="umcSet" aria-label="Settings">${I.settings}</button>` });
  p.innerHTML = `<div class="umc-hero"><b>Get talking, Ummah</b><span>Circles, du‘as and friends who pray with you.</span></div>
    <div class="umc-tabs" role="tablist">${TABS.map(([k, l, ic]) => `<button role="tab" class="${k === tab ? 'on' : ''}" data-tab="${k}" aria-selected="${k === tab}">${I[ic] || ''}<span>${l}</span></button>`).join('')}</div>
    <div id="umcBody">${loadingHTML()}</div>`;
  $('#umcSet')?.addEventListener('click', () => genderSheet(() => viewConnect({ tab })));
  $$('[data-tab]', p).forEach(b => b.onclick = () => go('/ummah/connect?tab=' + b.dataset.tab));
  const body = $('#umcBody', p);
  try { await ({ rooms, qotd, dua, buddies, meet, events })[tab](body, () => viewConnect({ tab })); }
  catch (e) { body.innerHTML = `<div class="empty small">${esc(e.message)}</div>`; }
}

// ---------- Rooms ----------
async function rooms(el, reload) {
  const d = await api('/umc/rooms');
  el.innerHTML = `${!d.profile.gender ? `<button class="umc-note" id="umcSetG">${I.info} Set whether you are a brother or sister to join Sisters / Brothers rooms.</button>` : ''}
    <div class="umc-list">${d.rooms.map(r => `<button class="umc-room ${r.locked ? 'locked' : ''}" data-room="${escAttr(r.id)}">
      <span class="umc-ri ${r.kind}">${r.kind === 'city' ? I.pin : r.gender ? I.users : I.chat}</span>
      <span class="umc-rm"><b>${esc(r.title)}</b><small>${esc(r.about || '')}</small></span>
      <span class="umc-on">${r.locked ? I.lock : `<i></i>${r.online}`}</span></button>`).join('')}</div>
    <form class="umc-row" id="umcCityF"><input class="input" name="city" maxlength="60" placeholder="Open a room for your city" value="${escAttr(d.profile.city ? '' : (state.user?.settings?.city || ''))}"><button class="btn accent">${I.plus}</button></form>`;
  $('#umcSetG', el)?.addEventListener('click', () => genderSheet(reload));
  $$('[data-room]', el).forEach(b => b.onclick = () => go('/ummah/connect/room/' + encodeURIComponent(b.dataset.room)));
  $('#umcCityF', el).onsubmit = async e => { e.preventDefault(); try { const r = await api('/umc/rooms', { body: { city: e.target.city.value } }); go('/ummah/connect/room/' + encodeURIComponent(r.room.id)); } catch (er) { toast(er.message); } };
}

export async function viewRoom(id) {
  const p = shell('Halaqah', { back: '/ummah/connect' });
  p.innerHTML = loadingHTML();
  let last = 0, room;
  try { const d = await api(`/umc/rooms/${encodeURIComponent(id)}/messages`); room = d.room; render(d); }
  catch (e) { p.innerHTML = empty('lock', esc(e.message), `<div style="margin-top:12px"><button class="btn accent" id="umcG">Settings</button></div>`); $('#umcG', p)?.addEventListener('click', () => genderSheet(() => viewRoom(id))); return; }
  function msgHTML(m) {
    return `<div class="umc-msg ${m.mine ? 'mine' : ''}" data-mid="${m.id}">${m.mine ? '' : av(m)}<div class="umc-bub">${m.mine ? '' : `<a class="umc-who" href="#/u/${escAttr(m.username)}">${esc(m.name)}</a>`}<div>${esc(m.body)}</div>
      <small>${ago(m.at)}${m.mine ? '' : ` · <button class="umc-link" data-report-kind="room" data-report-id="${escAttr(room.id + ':' + m.id)}">Report</button> · <button class="umc-link" data-mute="${m.userId}">Mute</button>`}</small></div></div>`;
  }
  function render(d) {
    const tt = $('#topbar .title'); if (tt) tt.textContent = d.room.title;
    p.innerHTML = `<div class="umc-chat"><div class="umc-pin">${I.pin}<span>${esc(d.room.pinned)}</span></div>
      <div class="umc-meta"><span><i class="umc-dot"></i><b id="umcOn">${d.online}</b> online</span><span>${I.clock} Slow mode ${d.room.slow}s</span>${reportBtn('room', d.room.id, 'Report room')}</div>
      <div class="umc-msgs" id="umcMsgs" aria-live="polite">${d.messages.length ? '' : `<div class="umc-empty">Be the first to say salaam.</div>`}</div>
      <form class="umc-send" id="umcSend"><input class="input" name="b" maxlength="500" placeholder="Say something kind…" autocomplete="off"><button class="btn accent" aria-label="Send">${I.send}</button></form></div>`;
    add(d.messages);
    $('#umcSend', p).onsubmit = async e => { e.preventDefault(); const inp = e.target.b, v = inp.value.trim(); if (!v) return; const btn = $('button', e.target); btn.disabled = true;
      try { await api(`/umc/rooms/${encodeURIComponent(id)}/messages`, { body: { body: v } }); inp.value = ''; await poll(); } catch (er) { toast(er.message); } finally { btn.disabled = false; } };
    p.addEventListener('click', async e => { const b = e.target.closest('[data-mute]'); if (!b) return;
      if (!(await confirmSheet('Mute this person?', 'You won’t see their messages in any room.', 'Mute'))) return;
      try { await api('/umc/mute/' + b.dataset.mute, { body: { on: true } }); $$(`[data-mute="${b.dataset.mute}"]`, p).forEach(x => x.closest('.umc-msg')?.remove()); toast('Muted'); } catch (er) { toast(er.message); } });
  }
  function add(list) {
    const box = $('#umcMsgs', p); if (!box || !list.length) return;
    $('.umc-empty', box)?.remove(); const near = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    box.insertAdjacentHTML('beforeend', list.filter(m => m.id > last).map(msgHTML).join('')); last = Math.max(last, ...list.map(m => m.id));
    if (near || last) box.scrollTop = box.scrollHeight;
  }
  async function poll() { try { const d = await api(`/umc/rooms/${encodeURIComponent(id)}/messages?after=${last}`); add(d.messages); const o = $('#umcOn', p); if (o) o.textContent = d.online; } catch {} }
  every(4000, () => { if (!document.hidden) poll(); });
}

// ---------- Question of the Day ----------
async function qotd(el, reload) {
  const d = await api('/umc/qotd');
  const ans = (a, child) => `<div class="umc-ans ${child ? 'child' : ''}">${av(a)}<div class="grow"><b>${esc(a.name)}</b> <small class="faint">${ago(a.at)}</small><p>${esc(a.body)}</p>
    <div class="umc-acts"><button class="umc-jzk ${a.jzkByMe ? 'on' : ''}" data-jzk="${a.id}">${a.jzkByMe ? I.heartFill : I.heart} JazakAllah <b>${a.jzk || ''}</b></button>
    ${child ? '' : `<button class="umc-link" data-reply="${a.id}">${I.chat} Reply</button>`}${a.mine ? '' : reportBtn('comment', 'umc-qotd:' + a.id)}</div></div></div>`;
  el.innerHTML = `<div class="umc-q"><small>${I.bulb} Question of the day</small><h2>${esc(d.prompt)}</h2><form id="umcAns" class="umc-row"><input class="input" name="b" maxlength="600" placeholder="Share your answer…"><button class="btn accent">${I.send}</button></form></div>
    <div class="umc-list">${d.answers.length ? d.answers.map(a => ans(a) + a.replies.map(r => ans(r, true)).join('')).join('') : '<div class="umc-empty">No answers yet — start the conversation.</div>'}</div>`;
  $('#umcAns', el).onsubmit = async e => { e.preventDefault(); try { await api('/umc/qotd/answers', { body: { body: e.target.b.value } }); reload(); } catch (er) { toast(er.message); } };
  $$('[data-jzk]', el).forEach(b => b.onclick = async () => { try { const r = await api(`/umc/qotd/answers/${b.dataset.jzk}/jzk`, { body: {} }); b.classList.toggle('on', r.on); b.innerHTML = `${r.on ? I.heartFill : I.heart} JazakAllah <b>${r.jzk || ''}</b>`; } catch (er) { toast(er.message); } });
  $$('[data-reply]', el).forEach(b => b.onclick = () => sheet(`<h3>Reply</h3><textarea class="input" id="umcR" maxlength="600" rows="3"></textarea><button class="btn accent block" id="umcRS" style="margin-top:10px">Reply</button>`, (sh, close) => {
    $('#umcRS', sh).onclick = async () => { try { await api('/umc/qotd/answers', { body: { body: $('#umcR', sh).value, parentId: +b.dataset.reply } }); close(); reload(); } catch (er) { toast(er.message); } }; }));
}

// ---------- Dua circle ----------
async function dua(el, reload) {
  const d = await api('/umc/duas');
  el.innerHTML = `<form class="umc-card" id="umcDua"><b>${I.hands} Ask the Ummah for du‘a</b><textarea class="input" name="b" maxlength="400" rows="3" placeholder="What would you like du‘a for?"></textarea>
    <label class="umc-chk"><input type="checkbox" name="anon"> Post anonymously</label><button class="btn accent block">Share request</button></form>
    <div class="umc-list">${d.duas.length ? d.duas.map(x => `<div class="umc-dua">${x.username ? av(x) : `<span class="umc-av">${I.hands}</span>`}<div class="grow"><b>${esc(x.name)}</b> <small class="faint">${ago(x.at)}</small><p>${esc(x.body)}</p>
      <div class="umc-acts"><button class="btn sm ${x.did ? 'ghost' : 'accent'}" data-made="${x.id}" ${x.did ? 'disabled' : ''}>${x.did ? I.check + ' You made du‘a' : I.hands + ' I made du‘a for you'}</button><span class="umc-count">${x.made} made du‘a</span>${x.mine ? '' : reportBtn('other', 'umc-dua:' + x.id)}</div></div></div>`).join('') : '<div class="umc-empty">No requests yet.</div>'}</div>`;
  $('#umcDua', el).onsubmit = async e => { e.preventDefault(); try { await api('/umc/duas', { body: { body: e.target.b.value, anonymous: e.target.anon.checked } }); toast('Shared — may Allah answer it'); reload(); } catch (er) { toast(er.message); } };
  $$('[data-made]', el).forEach(b => b.onclick = async () => { b.disabled = true; try { const r = await api(`/umc/duas/${b.dataset.made}/made`, { body: {} }); b.className = 'btn sm ghost'; b.innerHTML = I.check + ' You made du‘a'; b.nextElementSibling.textContent = r.made + ' made du‘a'; toast('Ameen'); } catch (er) { b.disabled = false; toast(er.message); } });
}

// ---------- Salah buddies ----------
async function buddies(el, reload) {
  const d = await api('/umc/buddies');
  const dots = n => `<span class="umc-fard">${[0, 1, 2, 3, 4].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
  el.innerHTML = `<div class="umc-card"><b>${I.mosque} Pray together, apart</b><p class="muted small">Get matched with a ${d.gender === 'female' ? 'sister' : d.gender === 'male' ? 'brother' : 'brother or sister (same gender)'} in your city or time zone. Buddies only see each other’s count of fard prayers today — nothing else.</p>
    <div class="umc-me">Your fard today ${dots(d.me.fardToday)} <b>${d.me.fardToday}/5</b></div>
    ${d.gender ? `<button class="btn accent block" id="umcMatch">${I.users} ${d.buddies.length ? 'Find another buddy' : 'Find me a salah buddy'}</button>` : `<button class="btn accent block" id="umcSetG">Set brother / sister first</button>`}
    ${d.optedIn ? `<button class="umc-link" id="umcOut" style="margin-top:8px">Stop being matched</button>` : ''}</div>
    <div class="umc-list">${d.buddies.map(b => `<div class="umc-buddy">${av(b)}<div class="grow"><b>${esc(b.name)}</b><div>${dots(b.fardToday)} <small>${b.fardToday}/5 today</small></div></div>
      <button class="btn sm ghost" data-nudge="${b.id}">${I.bell || I.clock} Nudge</button><button class="iconbtn" data-unb="${b.id}" aria-label="Remove buddy">${I.x}</button></div>`).join('') || '<div class="umc-empty">No buddies yet.</div>'}</div>`;
  $('#umcSetG', el)?.addEventListener('click', () => genderSheet(reload));
  $('#umcMatch', el)?.addEventListener('click', async () => { try { const r = await api('/umc/buddies/match', { body: {} }); toast(r.matched ? 'Matched! Say salaam.' : r.message, 3500); if (r.matched) reload(); } catch (er) { toast(er.message); } });
  $('#umcOut', el)?.addEventListener('click', async () => { await api('/umc/buddies/optout', { body: {} }).catch(() => {}); reload(); });
  $$('[data-nudge]', el).forEach(b => b.onclick = async () => { try { const r = await api(`/umc/buddies/${b.dataset.nudge}/nudge`, { body: {} }); toast(`Nudge sent (${r.left} left today)`); } catch (er) { toast(er.message); } });
  $$('[data-unb]', el).forEach(b => b.onclick = async () => { if (!(await confirmSheet('Remove buddy?', 'You can find a new buddy any time.', 'Remove'))) return; await api('/umc/buddies/' + b.dataset.unb, { method: 'DELETE' }).catch(() => {}); reload(); });
}

// ---------- Meet the Ummah ----------
async function meet(el, reload) {
  const d = await api('/umc/meet');
  if (d.needGender) { el.innerHTML = empty('users', 'Meet the Ummah connects brothers with brothers and sisters with sisters.', `<div style="margin-top:12px"><button class="btn accent" id="umcSetG">Set brother / sister</button></div>`); $('#umcSetG', el).onclick = () => genderSheet(reload); return; }
  const me = d.me;
  el.innerHTML = `<div class="umc-card"><b>${I.user} Your card</b> <label class="umc-chk"><input type="checkbox" id="umcMeetOn" ${me.meet ? 'checked' : ''}> Show me on Meet the Ummah</label>
    <button class="btn ghost sm" id="umcEdit">Edit my card</button></div>
    <div class="umc-cards">${d.people.map(x => `<div class="umc-pc">${av(x)}<b>${esc(x.name)}</b><small>${x.city ? I.pin + ' ' + esc(x.city) : ''}</small><p>${esc(x.bio || '')}</p>
      <div class="umc-tags">${(x.interests || []).map(t => `<span>${esc(t)}</span>`).join('')}</div>${(x.languages || []).length ? `<small class="faint">${I.globe} ${esc(x.languages.join(', '))}</small>` : ''}
      <div class="umc-acts"><button class="btn accent sm" data-salaam="${x.id}">${I.chat} Say salaam</button>${reportBtn('user', String(x.id))}</div></div>`).join('') || '<div class="umc-empty">No cards yet — turn yours on and invite a friend.</div>'}</div>`;
  $('#umcMeetOn', el).onchange = async e => { try { await api('/umc/me', { method: 'PUT', body: { meet: e.target.checked } }); toast(e.target.checked ? 'Your card is visible' : 'Your card is hidden'); } catch (er) { toast(er.message); } };
  $('#umcEdit', el).onclick = () => sheet(`<h3>Your Meet the Ummah card</h3><label class="umc-lbl">Short bio</label><textarea class="input" id="mb" maxlength="300" rows="3">${esc(me.bio || '')}</textarea>
    <label class="umc-lbl">City</label><input class="input" id="mc" maxlength="60" value="${escAttr(me.city || '')}"><label class="umc-lbl">Interests (comma separated)</label><input class="input" id="mi" value="${escAttr((me.interests || []).join(', '))}">
    <label class="umc-lbl">Languages</label><input class="input" id="ml" value="${escAttr((me.languages || []).join(', '))}"><button class="btn accent block" id="ms" style="margin-top:12px">Save</button>`, (sh, close) => {
    const list = v => v.split(',').map(s => s.trim()).filter(Boolean);
    $('#ms', sh).onclick = async () => { try { await api('/umc/me', { method: 'PUT', body: { bio: $('#mb', sh).value, city: $('#mc', sh).value, interests: list($('#mi', sh).value), languages: list($('#ml', sh).value), meet: true } }); close(); reload(); } catch (er) { toast(er.message); } }; });
  $$('[data-salaam]', el).forEach(b => b.onclick = async () => { b.disabled = true; try { const r = await api(`/umc/meet/${b.dataset.salaam}/salaam`, { body: {} }); go('/messages?id=' + encodeURIComponent(r.conversationId)); } catch (er) { b.disabled = false; toast(er.message); } });
}

// ---------- Meetups ----------
async function events(el, reload) {
  const d = await api('/umc/events');
  const when = t => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  el.innerHTML = `<button class="btn accent block" id="umcNew">${I.plus} Host a meetup</button>
    <div class="umc-sub">${d.city ? `Meetups in ${esc(d.city)}` : 'All meetups'}</div>
    <div class="umc-list">${d.events.map(e => `<div class="umc-ev"><div class="umc-evd">${I.cal}</div><div class="grow"><b>${esc(e.title)}</b><small>${when(e.startsAt)} · ${esc(e.place || e.city)}${e.gender !== 'all' ? ` · ${e.gender === 'female' ? 'Sisters only' : 'Brothers only'}` : ''}</small>
      ${e.details ? `<p>${esc(e.details)}</p>` : ''}<div class="umc-acts"><button class="btn sm ${e.meGoing ? 'ghost' : 'accent'}" data-rsvp="${e.id}">${e.meGoing ? I.check + ' Going' : 'RSVP'}</button><span class="umc-count">${e.going} going</span>
      ${e.mine ? `<button class="umc-link" data-cancel="${e.id}">Cancel</button>` : reportBtn('other', 'umc-event:' + e.id)}</div></div></div>`).join('') || '<div class="umc-empty">No meetups yet. Host the first one!</div>'}</div>`;
  $$('[data-rsvp]', el).forEach(b => b.onclick = async () => { try { await api(`/umc/events/${b.dataset.rsvp}/rsvp`, { body: {} }); reload(); } catch (er) { toast(er.message); } });
  $$('[data-cancel]', el).forEach(b => b.onclick = async () => { if (!(await confirmSheet('Cancel this meetup?', 'Everyone who RSVP’d will no longer see it.', 'Cancel meetup', true))) return; await api('/umc/events/' + b.dataset.cancel, { method: 'DELETE' }).catch(e => toast(e.message)); reload(); });
  $('#umcNew', el).onclick = () => sheet(`<h3>Host a meetup</h3><input class="input" id="et" maxlength="100" placeholder="Title, e.g. Halaqah & tea"><input class="input" id="ec" maxlength="60" placeholder="City" value="${escAttr(d.city || '')}" style="margin-top:8px">
    <input class="input" id="ep" maxlength="140" placeholder="Place (masjid, park…)" style="margin-top:8px"><input class="input" id="ew" type="datetime-local" style="margin-top:8px">
    <textarea class="input" id="ed" maxlength="1000" rows="3" placeholder="Details" style="margin-top:8px"></textarea>
    <div class="seg" id="eg" style="margin-top:8px"><button data-eg="all" class="on">Everyone</button><button data-eg="female">Sisters</button><button data-eg="male">Brothers</button></div>
    <button class="btn accent block" id="es" style="margin-top:12px">Create</button>`, (sh, close) => {
    let g = 'all'; $$('[data-eg]', sh).forEach(b => b.onclick = () => { g = b.dataset.eg; $$('[data-eg]', sh).forEach(x => x.classList.toggle('on', x === b)); });
    $('#es', sh).onclick = async () => { try { const w = $('#ew', sh).value; await api('/umc/events', { body: { title: $('#et', sh).value, city: $('#ec', sh).value, place: $('#ep', sh).value, details: $('#ed', sh).value, startsAt: w ? new Date(w).toISOString() : '', gender: g } }); close(); toast('Meetup created'); reload(); } catch (er) { toast(er.message); } }; });
}

export const routes = [
  [/^\/ummah\/connect$/, (m, q) => viewConnect(q), 'ummah'],
  [/^\/ummah\/connect\/room\/([\w-]+)$/, m => viewRoom(decodeURIComponent(m[1])), 'ummah'],
];
