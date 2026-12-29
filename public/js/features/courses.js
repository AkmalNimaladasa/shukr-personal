// Shukr Courses (client): marketplace for recorded courses on any topic. Browse → course page → buy/enroll → player with progress,
// reviews and a certificate. Teachers build courses (sections, video/PDF/text lessons) and submit for review; the developer approves.
// Routes: /courses, /courses/learning, /courses/teach, /courses/new, /courses/:id, /courses/learn/:id, /courses/edit/:id, /courses/cert/:id, /courses/review
// Server: lib/features/courses.js. CSS prefix crs-.
import { $, $$, esc, escAttr, I, api, state, shell, go, sheet, toast, onCleanup, confirmSheet, md } from '../core.js';
import { checkout } from '../views-money.js';

const CATL = { business: 'Business', 'excel-office': 'Excel & Office', tech: 'Tech & coding', design: 'Design', marketing: 'Marketing', finance: 'Money & finance', languages: 'Languages', arabic: 'Arabic',
  'islamic-studies': 'Islamic studies', quran: 'Qur’an', academics: 'School & exams', 'personal-development': 'Personal growth', 'health-fitness': 'Health & fitness', cooking: 'Cooking',
  crafts: 'Crafts & hobbies', 'photo-video': 'Photo & video', parenting: 'Parenting', other: 'Other' };
const LVL = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', all: 'All levels' };
const STL = { draft: ['Draft', 'gray'], review: ['In review', 'gold'], published: ['Live', 'green'], unlisted: ['Hidden', 'gray'], rejected: ['Changes needed', ''] };
const usd = n => +n > 0 ? '$' + (+n).toLocaleString(undefined, { minimumFractionDigits: (+n % 1) ? 2 : 0, maximumFractionDigits: 2 }) : 'Free';
const money = n => '$' + (+n || 0).toFixed(2);
const dur = s => { s = +s || 0; if (!s) return ''; const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h ? `${h}h ${m}m` : m ? `${m} min` : `${s}s`; };
const clock = s => { s = Math.round(+s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const loading = '<div class="loading"><span class="spin"></span></div>';
const starsHTML = n => `<span class="crs-stars">${[1, 2, 3, 4, 5].map(i => i <= Math.round(n) ? I.starFill : I.star).join('')}</span>`;
const rating = (r, n) => n ? `<span class="crs-rt">${I.starFill}<b>${(+r).toFixed(1)}</b><small>(${n})</small></span>` : '<span class="crs-rt new">New</span>';
const kindIc = k => k === 'pdf' ? I.book : k === 'text' ? I.scroll : I.play;
const tabs = cur => `<nav class="crs-tabs">${[['/courses', 'browse', 'Browse'], ['/courses/learning', 'learning', 'My learning'], ['/courses/teach', 'teach', 'Teach']].map(([h, k, l]) => `<a href="#${h}" ${cur === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
const cover = (c, cls = '') => `<span class="crs-cover ${cls}">${c.cover ? `<img src="${escAttr(c.cover)}" alt="" loading="lazy">` : `<i>${I.cap}</i>`}</span>`;
function courseCard(c, extra = '') {
  return `<a class="crs-card" href="#/courses/${+c.id}">${cover(c)}<span class="crs-cb"><b class="crs-ct">${esc(c.title)}</b><small class="crs-by">${esc(c.teacher || '')}</small>
    <span class="crs-cf">${rating(c.rating, c.reviews)}<b class="crs-price ${+c.price ? '' : 'free'}">${usd(c.price)}</b></span>${extra}</span></a>`;
}
const errBox = (e, retry) => `<div class="crs-empty">${I.info}<b>Couldn’t load this</b><span>${esc(e.message)}</span>${retry ? '<button class="btn ghost sm" data-retry>Try again</button>' : ''}</div>`;

// ---------- uploads ----------
function videoDuration(f) { return new Promise(res => { try { const v = document.createElement('video'); v.preload = 'metadata'; const u = URL.createObjectURL(f); v.onloadedmetadata = () => { URL.revokeObjectURL(u); res(isFinite(v.duration) ? Math.round(v.duration) : 0); }; v.onerror = () => { URL.revokeObjectURL(u); res(0); }; v.src = u; setTimeout(() => res(0), 8000); } catch { res(0); } }); }
function upload(url, f, headers, onProg) {
  return new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('POST', url); x.withCredentials = true; x.setRequestHeader('Content-Type', f.type);
    for (const [k, v] of Object.entries(headers || {})) if (v) x.setRequestHeader(k, v);
    x.upload.onprogress = e => e.lengthComputable && onProg && onProg(e.loaded / e.total);
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText || '{}'); } catch {} x.status < 300 ? res(d) : rej(new Error(d.error || 'Upload failed')); };
    x.onerror = () => rej(new Error('Network error — check your connection and try again.')); x.send(f); });
}
const uploadImage = f => upload('/api/social/media', f, {}).then(d => d.media);

