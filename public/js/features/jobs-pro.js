// Jobs Pro (client): LinkedIn/Indeed-style jobs. Routes: /jobs, /jobs/new, /jobs/:id, /jobs/me, /jobs/hire, /jobs/hire/:id
// Server: lib/features/jobs-pro.js (paid access via existing /api/jobs/subscribe → checkout()).
import { $, $$, esc, escAttr, I, api, state, shell, go, sheet, toast, onCleanup, confirmSheet } from '../core.js';
import { checkout } from '../views-money.js';

const TYPE_L = { 'full-time': 'Full-time', 'part-time': 'Part-time', contract: 'Contract', temporary: 'Temporary', internship: 'Internship', volunteer: 'Volunteer' };
const WORK_L = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };
const SEN_L = { intern: 'Intern', entry: 'Entry level', mid: 'Mid level', senior: 'Senior', lead: 'Lead', manager: 'Manager', director: 'Director', executive: 'Executive' };
const PERK_L = { prayer_room: 'Prayer room', jummah_break: 'Jummah break', halal_food: 'Halal food', modest_dress: 'Modest-dress friendly', ramadan_hours: 'Ramadan hours' };
const PERK_I = { prayer_room: 'mosque', jummah_break: 'clock', halal_food: 'leaf', modest_dress: 'users', ramadan_hours: 'moon' };
const ST_L = { sent: 'Sent', viewed: 'Viewed', shortlisted: 'Shortlisted', interview: 'Interview', offer: 'Offer', rejected: 'Not selected', withdrawn: 'Withdrawn' };
const STEPS = ['sent', 'viewed', 'shortlisted', 'interview', 'offer'];
const PERIOD_L = { hour: 'hr', day: 'day', week: 'wk', month: 'mo', year: 'yr' };
const loading = '<div class="loading"><span class="spin"></span></div>';
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 3600 ? Math.max(1, Math.floor(s / 60)) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : s < 604800 ? Math.floor(s / 86400) + 'd ago' : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
const fmtN = n => { n = +n; return n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1e4 ? Math.round(n / 1000) + 'k' : n.toLocaleString(); };
const salary = j => { const d = j.details || {}; if (d.salaryMin == null && d.salaryMax == null) return j.salary || '';
  const r = d.salaryMin != null && d.salaryMax != null ? `${fmtN(d.salaryMin)}–${fmtN(d.salaryMax)}` : d.salaryMin != null ? `From ${fmtN(d.salaryMin)}` : `Up to ${fmtN(d.salaryMax)}`;
  return `${d.currency || ''} ${r}/${PERIOD_L[d.period] || 'yr'}`.trim(); };
