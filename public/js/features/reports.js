// Unified reporting: openReport() bottom sheet, global [data-report-kind][data-report-id] listener, /report form, /admin/reports queue.
import { $, $$, esc, escAttr, I, api, toast, vibrate, shell, sheet, state, go } from '../core.js';

const REASONS = [
  ['spam', 'Spam'], ['harassment', 'Bullying or harassment'], ['hate', 'Hate speech'], ['profanity', 'Swearing or abuse'],
  ['nudity', 'Nudity or sexual content'], ['violence', 'Violence or threats'], ['scam', 'Scam or fraud'], ['misinformation', 'False information'],
  ['impersonation', 'Pretending to be someone'], ['self-harm', 'Self-harm or suicide'], ['other', 'Something else'],
];
const KIND_LABEL = { post: 'post', comment: 'comment', message: 'message', user: 'account', listing: 'listing', gig: 'gig', job: 'job', room: 'room', story: 'story', ai: 'Alim answer', other: 'problem' };
const THANKS = 'We review every report. Thank you for keeping Shukr safe.';

function crisisHTML(text) {
  return `<div class="rp-crisis" role="alert"><div class="rp-crisis-h">${I.heart}<b>You matter</b></div><p>${esc(text)}</p></div>`;
}
function thanksHTML(r) {
  return `<div class="rp-done"><div class="rp-done-ic">${I.shield}</div><h3>Report sent</h3><p>${esc(THANKS)}</p>${r?.crisis ? crisisHTML(r.crisis) : ''}<button class="btn accent block" data-rp-close>Done</button></div>`;
}

/**
 * Open the report sheet.
 * @param {{kind:string, targetId:string|number, label?:string, username?:string, onBlocked?:Function}} o
 */