// ================= BROWSE =================
export async function viewCourses(query) {
  const p = shell('Courses'); p.classList.add('crs-page');
  let alive = true; onCleanup(() => { alive = false; });
  const f = { q: query?.get?.('q') || '', cat: query?.get?.('cat') || '', price: '', level: '', sort: '' };
  p.innerHTML = `${tabs('browse')}<div class="crs-hero"><b>Learn anything from real people</b><span>Excel, design, Arabic, cooking, business and more — watch at your own pace.</span>
      <a class="crs-hero-cta" href="#/courses/teach">${I.cap}Teach a course and earn</a></div>
    <form class="crs-search" id="crsF"><span>${I.search}</span><input class="input" type="search" name="q" maxlength="80" placeholder="Search courses" value="${escAttr(f.q)}" aria-label="Search courses"><button class="crs-ibtn" type="button" id="crsFil" aria-label="Filters">${I.sliders}</button></form>
    <div class="chips crs-chips"><button class="chip ${!f.cat ? 'on' : ''}" data-c="">All</button>${Object.entries(CATL).map(([k, l]) => `<button class="chip ${f.cat === k ? 'on' : ''}" data-c="${k}">${esc(l)}</button>`).join('')}</div>
    <div id="crsL">${loading}</div><button class="btn ghost block" id="crsMore" hidden>Load more</button>`;
  const L = $('#crsL', p); let off = 0;
  async function load(reset) {
    if (reset) { off = 0; L.innerHTML = loading; }
    const u = new URLSearchParams(); ['q', 'cat', 'price', 'level', 'sort'].forEach(k => f[k] && u.set(k, f[k])); u.set('offset', off);
    let d; try { d = await api('/courses?' + u); } catch (e) { if (alive) { L.innerHTML = errBox(e, true); $('[data-retry]', L).onclick = () => load(true); } return; }
    if (!alive) return;
    const html = d.courses.map(c => courseCard(c)).join('');
    if (reset) L.innerHTML = html ? `<div class="crs-grid">${html}</div>` : `<div class="crs-empty">${I.cap}<b>${f.q || f.cat || f.price || f.level ? 'No courses match' : 'No courses yet'}</b><span>${f.q || f.cat || f.price || f.level ? 'Try another search or filter.' : 'Be the first teacher on Shukr — share what you know and earn from every student.'}</span><a class="btn accent sm" href="#/courses/new">Create a course</a></div>`;
    else $('.crs-grid', L)?.insertAdjacentHTML('beforeend', html);
    off += d.courses.length; $('#crsMore', p).hidden = !(d.more && d.courses.length);
  }
  $('#crsMore', p).onclick = () => load(false);
  $$('[data-c]', p).forEach(b => b.onclick = () => { f.cat = b.dataset.c; $$('[data-c]', p).forEach(x => x.classList.toggle('on', x === b)); load(true); });
  $('#crsF', p).onsubmit = e => { e.preventDefault(); f.q = $('#crsF', p).q.value.trim(); load(true); };
  $('#crsFil', p).onclick = () => {
    const grp = (key, opts) => `<label class="lbl">${{ price: 'Price', level: 'Level', sort: 'Sort by' }[key]}</label><div class="chips wrap" data-g="${key}">${opts.map(([v, l]) => `<button class="chip ${(f[key] || '') === v ? 'on' : ''}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;
    sheet(`<h3>Filters</h3>${grp('price', [['', 'Any'], ['free', 'Free'], ['paid', 'Paid']])}${grp('level', [['', 'Any'], ...Object.entries(LVL)])}${grp('sort', [['', 'Most popular'], ['rating', 'Highest rated'], ['new', 'Newest'], ['price', 'Lowest price']])}
      <button class="btn accent block" id="fGo" style="margin-top:14px">Show courses</button>`, (sh, close) => {
      $$('[data-g]', sh).forEach(g => $$('[data-v]', g).forEach(b => b.onclick = () => { $$('[data-v]', g).forEach(x => x.classList.toggle('on', x === b)); }));
      $('#fGo', sh).onclick = () => { $$('[data-g]', sh).forEach(g => { f[g.dataset.g] = $('.chip.on', g)?.dataset.v || ''; }); close(); load(true); };
    });
  };
  load(true);
}

// ================= MY LEARNING =================
export async function viewLearning() {
  const p = shell('My learning'); p.classList.add('crs-page'); p.innerHTML = tabs('learning') + loading;
  let d; try { d = await api('/courses/mine/learning'); } catch (e) { p.innerHTML = tabs('learning') + errBox(e); return; }
  p.innerHTML = tabs('learning') + (d.courses.length ? `<div class="crs-list">${d.courses.map(c => `<a class="crs-row" href="#/courses/learn/${+c.id}">${cover(c, 'sm')}<span class="crs-rb"><b>${esc(c.title)}</b><small>${esc(c.teacher || '')}</small>
      <span class="crs-bar"><i style="width:${c.progress.pct}%"></i></span><small>${c.completed ? `${I.check} Completed` : `${c.progress.done} of ${c.progress.total} lessons · ${c.progress.pct}%`}</small></span></a>`).join('')}</div>`
    : `<div class="crs-empty">${I.book}<b>You haven’t joined a course yet</b><span>Find something you want to learn — many courses are free.</span><a class="btn accent sm" href="#/courses">Browse courses</a></div>`);
}

