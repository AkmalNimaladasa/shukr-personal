// Habit tracker (/habits). Inspired by the best habit apps (big tappable rings, a colour per habit, weekly dots,
// streak flame, a day ring, grid/list views, an add sheet with icon + colour pickers) — Shukr's own look, no emoji.
// API (lib/habits.js, unchanged): GET /api/habits?day=, POST /api/habits {name,category,icon},
// PATCH /api/habits/:id {name|active}, PUT /api/habits/:id/log {day,completed}. Colours are a device preference (LS).
import { $, $$, esc, escAttr, I, LS, api, toast, shell, loadingHTML, onCleanup, sheet, vibrate, confirmSheet } from './core.js';

const ICONS = ['quran', 'beads', 'mosque', 'dua', 'hands', 'moon', 'sun', 'star', 'fast', 'heart', 'book', 'brain', 'leaf', 'target', 'flame', 'gem'];
const COLORS = ['#E3164E', '#FF6B3D', '#E0A100', '#14A06F', '#0EA5B7', '#2F6BFF', '#7C4DFF', '#D63AA0'];
const CATS = [['faith', 'Faith'], ['wellbeing', 'Wellbeing'], ['kindness', 'Kindness'], ['learning', 'Learning'], ['personal', 'Personal']];
const CAT_COLOR = { faith: '#14A06F', wellbeing: '#0EA5B7', kindness: '#E3164E', learning: '#7C4DFF', personal: '#FF6B3D' };
const PRESETS = [
  { name: 'Read Quran', category: 'faith', icon: 'quran', color: '#14A06F' },
  { name: 'Morning adhkar', category: 'faith', icon: 'sun', color: '#E0A100' },
  { name: 'Evening adhkar', category: 'faith', icon: 'moon', color: '#2F6BFF' },
  { name: 'Pray in the masjid', category: 'faith', icon: 'mosque', color: '#0EA5B7' },
  { name: 'Tahajjud', category: 'faith', icon: 'star', color: '#7C4DFF' },
  { name: 'Send salawat', category: 'faith', icon: 'beads', color: '#D63AA0' },
  { name: 'Make dua', category: 'faith', icon: 'dua', color: '#FF6B3D' },
  { name: 'Give sadaqah', category: 'kindness', icon: 'heart', color: '#E3164E' },
  { name: 'Learn one hadith', category: 'learning', icon: 'book', color: '#7C4DFF' },
  { name: 'Fast (Mon/Thu)', category: 'faith', icon: 'fast', color: '#E0A100' },
  { name: 'Say a word of thanks', category: 'kindness', icon: 'hands', color: '#14A06F' },
  { name: 'Take a walk', category: 'wellbeing', icon: 'leaf', color: '#0EA5B7' },
];
const dateLabel = (day, options) => new Date(day + 'T12:00:00Z').toLocaleDateString([], { timeZone: 'UTC', ...options });
const colorOf = h => (LS.get('hbt.colors', {})[h.id]) || CAT_COLOR[h.category] || COLORS[h.id % COLORS.length];
const setColor = (id, c) => { const m = LS.get('hbt.colors', {}); m[id] = c; LS.set('hbt.colors', m); };
const ringSVG = (pct, size, stroke, color, track = 'var(--hbt-track)') => {
  const r = (size - stroke) / 2, C = 2 * Math.PI * r;
  return `<svg class="hbt-svg" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>
    <circle class="hbt-arc" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - Math.max(0, Math.min(1, pct)))).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
};

export async function viewHabits() {
  const p = shell('Habit tracker');
  p.innerHTML = loadingHTML('Loading your habits…');
  let data, selected = '', alive = true, busy = false, request = 0, layout = LS.get('hbt.layout', 'grid');
  onCleanup(() => { alive = false; request++; });
  const current = () => alive && p.isConnected;

  const weekDots = h => `<div class="hbt-dots" aria-label="Last seven days">${h.history.map(x => `<i class="${x.completed ? 'on' : ''}${x.day === selected ? ' sel' : ''}" title="${escAttr(dateLabel(x.day, { weekday: 'short' }) + (x.completed ? ': done' : ''))}"></i>`).join('')}</div>`;
  const streak = h => h.streak > 0 ? `<span class="hbt-streak${h.streak >= 7 ? ' hot' : ''}">${I.flame}${h.streak}</span>` : '<span class="hbt-streak off">Start today</span>';
  const tapRing = (h, size) => `<button type="button" class="hbt-tap${h.completed ? ' done' : ''}" data-hbt-log="${h.id}" aria-pressed="${h.completed}" aria-label="${escAttr((h.completed ? 'Undo ' : 'Complete ') + h.name)}" ${!h.active ? 'disabled' : ''} style="--hc:${escAttr(colorOf(h))};--hs:${size}px">
      ${ringSVG(h.completed ? 1 : 0, size, size > 70 ? 7 : 5, colorOf(h))}<span class="hbt-ic">${h.completed ? I.check : (I[h.icon] || I.leaf)}</span></button>`;
  const card = h => `<article class="hbt-card${h.completed ? ' done' : ''}" style="--hc:${escAttr(colorOf(h))}">
      <button type="button" class="hbt-more" data-hbt-menu="${h.id}" aria-label="${escAttr('Options for ' + h.name)}">${I.more}</button>
      ${tapRing(h, 84)}<b class="hbt-name">${esc(h.name)}</b>${streak(h)}${weekDots(h)}</article>`;
  const row = h => `<article class="hbt-row${h.completed ? ' done' : ''}${!h.active ? ' arch' : ''}" style="--hc:${escAttr(colorOf(h))}">
      <span class="hbt-badge" aria-hidden="true">${I[h.icon] || I.leaf}</span>
      <div class="hbt-rb"><b class="hbt-name">${esc(h.name)}</b><div class="hbt-meta">${streak(h)}<span>${h.weekCompleted}/7 this week</span></div>${weekDots(h)}</div>
      ${h.active ? tapRing(h, 52) : `<button type="button" class="btn ghost sm" data-hbt-restore="${h.id}">Restore</button>`}
      ${h.active ? `<button type="button" class="hbt-more" data-hbt-menu="${h.id}" aria-label="${escAttr('Options for ' + h.name)}">${I.more}</button>` : ''}</article>`;

  function render() {
    if (!current()) return;
    const active = data.habits.filter(h => h.active), archived = data.habits.filter(h => !h.active);
    const today = data.days[data.days.length - 1], isToday = selected === today;
    const done = data.summary.completed, total = data.summary.active, pct = total ? done / total : 0;
    const msg = !total ? 'Small deeds, done consistently.' : done === total ? 'All done — alhamdulillah!' : done ? `${total - done} to go. Keep it gentle.` : 'One small step to begin.';
    p.innerHTML = `<div class="hbt">
      <section class="hbt-hero">
        <div class="hbt-dayring${done === total && total ? ' full' : ''}">${ringSVG(pct, 112, 10, 'var(--accent)')}<div class="hbt-dr"><b>${done}<small>/${total}</small></b><span>${isToday ? 'today' : esc(dateLabel(selected, { weekday: 'short' }))}</span></div></div>
        <div class="hbt-hc"><div class="hbt-k">${isToday ? esc(dateLabel(today, { weekday: 'long', day: 'numeric', month: 'long' })) : 'Logging a past day'}</div><h2>${esc(msg)}</h2>
          <p>The most beloved deeds to Allah are the most consistent, even if small. <span class="hbt-ref">Sahih al-Bukhari 6464</span></p></div>
      </section>
      <nav class="hbt-week" aria-label="Choose a day">${data.days.map(day => { const n = active.filter(h => h.history.find(x => x.day === day)?.completed).length; return `<button type="button" data-hbt-day="${escAttr(day)}" aria-pressed="${day === selected}" aria-label="${escAttr(dateLabel(day, { weekday: 'long', month: 'long', day: 'numeric' }))}" class="${day === selected ? 'on' : ''}"><span>${esc(dateLabel(day, { weekday: 'narrow' }))}</span>${ringSVG(active.length ? n / active.length : 0, 34, 4, 'var(--accent)')}<b>${esc(String(+day.slice(8)))}</b></button>`; }).join('')}</nav>
      <div class="hbt-bar"><h3>${isToday ? 'Today' : esc(dateLabel(selected, { weekday: 'long', day: 'numeric', month: 'short' }))}</h3>
        ${active.length ? `<div class="hbt-seg" role="group" aria-label="Layout"><button type="button" data-hbt-layout="grid" aria-pressed="${layout === 'grid'}" aria-label="Grid view">${I.grid}</button><button type="button" data-hbt-layout="list" aria-pressed="${layout === 'list'}" aria-label="List view">${I.menu}</button></div>` : ''}
        <button type="button" class="btn accent sm hbt-add" data-hbt-add>${I.plus} New</button></div>
      ${active.length ? `<section class="${layout === 'grid' ? 'hbt-grid' : 'hbt-list'}" aria-label="Habits">${active.map(layout === 'grid' ? card : row).join('')}</section>`
        : `<section class="hbt-empty"><div class="hbt-eart">${ringSVG(0.25, 96, 8, 'var(--accent)')}<span>${I.leaf}</span></div><h3>Plant your first habit</h3><p>Start with one small thing you can do every day. Tap a suggestion to add it.</p>
          <div class="hbt-presets">${PRESETS.slice(0, 6).map((s, i) => presetBtn(s, i)).join('')}</div><button type="button" class="btn ghost" data-hbt-add>${I.plus} Create your own</button></section>`}
      ${archived.length ? `<details class="hbt-arch"><summary>Archived (${archived.length})</summary><p class="hbt-mut">History is kept. Restore a habit to track it again.</p><div class="hbt-list">${archived.map(row).join('')}</div></details>` : ''}
    </div>`;
    wire();
  }
  const presetBtn = (s, i, used) => `<button type="button" class="hbt-preset" data-hbt-preset="${i}" style="--hc:${s.color}" ${used ? 'disabled' : ''}><span>${I[s.icon]}</span>${esc(s.name)}</button>`;

  function wire() {
    for (const b of $$('[data-hbt-day]', p)) b.onclick = () => load(b.dataset.hbtDay);
    for (const b of $$('[data-hbt-layout]', p)) b.onclick = () => { layout = b.dataset.hbtLayout; LS.set('hbt.layout', layout); render(); };
    for (const b of $$('[data-hbt-add]', p)) b.onclick = () => openAdd();
    for (const b of $$('[data-hbt-preset]', p)) b.onclick = () => create(PRESETS[+b.dataset.hbtPreset]);
    for (const b of $$('[data-hbt-log]', p)) b.onclick = () => toggle(b);
    for (const b of $$('[data-hbt-menu]', p)) b.onclick = () => openMenu(data.habits.find(h => String(h.id) === b.dataset.hbtMenu));
    for (const b of $$('[data-hbt-restore]', p)) b.onclick = () => mutate('/' + b.dataset.hbtRestore, 'PATCH', { active: true });
  }

  async function toggle(btn) {
    if (busy || !current()) return;
    const h = data.habits.find(x => String(x.id) === btn.dataset.hbtLog); if (!h) return;
    const next = !h.completed;
    // Optimistic, satisfying feedback first; the server answer then re-renders with true streaks.
    btn.classList.toggle('done', next); btn.closest('.hbt-card,.hbt-row')?.classList.toggle('done', next);
    const arc = btn.querySelector('.hbt-arc'); if (arc) arc.style.strokeDashoffset = next ? '0' : arc.getAttribute('stroke-dasharray');
    const ic = btn.querySelector('.hbt-ic'); if (ic) ic.innerHTML = next ? I.check : (I[h.icon] || I.leaf);
    if (next) { btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop'); vibrate([12, 40, 22]); } else vibrate(8);
    busy = true; request++;
    try {
      const r = await api('/habits/' + h.id + '/log', { method: 'PUT', body: { day: selected, completed: next } });
      if (!current()) return;
      const wasAll = data.summary.completed === data.summary.active;
      data = { habits: r.habits, day: r.day, days: r.days, summary: r.summary }; selected = r.day;
      setTimeout(() => { if (current()) { render(); if (next && !wasAll && data.summary.active && data.summary.completed === data.summary.active) celebrate(); } }, next ? 420 : 0);
      if (next && r.habit && [7, 30, 40, 100].includes(r.habit.streak) && selected === data.days[data.days.length - 1]) toast(`${r.habit.streak}-day streak — may Allah put barakah in it`);
    } catch (e) { if (current()) { render(); toast(e.message); } }
    finally { busy = false; }
  }
  function celebrate() {
    const ring = $('.hbt-dayring', p); if (!ring) return;
    ring.classList.add('cele'); vibrate([20, 60, 20, 60, 40]);
    setTimeout(() => ring.classList.remove('cele'), 1400);
  }

  function openAdd(prefill) {
    const used = new Set(data.habits.filter(h => h.active).map(h => h.name.toLowerCase()));
    let icon = prefill?.icon || 'leaf', color = prefill?.color || COLORS[3], cat = prefill?.category || 'faith';
    sheet(`<div class="hbt-sheet"><h3>New habit</h3>
      <div class="hbt-prev" id="hbtPrev"></div>
      <label class="hbt-lab" for="hbtName">Name</label><input class="input" id="hbtName" maxlength="80" placeholder="e.g. Read a page of Quran" autocomplete="off" value="${escAttr(prefill?.name || '')}">
      <div class="hbt-lab">Icon</div><div class="hbt-icons" role="radiogroup" aria-label="Icon">${ICONS.map(k => `<button type="button" role="radio" data-ic="${k}" aria-label="${k}">${I[k]}</button>`).join('')}</div>
      <div class="hbt-lab">Colour</div><div class="hbt-colors" role="radiogroup" aria-label="Colour">${COLORS.map(c => `<button type="button" role="radio" data-col="${c}" style="--hc:${c}" aria-label="Colour ${c}"></button>`).join('')}</div>
      <div class="hbt-lab">Category</div><div class="hbt-cats">${CATS.map(([k, l]) => `<button type="button" data-cat="${k}">${l}</button>`).join('')}</div>
      <button type="button" class="btn accent block" id="hbtSave">${I.plus} Add habit</button>
      <div class="hbt-lab">Or pick a sunnah-inspired habit</div><div class="hbt-presets">${PRESETS.map((s, i) => presetBtn(s, i, used.has(s.name.toLowerCase()))).join('')}</div></div>`, (sh, close) => {
      const sync = () => {
        $$('[data-ic]', sh).forEach(b => { b.classList.toggle('on', b.dataset.ic === icon); b.setAttribute('aria-checked', b.dataset.ic === icon); b.style.setProperty('--hc', color); });
        $$('[data-col]', sh).forEach(b => { b.classList.toggle('on', b.dataset.col === color); b.setAttribute('aria-checked', b.dataset.col === color); });
        $$('[data-cat]', sh).forEach(b => b.classList.toggle('on', b.dataset.cat === cat));
        $('#hbtPrev', sh).innerHTML = `<span class="hbt-tap done" style="--hc:${color};--hs:64px">${ringSVG(1, 64, 5, color)}<span class="hbt-ic">${I[icon]}</span></span><b>${esc($('#hbtName', sh).value.trim() || 'Your habit')}</b>`;
      };
      $$('[data-ic]', sh).forEach(b => b.onclick = () => { icon = b.dataset.ic; sync(); });
      $$('[data-col]', sh).forEach(b => b.onclick = () => { color = b.dataset.col; sync(); });
      $$('[data-cat]', sh).forEach(b => b.onclick = () => { cat = b.dataset.cat; sync(); });
      $('#hbtName', sh).oninput = sync;
      $$('[data-hbt-preset]', sh).forEach(b => b.onclick = () => { const s = PRESETS[+b.dataset.hbtPreset]; close(); create(s); });
      $('#hbtSave', sh).onclick = () => {
        const name = $('#hbtName', sh).value.trim();
        if (!name) { toast('Give your habit a name'); $('#hbtName', sh).focus(); return; }
        close(); create({ name, category: cat, icon, color });
      };
      sync();
    });
  }
  function openMenu(h) {
    if (!h) return;
    sheet(`<div class="hbt-sheet"><h3>${esc(h.name)}</h3>
      <div class="hbt-stats"><div><b>${h.streak}</b><small>day streak</small></div><div><b>${h.weekCompleted}/7</b><small>this week</small></div></div>
      <label class="hbt-lab" for="hbtRen">Rename</label><div class="hbt-rowf"><input class="input" id="hbtRen" maxlength="80" value="${escAttr(h.name)}"><button type="button" class="btn soft" id="hbtRenGo">Save</button></div>
      <div class="hbt-lab">Colour</div><div class="hbt-colors">${COLORS.map(c => `<button type="button" data-col="${c}" style="--hc:${c}" class="${c === colorOf(h) ? 'on' : ''}" aria-label="Colour ${c}"></button>`).join('')}</div>
      <button type="button" class="btn ghost block" id="hbtArch">${I.trash} Archive habit</button></div>`, (sh, close) => {
      $$('[data-col]', sh).forEach(b => b.onclick = () => { setColor(h.id, b.dataset.col); close(); render(); });
      $('#hbtRenGo', sh).onclick = () => { const name = $('#hbtRen', sh).value.trim(); if (!name) return toast('Name can’t be empty'); close(); if (name !== h.name) mutate('/' + h.id, 'PATCH', { name }); };
      $('#hbtArch', sh).onclick = async () => { close(); if (await confirmSheet('Archive this habit?', 'Its history is kept and you can restore it any time.', 'Archive', true)) mutate('/' + h.id, 'PATCH', { active: false }); };
    });
  }
  async function create(s) {
    if (data.habits.some(h => h.active && h.name.toLowerCase() === s.name.toLowerCase())) return toast('You already track this habit');
    const before = new Set(data.habits.map(h => h.id));
    await mutate('', 'POST', { name: s.name, category: s.category, icon: ICONS.includes(s.icon) ? s.icon : 'leaf' });
    const added = data.habits.find(h => !before.has(h.id));
    if (added && s.color) { setColor(added.id, s.color); render(); }
  }

  async function load(day = '') {
    if (busy) return;
    const id = ++request;
    try {
      const result = await api('/habits' + (day ? '?day=' + encodeURIComponent(day) : ''));
      if (!current() || id !== request) return;
      data = result; selected = result.day; render();
    } catch (e) {
      if (!current() || id !== request) return;
      if (data) toast(e.message);
      else {
        p.innerHTML = '<div class="card hbt"><h3>Could not load habits</h3><p id="habit-error"></p><button class="btn" id="habit-retry">Try again</button></div>';
        const message = $('#habit-error', p), retry = $('#habit-retry', p);
        if (message) message.textContent = e.message;
        if (retry) retry.onclick = () => load();
      }
    }
  }
  async function mutate(path, method, body) {
    if (busy || !current()) return;
    busy = true; request++;
    p.setAttribute('aria-busy', 'true');
    try {
      await api('/habits' + path, { method, body });
      if (!current()) return;
      const result = await api('/habits?day=' + encodeURIComponent(selected));
      if (current()) { data = result; selected = result.day; render(); }
    } catch (e) { if (current()) { render(); toast(e.message); } }
    finally { busy = false; if (current()) p.removeAttribute('aria-busy'); }
  }
  await load();
}
