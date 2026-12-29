// Share to TikTok (#/tiktok/share?post=<id>). Built to TikTok's Content Sharing Guidelines:
// fresh creator info + nickname, preview, editable title, privacy picked manually (no default) from the
// account's options, Comment/Duet/Stitch off by default and greyed out when disabled on TikTok, commercial
// content disclosure, music-usage declaration, explicit consent, then status polling.
import { $, $$, esc, escAttr, api, toast, shell, go, onCleanup } from '../core.js';

const PRIV = { PUBLIC_TO_EVERYONE: 'Everyone', MUTUAL_FOLLOW_FRIENDS: 'Friends', FOLLOWER_OF_CREATOR: 'Followers', SELF_ONLY: 'Only me' };
const MUSIC = '<a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener">Music Usage Confirmation</a>';
const BRANDED = '<a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noopener">Branded Content Policy</a>';

function viewShare(q) {
  const p = shell('Share to TikTok', { back: '/profile' });
  const postId = q.get('post') || '';
  let alive = true; onCleanup(() => { alive = false; });
  const flag = q.get('tt');
  if (flag === 'connected') toast('TikTok connected'); else if (flag === 'denied') toast('TikTok was not connected'); else if (flag === 'error') toast('Couldn’t connect TikTok. Please try again.');
  const connect = async () => { try { const r = await api('/tiktok/connect', { body: { back: '/tiktok/share' + (postId ? '?post=' + encodeURIComponent(postId) : '') } }); location.href = r.url; } catch (e) { toast(e.message); } };

  async function load() {
    p.innerHTML = '<div class="loading"><span class="spin"></span></div>';
    let c, post = null;
    try { c = await api('/tiktok/creator'); if (postId) post = await api('/tiktok/post/' + encodeURIComponent(postId)); }
    catch (e) { if (!alive) return; p.innerHTML = `<div class="empty"><h2>Can’t share this</h2><p>${esc(e.message)}</p></div>`; return; }
    if (!alive) return;
    if (!c.connected) {
      p.innerHTML = `<div class="tks-wrap"><div class="tks-hero"><h2>Post your Shukr videos to TikTok</h2><p class="muted">Connect your TikTok account once. You choose every detail before anything is posted, and you can disconnect at any time.</p></div>
        <button class="btn accent block" id="tksConnect">Connect TikTok</button>
        <p class="faint small tks-note">Shukr only posts videos you choose, to your own TikTok account. See our <a href="/privacy" target="_blank">Privacy Policy</a>.</p></div>`;
      $('#tksConnect', p).onclick = connect; return;
    }
    const cr = c.creator || {};
    const head = `<div class="tks-acct">${cr.avatar ? `<img src="${escAttr(cr.avatar)}" alt="" referrerpolicy="no-referrer">` : ''}<div><div class="faint small">Posting to</div><b>${esc(cr.nickname || 'Your TikTok')}</b>${cr.username ? ` <span class="faint">@${esc(cr.username)}</span>` : ''}</div><button class="btn ghost tks-disc" id="tksDisc">Disconnect</button></div>`;
    if (!c.canPost) { p.innerHTML = `<div class="tks-wrap">${head}<div class="empty"><h2>Try again later</h2><p>${esc(c.reason || 'This TikTok account can’t post right now.')}</p></div></div>`; bindDisc(); return; }
    if (!post) { let vids = []; try { vids = (await api('/tiktok/my-videos')).videos || []; } catch {} if (!alive) return;
      p.innerHTML = `<div class="tks-wrap">${head}<h3 style="margin:14px 0 8px">Pick one of your videos</h3>${vids.length ? `<div class="tks-pick" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${vids.map(v => `<button class="tks-vid" data-vid="${escAttr(v.id)}" style="padding:0;border:1px solid var(--border);border-radius:10px;overflow:hidden;background:#000;aspect-ratio:9/16;position:relative"><video src="${escAttr(v.src)}#t=0.1" ${v.poster ? `poster="${escAttr(v.poster)}"` : ''} muted playsinline preload="metadata" style="width:100%;height:100%;object-fit:cover;pointer-events:none"></video><span style="position:absolute;left:0;right:0;bottom:0;padding:4px 6px;font-size:11px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.7));text-align:left">${esc(v.title)}</span></button>`).join('')}</div>` : `<div class="empty"><p>You haven’t posted a video in Shukr yet. Post one, then come back here.</p><button class="btn accent" data-go="/create">Post a video</button></div>`}</div>`;
      bindDisc(); $$('[data-vid]', p).forEach(b => b.onclick = () => go('/tiktok/share?post=' + encodeURIComponent(b.dataset.vid))); const g = $('[data-go]', p); if (g) g.onclick = () => go('/create'); return; }
    const tooLong = post.duration && cr.maxDuration && post.duration > cr.maxDuration;
    const box = (id, label, disabled) => `<label class="tks-ck ${disabled ? 'off' : ''}"><input type="checkbox" id="${id}" ${disabled ? 'disabled' : ''}><span>${label}${disabled ? ' <small class="faint">(turned off in your TikTok settings)</small>' : ''}</span></label>`;
    p.innerHTML = `<div class="tks-wrap">${head}
      <div class="tks-prev"><video src="${escAttr(post.src)}" ${post.poster ? `poster="${escAttr(post.poster)}"` : ''} controls playsinline preload="metadata"></video></div>
      ${tooLong ? `<p class="tks-warn">This video is longer than TikTok allows for your account (${cr.maxDuration} s).</p>` : ''}
      <label class="tks-l" for="tksTitle">Title</label>
      <textarea class="input" id="tksTitle" maxlength="2200" rows="3">${esc(post.caption || '')}</textarea>
      <label class="tks-l" for="tksPriv">Who can view this video</label>
      <select class="input" id="tksPriv"><option value="" selected disabled>Select…</option>${(cr.privacyOptions || []).map(o => `<option value="${escAttr(o)}">${esc(PRIV[o] || o)}</option>`).join('')}</select>
      <div class="tks-l">Allow users to</div>
      <div class="tks-row">${box('tksCom', 'Comment', cr.commentDisabled)}${box('tksDuet', 'Duet', cr.duetDisabled)}${box('tksStitch', 'Stitch', cr.stitchDisabled)}</div>
      <div class="tks-cc">
        <label class="tks-sw"><span><b>Disclose video content</b><br><small class="faint">Turn on if this video promotes yourself, a brand, product or service.</small></span><input type="checkbox" id="tksCC" role="switch"></label>
        <div id="tksCCo" hidden>
          <label class="tks-ck"><input type="checkbox" id="tksYour"><span><b>Your brand</b><br><small class="faint">You are promoting yourself or your own business.</small></span></label>
          <label class="tks-ck" id="tksBrL"><input type="checkbox" id="tksBr"><span><b>Branded content</b><br><small class="faint">You are promoting another brand or a third party.</small></span></label>
          <p class="tks-label" id="tksLab" hidden></p>
        </div>
      </div>
      <p class="small tks-decl" id="tksDecl"></p>
      <button class="btn accent block" id="tksPost" disabled>Post to TikTok</button>
      <p class="faint small tks-note">After you post, it can take a few minutes for TikTok to process your video and show it on your profile.</p>
      <div id="tksStatus"></div></div>`;
    bindDisc();
    const el = id => $('#' + id, p), priv = el('tksPriv'), cc = el('tksCC'), yours = el('tksYour'), br = el('tksBr'), btn = el('tksPost');
    const sync = () => {
      el('tksCCo').hidden = !cc.checked;
      const y = cc.checked && yours.checked, b = cc.checked && br.checked;
      // Branded content can't be private.
      const only = $('option[value="SELF_ONLY"]', priv);
      if (only) { only.disabled = b; only.title = b ? 'Branded content visibility cannot be set to private.' : ''; if (b && priv.value === 'SELF_ONLY') { priv.value = ''; toast('Branded content visibility cannot be set to private.'); } }
      br.disabled = priv.value === 'SELF_ONLY'; el('tksBrL').classList.toggle('off', br.disabled); el('tksBrL').title = br.disabled ? 'Branded content visibility cannot be set to private.' : '';
      if (br.disabled && br.checked) br.checked = false;
      const lab = el('tksLab'); lab.hidden = !(y || b); lab.textContent = b ? 'Your video will be labeled as “Paid partnership”' : y ? 'Your video will be labeled as “Promotional content”' : '';
      el('tksDecl').innerHTML = b ? `By posting, you agree to TikTok’s ${BRANDED} and ${MUSIC}.` : `By posting, you agree to TikTok’s ${MUSIC}.`;
      const needPick = cc.checked && !yours.checked && !br.checked;
      btn.disabled = !priv.value || needPick || tooLong;
      btn.title = needPick ? 'You need to indicate if your content promotes yourself, a third party, or both.' : '';
    };
    [priv, cc, yours, br].forEach(x => x.onchange = sync); sync();
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = 'Posting…';
      try {
        const r = await api('/tiktok/share', { body: { postId: post.id, consent: true, title: el('tksTitle').value, privacy: priv.value,
          allowComment: el('tksCom').checked, allowDuet: el('tksDuet').checked, allowStitch: el('tksStitch').checked,
          commercial: { on: cc.checked, yourBrand: yours.checked, branded: br.checked } } });
        btn.textContent = 'Sent to TikTok'; poll(r.publishId);
      } catch (e) { toast(e.message); btn.textContent = 'Post to TikTok'; sync(); }
    };
  }
  const LABEL = { PROCESSING_UPLOAD: 'Uploading to TikTok…', PROCESSING_DOWNLOAD: 'TikTok is receiving your video…', SEND_TO_USER_INBOX: 'Sent to your TikTok inbox.', PUBLISH_COMPLETE: 'Posted! It will appear on your TikTok profile shortly.', FAILED: 'TikTok couldn’t post this video.' };
  function poll(pid, n = 0) {
    if (!alive) return;
    api('/tiktok/share/' + encodeURIComponent(pid)).then(r => {
      if (!alive) return; const s = $('#tksStatus', p); if (!s) return;
      s.innerHTML = `<p class="tks-st ${r.status === 'FAILED' ? 'bad' : r.status === 'PUBLISH_COMPLETE' ? 'ok' : ''}">${esc(LABEL[r.status] || 'Processing…')}${r.failReason ? ' (' + esc(r.failReason) + ')' : ''}</p>`;
      if (!['PUBLISH_COMPLETE', 'FAILED', 'SEND_TO_USER_INBOX'].includes(r.status) && n < 40) setTimeout(() => poll(pid, n + 1), 4000);
    }).catch(() => { if (n < 40) setTimeout(() => poll(pid, n + 1), 6000); });
  }
  function bindDisc() { const d = $('#tksDisc', p); if (d) d.onclick = async () => { try { await api('/tiktok/link', { method: 'DELETE' }); toast('TikTok disconnected'); load(); } catch (e) { toast(e.message); } }; }
  load();
}

export const routes = [[/^\/tiktok\/share$/, (m, q) => viewShare(q), 'social']];