// ================= COURSE PAGE =================
export async function viewCourse(id, query) {
  const ref = query?.get?.('ref'); if (ref) sessionStorage.setItem('shukr.crsRef.' + id, ref);
  const p = shell('Course', { back: '/courses' }); p.classList.add('crs-page'); p.innerHTML = loading;
  let d; try { d = await api('/courses/' + id); } catch (e) { p.innerHTML = errBox(e); return; }
  const c = d.course, t = d.teacher || {}, total = d.sections.reduce((n, s) => n + s.lessons.length, 0);
  const secs = d.sections.reduce((n, s) => n + s.lessons.reduce((a, l) => a + (+l.duration_s || 0), 0), 0);
  const cta = d.mine ? `<a class="btn accent block" href="#/courses/edit/${+c.id}">${I.edit}Edit course</a>`
    : d.enrolled ? `<a class="btn accent block" href="#/courses/learn/${+c.id}">${I.play}${d.progress?.done ? 'Continue learning' : 'Start learning'}</a>`
    : `<button class="btn accent block ${+c.price ? 'crs-paid' : ''}" id="crsBuy">${+c.price ? `Buy for ${usd(c.price)}` : 'Enroll for free'}</button>`;
  p.innerHTML = `<div class="crs-detail">${cover(c, 'crs-big')}
    ${c.status !== 'published' ? `<div class="crs-note">${I.info}<span>${c.status === 'review' ? 'This course is waiting for review — only you can see it.' : c.status === 'rejected' ? 'Changes needed before this course can go live.' : c.status === 'unlisted' ? 'Hidden from the catalogue. Enrolled students keep access.' : 'Draft — only you can see it.'}</span></div>` : ''}
    <h1 class="crs-h1">${esc(c.title)}</h1>${c.subtitle ? `<p class="crs-sub">${esc(c.subtitle)}</p>` : ''}
    <div class="crs-meta">${rating(c.rating, c.reviews)}${c.students ? `<span>${I.users}${c.students} student${c.students === 1 ? '' : 's'}</span>` : ''}<span>${I.cap}${esc(LVL[c.level] || 'All levels')}</span><span>${I.chat}${esc(c.language)}</span></div>
    <div class="crs-buybox"><div class="crs-bigprice">${usd(c.price)}</div>${cta}
      <small class="crs-incl">${total} lesson${total === 1 ? '' : 's'}${secs ? ' · ' + dur(secs) + ' of video' : ''} · Lifetime access · Certificate of completion</small></div>
    ${(c.outcomes || []).length ? `<section class="crs-box"><h3>What you’ll learn</h3><ul class="crs-out">${c.outcomes.map(o => `<li>${I.check}<span>${esc(o)}</span></li>`).join('')}</ul></section>` : ''}
    <section class="crs-box"><h3>Course content</h3><small class="muted">${d.sections.length} section${d.sections.length === 1 ? '' : 's'} · ${total} lessons</small>
      ${d.sections.map((s, i) => `<details class="crs-sec" ${i === 0 ? 'open' : ''}><summary><b>${esc(s.title)}</b><small>${s.lessons.length} lesson${s.lessons.length === 1 ? '' : 's'}</small></summary>
        ${s.lessons.map(l => `<div class="crs-les">${kindIc(l.kind)}<span>${esc(l.title)}</span>${l.preview && !d.enrolled && !d.mine ? `<a class="crs-prev" href="#/courses/learn/${+c.id}?lesson=${+l.id}">Preview</a>` : ''}<small>${l.kind === 'video' ? clock(l.duration_s) : l.kind === 'pdf' ? 'PDF' : 'Read'}</small></div>`).join('') || '<p class="faint small">No lessons yet.</p>'}</details>`).join('')}</section>
    ${(c.requirements || []).length ? `<section class="crs-box"><h3>Requirements</h3><ul class="crs-req">${c.requirements.map(r => `<li>${esc(r)}</li>`).join('')}</ul></section>` : ''}
    ${c.description ? `<section class="crs-box"><h3>About this course</h3><div class="crs-desc md">${md(c.description)}</div></section>` : ''}
    <section class="crs-box crs-teacher"><h3>Your teacher</h3><a class="crs-tch" href="${t.username ? '#/u/' + escAttr(t.username) : '#/courses'}">${t.avatar ? `<img class="crs-av" src="${escAttr(t.avatar)}" alt="">` : `<span class="crs-av crs-avl">${esc((t.name || '?')[0].toUpperCase())}</span>`}<span><b>${esc(t.name || 'Teacher')}</b><small>${t.courses || 0} course${t.courses === 1 ? '' : 's'} · ${t.students || 0} students</small></span></a>${t.bio ? `<p class="small muted">${esc(t.bio)}</p>` : ''}</section>
    <section class="crs-box"><h3>Reviews</h3>${d.enrolled ? `<button class="btn ghost sm" id="crsRev">${d.myReview ? 'Edit your review' : 'Write a review'}</button>` : ''}
      ${d.reviews.length ? d.reviews.map(r => `<div class="crs-rv"><b>${esc(r.name || 'Student')}</b>${starsHTML(r.stars)}${r.body ? `<p>${esc(r.body)}</p>` : ''}</div>`).join('') : '<p class="faint small">No reviews yet.</p>'}</section>
    ${!d.mine ? `<button class="crs-report" data-report-kind="other" data-report-id="course-${+c.id}">${I.flag}Report this course</button>` : ''}</div>`;
  const b = $('#crsBuy', p);
  if (b) b.onclick = async () => { b.disabled = true;
    try { const r = await api(`/courses/${+c.id}/enroll`, { body: { ref: sessionStorage.getItem('shukr.crsRef.' + c.id) || '' } });
      if (r.enrolled) { toast('You’re enrolled'); go('/courses/learn/' + c.id); }
      else if (r.checkout) checkout(r.checkout, () => go('/courses/learn/' + c.id)); }
    catch (e) { toast(e.message); } finally { b.disabled = false; } };
  const rv = $('#crsRev', p); if (rv) rv.onclick = () => reviewSheet(c.id, d.myReview, () => viewCourse(id));
}
function reviewSheet(cid, mine, done) {
  let stars = mine?.stars || 5;
  sheet(`<h3>Rate this course</h3><div class="crs-pick">${[1, 2, 3, 4, 5].map(i => `<button data-s="${i}" aria-label="${i} stars">${I.starFill}</button>`).join('')}</div>
    <textarea class="input" id="rvB" rows="4" maxlength="1500" placeholder="What did you like? What could be better?">${esc(mine?.body || '')}</textarea><button class="btn accent block" id="rvGo" style="margin-top:12px">Post review</button>`, (sh, close) => {
    const paint = () => $$('[data-s]', sh).forEach(b => b.classList.toggle('on', +b.dataset.s <= stars)); paint();
    $$('[data-s]', sh).forEach(b => b.onclick = () => { stars = +b.dataset.s; paint(); });
    $('#rvGo', sh).onclick = async () => { try { await api(`/courses/${cid}/review`, { body: { stars, body: $('#rvB', sh).value } }); close(); toast('Thanks for your review'); done(); } catch (e) { toast(e.message); } };
  });
}

