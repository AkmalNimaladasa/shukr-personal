// Create Plus: extra upload options on the post-details screen + FYP card extras (location, poll, collaborator, comments off, hidden likes).
// Used by views-social-create.js (crpPanelHTML / crpBind / crpAfterPost) and, via the coordinator snippet, by views-fyp.js (crpCardHTML).
import { $, $$, esc, escAttr, I, api, LS, shell, sheet, toast, loadingHTML } from '../core.js';

const MAX = 2200;
const blank = () => ({ location: '', audience: 'everyone', allowComments: true, hideLikes: false, allowRemix: true, allowDownload: true, scheduledAt: '', altText: '', sensitive: false, poll: null, collaborator: '', crossStory: false, stickers: [] });
let cur = blank(); // survives editUI() re-renders until a post succeeds

const tog = (k, label, hint) => `<label class="crp-tog"><span><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" data-crp-t="${k}" ${cur[k] ? 'checked' : ''}><i></i></label>`;
const row = (k, icon, label, val) => `<button type="button" class="crp-row" data-crp-open="${k}"><span class="crp-ic">${I[icon] || ''}</span><span class="crp-rl"><b>${label}</b><small data-crp-v="${k}">${esc(val)}</small></span>${I.fwd || '›'}</button>`;
const AUD = { everyone: 'Everyone', followers: 'Followers', close: 'Close friends' };
const vals = () => ({ location: cur.location || 'Add location', audience: AUD[cur.audience], scheduledAt: cur.scheduledAt ? new Date(cur.scheduledAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Post now',
  altText: cur.altText ? 'Added' : 'Describe your photo for people who use screen readers', poll: cur.poll ? `${cur.poll.options.length} options` : 'Ask your followers', collaborator: cur.collaborator ? '@' + cur.collaborator : 'Invite a co-author', drafts: `${(LS.get('crpDrafts', []) || []).length} saved` });

export function crpPanelHTML(kind = 'post') {
  const v = vals();
  return `<div class="crp" data-crp ${kind === 'story' ? 'hidden' : ''}>
    <div class="crp-meter"><div class="crp-sugg" data-crp-sugg hidden></div><span data-crp-count>0 / ${MAX}</span></div>
    ${row('location', 'pin', 'Location', v.location)}${row('audience', 'users', 'Audience', v.audience)}${row('collaborator', 'user', 'Collaborator', v.collaborator)}
    ${row('poll', 'chart', 'Poll', v.poll)}${row('scheduledAt', 'clock', 'Schedule', v.scheduledAt)}${row('altText', 'eye', 'Alt text', v.altText)}
    <details class="crp-adv"><summary>${I.sliders || ''} Advanced settings</summary>
      ${tog('allowComments', 'Allow comments')}${tog('hideLikes', 'Hide like count', 'Only you will see the total')}${tog('allowRemix', 'Allow remix')}${tog('allowDownload', 'Allow downloads')}
      ${tog('sensitive', 'Sensitive content', 'Viewers tap to reveal')}${tog('crossStory', 'Also share to your story')}</details>
    <div class="crp-drafts">${row('drafts', 'bookmark', 'Drafts', v.drafts)}<button type="button" class="btn ghost sm" data-crp-save>${I.save} Save draft</button></div>
  </div>`;
}

function refresh(host) { const v = vals(); $$('[data-crp-v]', host).forEach(s => { s.textContent = v[s.dataset.crpV] ?? ''; }); }

export function crpBind(host) {
  const box = $('[data-crp]', host); if (!box) return cur;
  const cap = $('.create-caption', host), count = $('[data-crp-count]', box), sug = $('[data-crp-sugg]', box);
  // story mode hides post-only options
  $$('[data-kind]', host).forEach(b => b.addEventListener('click', () => { box.hidden = b.dataset.kind === 'story'; }));
  $$('[data-crp-t]', box).forEach(i => i.onchange = () => { cur[i.dataset.crpT] = i.checked; });
  // caption counter + #hashtag / @mention autocomplete
  let t, seq = 0;
  const token = () => { const s = cap.value.slice(0, cap.selectionStart); const m = /(^|\s)([#@])([\p{L}\p{N}_.]{0,30})$/u.exec(s); return m ? { sym: m[2], term: m[3], start: s.length - m[3].length - 1 } : null; };
  const pick = (tk, word) => { const end = tk.start + 1 + tk.term.length; cap.value = cap.value.slice(0, tk.start) + tk.sym + word + ' ' + cap.value.slice(end); const p = tk.start + word.length + 2; cap.setSelectionRange(p, p); cap.focus(); sug.hidden = true; upd(); };
  const upd = () => { const n = cap.value.length; count.textContent = `${n} / ${MAX}`; count.classList.toggle('warn', n > MAX - 100); };
  if (cap) {
    cap.addEventListener('input', () => { upd(); clearTimeout(t); const tk = token(); if (!tk || (tk.sym === '@' && !tk.term)) { sug.hidden = true; return; }
      t = setTimeout(async () => { const my = ++seq; let items = [];
        try { if (tk.sym === '#') items = (await api('/create-plus/hashtags?q=' + encodeURIComponent(tk.term))).tags.map(x => ({ w: x.tag, l: '#' + x.tag }));
          else items = ((await api('/search/people?q=' + encodeURIComponent(tk.term))).users || []).slice(0, 6).map(u => ({ w: u.username, l: '@' + u.username, s: u.name })); } catch {}
        if (my !== seq) return; sug.hidden = !items.length;
        sug.innerHTML = items.map((x, i) => `<button type="button" data-crp-pick="${i}">${esc(x.l)}${x.s ? ` <small>${esc(x.s)}</small>` : ''}</button>`).join('');
        $$('[data-crp-pick]', sug).forEach(b => b.onmousedown = e => { e.preventDefault(); pick(tk, items[+b.dataset.crpPick].w); }); }, 200); });
    cap.addEventListener('blur', () => setTimeout(() => { sug.hidden = true; }, 200)); upd();
  }
  $$('[data-crp-open]', box).forEach(b => b.onclick = () => OPEN[b.dataset.crpOpen](host));
  $('[data-crp-save]', box).onclick = () => { const d = LS.get('crpDrafts', []) || []; d.unshift({ id: Date.now(), at: new Date().toISOString(), caption: cap?.value || '', opts: { ...cur } }); LS.set('crpDrafts', d.slice(0, 20)); refresh(host); toast('Draft saved on this device (caption and settings)'); };
  return cur;
}

const OPEN = {
  location: host => sheet(`<h3>${I.pin} Location</h3><input class="input" id="crpL" maxlength="80" placeholder="e.g. East London Mosque" value="${escAttr(cur.location)}">
    <div class="row" style="margin-top:10px;gap:8px"><button class="btn ghost grow" id="crpLx">Remove</button><button class="btn accent grow" id="crpLs">Done</button></div>`, (sh, close) => {
    $('#crpLs', sh).onclick = () => { cur.location = $('#crpL', sh).value.trim().slice(0, 80); refresh(host); close(); }; $('#crpLx', sh).onclick = () => { cur.location = ''; refresh(host); close(); }; }),
  audience: host => sheet(`<h3>Who can see this?</h3>${Object.entries(AUD).map(([k, l]) => `<button class="opt ${cur.audience === k ? 'on' : ''}" data-a="${k}"><span class="e">${I[k === 'close' ? 'starFill' : k === 'followers' ? 'users' : 'globe']}</span><div>${l}</div></button>`).join('')}
    <button class="btn ghost block" id="crpCF" style="margin-top:8px">${I.edit} Edit close friends list</button>`, (sh, close) => {
    $$('[data-a]', sh).forEach(b => b.onclick = () => { cur.audience = b.dataset.a; refresh(host); close(); }); $('#crpCF', sh).onclick = () => { close(); closeFriendsSheet(); }; }),
  collaborator: host => sheet(`<h3>Invite a collaborator</h3><p class="muted small">They’ll be credited as “with @username”.</p><input class="input" id="crpCq" placeholder="Search username" autocomplete="off" value="${escAttr(cur.collaborator)}"><div id="crpCr"></div>
    <button class="btn ghost block" id="crpCx" style="margin-top:8px">No collaborator</button>`, (sh, close) => {
    let t; $('#crpCq', sh).oninput = e => { clearTimeout(t); t = setTimeout(async () => { const v = e.target.value.trim(); if (!v) return; const d = await api('/search/people?q=' + encodeURIComponent(v)).catch(() => ({ users: [] }));
      $('#crpCr', sh).innerHTML = (d.users || []).slice(0, 8).map(u => `<button class="opt" data-u="${escAttr(u.username)}"><span class="e">@</span><div>${esc(u.username)}<small>${esc(u.name || '')}</small></div></button>`).join('');
      $$('[data-u]', sh).forEach(b => b.onclick = () => { cur.collaborator = b.dataset.u; refresh(host); close(); }); }, 220); };
    $('#crpCx', sh).onclick = () => { cur.collaborator = ''; refresh(host); close(); }; }),
  poll: host => sheet(`<h3>${I.chart} Add a poll</h3><input class="input" id="crpPq" maxlength="120" placeholder="Question (optional)" value="${escAttr(cur.poll?.question || '')}">
    <div id="crpPo">${[0, 1, 2, 3].map(i => `<input class="input crp-po" maxlength="60" placeholder="Option ${i + 1}${i > 1 ? ' (optional)' : ''}" value="${escAttr(cur.poll?.options?.[i] || '')}">`).join('')}</div>
    <div class="row" style="margin-top:10px;gap:8px"><button class="btn ghost grow" id="crpPx">Remove poll</button><button class="btn accent grow" id="crpPs">Done</button></div>`, (sh, close) => {
    $('#crpPs', sh).onclick = () => { const o = $$('.crp-po', sh).map(i => i.value.trim()).filter(Boolean); if (o.length < 2) return toast('Add at least 2 options'); cur.poll = { question: $('#crpPq', sh).value.trim(), options: o }; refresh(host); close(); };
    $('#crpPx', sh).onclick = () => { cur.poll = null; refresh(host); close(); }; }),
  scheduledAt: host => { const min = new Date(Date.now() + 5 * 60e3), v = cur.scheduledAt ? new Date(cur.scheduledAt) : min, loc = d => new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
    sheet(`<h3>${I.clock} Schedule post</h3><p class="muted small">Your post stays private until then, and goes live automatically.</p><input class="input" type="datetime-local" id="crpS" min="${loc(min)}" value="${loc(v)}">
    <div class="row" style="margin-top:10px;gap:8px"><button class="btn ghost grow" id="crpSx">Post now</button><button class="btn accent grow" id="crpSs">Schedule</button></div>`, (sh, close) => {
      $('#crpSs', sh).onclick = () => { const d = new Date($('#crpS', sh).value); if (!(d > Date.now())) return toast('Pick a time in the future'); cur.scheduledAt = d.toISOString(); refresh(host); close(); };
      $('#crpSx', sh).onclick = () => { cur.scheduledAt = ''; refresh(host); close(); }; }); },
  altText: host => sheet(`<h3>${I.eye} Alt text</h3><p class="muted small">Describe what’s in your photo or video for people who can’t see it.</p><textarea class="input" id="crpA" maxlength="300" rows="3">${esc(cur.altText)}</textarea>
    <button class="btn accent block" id="crpAs" style="margin-top:10px">Done</button>`, (sh, close) => { $('#crpAs', sh).onclick = () => { cur.altText = $('#crpA', sh).value.trim(); refresh(host); close(); }; }),
  drafts: host => { const d = LS.get('crpDrafts', []) || [];
    sheet(`<h3>${I.bookmark} Drafts</h3><p class="muted small">Drafts keep your caption and settings on this device. Re-add your photo or video.</p>${d.map((x, i) => `<div class="crp-dr"><button class="opt grow" data-d="${i}"><div>${esc((x.caption || 'Untitled').slice(0, 60))}<small>${new Date(x.at).toLocaleString()}</small></div></button><button class="iconbtn" data-dx="${i}" aria-label="Delete draft">${I.trash}</button></div>`).join('') || '<div class="muted">No drafts yet.</div>'}`, (sh, close) => {
      $$('[data-d]', sh).forEach(b => b.onclick = () => { const x = d[+b.dataset.d]; cur = { ...blank(), ...x.opts }; const box = $('[data-crp]', host); if (box) { box.outerHTML = crpPanelHTML('post'); crpBind(host); } const c = $('.create-caption', host); if (c) { c.value = x.caption; c.dispatchEvent(new Event('input')); } close(); toast('Draft loaded'); });
      $$('[data-dx]', sh).forEach(b => b.onclick = () => { d.splice(+b.dataset.dx, 1); LS.set('crpDrafts', d); close(); refresh(host); }); }); },
};

function closeFriendsSheet() {
  sheet(`<h3>${I.starFill} Close friends</h3><input class="input" id="cfq" placeholder="Add by username" autocomplete="off"><div id="cfr"></div><div id="cfl" class="chips wrap" style="margin-top:8px">${loadingHTML()}</div>
    <button class="btn accent block" id="cfs" style="margin-top:10px">Save list</button>`, async (sh, close) => {
    let list = []; try { list = (await api('/create-plus/close-friends')).users.map(u => u.username); } catch {}
    const paint = () => { $('#cfl', sh).innerHTML = list.map(u => `<button class="chip on" data-rm="${escAttr(u)}">@${esc(u)} ${I.x}</button>`).join('') || '<span class="muted small">Nobody yet.</span>'; $$('[data-rm]', sh).forEach(b => b.onclick = () => { list = list.filter(x => x !== b.dataset.rm); paint(); }); }; paint();
    let t; $('#cfq', sh).oninput = e => { clearTimeout(t); t = setTimeout(async () => { const v = e.target.value.trim(); if (!v) return; const d = await api('/search/people?q=' + encodeURIComponent(v)).catch(() => ({ users: [] }));
      $('#cfr', sh).innerHTML = (d.users || []).slice(0, 6).map(u => `<button class="opt" data-add="${escAttr(u.username)}"><span class="e">@</span><div>${esc(u.username)}<small>${esc(u.name || '')}</small></div></button>`).join('');
      $$('[data-add]', sh).forEach(b => b.onclick = () => { if (!list.includes(b.dataset.add)) list.push(b.dataset.add); paint(); }); }, 220); };
    $('#cfs', sh).onclick = async () => { try { const r = await api('/create-plus/close-friends', { method: 'PUT', body: { usernames: list } }); toast(`${r.count} close friends`); close(); } catch (e) { toast(e.message); } }; });
}

// Called right after POST /api/social/posts succeeds. Returns the saved meta (or null if nothing to save).
export async function crpAfterPost(postId, opts = cur) {
  const o = { ...opts }; delete o._locStk; delete o._pollStk; const d = blank();
  const changed = Object.keys(d).some(k => JSON.stringify(o[k]) !== JSON.stringify(d[k]));
  cur = blank(); if (!changed || !postId) return null;
  const r = await api(`/create-plus/post/${encodeURIComponent(postId)}/meta`, { method: 'PUT', body: o });
  if (o.scheduledAt) toast('Scheduled for ' + new Date(o.scheduledAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), 3500);
  return r.publication;
}
export const crpReset = () => { cur = blank(); };
// Interactive stickers placed in the editor (location, poll, questions, countdown, link) are saved with the post:
// a location/poll sticker fills the Location/Poll option unless the user set one by hand; links/countdowns/questions go in `stickers`.
export function crpApplyStickers(metas = [], host) {
  const list = (metas || []).filter(m => m && m.kind).slice(0, 10);
  cur.stickers = list.filter(m => ['link', 'countdown', 'question'].includes(m.kind)).map(m => ({ kind: m.kind, text: String(m.text || '').slice(0, 90), ...(m.url ? { url: m.url } : {}), ...(m.at ? { at: m.at } : {}) }));
  const loc = list.find(m => m.kind === 'location'); if (loc && (!cur.location || cur._locStk)) { cur.location = loc.text.slice(0, 80); cur._locStk = true; } else if (!loc && cur._locStk) { cur.location = ''; cur._locStk = false; }
  const poll = list.find(m => m.kind === 'poll'); if (poll && (!cur.poll || cur._pollStk)) { cur.poll = { question: poll.text || '', options: poll.options.slice(0, 4) }; cur._pollStk = true; } else if (!poll && cur._pollStk) { cur.poll = null; cur._pollStk = false; }
  if (host) refresh(host); return cur;
}

// ---------- FYP card extras ----------
export function crpCardHTML(x) {
  const c = x?.crp; if (!c && x?.allowComments !== false) return '';
  const id = escAttr(x.id), bits = [];
  if (c?.collab?.username) bits.push(`<a class="crp-with" href="#/u/${escAttr(c.collab.username)}">with @${esc(c.collab.username)}</a>`);
  if (c?.location) bits.push(`<span class="crp-loc">${I.pin}${esc(c.location)}</span>`);
  const poll = c?.poll ? `<div class="crp-poll" data-crp-poll="${id}">${c.poll.question ? `<b>${esc(c.poll.question)}</b>` : ''}${c.poll.options.map((o, i) => `<button type="button" data-crp-vote="${i}"><span>${esc(o)}</span><i></i><em></em></button>`).join('')}</div>` : '';
  const stk = (c?.stickers || []).map(k => k.kind === 'link' && /^https:\/\//.test(k.url || '') ? `<a class="crh-flink" href="${escAttr(k.url)}" target="_blank" rel="noopener noreferrer nofollow ugc">${I.link || ''}${esc(k.text || 'Link')}</a>`
    : k.kind === 'countdown' && k.at ? `<span class="crh-fcd">${I.clock || ''}${esc(k.text)} · ${esc(new Date(k.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }))}</span>`
    : k.kind === 'question' ? `<span class="crh-fq">${I.chat || ''}${esc(k.text)} — reply in comments</span>` : '').join('');
  if (stk) bits.push(stk);
  const flags = `${c?.hideLikes ? '<i class="crp-hidelikes" hidden></i>' : ''}${x.allowComments === false ? '<small class="crp-nocomm">Comments are off</small>' : ''}`;
  return `<span class="crp-extra">${bits.join(' · ')}${flags}</span>${poll}`;
}
function paintPoll(el, p) {
  $$('[data-crp-vote]', el).forEach((b, i) => { const pct = p.total ? Math.round(100 * p.votes[i] / p.total) : 0; b.classList.toggle('mine', p.mine === i); b.classList.add('done'); $('i', b).style.width = pct + '%'; $('em', b).textContent = pct + '%'; });
  el.dataset.total = p.total;
}
if (typeof document !== 'undefined' && !window.__crpBound) {
  window.__crpBound = true;
  document.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-crp-vote]'); if (!b) return; e.preventDefault(); e.stopPropagation();
    const box = b.closest('[data-crp-poll]'); try { const r = await api(`/create-plus/post/${encodeURIComponent(box.dataset.crpPoll)}/vote`, { body: { option: +b.dataset.crpVote } }); paintPoll(box, r.poll); } catch (er) { toast(er.message); }
  }, true);
}

// ---------- Scheduled posts page ----------
function viewCloseFriends() {
  const p = shell('Close friends', { back: '/create' });
  p.innerHTML = `<div class="empty">${I.starFill}<div><b>Close friends</b></div><p class="muted">Share stories and posts with only the people you choose. Only you can see this list.</p><button class="btn accent" id="cfOpen">Edit my list</button></div>`;
  $('#cfOpen', p).onclick = () => closeFriendsSheet();
  closeFriendsSheet();
}
async function viewScheduled() {
  const p = shell('Scheduled posts', { back: '/create' }); p.innerHTML = loadingHTML();
  try { const d = await api('/create-plus/scheduled');
    p.innerHTML = d.posts.length ? `<div class="crp-list">${d.posts.map(x => `<div class="crp-sch"><div class="grow"><b>${esc(x.title || 'Post')}</b><small>${I.clock} ${new Date(x.scheduled_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</small></div><button class="btn sm accent" data-now="${escAttr(x.id)}">Publish now</button></div>`).join('')}</div>`
      : `<div class="empty">${I.clock}<div>No scheduled posts.</div></div>`;
    $$('[data-now]', p).forEach(b => b.onclick = async () => { b.disabled = true; try { await api(`/create-plus/post/${encodeURIComponent(b.dataset.now)}/publish-now`, { body: {} }); toast('Published'); viewScheduled(); } catch (e) { toast(e.message); b.disabled = false; } });
  } catch (e) { p.innerHTML = `<div class="empty small">${esc(e.message)}</div>`; }
}
export const routes = [[/^\/create\/scheduled$/, () => viewScheduled(), 'create'], [/^\/create\/close-friends$/, () => viewCloseFriends(), 'create']];