export function openReport({ kind, targetId, label, username, onBlocked } = {}) {
  kind = KIND_LABEL[kind] ? kind : 'other';
  if (!state.user) { toast('Please sign in to report.'); return; }
  const what = label || `this ${KIND_LABEL[kind]}`;
  let reason = null, user = username ? String(username).replace(/^@/, '') : null;
  return sheet(`<div class="rp-sheet"><h3 class="rp-title">${I.flag}<span>Report ${esc(what)}</span></h3>
    <p class="rp-sub">Why are you reporting this? Your report is private.</p>
    <div class="rp-chips" role="radiogroup" aria-label="Reason">${REASONS.map(([k, l]) => `<button type="button" class="rp-chip" role="radio" aria-checked="false" data-rp-reason="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="rp-crisis-slot"></div>
    <label class="lbl" for="rpDetails">Details <span class="rp-faint">(optional)</span></label>
    <textarea class="input rp-ta" id="rpDetails" maxlength="1000" rows="3" placeholder="Anything that helps us understand"></textarea>
    <div class="rp-count"><span id="rpCount">0</span>/1000</div>
    <label class="rp-toggle" id="rpBlockRow" ${user ? '' : 'hidden'}><input type="checkbox" id="rpBlock"><span class="rp-sw" aria-hidden="true"></span><span>Also block <b id="rpBlockName">${user ? '@' + esc(user) : 'this user'}</b></span></label>
    <div class="rp-err" id="rpErr" role="alert"></div>
    <button class="btn accent block rp-submit" id="rpSend" disabled>Submit report</button></div>`, (sh, close) => {
    const send = $('#rpSend', sh), ta = $('#rpDetails', sh), err = $('#rpErr', sh);
    ta.oninput = () => { $('#rpCount', sh).textContent = ta.value.length; };
    if (!user && kind !== 'other' && kind !== 'room') api(`/reports/owner?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(targetId)}`).then(r => {
      if (r.username && sh.isConnected) { user = r.username; $('#rpBlockName', sh).textContent = '@' + user; $('#rpBlockRow', sh).hidden = false; }
    }).catch(() => {});
    $$('[data-rp-reason]', sh).forEach(b => b.onclick = () => {
      reason = b.dataset.rpReason; vibrate && vibrate(8);
      $$('[data-rp-reason]', sh).forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
      $('.rp-crisis-slot', sh).innerHTML = reason === 'self-harm' ? `<div class="rp-note">${I.info}<span>If anyone is in immediate danger, call your local emergency number now.</span></div>` : '';
      send.disabled = false;
    });
    send.onclick = async () => {
      if (!reason) return; send.disabled = true; err.textContent = ''; send.textContent = 'Sending…';
      try {
        const r = await api('/reports', { body: { kind, targetId: String(targetId ?? ''), reason, details: ta.value.trim() } });
        let blocked = false;
        if (user && $('#rpBlock', sh)?.checked) { try { await api('/social/block/' + encodeURIComponent(user), { body: { block: true } }); blocked = true; } catch (e) { toast(e.message); } }
        $('.rp-sheet', sh).innerHTML = thanksHTML(r) + (blocked ? `<p class="rp-faint rp-center">@${esc(user)} is blocked.</p>` : '');
        $('[data-rp-close]', sh).onclick = close;
        if (blocked && onBlocked) onBlocked(user);
      } catch (e) { err.textContent = e.message; send.disabled = false; send.textContent = 'Submit report'; }
    };
  });
}

// Global delegated listener: any element with data-report-kind + data-report-id opens the sheet.
if (typeof document !== 'undefined' && !window.__rpBound) {
  window.__rpBound = true;
  document.addEventListener('click', e => {
    const el = e.target.closest && e.target.closest('[data-report-kind][data-report-id]'); if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const close = el.closest('.sheet') && document.querySelector('.sheet-scrim.open');
    if (close && el.hasAttribute('data-report-closesheet')) close.click();
    openReport({ kind: el.dataset.reportKind, targetId: el.dataset.reportId, label: el.dataset.reportLabel, username: el.dataset.reportUser });
  }, true);
  window.shukrReport = openReport;
}

// ---------- /report: Report a problem ----------
const CATS = [['bug', 'Bug', 'alert'], ['abuse', 'Abuse', 'shield'], ['scam', 'Scam', 'lock'], ['content', 'Content', 'flag'], ['account', 'Account', 'user'], ['other', 'Other', 'more']];
const CAT_REASON = { bug: 'bug', abuse: 'harassment', scam: 'scam', content: 'other', account: 'other', other: 'other' };
function viewReportForm(qs) {
  const p = shell('Report a problem', { back: '/settings' });
  let cat = CATS.some(c => c[0] === qs?.get?.('c')) ? qs.get('c') : 'bug';
  p.innerHTML = `<div class="rp-page"><div class="rp-hero"><div class="rp-hero-ic">${I.flag}</div><h2>Report a problem</h2><p>Something broken, unsafe or not right? Tell us and a real person will look at it.</p></div>
    <form id="rpForm" class="rp-form" novalidate>
      <label class="lbl">What is it about?</label>
      <div class="rp-cats" role="radiogroup">${CATS.map(([k, l, ic]) => `<button type="button" class="rp-cat ${k === cat ? 'on' : ''}" role="radio" aria-checked="${k === cat}" data-cat="${k}">${I[ic] || ''}<span>${l}</span></button>`).join('')}</div>
      <label class="lbl" for="rpfDetails">What happened?</label>
      <textarea class="input rp-ta" id="rpfDetails" maxlength="1000" rows="5" required placeholder="Describe the problem. Steps to reproduce help a lot for bugs."></textarea>
      <div class="rp-count"><span id="rpfCount">0</span>/1000</div>
      <label class="lbl" for="rpfLink">Link <span class="rp-faint">(optional)</span></label>
      <input class="input" id="rpfLink" type="url" maxlength="300" placeholder="https://…">
      <div class="rp-err" id="rpfErr" role="alert"></div>
      <button class="btn accent block" id="rpfSend">${I.send}<span>Send report</span></button>
      <p class="rp-faint rp-center">If someone is in danger, contact your local emergency services first.</p>
    </form></div>`;
  const ta = $('#rpfDetails', p); ta.oninput = () => { $('#rpfCount', p).textContent = ta.value.length; };
  $$('[data-cat]', p).forEach(b => b.onclick = () => { cat = b.dataset.cat; $$('[data-cat]', p).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); });
  $('#rpForm', p).onsubmit = async e => {
    e.preventDefault(); const err = $('#rpfErr', p), btn = $('#rpfSend', p), details = ta.value.trim(), link = $('#rpfLink', p).value.trim();
    if (details.length < 5) { err.textContent = 'Please describe the problem.'; return; }
    if (link && !/^https?:\/\/\S+$/i.test(link)) { err.textContent = 'That link does not look right (start with https://).'; return; }
    btn.disabled = true; err.textContent = '';
    try {
      const r = await api('/reports', { body: { kind: 'other', reason: CAT_REASON[cat], category: cat, details, link, page: location.hash.slice(0, 200) } });
      p.innerHTML = `<div class="rp-page">${thanksHTML(r).replace('data-rp-close', 'data-rp-home')}</div>`;
      $('[data-rp-home]', p).onclick = () => go('/');
    } catch (e2) { err.textContent = e2.message; btn.disabled = false; }
  };
}

// ---------- /admin/reports: moderation queue ----------
const ST = ['open', 'reviewing', 'actioned', 'dismissed', 'all'];
const HIDEABLE = new Set(['post', 'comment', 'message', 'listing', 'gig', 'job', 'story']);
function ago(t) { const s = (Date.now() - new Date(t)) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd'; }
async function viewAdminReports(qs) {
  const p = shell('Reports', { back: '/settings' });
  if (!state.user?.isAdmin) { p.innerHTML = `<div class="empty"><p>Admins only.</p></div>`; return; }
  let status = ST.includes(qs?.get?.('s')) ? qs.get('s') : 'open', kind = '';
  const load = async () => {
    p.innerHTML = '<div class="loading"><span class="spin"></span></div>';
    let d; try { d = await api(`/reports/admin?status=${status}&kind=${kind}`); } catch (e) { p.innerHTML = `<div class="empty"><p>${esc(e.message)}</p></div>`; return; }
    p.innerHTML = `<div class="rp-admin">
      <div class="rp-tabs">${ST.map(s => `<button class="rp-tab ${s === status ? 'on' : ''}" data-st="${s}">${s[0].toUpperCase() + s.slice(1)}${s !== 'all' && d.counts[s] ? ` <span class="rp-badge">${d.counts[s]}</span>` : ''}</button>`).join('')}</div>
      <select class="input rp-kind" id="rpKind"><option value="">All types</option>${Object.keys(KIND_LABEL).map(k => `<option value="${k}" ${k === kind ? 'selected' : ''}>${k}</option>`).join('')}</select>
      ${d.mail ? '' : `<div class="rp-note">${I.mail}<span>Email is not configured — reports are stored here only.</span></div>`}
      ${d.reports.length ? d.reports.map(r => {
        const sn = r.snapshot || {};
        return `<article class="rp-card" data-id="${r.id}">
        <header><span class="rp-pill rp-k">${esc(r.kind)}</span><span class="rp-pill rp-r rp-r-${escAttr(r.reason)}">${esc(r.reason)}</span><span class="rp-pill">${esc(r.status)}</span><span class="grow"></span><small>#${r.id} · ${ago(r.created_at)}</small></header>
        <div class="rp-meta">By ${r.reporter ? esc(r.reporter_username ? '@' + r.reporter_username : r.reporter_email || 'user ' + r.reporter) : '<b>auto-filter</b>'}${r.target_owner ? ` · about ${esc(r.owner_username ? '@' + r.owner_username : r.owner_name || 'user ' + r.target_owner)}` : ''} · target <code>${esc(r.target_id)}</code>${sn.category ? ` · ${esc(sn.category)}` : ''}</div>
        ${sn.text ? `<blockquote class="rp-snap">${esc(String(sn.text).slice(0, 600))}</blockquote>` : ''}
        ${r.details ? `<p class="rp-det">${esc(r.details)}</p>` : ''}
        ${sn.link ? `<a class="rp-link" href="${escAttr(sn.link)}" target="_blank" rel="noopener noreferrer">${I.external}${esc(sn.link.slice(0, 80))}</a>` : ''}
        ${r.admin_note ? `<p class="rp-faint">Note: ${esc(r.admin_note)}</p>` : ''}${r.action === 'hidden' ? `<p class="rp-faint">${I.eye} Content hidden</p>` : ''}
        <input class="input rp-noteinp" maxlength="1000" placeholder="Private note (optional)">
        <div class="rp-acts">
          ${HIDEABLE.has(r.kind) && r.action !== 'hidden' ? `<button class="btn danger sm" data-a="hide">${I.eye}<span>Hide &amp; action</span></button>` : ''}
          <button class="btn sm" data-a="actioned">${I.check}<span>Actioned</span></button>
          ${r.status !== 'reviewing' ? `<button class="btn ghost sm" data-a="reviewing">Reviewing</button>` : ''}
          <button class="btn ghost sm" data-a="dismissed">${I.x}<span>Dismiss</span></button>
          ${r.target_owner && r.owner_username ? `<button class="btn ghost sm" data-go-u="${escAttr(r.owner_username)}">${I.user}<span>Profile</span></button>` : ''}
        </div></article>`; }).join('') : `<div class="empty"><p>No ${status === 'all' ? '' : status + ' '}reports.</p></div>`}</div>`;
    $$('[data-st]', p).forEach(b => b.onclick = () => { status = b.dataset.st; load(); });
    $('#rpKind', p).onchange = e => { kind = e.target.value; load(); };
    $$('[data-go-u]', p).forEach(b => b.onclick = () => go('/u/' + b.dataset.goU));
    $$('.rp-card [data-a]', p).forEach(b => b.onclick = async () => {
      const card = b.closest('.rp-card'), a = b.dataset.a, note = $('.rp-noteinp', card).value.trim();
      b.disabled = true;
      try {
        const r = await api('/reports/admin/' + card.dataset.id, { body: { status: a === 'hide' ? 'actioned' : a, action: a === 'hide' ? 'hide' : 'none', note: note || undefined } });
        toast(a === 'hide' ? (r.hidden === false ? 'Marked actioned (content already gone)' : 'Content hidden') : 'Updated'); load();
      } catch (e) { toast(e.message); b.disabled = false; }
    });
  };
  load();
}

export const routes = [
  [/^\/report$/, (m, qs) => viewReportForm(qs), 'report'],
  [/^\/admin\/reports$/, (m, qs) => viewAdminReports(qs), 'admin-reports'],
];