// ================= PLAYER =================
export async function viewLearn(id, query) {
  const p = shell('Lesson', { back: '/courses/' + id }); p.classList.add('crs-page', 'crs-player-page'); p.innerHTML = loading;
  let alive = true; onCleanup(() => { alive = false; });
  let d; try { d = await api(`/courses/${id}/learn`); } catch (e) { p.innerHTML = errBox(e); return; }
  const all = d.sections.flatMap(s => s.lessons.map(l => ({ ...l, section: s.title })));
  if (!all.length) { p.innerHTML = `<div class="crs-empty">${I.book}<b>No lessons yet</b><span>The teacher hasn’t added lessons to this course.</span></div>`; return; }
  const prog = d.progress || {};
  const want = +query?.get?.('lesson');
  let cur = all.find(l => l.id === want && !l.locked) || (d.access ? all.find(l => !prog[l.id]?.done) || all[0] : all.find(l => !l.locked));
  if (!cur) { go('/courses/' + id); return; }
  let saveT = 0;
  const save = (body) => d.access ? api('/courses/progress', { body: { lessonId: cur.id, ...body } }).then(r => { d.summary = r.summary; paintSummary(); }).catch(() => {}) : null;
  function paintSummary() { const s = d.summary; const el = $('#crsSum', p); if (!el || !s) return;
    el.innerHTML = `<span class="crs-bar"><i style="width:${s.pct}%"></i></span><small>${s.done} of ${s.total} lessons · ${s.pct}%</small>${d.enrolled && s.total && s.done === s.total ? `<a class="btn accent sm" href="#/courses/cert/${+id}">${I.gift}Get certificate</a>` : ''}`; }
  function render() {
    const i = all.indexOf(cur), next = all.slice(i + 1).find(l => !l.locked), prev = all.slice(0, i).reverse().find(l => !l.locked);
    const done = !!prog[cur.id]?.done;
    p.innerHTML = `<div class="crs-stage">${cur.kind === 'video' ? `<video id="crsV" class="crs-video" controls playsinline preload="metadata" controlslist="nodownload" src="${escAttr(cur.url)}"></video>`
        : cur.kind === 'pdf' ? `<div class="crs-pdf">${I.book}<b>${esc(cur.title)}</b><span>PDF lesson</span><a class="btn accent sm" href="${escAttr(cur.url)}" target="_blank" rel="noopener">Open PDF</a></div>`
        : `<article class="crs-text md">${md(cur.body || '')}</article>`}</div>
      <div class="crs-now"><small>${esc(cur.section)}</small><h2>${esc(cur.title)}</h2>
        <div class="crs-ctrl">${prev ? `<button class="btn ghost sm" data-l="${prev.id}">${I.back}Previous</button>` : '<span></span>'}
        ${d.access ? `<button class="btn ${done ? 'ghost' : 'accent'} sm" id="crsDone">${done ? `${I.check}Completed` : 'Mark complete'}</button>` : ''}
        ${next ? `<button class="btn ghost sm" data-l="${next.id}">Next${I.chevron}</button>` : '<span></span>'}</div></div>
      ${d.access ? '<div class="crs-sum" id="crsSum"></div>' : `<div class="crs-note">${I.lock}<span>You’re watching a free preview.</span><a class="btn accent sm" href="#/courses/${+id}">${+d.course.price ? 'Buy course' : 'Enroll free'}</a></div>`}
      <div class="crs-curr">${d.sections.map(s => `<div class="crs-csec"><b>${esc(s.title)}</b>${s.lessons.map(l => `<button class="crs-cl ${l.id === cur.id ? 'on' : ''} ${l.locked ? 'locked' : ''}" data-l="${l.id}" ${l.locked ? 'disabled' : ''}>
        <i class="crs-tick ${prog[l.id]?.done ? 'done' : ''}">${prog[l.id]?.done ? I.check : l.locked ? I.lock : kindIc(l.kind)}</i><span>${esc(l.title)}</span><small>${l.kind === 'video' ? clock(l.duration_s) : l.kind === 'pdf' ? 'PDF' : 'Read'}</small></button>`).join('')}</div>`).join('')}</div>`;
    paintSummary();
    $$('[data-l]', p).forEach(b => b.onclick = () => { const l = all.find(x => x.id === +b.dataset.l); if (l && !l.locked) { cur = l; render(); $('#main').scrollTop = 0; } });
    const db = $('#crsDone', p); if (db) db.onclick = () => { const v = !prog[cur.id]?.done; prog[cur.id] = { ...(prog[cur.id] || {}), done: v }; save({ done: v }); if (v && next) { cur = next; } render(); if (v) toast(next ? 'Nice — on to the next lesson' : 'Lesson complete'); };
    const v = $('#crsV', p);
    if (v) {
      const startAt = prog[cur.id]?.pos || 0;
      v.addEventListener('loadedmetadata', () => { if (startAt > 5 && startAt < v.duration - 5) v.currentTime = startAt; }, { once: true });
      v.addEventListener('timeupdate', () => { if (!alive || !d.access) return; const now = Date.now(); if (now - saveT > 15000) { saveT = now; prog[cur.id] = { ...(prog[cur.id] || {}), pos: v.currentTime }; save({ pos: v.currentTime }); } });
      v.addEventListener('ended', () => { if (d.access && !prog[cur.id]?.done) { prog[cur.id] = { ...(prog[cur.id] || {}), done: true }; save({ done: true, pos: 0 }); const nx = all.slice(all.indexOf(cur) + 1).find(l => !l.locked); toast(nx ? 'Lesson complete — next one is ready' : 'Lesson complete'); render(); } });
      v.addEventListener('contextmenu', e => e.preventDefault());
    }
  }
  render();
}