const work = j => j.workplace || j.details?.workplace || (j.remote ? 'remote' : 'onsite');
const logo = (j, cls = '') => { const u = j.details?.logo || j.logo; const ch = esc((j.company || '?').trim()[0]?.toUpperCase() || '?');
  return `<span class="jbp-logo ${cls}">${u ? `<img src="${escAttr(u)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<b>${ch}</b></span>`; };
const tabs = cur => `<nav class="jbp-tabs"><a href="#/jobs" ${cur === 'find' ? 'aria-current="page"' : ''}>${I.search}Find</a><a href="#/jobs/me" ${cur === 'me' ? 'aria-current="page"' : ''}>${I.user}My jobs</a><a href="#/jobs/hire" ${cur === 'hire' ? 'aria-current="page"' : ''}>${I.briefcase}Hiring</a></nav>`;
const share = (title, path) => { const url = location.origin + '/#' + path; navigator.share ? navigator.share({ title, url }).catch(() => {}) : (navigator.clipboard?.writeText(url), toast('Link copied')); };

// ---------- Paywall (plan cards; payment through existing /api/jobs/subscribe) ----------
function planCards(prices, want, preview = []) {
  const card = (plan, title, price, perks, hot) => `<div class="jbp-plan ${hot ? 'hot' : ''}"><div class="jbp-plan-h"><span class="jbp-plan-ic">${plan === 'jobs-seek' ? I.search : I.briefcase}</span><div><b>${title}</b><div class="jbp-price">$${price}<small>/month</small></div></div></div>
    <ul>${perks.map(x => `<li>${I.check}<span>${x}</span></li>`).join('')}</ul><button class="btn ${hot ? 'accent' : 'ghost'} block" data-sub="${plan}">Get ${title}</button></div>`;
  return `<div class="jbp-hero"><b>${want === 'jobs-hire' ? 'Hire great talent' : 'Find great work'}</b><span>${want === 'jobs-hire' ? 'Post detailed jobs, screen applicants and manage your pipeline.' : 'Search jobs with prayer-friendly perks, apply with one CV and track every application.'}</span></div>
    ${want !== 'jobs-hire' ? `<a class="jbp-prem" href="#/premium"><span>${I.crown || I.sparkle}</span><div class="grow"><b>Included in Shukr Premium</b><small>Job search, applications and unlimited freelance proposals — plus everything else in Premium.</small></div><em>See Premium</em></a>` : ''}
    <div class="jbp-plans">${card('jobs-seek', 'Job Seeker', prices['jobs-seek'], ['Search and filter every job', 'One CV profile for all applications', 'Saved searches and job alerts', 'Track applications from sent to offer'], false)}
    ${card('jobs-hire', 'Hiring', prices['jobs-hire'], ['Post detailed job listings', 'Screening questions', 'Applicant pipeline with private notes', 'Message applicants directly'], want === 'jobs-hire')}</div>
    <p class="faint small jbp-c">Renews monthly. Cancel anytime.</p>
    ${preview.length ? `<h4 class="jbp-h">Recently posted</h4>${preview.map(j => `<div class="jbp-card jbp-blur">${logo(j)}<div class="jbp-cb"><b>${esc(j.title)}</b><small>${esc(j.company)} · ${esc(j.location || WORK_L[work(j)])}</small></div></div>`).join('')}` : ''}`;
}
function bindPlans(root, again) {
  $$('[data-sub]', root).forEach(b => b.onclick = async () => { b.disabled = true; try { const r = await api('/jobs/subscribe', { body: { plan: b.dataset.sub } }); checkout(r.checkout, again); } catch (e) { toast(e.message); } b.disabled = false; });
}
const lockedView = (p, e, top, again) => { p.innerHTML = top + planCards(e.data?.prices || { 'jobs-seek': 2, 'jobs-hire': 8 }, e.data?.plan, e.data?.preview || []); bindPlans(p, again); };

function jobCard(j) {
  const s = salary(j), perks = (j.details?.perks || []).slice(0, 3);
  return `<a class="jbp-card" href="#/jobs/${+j.id}">${logo(j)}<div class="jbp-cb"><b class="jbp-t">${esc(j.title)}</b><small>${esc(j.company)}${j.location ? ' · ' + esc(j.location) : ''}</small>
    <div class="jbp-tags"><span>${WORK_L[work(j)]}</span><span>${TYPE_L[j.type] || esc(j.type || '')}</span>${j.seniority ? `<span>${SEN_L[j.seniority] || ''}</span>` : ''}${s ? `<span class="jbp-sal">${esc(s)}</span>` : ''}</div>
    ${perks.length ? `<div class="jbp-perks">${perks.map(k => `<span>${I[PERK_I[k]] || ''}${PERK_L[k]}</span>`).join('')}</div>` : ''}
    <div class="jbp-meta">${ago(j.created_at)}${j.applied ? ` · <span class="jbp-ok">${I.check}${ST_L[j.applied] || 'Applied'}</span>` : ''}${j.saved ? ` · ${I.bookmark}Saved` : ''}</div></div></a>`;
}

// ---------- Search ----------
const FKEYS = ['q', 'loc', 'workplace', 'type', 'seniority', 'smin', 'smax', 'within', 'skills', 'perks', 'sort'];
export async function viewJobsPro(query) {
  const lt = query?.get?.('tab'); if (lt === 'hire') return go('/jobs/hire'); if (lt === 'mine') return go('/jobs/me'); // legacy ?tab links
  const p = shell('Jobs'); let alive = true; onCleanup(() => { alive = false; });
  const f = {}; for (const k of FKEYS) { const v = query?.get?.(k); if (v) f[k] = v; } f.sort ||= 'recent';
  const qs = (extra = {}) => new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v !== '' && v != null)).toString();
  const top = tabs('find');
  p.innerHTML = top + loading;
  const head = `${top}<form class="jbp-search" id="jbpF"><label class="jbp-in">${I.search}<input name="q" placeholder="Job title, skill or company" value="${escAttr(f.q || '')}" maxlength="80"></label>
    <label class="jbp-in">${I.pin}<input name="loc" placeholder="City or “remote”" value="${escAttr(f.loc || '')}" maxlength="80"></label><button class="btn accent" type="submit">Search</button></form>
    <div class="jbp-chips"><button class="jbp-chip ${f.workplace === 'remote' ? 'on' : ''}" data-chip="workplace:remote">Remote</button><button class="jbp-chip ${f.workplace === 'hybrid' ? 'on' : ''}" data-chip="workplace:hybrid">Hybrid</button>
    <button class="jbp-chip ${f.within === '7' ? 'on' : ''}" data-chip="within:7">Past week</button><button class="jbp-chip ${(f.perks || '').includes('prayer_room') ? 'on' : ''}" data-chip="perks:prayer_room">${I.mosque}Prayer room</button>
    <button class="jbp-chip" id="jbpMore">${I.sliders}Filters${['type', 'seniority', 'smin', 'smax', 'skills'].filter(k => f[k]).length ? ' · ' + ['type', 'seniority', 'smin', 'smax', 'skills'].filter(k => f[k]).length : ''}</button></div>`;
  let page = 0, data;
  try { data = await api('/jobs-pro/search?' + qs()); } catch (e) { if (!alive) return; if (e.status === 402) return lockedView(p, e, top, () => viewJobsPro(query)); p.innerHTML = top + `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!alive) return;
  const sortSel = `<select class="jbp-sort" id="jbpSort">${[['recent', 'Newest'], ['relevance', 'Most relevant'], ['salary', 'Highest pay'], ['deadline', 'Closing soon']].map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const render = () => {
    p.innerHTML = head + `<div class="jbp-bar"><span><b>${data.total}</b> job${data.total === 1 ? '' : 's'}</span>${sortSel}<button class="btn ghost sm" id="jbpSave">${I.bookmark}Save search</button></div>
      <div id="jbpList">${data.jobs.length ? data.jobs.map(jobCard).join('') : `<div class="empty"><div class="big">${I.briefcase}</div>No jobs match yet. Save this search and we’ll alert you when one is posted.</div>`}</div>
      ${data.more ? '<button class="btn ghost block" id="jbpNext">Load more</button>' : ''}`;
    $('#jbpF', p).onsubmit = e => { e.preventDefault(); const fd = new FormData(e.target); go('/jobs?' + qs({ q: fd.get('q').trim(), loc: fd.get('loc').trim() })); };
    $$('[data-chip]', p).forEach(b => b.onclick = () => { const [k, v] = b.dataset.chip.split(':'); const on = k === 'perks' ? (f.perks || '').split(',').includes(v) : f[k] === v;
      go('/jobs?' + qs({ [k]: on ? '' : v })); });
    $('#jbpSort', p).onchange = e => go('/jobs?' + qs({ sort: e.target.value }));
    $('#jbpMore', p).onclick = () => filterSheet(f, nf => go('/jobs?' + qs(nf)));
    $('#jbpSave', p).onclick = () => saveSearchSheet(f);
    const nx = $('#jbpNext', p); if (nx) nx.onclick = async () => { nx.disabled = true; try { page++; const r = await api('/jobs-pro/search?' + qs({ page })); data.jobs.push(...r.jobs); data.more = r.more; render(); } catch (e) { toast(e.message); nx.disabled = false; } };
  };
  render();
}
function filterSheet(f, apply) {
  const opt = (o, cur, any) => `<option value="">${any}</option>` + Object.entries(o).map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('');
  sheet(`<h3>Filters</h3><form class="jbp-form" id="jbpFl">
    <label>Workplace<select name="workplace">${opt(WORK_L, f.workplace, 'Any')}</select></label>
    <label>Job type<select name="type">${opt(TYPE_L, f.type, 'Any')}</select></label>
    <label>Seniority<select name="seniority">${opt(SEN_L, f.seniority, 'Any')}</select></label>
    <div class="jbp-row"><label>Min yearly pay<input name="smin" type="number" min="0" inputmode="numeric" value="${escAttr(f.smin || '')}"></label><label>Max yearly pay<input name="smax" type="number" min="0" inputmode="numeric" value="${escAttr(f.smax || '')}"></label></div>
    <label>Posted within<select name="within">${opt({ 1: '24 hours', 3: '3 days', 7: '7 days', 14: '14 days', 30: '30 days' }, f.within, 'Any time')}</select></label>
    <label>Skills (comma separated)<input name="skills" maxlength="200" value="${escAttr(f.skills || '')}" placeholder="excel, react, arabic"></label>
    <fieldset class="jbp-checks"><legend>Islamic-workplace perks</legend>${Object.entries(PERK_L).map(([k, l]) => `<label><input type="checkbox" name="perks" value="${k}" ${(f.perks || '').split(',').includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</fieldset>
    <div class="jbp-row"><button type="button" class="btn ghost" id="jbpClr">Clear</button><button class="btn accent">Show jobs</button></div></form>`, (el, close) => {
    $('#jbpClr', el).onclick = () => { close(); apply({ workplace: '', type: '', seniority: '', smin: '', smax: '', within: '', skills: '', perks: '' }); };
    $('#jbpFl', el).onsubmit = e => { e.preventDefault(); const fd = new FormData(e.target); close();
      apply({ workplace: fd.get('workplace'), type: fd.get('type'), seniority: fd.get('seniority'), smin: fd.get('smin'), smax: fd.get('smax'), within: fd.get('within'), skills: fd.get('skills').trim(), perks: fd.getAll('perks').join(',') }); };
  });
}
function saveSearchSheet(f) {
  const name = [f.q, f.loc, WORK_L[f.workplace]].filter(Boolean).join(' · ') || 'All jobs';
  sheet(`<h3>Save this search</h3><form class="jbp-form" id="jbpSS"><label>Name<input name="name" maxlength="60" value="${escAttr(name)}"></label>
    <label class="jbp-sw"><input type="checkbox" name="alert" checked> Notify me about new matching jobs (at most once a day)</label><button class="btn accent block">Save</button></form>`, (el, close) => {
    $('#jbpSS', el).onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target);
      const filters = { ...f, skills: f.skills || '', perks: f.perks || '' };
      try { await api('/jobs-pro/searches', { body: { name: fd.get('name'), alert: !!fd.get('alert'), filters } }); close(); toast('Search saved — see it in My jobs'); } catch (er) { toast(er.message); } };
  });
}

// ---------- Detail ----------
export async function viewJobDetail(id) {
  const p = shell('Job', { back: '/jobs' }); let alive = true; onCleanup(() => { alive = false; }); p.innerHTML = loading;
  let r; try { r = await api('/jobs-pro/jobs/' + id); } catch (e) { if (!alive) return; if (e.status === 402) return lockedView(p, e, '', () => viewJobDetail(id)); p.innerHTML = `<div class="empty"><div class="big">${I.briefcase}</div>${esc(e.message)}</div>`; return; }
  if (!alive) return;
  const j = r.job, d = j.details || {}, s = salary(j), c = r.company;
  const sec = (title, items, icon = 'check') => items?.length ? `<section class="jbp-sec"><h4>${title}</h4><ul class="jbp-ul">${items.map(x => `<li>${I[icon]}<span>${esc(x)}</span></li>`).join('')}</ul></section>` : '';
  const closed = j.status !== 'open', dl = d.deadline || j.deadline;
  const applyBtn = r.mine ? `<a class="btn accent block" href="#/jobs/hire/${+j.id}">${I.users}Applicants (${r.applicants || 0})</a>`
    : closed ? '<button class="btn block" disabled>This job is closed</button>'
    : r.application ? `<a class="btn block" href="#/jobs/me">${I.check}Applied · ${ST_L[r.application.status] || 'Sent'}</a>`
    : j.applyVia === 'url' ? `<a class="btn accent block" href="${escAttr(j.apply_url || '')}" target="_blank" rel="noopener nofollow">${I.external}Apply on company site</a>`
    : j.applyVia === 'email' ? `<a class="btn accent block" href="mailto:${escAttr(j.apply_email || '')}?subject=${encodeURIComponent('Application: ' + j.title)}">${I.mail}Apply by email</a>`
    : `<button class="btn accent block" id="jbpApply">${I.send}Easy apply</button>`;
  p.innerHTML = `<div class="jbp-dhead">${logo(j, 'lg')}<div><h2>${esc(j.title)}</h2><div class="jbp-co">${esc(j.company)}${j.location ? ' · ' + esc(j.location) : ''}</div>
      <div class="faint small">${ago(j.created_at)}${dl ? ` · Apply by ${esc(new Date(dl).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }))}` : ''}${closed ? ' · Closed' : ''}</div></div></div>
    <div class="jbp-tags big"><span>${I.pin}${WORK_L[work(j)]}</span><span>${I.briefcase}${TYPE_L[j.type] || esc(j.type || '')}</span>${j.seniority ? `<span>${I.chart}${SEN_L[j.seniority] || ''}</span>` : ''}${s ? `<span class="jbp-sal">${I.dollar}${esc(s)}</span>` : ''}</div>
    <div class="jbp-acts">${applyBtn}<div class="jbp-acts2"><button class="btn ghost" id="jbpSv">${r.saved ? I.bookmark + 'Saved' : I.bookmark + 'Save'}</button><button class="btn ghost" id="jbpSh">${I.share}Share</button>
      ${r.mine ? `<a class="btn ghost" href="#/jobs/new?edit=${+j.id}">${I.edit}Edit</a>` : `<button class="btn ghost" data-report-kind="job" data-report-id="${+j.id}">${I.flag}Report</button>`}</div></div>
    ${d.perks?.length ? `<section class="jbp-sec jbp-islam"><h4>${I.mosque}Islamic-workplace perks</h4><div class="jbp-perks big">${d.perks.map(k => `<span>${I[PERK_I[k]] || ''}${PERK_L[k] || ''}</span>`).join('')}</div></section>` : ''}
    <section class="jbp-sec"><h4>About the role</h4><div class="jbp-desc">${esc(j.description).replace(/\n/g, '<br>')}</div></section>
    ${sec('Responsibilities', d.responsibilities, 'target')}${sec('Must have', d.mustHave, 'check')}${sec('Nice to have', d.niceToHave, 'plus')}${sec('Benefits', d.benefits, 'gift')}
    ${d.skills?.length ? `<section class="jbp-sec"><h4>Skills</h4><div class="jbp-skills">${d.skills.map(k => `<a href="#/jobs?skills=${encodeURIComponent(k.toLowerCase())}">${esc(k)}</a>`).join('')}</div></section>` : ''}
    ${d.questions?.length && !r.mine ? `<p class="faint small">${I.info} This employer asks ${d.questions.length} screening question${d.questions.length === 1 ? '' : 's'} when you apply.</p>` : ''}
    <section class="jbp-company">${logo(j)}<div class="jbp-cb"><b>${esc(c.name)}</b><small>${c.openJobs} open job${c.openJobs === 1 ? '' : 's'}${c.poster ? ' · posted by ' + esc(c.poster) : ''}</small></div>
      <div class="jbp-cacts">${c.website ? `<a class="btn ghost sm" href="${escAttr(c.website)}" target="_blank" rel="noopener nofollow">${I.globe}Website</a>` : ''}<a class="btn ghost sm" href="#/jobs?q=${encodeURIComponent(c.name)}">${I.search}All jobs</a></div></section>
    ${r.similar.length ? `<h4 class="jbp-h">Similar jobs</h4>${r.similar.map(jobCard).join('')}` : ''}`;
  $('#jbpSv', p).onclick = async e => { const b = e.currentTarget; try { const x = await api(`/jobs-pro/jobs/${j.id}/save`, { body: { save: !r.saved } }); r.saved = x.saved; b.innerHTML = I.bookmark + (r.saved ? 'Saved' : 'Save'); toast(r.saved ? 'Saved' : 'Removed'); } catch (er) { toast(er.message); } };
  $('#jbpSh', p).onclick = () => share(`${j.title} at ${j.company}`, '/jobs/' + j.id);
  const ap = $('#jbpApply', p); if (ap) ap.onclick = () => applySheet(j, () => viewJobDetail(id));
}

async function applySheet(j, done) {
  let cv; try { cv = (await api('/jobs-pro/cv')).cv; } catch (e) { return toast(e.message); }
  if (!cv?.headline) { toast('Build your CV profile first — you only do this once'); return go('/jobs/me?tab=cv&next=' + j.id); }
  const qs = j.details?.questions || [];
  sheet(`<h3>Apply to ${esc(j.title)}</h3><div class="jbp-cvmini">${I.user}<div><b>${esc(state.user?.name || '')}</b><small>${esc(cv.headline)}</small></div><a href="#/jobs/me?tab=cv">Edit CV</a></div>
    <form class="jbp-form" id="jbpAp">${qs.map((x, i) => `<label>${esc(x.q)}${x.required ? ' <i class="jbp-req">*</i>' : ''}${x.type === 'yesno' ? `<select name="a${i}" ${x.required ? 'required' : ''}><option value="">Choose</option><option>Yes</option><option>No</option></select>` : `<textarea name="a${i}" rows="2" maxlength="1000" ${x.required ? 'required' : ''}></textarea>`}</label>`).join('')}
    <label>Cover note (optional)<textarea name="note" rows="3" maxlength="2000" placeholder="Why you’re a great fit"></textarea></label><button class="btn accent block">${I.send}Send application</button></form>`, (el, close) => {
    $('[href="#/jobs/me?tab=cv"]', el).onclick = () => close();
    $('#jbpAp', el).onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target), b = e.target.querySelector('button'); b.disabled = true;
      try { await api(`/jobs-pro/jobs/${j.id}/apply`, { body: { note: fd.get('note'), answers: qs.map((_, i) => fd.get('a' + i) || '') } }); close(); toast('Application sent'); done(); }
      catch (er) { toast(er.message); b.disabled = false; if (er.data?.needCv) { close(); go('/jobs/me?tab=cv'); } } };
  });
}

// ---------- Post / edit ----------
export async function viewJobNew(query) {
  const editId = +(query?.get?.('edit') || 0);
  const p = shell(editId ? 'Edit job' : 'Post a job', { back: editId ? '/jobs/' + editId : '/jobs/hire' }); let alive = true; onCleanup(() => { alive = false; }); p.innerHTML = loading;
  let me, j = null; try { me = await api('/jobs-pro/me'); if (editId) j = (await api('/jobs-pro/jobs/' + editId)).job; } catch (e) { p.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!alive) return;
  if (!me.hiring) { p.innerHTML = tabs('hire') + planCards(me.prices, 'jobs-hire'); return bindPlans(p, () => viewJobNew(query)); }
  const d = j?.details || {}, v = x => escAttr(x ?? ''), ta = a => esc((a || []).join('\n'));
  const opt = (o, cur) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${l}</option>`).join('');
  let qs = (d.questions || []).slice();
  p.innerHTML = `<form class="jbp-form jbp-post" id="jbpPost">
    <fieldset><legend>The role</legend><label>Job title *<input name="title" required maxlength="100" value="${v(j?.title)}" placeholder="e.g. Junior accountant"></label>
      <div class="jbp-row"><label>Employment type<select name="type">${opt(TYPE_L, j?.type || 'full-time')}</select></label><label>Seniority<select name="seniority"><option value="">Not specified</option>${opt(SEN_L, j?.seniority || d.seniority)}</select></label></div>
      <div class="jbp-row"><label>Workplace<select name="workplace">${opt(WORK_L, j ? work(j) : 'onsite')}</select></label><label>Location<input name="location" maxlength="100" value="${v(j?.location)}" placeholder="City, country"></label></div></fieldset>
    <fieldset><legend>Company</legend><label>Company name *<input name="company" required maxlength="100" value="${v(j?.company)}"></label>
      <label>Logo image URL<input name="logo" type="url" maxlength="300" value="${v(d.logo)}" placeholder="https://…"></label><label>Website<input name="website" type="url" maxlength="300" value="${v(d.website)}" placeholder="https://…"></label></fieldset>
    <fieldset><legend>Pay</legend><div class="jbp-row"><label>Min<input name="salaryMin" type="number" min="0" step="any" inputmode="decimal" value="${v(d.salaryMin)}"></label><label>Max<input name="salaryMax" type="number" min="0" step="any" inputmode="decimal" value="${v(d.salaryMax)}"></label></div>
      <div class="jbp-row"><label>Currency<input name="currency" maxlength="3" value="${v(d.currency || 'USD')}" style="text-transform:uppercase"></label><label>Per<select name="period">${opt({ hour: 'Hour', day: 'Day', week: 'Week', month: 'Month', year: 'Year' }, d.period || 'year')}</select></label></div></fieldset>
    <fieldset><legend>Details</legend><label>Description * (30+ characters)<textarea name="description" required minlength="30" maxlength="6000" rows="5">${esc(j?.description || '')}</textarea></label>
      <label>Responsibilities (one per line)<textarea name="responsibilities" rows="4" maxlength="4000">${ta(d.responsibilities)}</textarea></label>
      <label>Must-have requirements (one per line)<textarea name="mustHave" rows="3" maxlength="3000">${ta(d.mustHave)}</textarea></label>
      <label>Nice-to-have (one per line)<textarea name="niceToHave" rows="3" maxlength="3000">${ta(d.niceToHave)}</textarea></label>
      <label>Benefits (one per line)<textarea name="benefits" rows="3" maxlength="2000">${ta(d.benefits)}</textarea></label>
      <label>Skills (comma separated)<input name="skills" maxlength="600" value="${v((d.skills || []).join(', '))}" placeholder="Excel, bookkeeping, Arabic"></label></fieldset>
    <fieldset class="jbp-checks"><legend>Islamic-workplace perks</legend>${Object.entries(PERK_L).map(([k, l]) => `<label><input type="checkbox" name="perks" value="${k}" ${(d.perks || []).includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</fieldset>
    <fieldset><legend>Applying</legend><label>Application deadline<input name="deadline" type="date" value="${v(d.deadline || (j?.deadline ? String(j.deadline).slice(0, 10) : ''))}"></label>
      <label>How to apply<select name="applyVia" id="jbpVia">${opt({ inapp: 'In Shukr (CV + screening questions)', email: 'By email', url: 'On our website' }, d.applyVia || (j?.apply_url ? 'url' : j?.apply_email ? 'email' : 'inapp'))}</select></label>
      <label class="jbp-via" data-via="email">Application email<input name="applyEmail" type="email" maxlength="120" value="${v(j?.apply_email)}"></label>
      <label class="jbp-via" data-via="url">Application link<input name="applyUrl" type="url" maxlength="300" value="${v(j?.apply_url)}" placeholder="https://…"></label>
      <div class="jbp-via" data-via="inapp"><b class="small">Screening questions</b><div id="jbpQs"></div><button type="button" class="btn ghost sm" id="jbpAddQ">${I.plus}Add question</button></div></fieldset>
    <p class="faint small">${I.info} Keep it halal: no roles involving alcohol, gambling, interest-based lending or other haram work. Posts are reviewed when reported.</p>
    <button class="btn accent block" id="jbpGo">${editId ? 'Save changes' : 'Publish job'}</button>
    ${editId ? `<button type="button" class="btn ghost block" id="jbpClose">${j?.status === 'open' ? 'Close this job' : 'Reopen this job'}</button>` : ''}</form>`;
  const rq = () => { $('#jbpQs', p).innerHTML = qs.map((x, i) => `<div class="jbp-q"><input data-qi="${i}" maxlength="200" value="${escAttr(x.q)}" placeholder="Question"><select data-qt="${i}"><option value="text" ${x.type !== 'yesno' ? 'selected' : ''}>Text</option><option value="yesno" ${x.type === 'yesno' ? 'selected' : ''}>Yes/No</option></select>
      <label class="jbp-sw"><input type="checkbox" data-qr="${i}" ${x.required ? 'checked' : ''}>Required</label><button type="button" class="jbp-x" data-qd="${i}" aria-label="Remove">${I.x}</button></div>`).join('');
    $$('[data-qi]', p).forEach(e => e.oninput = () => { qs[+e.dataset.qi].q = e.value; }); $$('[data-qt]', p).forEach(e => e.onchange = () => { qs[+e.dataset.qt].type = e.value; });
    $$('[data-qr]', p).forEach(e => e.onchange = () => { qs[+e.dataset.qr].required = e.checked; }); $$('[data-qd]', p).forEach(e => e.onclick = () => { qs.splice(+e.dataset.qd, 1); rq(); }); };
  rq(); $('#jbpAddQ', p).onclick = () => { if (qs.length >= 8) return toast('Up to 8 questions'); qs.push({ q: '', type: 'text', required: false }); rq(); };
  const via = () => $$('.jbp-via', p).forEach(e => { e.hidden = e.dataset.via !== $('#jbpVia', p).value; }); $('#jbpVia', p).onchange = via; via();
  $('#jbpPost', p).onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target), b = $('#jbpGo', p); b.disabled = true;
    const body = Object.fromEntries([...fd.entries()].filter(([k]) => k !== 'perks')); body.perks = fd.getAll('perks'); body.questions = qs.filter(x => x.q.trim()); body.currency = (body.currency || 'USD').toUpperCase();
    try { const r = editId ? await api('/jobs-pro/jobs/' + editId, { method: 'PUT', body }) : await api('/jobs-pro/jobs', { body }); toast(editId ? 'Saved' : 'Job published'); go('/jobs/' + r.id); }
    catch (er) { toast(er.message); b.disabled = false; } };
  const cl = $('#jbpClose', p); if (cl) cl.onclick = async () => { try { await api(`/jobs-pro/jobs/${editId}/status`, { body: { status: j.status === 'open' ? 'closed' : 'open' } }); toast('Updated'); go('/jobs/hire'); } catch (er) { toast(er.message); } };
}

// ---------- Seeker: tracker, saved, searches, CV ----------
export async function viewJobsMe(query) {
  const tab = ['apps', 'saved', 'alerts', 'cv'].includes(query?.get?.('tab')) ? query.get('tab') : 'apps';
  const p = shell('My jobs', { back: '/jobs' }); let alive = true; onCleanup(() => { alive = false; });
  const sub = `${tabs('me')}<div class="jbp-seg">${[['apps', 'Applications'], ['saved', 'Saved'], ['alerts', 'Alerts'], ['cv', 'My CV']].map(([k, l]) => `<a href="#/jobs/me?tab=${k}" ${tab === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>`;
  p.innerHTML = sub + loading;
  if (tab === 'cv') return cvBuilder(p, sub, query?.get?.('next'));
  if (tab === 'alerts') {
    let r; try { r = await api('/jobs-pro/searches'); } catch (e) { p.innerHTML = sub + `<div class="empty">${esc(e.message)}</div>`; return; } if (!alive) return;
    const fq = f => new URLSearchParams(Object.entries(f || {}).filter(([k, v]) => FKEYS.includes(k) && v !== '' && v != null && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v])).toString();
    p.innerHTML = sub + (r.searches.length ? r.searches.map(s => `<div class="jbp-card jbp-ss"><span class="jbp-logo">${I.bookmark}</span><div class="jbp-cb"><b>${esc(s.name)}</b><small>${s.new_count ? `<span class="jbp-new">${s.new_count} new</span> · ` : ''}Saved ${ago(s.created_at)}</small></div>
        <div class="jbp-ssa"><a class="btn ghost sm" href="#/jobs?${escAttr(fq(s.filters))}" data-seen="${+s.id}">View</a><label class="jbp-sw" title="Job alerts"><input type="checkbox" data-alert="${+s.id}" ${s.alert ? 'checked' : ''}>${I.speaker}</label><button class="jbp-x" data-del="${+s.id}" aria-label="Delete">${I.trash}</button></div></div>`).join('')
      : `<div class="empty"><div class="big">${I.bookmark}</div>No saved searches yet. Search for jobs and tap “Save search” to get alerts.</div>`) + `<p class="faint small jbp-c">Alerts come as a notification, at most once a day.</p>`;
    $$('[data-seen]', p).forEach(a => a.addEventListener('click', () => api('/jobs-pro/searches/' + a.dataset.seen, { method: 'PUT', body: { seen: true } }).catch(() => {})));
    $$('[data-alert]', p).forEach(c => c.onchange = () => api('/jobs-pro/searches/' + c.dataset.alert, { method: 'PUT', body: { alert: c.checked } }).then(() => toast(c.checked ? 'Alerts on' : 'Alerts off')).catch(e => toast(e.message)));
    $$('[data-del]', p).forEach(b => b.onclick = async () => { await api('/jobs-pro/searches/' + b.dataset.del, { method: 'DELETE' }).catch(e => toast(e.message)); viewJobsMe(query); });
    return;
  }
  let r; try { r = await api('/jobs-pro/applications'); } catch (e) { p.innerHTML = sub + `<div class="empty">${esc(e.message)}</div>`; return; } if (!alive) return;
  if (tab === 'saved') { p.innerHTML = sub + (r.saved.length ? r.saved.map(jobCard).join('') : `<div class="empty"><div class="big">${I.bookmark}</div>Jobs you save show up here.</div>`); return; }
  const counts = {}; r.applications.forEach(a => { counts[a.status] = (counts[a.status] || 0) + 1; });
  const step = a => { const i = STEPS.indexOf(a.status); return `<div class="jbp-steps ${a.status === 'rejected' ? 'no' : ''}">${STEPS.map((s, k) => `<i class="${a.status !== 'rejected' && k <= i ? 'on' : ''}" title="${ST_L[s]}"></i>`).join('')}</div>`; };
  p.innerHTML = sub + `<div class="jbp-stats">${['sent', 'viewed', 'shortlisted', 'interview', 'offer'].map(s => `<div><b>${counts[s] || 0}</b><small>${ST_L[s]}</small></div>`).join('')}</div>` +
    (r.applications.length ? r.applications.map(a => `<a class="jbp-card" href="#/jobs/${+a.job_id}">${logo({ company: a.company, logo: a.logo })}<div class="jbp-cb"><b class="jbp-t">${esc(a.title)}</b><small>${esc(a.company)}${a.location ? ' · ' + esc(a.location) : ''}</small>
      <div class="jbp-st"><span class="jbp-badge s-${escAttr(a.status)}">${ST_L[a.status] || esc(a.status)}</span><span class="faint small">Applied ${ago(a.created_at)}${a.job_status !== 'open' ? ' · job closed' : ''}</span></div>${step(a)}</div></a>`).join('')
      : `<div class="empty"><div class="big">${I.send}</div>You haven’t applied yet.<div style="margin-top:12px"><a class="btn accent" href="#/jobs">Find jobs</a></div></div>`);
}

async function cvBuilder(p, sub, next) {
  let r; try { r = await api('/jobs-pro/cv'); } catch (e) { p.innerHTML = sub + `<div class="empty">${esc(e.message)}</div>`; return; }
  const cv = r.cv || { headline: '', summary: '', location: '', phone: '', experience: [], education: [], skills: [], languages: [], links: [], cvUrl: '' };
  const lists = { experience: cv.experience.slice(), education: cv.education.slice(), languages: cv.languages.slice(), links: cv.links.slice() };
  const SPEC = {
    experience: [['title', 'Job title'], ['company', 'Company'], ['start', 'Start (e.g. 2022)'], ['end', 'End (blank = now)'], ['desc', 'What you did', 'ta']],
    education: [['school', 'School / university'], ['degree', 'Degree'], ['field', 'Field of study'], ['start', 'Start'], ['end', 'End']],
    languages: [['name', 'Language'], ['level', 'Level (e.g. fluent)']], links: [['label', 'Label (LinkedIn, portfolio)'], ['url', 'https://…']]
  };
  const block = k => lists[k].map((x, i) => `<div class="jbp-item">${SPEC[k].map(([f, ph, t]) => t === 'ta' ? `<textarea data-l="${k}" data-i="${i}" data-f="${f}" rows="2" maxlength="800" placeholder="${ph}">${esc(x[f] || '')}</textarea>` : `<input data-l="${k}" data-i="${i}" data-f="${f}" maxlength="${f === 'url' ? 300 : 100}" placeholder="${ph}" value="${escAttr(x[f] || '')}">`).join('')}<button type="button" class="jbp-x" data-rm="${k}:${i}" aria-label="Remove">${I.x}</button></div>`).join('');
  const render = () => {
    p.innerHTML = sub + `<div class="jbp-hero sm"><b>Your CV profile</b><span>Built once, sent with every in-app application. Employers only see it when you apply.</span></div>
    <form class="jbp-form" id="jbpCv"><fieldset><legend>Basics</legend><label>Headline *<input name="headline" required maxlength="120" value="${escAttr(cv.headline)}" placeholder="e.g. Junior accountant · ACCA part-qualified"></label>
      <label>Summary<textarea name="summary" rows="3" maxlength="1500">${esc(cv.summary)}</textarea></label><div class="jbp-row"><label>Location<input name="location" maxlength="100" value="${escAttr(cv.location)}"></label><label>Phone<input name="phone" maxlength="40" value="${escAttr(cv.phone)}"></label></div>
      <label>CV file link (optional)<input name="cvUrl" maxlength="300" value="${escAttr(cv.cvUrl)}" placeholder="https://… (PDF on your drive)"></label></fieldset>
    ${['experience', 'education', 'languages', 'links'].map(k => `<fieldset><legend>${{ experience: 'Experience', education: 'Education', languages: 'Languages', links: 'Links' }[k]}</legend>${block(k)}<button type="button" class="btn ghost sm" data-add="${k}">${I.plus}Add</button></fieldset>`).join('')}
    <fieldset><legend>Skills</legend><input name="skills" maxlength="800" value="${escAttr(cv.skills.join(', '))}" placeholder="Comma separated"></fieldset>
    <button class="btn accent block">${I.save}Save CV</button></form>`;
    $$('[data-l]', p).forEach(e => e.oninput = () => { lists[e.dataset.l][+e.dataset.i][e.dataset.f] = e.value; });
    $$('[data-add]', p).forEach(b => b.onclick = () => { snap(); if (lists[b.dataset.add].length >= 15) return; lists[b.dataset.add].push({}); render(); });
    $$('[data-rm]', p).forEach(b => b.onclick = () => { snap(); const [k, i] = b.dataset.rm.split(':'); lists[k].splice(+i, 1); render(); });
    $('#jbpCv', p).onsubmit = async e => { e.preventDefault(); snap(); const btn = e.target.querySelector('button.accent'); btn.disabled = true;
      try { await api('/jobs-pro/cv', { method: 'PUT', body: { ...cv, ...lists, skills: cv.skills } }); toast('CV saved'); if (next) go('/jobs/' + (+next)); else btn.disabled = false; } catch (er) { toast(er.message); btn.disabled = false; } };
  };
  const snap = () => { const f = $('#jbpCv', p); if (!f) return; const fd = new FormData(f); for (const k of ['headline', 'summary', 'location', 'phone', 'cvUrl']) cv[k] = fd.get(k) || ''; cv.skills = String(fd.get('skills') || '').split(',').map(s => s.trim()).filter(Boolean); };
  render();
}

// ---------- Employer ----------
export async function viewJobsHire() {
  const p = shell('Hiring', { back: '/jobs' }); let alive = true; onCleanup(() => { alive = false; }); const top = tabs('hire'); p.innerHTML = top + loading;
  let r; try { r = await api('/jobs-pro/hire'); } catch (e) { p.innerHTML = top + `<div class="empty">${esc(e.message)}</div>`; return; } if (!alive) return;
  if (!r.hiring && !r.jobs.length) { p.innerHTML = top + planCards(r.prices, 'jobs-hire'); return bindPlans(p, () => viewJobsHire()); }
  const tot = j => Object.values(j.counts || {}).reduce((a, b) => a + b, 0);
  p.innerHTML = top + `<div class="jbp-hero sm"><b>Your job posts</b><span>${r.jobs.filter(j => j.status === 'open').length} open · ${r.jobs.reduce((a, j) => a + tot(j), 0)} applicants</span></div>
    ${r.hiring ? `<a class="btn accent block" href="#/jobs/new">${I.plus}Post a job</a>` : `<div class="jbp-note">${I.lock} Your Hiring membership has ended — renew to post new jobs.<button class="btn sm accent" data-sub="jobs-hire">Renew</button></div>`}
    ${r.jobs.length ? r.jobs.map(j => `<a class="jbp-card" href="#/jobs/hire/${+j.id}">${logo(j)}<div class="jbp-cb"><b class="jbp-t">${esc(j.title)}</b><small>${esc(j.company)} · ${j.status === 'open' ? 'Open' : 'Closed'} · ${+j.views || 0} views</small>
      <div class="jbp-pipe">${['sent', 'viewed', 'shortlisted', 'interview', 'offer'].map(s => `<span><b>${(j.counts || {})[s] || 0}</b>${ST_L[s]}</span>`).join('')}</div></div></a>`).join('') : `<div class="empty"><div class="big">${I.briefcase}</div>Post your first job to start receiving applicants.</div>`}`;
  bindPlans(p, () => viewJobsHire());
}

export async function viewJobPipeline(id) {
  const p = shell('Applicants', { back: '/jobs/hire' }); let alive = true; onCleanup(() => { alive = false; }); p.innerHTML = loading;
  let r, filt = 'all'; try { r = await api(`/jobs-pro/jobs/${id}/applicants`); } catch (e) { p.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; } if (!alive) return;
  const render = () => {
    const list = r.applicants.filter(a => filt === 'all' || a.status === filt);
    p.innerHTML = `<div class="jbp-hero sm"><b>${esc(r.job.title)}</b><span>${esc(r.job.company)} · ${r.applicants.length} applicant${r.applicants.length === 1 ? '' : 's'} · ${r.job.status === 'open' ? 'Open' : 'Closed'}</span></div>
      <div class="jbp-acts2"><a class="btn ghost sm" href="#/jobs/${+id}">${I.eye}View post</a><a class="btn ghost sm" href="#/jobs/new?edit=${+id}">${I.edit}Edit</a></div>
      <div class="jbp-chips">${['all', ...r.statuses].map(s => `<button class="jbp-chip ${filt === s ? 'on' : ''}" data-f="${s}">${s === 'all' ? 'All' : ST_L[s]} ${s === 'all' ? r.applicants.length : r.applicants.filter(a => a.status === s).length}</button>`).join('')}</div>
      ${list.length ? list.map(a => `<button class="jbp-card jbp-appl" data-a="${+a.id}"><img class="jbp-av" src="${escAttr(a.avatar || '/api/avatar/' + a.user_id)}" alt="" loading="lazy"><div class="jbp-cb"><b>${esc(a.name || 'Applicant')}</b><small>${esc(a.cv?.headline || '')}</small>
        <div class="jbp-st"><span class="jbp-badge s-${escAttr(a.status)}">${ST_L[a.status] || esc(a.status)}</span><span class="faint small">${ago(a.created_at)}${a.notes ? ' · ' + I.edit + 'note' : ''}</span></div></div></button>`).join('') : `<div class="empty"><div class="big">${I.users}</div>No applicants here yet.</div>`}`;
    $$('[data-f]', p).forEach(b => b.onclick = () => { filt = b.dataset.f; render(); });
    $$('[data-a]', p).forEach(b => b.onclick = () => applicantSheet(+b.dataset.a, upd => { const a = r.applicants.find(x => x.id === +b.dataset.a); Object.assign(a, upd); render(); }));
  };
  render();
}
async function applicantSheet(aid, onChange) {
  let a; try { a = (await api('/jobs-pro/applications/' + aid)).application; } catch (e) { return toast(e.message); }
  onChange({ status: a.status });
  const cv = a.cv || {};
  const xs = (title, arr, fn) => arr?.length ? `<h4>${title}</h4>${arr.map(fn).join('')}` : '';
  sheet(`<div class="jbp-ash"><div class="jbp-ahead"><img class="jbp-av" src="${escAttr(a.avatar || '/api/avatar/' + a.user_id)}" alt=""><div><b>${esc(a.name || 'Applicant')}</b><small>${esc(cv.headline || '')}${cv.location ? ' · ' + esc(cv.location) : ''}</small></div></div>
    <label class="jbp-form">Status<select id="jbpSt">${Object.entries(ST_L).filter(([k]) => k !== 'withdrawn').map(([k, l]) => `<option value="${k}" ${a.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="jbp-acts2"><button class="btn accent sm" id="jbpDm">${I.chat}Message</button>${a.username ? `<a class="btn ghost sm" href="#/u/${encodeURIComponent(a.username)}">${I.user}Profile</a>` : ''}${cv.cvUrl ? `<a class="btn ghost sm" href="${escAttr(cv.cvUrl)}" target="_blank" rel="noopener nofollow">${I.download}CV file</a>` : ''}</div>
    ${a.note ? `<h4>Cover note</h4><p class="jbp-desc">${esc(a.note).replace(/\n/g, '<br>')}</p>` : ''}
    ${xs('Screening answers', a.answers, x => `<div class="jbp-qa"><small>${esc(x.q)}</small><p>${esc(x.a || '—')}</p></div>`)}
    ${cv.summary ? `<h4>Summary</h4><p class="jbp-desc">${esc(cv.summary)}</p>` : ''}
    ${xs('Experience', cv.experience, x => `<div class="jbp-qa"><b>${esc(x.title || '')}</b> · ${esc(x.company || '')}<small> ${esc(x.start || '')}–${esc(x.end || 'now')}</small>${x.desc ? `<p>${esc(x.desc)}</p>` : ''}</div>`)}
    ${xs('Education', cv.education, x => `<div class="jbp-qa"><b>${esc(x.degree || '')}</b>${x.field ? ' in ' + esc(x.field) : ''}<small> ${esc(x.school || '')} ${esc(x.start || '')}${x.end ? '–' + esc(x.end) : ''}</small></div>`)}
    ${cv.skills?.length ? `<h4>Skills</h4><div class="jbp-skills">${cv.skills.map(s => `<span>${esc(s)}</span>`).join('')}</div>` : ''}
    ${cv.languages?.length ? `<h4>Languages</h4><p>${cv.languages.map(l => esc(l.name) + (l.level ? ` (${esc(l.level)})` : '')).join(', ')}</p>` : ''}
    ${cv.links?.length ? `<h4>Links</h4><p>${cv.links.map(l => `<a href="${escAttr(l.url)}" target="_blank" rel="noopener nofollow">${esc(l.label)}</a>`).join(' · ')}</p>` : ''}
    <h4>${I.lock} Private notes</h4><textarea id="jbpNotes" rows="3" maxlength="3000" class="jbp-ta" placeholder="Only you can see these">${esc(a.notes || '')}</textarea><button class="btn ghost sm" id="jbpNs">Save note</button>
    <div class="jbp-rep"><button class="btn ghost sm" data-report-kind="user" data-report-id="${+a.user_id}">${I.flag}Report applicant</button></div></div>`, (el, close) => {
    $('#jbpSt', el).onchange = async e => { try { await api('/jobs-pro/applications/' + aid, { method: 'PUT', body: { status: e.target.value } }); onChange({ status: e.target.value }); toast('Status updated — applicant notified'); } catch (er) { toast(er.message); } };
    $('#jbpNs', el).onclick = async () => { const notes = $('#jbpNotes', el).value; try { await api('/jobs-pro/applications/' + aid, { method: 'PUT', body: { notes } }); onChange({ notes }); toast('Note saved'); } catch (er) { toast(er.message); } };
    $('#jbpDm', el).onclick = async () => { try { const r = await api(`/jobs-pro/applications/${aid}/message`, { body: {} }); close(); go('/messages?id=' + encodeURIComponent(r.conversationId)); } catch (er) { toast(er.message); } };
  });
}

export const routes = [
  [/^\/jobs$/, (m, q) => viewJobsPro(q), 'jobs'],
  [/^\/jobs\/new$/, (m, q) => viewJobNew(q), 'jobs'],
  [/^\/jobs\/me$/, (m, q) => viewJobsMe(q), 'jobs'],
  [/^\/jobs\/hire$/, () => viewJobsHire(), 'jobs'],
  [/^\/jobs\/hire\/(\d+)$/, m => viewJobPipeline(m[1]), 'jobs'],
  [/^\/jobs\/(\d+)$/, m => viewJobDetail(m[1]), 'jobs']
];