// ================= CERTIFICATE =================
export async function viewCert(id) {
  const p = shell('Certificate', { back: '/courses/learn/' + id }); p.classList.add('crs-page'); p.innerHTML = loading;
  let d; try { d = await api(`/courses/${id}/certificate`); } catch (e) { p.innerHTML = errBox(e) + `<a class="btn ghost block" href="#/courses/learn/${+id}">Back to the course</a>`; return; }
  const when = new Date(d.completedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  p.innerHTML = `<div class="crs-cert" id="crsCert"><span class="crs-cert-logo">${I.logo}</span><small>Certificate of completion</small><h2>${esc(d.student)}</h2><p>has completed</p><h3>${esc(d.course)}</h3>
    <div class="crs-cert-f"><span><b>${esc(d.teacher)}</b><small>Teacher</small></span><span><b>${esc(when)}</b><small>Date</small></span></div><small class="crs-cert-id">${esc(d.id)} · Shukr Courses</small></div>
    <button class="btn accent block" id="crsShare">${I.share}Share</button>`;
  $('#crsShare', p).onclick = async () => { const text = `I just completed “${d.course}” on Shukr Courses.`; try { if (navigator.share) await navigator.share({ title: 'Course certificate', text, url: location.origin + '/#/courses/' + id }); else { await navigator.clipboard.writeText(text + ' ' + location.origin + '/#/courses/' + id); toast('Copied'); } } catch {} };
}

// ================= TEACH DASHBOARD =================
export async function viewTeach() {
  const p = shell('Teach'); p.classList.add('crs-page'); p.innerHTML = tabs('teach') + loading;
  let d; try { d = await api('/courses/teach'); } catch (e) { p.innerHTML = tabs('teach') + errBox(e); return; }
  const T = d.totals;
  p.innerHTML = tabs('teach') + `<div class="crs-teachhero"><b>Turn what you know into income</b><span>Record lessons on your phone, set your price, and get paid every time someone enrolls. Earnings land in your Shukr wallet.</span>
      <a class="btn accent sm" href="#/courses/new">${I.plus}New course</a></div>
    ${d.courses.length ? `<div class="crs-stats"><span><b>${money(T.earned)}</b><small>Total earned</small></span><span><b>${money(T.monthEarned)}</b><small>This month</small></span><span><b>${T.students}</b><small>Students</small></span></div>
      <a class="crs-wallet" href="#/wallet">${I.wallet}<span><b>Wallet & cash out</b><small>Withdraw your course earnings</small></span>${I.chevron}</a>` : ''}
    ${d.admin ? `<a class="crs-wallet" href="#/courses/review">${I.shield}<span><b>Review queue</b><small>Approve courses before they go live</small></span>${I.chevron}</a>` : ''}
    ${d.courses.length ? `<h4 class="crs-h4">Your courses</h4><div class="crs-list">${d.courses.map(c => `<a class="crs-row" href="#/courses/edit/${+c.id}">${cover(c, 'sm')}<span class="crs-rb"><b>${esc(c.title)}</b>
        <span class="crs-rmeta"><span class="badge ${STL[c.status]?.[1] || 'gray'}">${STL[c.status]?.[0] || c.status}</span><small>${c.lessons} lessons · ${c.students} students · ${money(c.earned)}</small></span>
        ${c.status === 'rejected' && c.review_note ? `<small class="crs-rn">${esc(c.review_note)}</small>` : ''}</span></a>`).join('')}</div>`
      : `<div class="crs-how"><h4 class="crs-h4">How it works</h4>${[['edit', 'Create your course', 'Add a title, cover and what students will learn.'], ['play', 'Upload lessons', 'Videos straight from your phone, plus PDFs or text notes.'], ['shield', 'We review it', 'A quick quality check, usually within 48 hours.'], ['dollar', 'Earn from every sale', 'Share your course link — you earn more when students come through it.']].map(([ic, b, s], i) => `<div class="crs-step"><i>${I[ic]}</i><span><b>${i + 1}. ${b}</b><small>${s}</small></span></div>`).join('')}</div>`}`;
}

// ================= NEW COURSE =================
export async function viewNewCourse() {
  const p = shell('New course', { back: '/courses/teach' }); p.classList.add('crs-page');
  p.innerHTML = `<form class="crs-form" id="ncF"><label class="lbl">Course title</label><input class="input" name="title" maxlength="120" required placeholder="e.g. Excel for beginners: formulas to dashboards">
    <label class="lbl">Category</label><select class="input" name="category">${Object.entries(CATL).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
    <label class="lbl">Price (USD)</label><input class="input" name="price" type="number" min="0" max="500" step="0.01" value="9.99"><small class="faint">Set 0 for a free course. You can change it any time.</small>
    <button class="btn accent block" style="margin-top:16px">Create course</button></form>`;
  $('#ncF', p).onsubmit = async e => { e.preventDefault(); const F = e.target, b = $('button', F); b.disabled = true;
    try { const r = await api('/courses/new', { body: { title: F.title.value, category: F.category.value, price: F.price.value === '' ? 0 : +F.price.value } }); go('/courses/edit/' + r.id); }
    catch (er) { toast(er.message); b.disabled = false; } };
}

// ================= EDITOR =================
export async function viewEditCourse(id) {
  const p = shell('Edit course', { back: '/courses/teach' }); p.classList.add('crs-page'); p.innerHTML = loading;
  let alive = true; onCleanup(() => { alive = false; });
  let d;
  async function reload() { try { d = await api(`/courses/${id}/edit`); } catch (e) { p.innerHTML = errBox(e); return; } if (alive) render(); }
  function render() {
    const c = d.course, st = STL[c.status] || ['Draft', 'gray'];
    p.innerHTML = `<div class="crs-edhead"><span class="badge ${st[1]}">${st[0]}</span><small>${d.students} student${d.students === 1 ? '' : 's'}</small><a class="crs-link" href="#/courses/${+c.id}">${I.eye}Preview</a></div>
      ${c.status === 'rejected' && c.review_note ? `<div class="crs-note warn">${I.info}<span><b>Changes requested:</b> ${esc(c.review_note)}</span></div>` : ''}
      <div class="crs-seg" role="tablist"><button data-t="details" class="on">Details</button><button data-t="lessons">Lessons</button><button data-t="publish">Publish</button></div><div id="edB"></div>`;
    const tab = t => { $$('[data-t]', p).forEach(b => b.classList.toggle('on', b.dataset.t === t)); ({ details, lessons, publish })[t]($('#edB', p)); };
    $$('[data-t]', p).forEach(b => b.onclick = () => tab(b.dataset.t)); tab(render.tab || 'details');
  }
  function details(B) { render.tab = 'details'; const c = d.course;
    B.innerHTML = `<form class="crs-form" id="edF"><label class="lbl">Cover image</label><button type="button" class="crs-coverpick" id="edCov">${c.cover ? `<img src="${escAttr(c.cover)}" alt="">` : `<span>${I.image}Add a cover (16:9 works best)</span>`}</button><input type="file" id="edCovF" accept="image/jpeg,image/png,image/webp" hidden>
      <label class="lbl">Title</label><input class="input" name="title" maxlength="120" value="${escAttr(c.title)}">
      <label class="lbl">Subtitle</label><input class="input" name="subtitle" maxlength="200" value="${escAttr(c.subtitle || '')}" placeholder="One line that sells the course">
      <div class="crs-row2"><span><label class="lbl">Category</label><select class="input" name="category">${Object.entries(CATL).map(([k, l]) => `<option value="${k}" ${c.category === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></span>
        <span><label class="lbl">Level</label><select class="input" name="level">${Object.entries(LVL).map(([k, l]) => `<option value="${k}" ${c.level === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></span></div>
      <div class="crs-row2"><span><label class="lbl">Price (USD)</label><input class="input" name="price" type="number" min="0" max="500" step="0.01" value="${+c.price}"></span><span><label class="lbl">Language</label><input class="input" name="language" maxlength="40" value="${escAttr(c.language || 'English')}"></span></div>
      <label class="lbl">What students will learn <small class="faint">(one per line)</small></label><textarea class="input" name="outcomes" rows="4" placeholder="Build a budget spreadsheet from scratch&#10;Use VLOOKUP and pivot tables">${esc((c.outcomes || []).join('\n'))}</textarea>
      <label class="lbl">Requirements <small class="faint">(one per line, optional)</small></label><textarea class="input" name="requirements" rows="2" placeholder="A laptop with Excel or Google Sheets">${esc((c.requirements || []).join('\n'))}</textarea>
      <label class="lbl">Description</label><textarea class="input" name="description" rows="7" maxlength="8000" placeholder="Who is this for, what's inside, why learn from you?">${esc(c.description || '')}</textarea>
      <button class="btn accent block" style="margin-top:14px">Save details</button></form>`;
    const F = $('#edF', B);
    $('#edCov', B).onclick = () => $('#edCovF', B).click();
    $('#edCovF', B).onchange = async e => { const f = e.target.files[0]; if (!f) return; $('#edCov', B).innerHTML = '<span class="spin"></span>';
      try { const m = await uploadImage(f); await api(`/courses/${id}`, { method: 'PUT', body: { cover: m.url } }); d.course.cover = m.url; $('#edCov', B).innerHTML = `<img src="${escAttr(m.url)}" alt="">`; toast('Cover saved'); }
      catch (er) { toast(er.message); $('#edCov', B).innerHTML = `<span>${I.image}Add a cover</span>`; } };
    F.onsubmit = async e => { e.preventDefault(); const b = $('button.btn', F); b.disabled = true;
      const body = { title: F.title.value, subtitle: F.subtitle.value, category: F.category.value, level: F.level.value, price: F.price.value === '' ? 0 : +F.price.value, language: F.language.value, outcomes: F.outcomes.value, requirements: F.requirements.value, description: F.description.value };
      try { await api(`/courses/${id}`, { method: 'PUT', body }); Object.assign(d.course, body, { outcomes: body.outcomes.split('\n').map(s => s.trim()).filter(Boolean), requirements: body.requirements.split('\n').map(s => s.trim()).filter(Boolean) }); toast('Saved'); }
      catch (er) { toast(er.message); } finally { b.disabled = false; } };
  }
  function lessons(B) { render.tab = 'lessons';
    B.innerHTML = `${d.sections.map(s => `<section class="crs-edsec"><div class="crs-edsh"><b>${esc(s.title)}</b><button class="crs-ib" data-rs="${s.id}" aria-label="Rename section">${I.edit}</button>${s.lessons.length ? '' : `<button class="crs-ib" data-ds="${s.id}" aria-label="Delete section">${I.trash}</button>`}</div>
        ${s.lessons.map((l, i) => `<div class="crs-edl"><i>${kindIc(l.kind)}</i><span class="grow"><b>${esc(l.title)}</b><small>${l.kind === 'video' ? clock(l.duration_s) : l.kind === 'pdf' ? 'PDF' : 'Text'}${l.preview ? ' · Free preview' : ''}</small></span>
          ${i ? `<button class="crs-ib" data-mv="${l.id}" data-dir="up" aria-label="Move up">${I.chevron}</button>` : ''}<button class="crs-ib" data-el="${l.id}" aria-label="Edit lesson">${I.edit}</button></div>`).join('')}
        <button class="crs-add" data-al="${s.id}">${I.plus}Add lesson</button></section>`).join('')}
      <button class="btn ghost block" id="edAS">${I.plus}Add section</button>`;
    $('#edAS', B).onclick = () => nameSheet('New section', '', async t => { await api(`/courses/${id}/sections`, { body: { title: t } }); });
    $$('[data-rs]', B).forEach(b => b.onclick = () => { const s = d.sections.find(x => x.id === +b.dataset.rs); nameSheet('Rename section', s.title, async t => { await api(`/courses/sections/${s.id}`, { method: 'PUT', body: { title: t } }); }); });
    $$('[data-ds]', B).forEach(b => b.onclick = async () => { if (!(await confirmSheet('Delete section?', 'This empty section will be removed.', 'Delete', true))) return; try { await api(`/courses/sections/${b.dataset.ds}`, { method: 'DELETE' }); reload(); } catch (e) { toast(e.message); } });
    $$('[data-mv]', B).forEach(b => b.onclick = async () => { try { await api(`/courses/lessons/${b.dataset.mv}/move`, { body: { dir: b.dataset.dir } }); reload(); } catch (e) { toast(e.message); } });
    $$('[data-al]', B).forEach(b => b.onclick = () => lessonSheet(+b.dataset.al, null));
    $$('[data-el]', B).forEach(b => b.onclick = () => { const l = d.sections.flatMap(s => s.lessons).find(x => x.id === +b.dataset.el); lessonSheet(l.section_id, l); });
  }
  function nameSheet(title, val, save) {
    sheet(`<h3>${esc(title)}</h3><input class="input" id="nmI" maxlength="120" value="${escAttr(val)}" placeholder="e.g. Getting started"><button class="btn accent block" id="nmGo" style="margin-top:12px">Save</button>`, (sh, close) => {
      $('#nmGo', sh).onclick = async () => { const t = $('#nmI', sh).value.trim(); if (!t) return; try { await save(t); close(); reload(); } catch (e) { toast(e.message); } }; });
  }
  function lessonSheet(sid, l) {
    let kind = l?.kind || 'video', up = l ? { file: l.file, duration: l.duration_s, name: l.kind === 'pdf' ? 'Current PDF' : 'Current video' } : null, busy = false;
    sheet(`<h3>${l ? 'Edit lesson' : 'Add lesson'}</h3><div class="crs-seg sm" id="lsK">${[['video', 'Video'], ['pdf', 'PDF'], ['text', 'Text']].map(([k, t]) => `<button data-k="${k}" class="${kind === k ? 'on' : ''}" ${l ? 'disabled' : ''}>${t}</button>`).join('')}</div>
      <label class="lbl">Lesson title</label><input class="input" id="lsT" maxlength="140" value="${escAttr(l?.title || '')}" placeholder="e.g. Your first formula">
      <div id="lsFile"><button class="crs-drop" id="lsPick" type="button"></button><input type="file" id="lsF" hidden><div class="crs-upbar" id="lsBar" hidden><i></i></div></div>
      <div id="lsText" hidden><label class="lbl">Lesson text</label><textarea class="input" id="lsB" rows="8" maxlength="20000" placeholder="Write the lesson. **Bold**, lists and links work.">${esc(l?.body || '')}</textarea></div>
      ${d.sections.length > 1 && l ? `<label class="lbl">Section</label><select class="input" id="lsS">${d.sections.map(s => `<option value="${s.id}" ${s.id === sid ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}</select>` : ''}
      <label class="crs-chk"><input type="checkbox" id="lsP" ${l?.preview ? 'checked' : ''}><span><b>Free preview</b><small>Anyone can watch this lesson before buying</small></span></label>
      <button class="btn accent block" id="lsGo" style="margin-top:12px">${l ? 'Save lesson' : 'Add lesson'}</button>${l ? `<button class="btn ghost block danger-text" id="lsDel" style="margin-top:8px">${I.trash}Delete lesson</button>` : ''}`, (sh, close) => {
      const paint = () => { $('#lsFile', sh).hidden = kind === 'text'; $('#lsText', sh).hidden = kind !== 'text';
        $('#lsF', sh).accept = kind === 'pdf' ? 'application/pdf' : 'video/mp4,video/quicktime,video/webm';
        $('#lsPick', sh).innerHTML = up?.file ? `${I.check}<span><b>${esc(up.name)}</b><small>${up.duration ? clock(up.duration) + ' · ' : ''}Tap to replace</small></span>` : `${kind === 'pdf' ? I.book : I.play}<span><b>Choose ${kind === 'pdf' ? 'a PDF' : 'a video'}</b><small>Up to ${d.maxMb} MB${kind === 'video' ? ' · MP4, MOV or WebM' : ''}</small></span>`; };
      paint();
      $$('[data-k]', sh).forEach(b => b.onclick = () => { if (l || busy) return; kind = b.dataset.k; up = null; $$('[data-k]', sh).forEach(x => x.classList.toggle('on', x === b)); paint(); });
      $('#lsPick', sh).onclick = () => !busy && $('#lsF', sh).click();
      $('#lsF', sh).onchange = async e => { const f = e.target.files[0]; if (!f) return; busy = true; const bar = $('#lsBar', sh); bar.hidden = false; $('#lsGo', sh).disabled = true;
        try { const duration = kind === 'video' ? await videoDuration(f) : 0;
          const r = await upload('/api/courses/upload', f, { 'X-Media-Duration': duration || '' }, x => { $('i', bar).style.width = Math.round(x * 100) + '%'; });
          if (up?.file && up.fresh) api(`/courses/files/${up.file}`, { method: 'DELETE' }).catch(() => {});
          up = { file: r.file, duration: r.duration || duration, name: f.name, fresh: true }; if (!$('#lsT', sh).value.trim()) $('#lsT', sh).value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 140); }
        catch (er) { toast(er.message); } finally { busy = false; bar.hidden = true; $('i', bar).style.width = '0'; $('#lsGo', sh).disabled = false; e.target.value = ''; paint(); } };
      $('#lsGo', sh).onclick = async () => { if (busy) return;
        const body = { kind, title: $('#lsT', sh).value, preview: $('#lsP', sh).checked, body: kind === 'text' ? $('#lsB', sh).value : undefined, file: up?.file, duration: up?.duration, sectionId: $('#lsS', sh) ? +$('#lsS', sh).value : sid };
        try { if (l) await api(`/courses/lessons/${l.id}`, { method: 'PUT', body }); else await api(`/courses/${id}/lessons`, { body }); close(); toast(l ? 'Lesson saved' : 'Lesson added'); reload(); } catch (er) { toast(er.message); } };
      const del = $('#lsDel', sh); if (del) del.onclick = async () => { close(); if (!(await confirmSheet('Delete lesson?', 'The lesson and its file will be removed. Students lose access to it.', 'Delete', true))) return; try { await api(`/courses/lessons/${l.id}`, { method: 'DELETE' }); toast('Lesson deleted'); reload(); } catch (e) { toast(e.message); } };
    });
  }
  function publish(B) { render.tab = 'publish'; const c = d.course;
    const n = d.sections.reduce((a, s) => a + s.lessons.length, 0), v = d.sections.some(s => s.lessons.some(l => l.kind === 'video'));
    const checks = [[!!c.cover, 'Cover image'], [(c.description || '').length >= 80, 'Description (80+ characters)'], [(c.outcomes || []).length > 0, 'What students will learn'], [n >= 3, 'At least 3 lessons'], [v, 'At least one video lesson']];
    const share = `${location.origin}/#/courses/${+c.id}${state.user?.username ? '?ref=' + encodeURIComponent(state.user.username) : ''}`;
    B.innerHTML = `${c.status === 'published' || c.status === 'unlisted' ? `<div class="crs-box"><h3>${c.status === 'published' ? 'Your course is live' : 'Hidden from the catalogue'}</h3>
        <p class="small muted">Share your personal link — you earn a bigger share of every sale that comes through it.</p><button class="btn accent block" id="pbShare">${I.share}Share course link</button>
        <button class="btn ghost block" id="pbHide" style="margin-top:8px">${c.status === 'published' ? `${I.eyeOff}Hide from catalogue` : `${I.eye}Show in catalogue`}</button></div>`
      : `<div class="crs-box"><h3>Ready to publish?</h3><ul class="crs-checks">${checks.map(([ok, t]) => `<li class="${ok ? 'ok' : ''}">${ok ? I.check : I.x}<span>${t}</span></li>`).join('')}</ul>
        ${c.status === 'review' ? '<p class="small muted">Submitted. We usually review within 48 hours and will notify you.</p>' : `<button class="btn accent block" id="pbGo" ${checks.every(x => x[0]) ? '' : 'disabled'}>Submit for review</button>`}
        <p class="faint small" style="margin-top:10px">By submitting you confirm you own or have permission to use everything in this course, and that it follows the Shukr community rules. Earnings are paid to your Shukr wallet when students buy.</p></div>`}
      <div class="crs-box"><h3>Delete course</h3><p class="small muted">${d.students ? 'Students are enrolled, so this course can’t be deleted — hide it instead.' : 'Permanently remove this course and its files.'}</p>${d.students ? '' : `<button class="btn ghost block danger-text" id="pbDel">${I.trash}Delete course</button>`}</div>`;
    const g = $('#pbGo', B); if (g) g.onclick = async () => { g.disabled = true; try { await api(`/courses/${id}/submit`, { body: {} }); toast('Submitted for review'); reload(); } catch (e) { toast(e.message); g.disabled = false; } };
    const s = $('#pbShare', B); if (s) s.onclick = async () => { try { if (navigator.share) await navigator.share({ title: c.title, text: `Learn “${c.title}” with me on Shukr`, url: share }); else { await navigator.clipboard.writeText(share); toast('Link copied'); } } catch {} };
    const h = $('#pbHide', B); if (h) h.onclick = async () => { try { await api(`/courses/${id}/visibility`, { body: { hidden: c.status === 'published' } }); reload(); } catch (e) { toast(e.message); } };
    const x = $('#pbDel', B); if (x) x.onclick = async () => { if (!(await confirmSheet('Delete this course?', 'All lessons and uploaded files will be permanently removed.', 'Delete', true))) return; try { await api(`/courses/${id}`, { method: 'DELETE' }); toast('Course deleted'); go('/courses/teach'); } catch (e) { toast(e.message); } };
  }
  reload();
}

// ================= REVIEW QUEUE (developer) =================
export async function viewReview(query) {
  const p = shell('Course review', { back: '/courses/teach' }); p.classList.add('crs-page');
  const st = query?.get?.('status') || 'review';
  p.innerHTML = `<div class="crs-adstats" id="rqS"></div><div class="chips crs-chips">${[['review', 'Waiting'], ['published', 'Live'], ['rejected', 'Changes asked'], ['unlisted', 'Hidden']].map(([k, l]) => `<a class="chip ${st === k ? 'on' : ''}" href="#/courses/review?status=${k}">${l}</a>`).join('')}</div><div id="rqL">${loading}</div>`;
  api('/courses/admin/stats').then(s => { $('#rqS', p).innerHTML = `<span><b>${money(s.gross)}</b><small>Sales</small></span><span><b>${money(s.commission)}</b><small>Shukr commission</small></span><span><b>${money(s.teachers)}</b><small>Paid to teachers</small></span><span><b>${s.published}</b><small>Live course${s.published === 1 ? '' : 's'}</small></span>`; }).catch(() => {});
  let d; try { d = await api('/courses/admin/queue?status=' + encodeURIComponent(st)); } catch (e) { $('#rqL', p).innerHTML = errBox(e); return; }
  $('#rqL', p).innerHTML = d.courses.length ? `<div class="crs-list">${d.courses.map(c => `<div class="crs-row">${cover(c, 'sm')}<span class="crs-rb"><b>${esc(c.title)}</b><small>${esc(c.teacher || '')} · ${c.lessons} lessons · ${usd(c.price)}</small>
      <span class="crs-rq"><a class="btn ghost sm" href="#/courses/learn/${+c.id}">Watch</a>${st !== 'published' ? `<button class="btn accent sm" data-ok="${c.id}">Approve</button>` : ''}<button class="btn ghost sm" data-no="${c.id}">${st === 'published' ? 'Unpublish' : 'Ask changes'}</button></span></span></div>`).join('')}</div>`
    : `<div class="crs-empty">${I.check}<b>Nothing here</b><span>No courses in this list.</span></div>`;
  $$('[data-ok]', p).forEach(b => b.onclick = async () => { try { await api(`/courses/admin/${b.dataset.ok}/decide`, { body: { action: 'approve' } }); toast('Approved — it’s live'); viewReview(query); } catch (e) { toast(e.message); } });
  $$('[data-no]', p).forEach(b => b.onclick = () => sheet(`<h3>What should the teacher change?</h3><textarea class="input" id="rqN" rows="4" maxlength="600" placeholder="e.g. Audio is too quiet in lessons 2–4."></textarea><button class="btn accent block" id="rqGo" style="margin-top:12px">Send</button>`, (sh, close) => {
    $('#rqGo', sh).onclick = async () => { try { await api(`/courses/admin/${b.dataset.no}/decide`, { body: { action: 'reject', note: $('#rqN', sh).value } }); close(); toast('Sent to the teacher'); viewReview(query); } catch (e) { toast(e.message); } }; }));
}

export const routes = [
  [/^\/courses$/, (m, q) => viewCourses(q)],
  [/^\/courses\/learning$/, () => viewLearning()],
  [/^\/courses\/teach$/, () => viewTeach()],
  [/^\/courses\/new$/, () => viewNewCourse()],
  [/^\/courses\/review$/, (m, q) => viewReview(q)],
  [/^\/courses\/(\d+)$/, (m, q) => viewCourse(m[1], q)],
  [/^\/courses\/learn\/(\d+)$/, (m, q) => viewLearn(m[1], q)],
  [/^\/courses\/edit\/(\d+)$/, m => viewEditCourse(m[1])],
  [/^\/courses\/cert\/(\d+)$/, m => viewCert(m[1])],
];
