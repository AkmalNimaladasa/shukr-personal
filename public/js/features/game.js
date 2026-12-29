// Game hub (/game) + daily path card injected at the top of Today + background "win detector" that shows
// celebrations / results when the user comes back from an activity. CSS prefix gm-.
import { $, $$, esc, escAttr, I, api, toast, shell, go, bindGo, sheet, LS, state, loadingHTML, confirmSheet } from '../core.js';
import { sfx, buzz, confetti, countUp, mascot, celebrate, flameHTML, flameTier, initJuice } from './game-fx.js';

const THEMES = { night: 'gm-th-night', sunrise: 'gm-th-sunrise', ocean: 'gm-th-ocean' };
export function applyGameTheme(t) { const h = document.documentElement; Object.values(THEMES).forEach(c => h.classList.remove(c)); if (t && THEMES[t]) h.classList.add(THEMES[t]); }
let G = null, lastFetch = 0;
async function load(force) { if (!force && G && Date.now() - lastFetch < 4000) return G; G = await api('/game'); lastFetch = Date.now(); LS.set('gm.sound', G.sound && !G.off); LS.set('gm.theme', G.off ? null : G.theme); applyGameTheme(G.off ? null : G.theme); return G; }
const hourNow = () => new Date().getHours();

// ---------- celebrations for things that changed since the last look ----------
function diffAndCelebrate(g) {
  if (g.off) return;
  const prev = LS.get('gm.prev', null); LS.set('gm.prev', { done: g.path.done, day: g.day, streak: g.streak, level: g.level, gems: g.gems, perfect: g.perfectToday });
  const q = [];
  if (g.levelUp) q.push(() => celebrate({ kind: 'level', big: `<span class="gm-lv-badge">${g.level}</span>`, title: `Level ${g.level}!`, sub: `You’re now a <b>${esc(g.levelTitle)}</b>. Keep growing.` }));
  if (g.milestone) q.push(() => celebrate({ kind: 'streak', big: flameHTML(g.milestone, 'xl'), title: `${g.milestone}-day streak!`, sub: 'Consistency is beloved to Allah — “the most beloved deeds are the most consistent, even if small.” (Bukhari 6464)' }));
  for (const e of g.earned || []) q.push(() => celebrate({ kind: 'gem', big: `<span class="gm-gem-big">${I.gem}+${e.gems}</span>`, title: e.why, sub: 'Barakah gems earned — spend them in the shop.', mood: 'happy', cta: 'Nice!', secondary: { label: 'Open the shop', go: () => go('/game?tab=shop') } }));
  if (prev && prev.day === g.day && g.path.done > prev.done && !q.length) {
    const step = g.path.steps.filter(s => s.done).pop();
    sfx(g.path.done - prev.done > 1 ? 'combo' : 'step'); buzz(25); resultsToast(g, step);
  }
  const run = () => { const f = q.shift(); if (f) { const el = f(); el?.querySelector('[data-ok]')?.addEventListener('click', () => setTimeout(run, 300)); } }; run();
}
// Small "session results" sheet: XP, path progress, streak, next step. Appears after finishing a path step.
function resultsToast(g, step) {
  const next = g.path.steps.find(s => !s.done);
  const el = document.createElement('div'); el.className = 'gm-res';
  el.innerHTML = `<div class="gm-res-in"><div class="gm-res-top">${mascot('happy', 54)}<div class="grow"><b>${esc(step?.label || 'Step')} done!</b><small>+${step?.xp || 10} XP · Path ${g.path.done}/${g.path.total}</small></div>${flameHTML(g.streak, 'sm')}</div>
    <div class="gm-bar"><i style="width:${Math.round(g.path.done / g.path.total * 100)}%"></i></div>
    ${next ? `<button class="gm-btn" data-next>Next: ${esc(next.label)} ${I.chevron || '›'}</button>` : `<button class="gm-btn gm-btn-gold" data-chest>${I.gift} Open today’s chest</button>`}<button class="gm-x" aria-label="Close">${I.x}</button></div>`;
  document.body.append(el); requestAnimationFrame(() => el.classList.add('open'));
  const close = () => { el.classList.remove('open'); setTimeout(() => el.remove(), 250); }; const t = setTimeout(close, 7000);
  el.querySelector('.gm-x').onclick = () => { clearTimeout(t); close(); };
  el.querySelector('[data-next]')?.addEventListener('click', () => { clearTimeout(t); close(); go(next.go); });
  el.querySelector('[data-chest]')?.addEventListener('click', () => { clearTimeout(t); close(); openChest(); });
}
async function openChest() {
  try { const r = await api('/game/chest', { body: {} }); G = r.state;
    celebrate({ kind: 'chest', big: `<div class="gm-chest open">${I.gift}</div><span class="gm-gem-big">${I.gem}+${r.gems}</span>`, title: 'Path complete!', sub: `+${r.xp} XP and ${r.gems} gems. MashaAllah — see you tomorrow.` });
    paintPath();
  } catch (e) { toast(e.message); }
}

// ---------- the daily path card (top of Today) ----------
const CHEERS = ['You’ve got this!', 'Bismillah — one step at a time.', 'Small deeds, done daily, add up.', 'Your streak believes in you.', 'MashaAllah, keep going!', 'Allah loves consistency.'];
// Compact Home version: HUD, one big Continue button and a swipeable row of steps (full map lives in /game).
function miniHTML(g) {
  const nextI = g.path.steps.findIndex(s => !s.done), next = g.path.steps[nextI];
  const pct = Math.round(g.path.done / g.path.total * 100);
  const greet = g.atRisk ? 'Your streak ends at midnight!' : g.path.done === 0 ? 'Start today’s path' : g.path.chestReady ? (g.chestOpened ? 'Path complete — MashaAllah!' : 'Your chest is ready!') : `${g.path.total - g.path.done} steps to today’s chest`;
  const dots = g.path.steps.map((s, i) => `<button class="gm-dot ${s.done ? 'done' : i === nextI ? 'next' : ''}" data-step="${i}" aria-label="${escAttr(s.label)}${s.done ? ' — done' : ''}">${s.done ? I.check : I[s.icon] || I.star}</button>`).join('');
  return `<div class="gm-hud">
      <a class="gm-pill" href="#/achievements" aria-label="Streak ${g.streak} days">${flameHTML(g.streak)}<small class="gm-pl-l">days</small></a>
      <a class="gm-pill gm-gems" href="#/game?tab=shop" aria-label="${g.gems} gems">${I.gem}<b>${g.gems}</b><small class="gm-pl-l">gems</small></a>
      <a class="gm-pill gm-crowns" href="#/game?tab=crowns" aria-label="${g.crowns.length} perfect prayer days">${I.starFill || I.star}<b>${g.crowns.length}</b><small class="gm-pl-l">crowns</small></a>
      <a class="gm-pill gm-lvl" href="#/game" aria-label="Level ${g.level}"><span>Lv ${g.level}</span><i style="width:${Math.round(g.into / Math.max(1, g.nextAt) * 100)}%"></i></a></div>
    ${g.atRisk ? `<div class="gm-risk">${mascot('sleepy', 46)}<div><b>Streak at risk!</b> Do one small thing — even 10 ayat — to keep your ${g.streak}-day streak.</div></div>` : ''}
    ${g.repairable ? `<button class="gm-risk gm-repair" data-repair>${mascot('sad', 46)}<div><b>You missed yesterday.</b> Repair your streak for 80 gems (24 hours only).</div></button>` : ''}
    <div class="gm-path-card gm-mini"><div class="gm-path-head"><button class="gm-mbtn" data-mascot aria-label="Shukri says hi">${mascot(g.path.chestReady ? 'party' : g.atRisk ? 'sleepy' : 'happy', 58)}</button><div class="grow"><b>${esc(greet)}</b><div class="gm-bar"><i style="width:${pct}%"></i></div><small>${g.path.done}/${g.path.total} steps · ${g.perfectToday ? 'Perfect Prayer Day!' : 'Pray all 5 on time for a crown'}</small></div></div>
      <div class="gm-dots" role="list">${dots}<button class="gm-dot gm-dot-chest ${g.path.chestReady ? (g.chestOpened ? 'done' : 'ready') : ''}" data-chest aria-label="Daily chest">${I.gift}</button></div>
      ${next ? `<button class="gm-btn gm-btn-lg gm-go" data-step="${nextI}">${I[next.icon] || I.star}<span>Continue: ${esc(next.label)}${next.of ? ` · ${next.prog}/${next.of}` : ''}</span><em>+${next.xp} XP</em></button>`
        : !g.chestOpened ? `<button class="gm-btn gm-btn-lg gm-btn-gold gm-go" data-chest>${I.gift}<span>Open today’s chest</span></button>` : `<a class="gm-btn gm-btn-lg gm-go" href="#/quests">${I.star}<span>Bonus: daily quests</span></a>`}
      <a class="gm-more" href="#/game">See the full path, shop & friends ›</a></div>`;
}
function pathHTML(g) {
  const nextI = g.path.steps.findIndex(s => !s.done);
  const nodes = g.path.steps.map((s, i) => { const cls = s.done ? 'done' : i === nextI ? 'next' : 'locked'; const off = [0, 36, 52, 36, 0, -36, -52, -36][i % 8];
    return `<div class="gm-stop ${cls}" style="--x:${off}px"><button class="gm-node ${cls}" data-step="${i}" aria-label="${escAttr(s.label)}${s.done ? ' — done' : ''}">${s.done ? I.check : I[s.icon] || I.star}</button><span class="gm-lbl">${i === nextI ? '<i>START</i> ' : ''}${esc(s.label)}${s.of && !s.done ? ` · ${s.prog}/${s.of}` : ''}</span></div>`; }).join('');
  const chest = `<div class="gm-stop" style="--x:0px"><button class="gm-node gm-node-chest ${g.path.chestReady ? (g.chestOpened ? 'done' : 'ready') : 'locked'}" data-chest aria-label="Daily chest">${I.gift}</button><span class="gm-lbl">${g.chestOpened ? 'Chest opened' : 'Daily chest · gems'}</span></div>`;
  const greet = g.atRisk ? 'Your streak ends at midnight!' : g.path.done === 0 ? 'Let’s start today’s path' : g.path.chestReady ? (g.chestOpened ? 'Path complete — MashaAllah!' : 'Your chest is ready!') : `${g.path.total - g.path.done} steps to today’s chest`;
  return `<div class="gm-hud">
      <a class="gm-pill" href="#/achievements" aria-label="Streak">${flameHTML(g.streak)}</a>
      <a class="gm-pill gm-gems" href="#/game?tab=shop" aria-label="Gems">${I.gem}<b>${g.gems}</b></a>
      <a class="gm-pill gm-crowns" href="#/game?tab=crowns" aria-label="Perfect prayer days">${I.starFill || I.star}<b>${g.crowns.length}</b></a>
      <a class="gm-pill gm-lvl" href="#/game" aria-label="Level"><span>Lv ${g.level}</span><i style="width:${Math.round(g.into / Math.max(1, g.nextAt) * 100)}%"></i></a></div>
    ${g.atRisk ? `<div class="gm-risk">${mascot('sleepy', 46)}<div><b>Streak at risk!</b> Do one small thing — even 10 ayat — to keep your ${g.streak}-day streak.</div></div>` : ''}
    ${g.repairable ? `<button class="gm-risk gm-repair" data-repair>${mascot('sad', 46)}<div><b>You missed yesterday.</b> Repair your streak for 80 gems (24 hours only).</div></button>` : ''}
    <div class="gm-path-card"><div class="gm-path-head">${mascot(g.path.chestReady ? 'party' : g.atRisk ? 'sleepy' : 'happy', 58)}<div class="grow"><b>${esc(greet)}</b><div class="gm-bar"><i style="width:${Math.round(g.path.done / g.path.total * 100)}%"></i></div><small>${g.path.done}/${g.path.total} · ${g.perfectToday ? '👑 Perfect Prayer Day' : 'Pray all 5 on time for a crown'}</small></div></div>
      <div class="gm-path"><svg class="gm-trail" aria-hidden="true"></svg>${nodes}${chest}</div></div>`;
}
function paintPath() { const box = $('#gmPath'); if (box && G) { box.innerHTML = box.classList.contains('gm-home') ? miniHTML(G) : pathHTML(G); bindPath(box); } }
function drawTrail(box) {
  const path = $('.gm-path', box), svg = $('.gm-trail', box); if (!path || !svg) return;
  const r0 = path.getBoundingClientRect(); const pts = $$('.gm-node', path).map(n => { const r = n.getBoundingClientRect(); return [r.left - r0.left + r.width / 2, r.top - r0.top + r.height / 2]; });
  if (pts.length < 2) return; svg.setAttribute('viewBox', `0 0 ${r0.width} ${r0.height}`);
  const doneN = $$('.gm-stop.done', path).length;
  const seg = (a, b) => `M${a[0]},${a[1]} C${a[0]},${(a[1] + b[1]) / 2} ${b[0]},${(a[1] + b[1]) / 2} ${b[0]},${b[1]}`;
  svg.innerHTML = pts.slice(1).map((b, i) => `<path d="${seg(pts[i], b)}" class="${i < doneN ? 'on' : ''}"/>`).join('');
}
function bindPath(box) {
  requestAnimationFrame(() => drawTrail(box));
  $$('[data-step]', box).forEach(b => b.onclick = () => { const s = G.path.steps[+b.dataset.step]; if (b.classList.contains('locked') && !b.classList.contains('gm-dot')) { buzz(8); toast(`Finish “${G.path.steps.find(x => !x.done).label}” first — or tap it to jump ahead`); b.classList.remove('locked'); b.classList.add('peek'); return; } go(s.go); });
  $('[data-mascot]', box)?.addEventListener('click', e => { const b = e.currentTarget; b.classList.remove('wig'); void b.offsetWidth; b.classList.add('wig'); sfx(['ding', 'combo', 'gem'][Math.random() * 3 | 0]); buzz(12); toast(CHEERS[Math.random() * CHEERS.length | 0]); });
  $$('[data-chest]', box).forEach(el => el.addEventListener('click', () => { if (G.chestOpened) return toast('Chest opened — come back tomorrow'); if (!G.path.chestReady) return toast(`${G.path.total - G.path.done} more steps to unlock the chest`); openChest(); }));
  $('[data-repair]', box)?.addEventListener('click', async () => { if (!(await confirmSheet('Repair your streak?', `Spend 80 gems to restore yesterday. You have ${G.gems}.`, 'Repair for 80'))) return;
    try { const r = await api('/game/buy', { body: { id: 'repair' } }); G = r.state; celebrate({ kind: 'streak', big: flameHTML(G.streak, 'xl'), title: 'Streak repaired!', sub: 'Keep it alive today.' }); paintPath(); } catch (e) { toast(e.message); } });
}
// Called on every route change; injects the path at the top of Today (and refreshes wins elsewhere).
async function onRoute() {
  const h = location.hash || '#/';
  try {
    if (/^#\/(today)?(\?|$)/.test(h)) {
      const main = $('#main') || document.body; let box = $('#gmPath');
      if (!box) { for (let i = 0; i < 20 && !$('.greet', main); i++) await new Promise(r => setTimeout(r, 100)); const anchor = $('#gmSlot', main) || $('.sub', main) || $('.greet', main); if (!anchor) return;
        box = document.createElement('div'); box.id = 'gmPath'; box.className = 'gm-wrap gm-home'; anchor.after(box); }
      const g = await load(true); if (g.off) { box.remove(); return; }
      box.innerHTML = miniHTML(g); bindPath(box); diffAndCelebrate(g); $('.gm-dot.next', box)?.scrollIntoView({ inline: 'center', block: 'nearest' });
      $$('.gm-pill b', box).forEach(b => countUp(b, +b.textContent || 0, 600));
    } else if (!/^#\/(welcome|chat|ayat)/.test(h)) {
      const g = await load(); diffAndCelebrate(g);
    }
  } catch {}
}

// ---------- /game hub ----------
export async function viewGame(query) {
  const p = shell('Rewards', { back: '/today' }); p.innerHTML = loadingHTML(); p.classList.add('gm-page');
  let tab = query?.get('tab') || 'path';
  const draw = async () => {
    const g = await load(true);
    const tabs = [['path', 'Today', 'target'], ['shop', 'Shop', 'gem'], ['crowns', 'Crowns', 'starFill'], ['friends', 'Friends', 'users'], ['league', 'League', 'shield']];
    p.innerHTML = `<div class="gm-hero">${mascot(g.off ? 'sleepy' : 'happy', 84)}<div class="grow"><div class="gm-hero-l">Level ${g.level} · ${esc(g.levelTitle || '')}</div><div class="gm-bar gm-bar-lg"><i style="width:${Math.round(g.into / Math.max(1, g.nextAt) * 100)}%"></i></div><small>${g.into}/${g.nextAt} XP to level ${g.level + 1}</small>
        <div class="gm-hero-row">${flameHTML(g.streak)}<span class="gm-pill gm-gems">${I.gem}<b id="gmGems">${g.gems}</b></span><span class="gm-pill gm-crowns">${I.starFill || I.star}<b>${g.crowns.length}</b></span><span class="gm-pill">${I.shield || I.star}<b>${g.freezes}</b></span></div></div></div>
      <div class="gm-tabs">${tabs.map(([k, l, ic]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${I[ic] || ''}<span>${l}</span></button>`).join('')}</div><div id="gmBody"></div>
      <div class="gm-settings"><label><input type="checkbox" id="gmSound" ${g.sound ? 'checked' : ''}> Sounds & vibration</label><label><input type="checkbox" id="gmOff" ${g.off ? 'checked' : ''}> Turn off game mode</label></div>`;
    $$('[data-tab]', p).forEach(b => b.onclick = () => { tab = b.dataset.tab; history.replaceState(null, '', '#/game?tab=' + tab); draw(); });
    $('#gmSound').onchange = async e => { G = await api('/game/prefs', { method: 'PUT', body: { sound: e.target.checked } }); LS.set('gm.sound', G.sound); if (G.sound) sfx('step'); };
    $('#gmOff').onchange = async e => { G = await api('/game/prefs', { method: 'PUT', body: { off: e.target.checked } }); LS.set('gm.sound', G.sound && !G.off); toast(G.off ? 'Game mode off — your worship tracking stays the same.' : 'Game mode on'); draw(); };
    const body = $('#gmBody');
    if (tab === 'path') { body.innerHTML = `<div id="gmPath" class="gm-wrap">${pathHTML(g)}</div>`; bindPath($('#gmPath')); }
    if (tab === 'shop') {
      body.innerHTML = `<p class="gm-note">Gems are earned, never bought: daily chest, Perfect Prayer Days, daily goals and streak milestones.</p>
        <div class="gm-shop">${g.shop.map(it => `<div class="gm-item ${it.owned ? 'owned' : ''}"><span class="gm-item-ic">${I[it.icon] || I.star}</span><div class="grow"><b>${esc(it.name)}</b><small>${esc(it.desc)}</small></div>
        ${it.owned ? (it.theme ? `<button class="gm-btn gm-btn-sm ${g.theme === it.theme ? 'gm-btn-ghost' : ''}" data-use="${it.theme}">${g.theme === it.theme ? 'Using' : 'Use'}</button>` : '<span class="gm-owned">Owned</span>') : `<button class="gm-btn gm-btn-sm ${g.gems < it.price ? 'gm-btn-dis' : ''}" data-buy="${it.id}">${I.gem}${it.price}</button>`}</div>`).join('')}</div>
        ${g.theme ? '<button class="gm-link" data-use="">Back to the default theme</button>' : ''}`;
      $$('[data-buy]', body).forEach(b => b.onclick = async () => { try { const r = await api('/game/buy', { body: { id: b.dataset.buy } }); G = r.state; sfx('gem'); buzz(30); confetti({ n: 60 }); toast(`${r.item} unlocked!`); draw(); } catch (e) { buzz(8); toast(e.message); } });
      $$('[data-use]', body).forEach(b => b.onclick = async () => { G = await api('/game/prefs', { method: 'PUT', body: { theme: b.dataset.use || '' } }); applyGameTheme(G.theme); draw(); });
    }
    if (tab === 'crowns') {
      const set = new Set(g.crowns), days = []; const t = new Date(g.day + 'T12:00:00');
      for (let i = 34; i >= 0; i--) { const d = new Date(t); d.setDate(t.getDate() - i); const k = d.toISOString().slice(0, 10); days.push(`<div class="gm-cday ${set.has(k) ? 'on' : ''} ${k === g.day ? 'today' : ''}" title="${k}">${set.has(k) ? I.starFill || I.star : `<small>${d.getDate()}</small>`}</div>`); }
      body.innerHTML = `<div class="card gm-crown-card"><h3>👑 Perfect Prayer Days</h3><p class="muted small">Mark all 5 prayers on time (or in jamaah) to earn a crown, +20 XP and 10 gems.</p><div class="gm-cal">${days.join('')}</div>
        <p class="small"><b>${g.crowns.length}</b> crowns in the last 5 weeks${g.perfectToday ? ' · today is perfect, MashaAllah!' : ''}</p><a class="gm-btn" href="#/prayer">${I.clock} Mark today’s prayers</a></div>`;
    }
    if (tab === 'friends') {
      const { buddies } = await api('/game/buddies');
      body.innerHTML = `<div class="card"><h3>Friend streaks 🔥</h3><p class="muted small">Keep a streak together: it grows when you’re <b>both</b> active on the same day.</p>
        <form id="gmAdd" class="row" style="gap:8px"><input class="input" name="u" placeholder="@username" autocomplete="off" maxlength="30"><button class="gm-btn gm-btn-sm">Invite</button></form>
        <div class="gm-buds">${buddies.length ? buddies.map(b => `<div class="gm-bud"><div class="grow"><b>${esc(b.name)}</b> ${b.username ? `<small>@${esc(b.username)}</small>` : ''}<div class="small muted">${b.status === 'active' ? `${b.meToday ? '✓ you' : '○ you'} · ${b.themToday ? '✓ them' : '○ them'} today` : b.incoming ? 'Wants a streak with you' : 'Invite sent'}</div></div>
          ${b.status === 'active' ? flameHTML(b.streak, 'sm') : b.incoming ? `<button class="gm-btn gm-btn-sm" data-acc="${b.id}">Accept</button>` : ''}<button class="gm-x2" data-del="${b.id}" aria-label="Remove">${I.x}</button></div>`).join('') : '<div class="gm-empty">' + mascot('happy', 64) + '<p>No streak buddies yet. Invite a friend or your Tahajjud buddy!</p></div>'}</div></div>`;
      $('#gmAdd').onsubmit = async e => { e.preventDefault(); try { const r = await api('/game/buddies', { body: { username: e.target.u.value } }); toast(r.accepted ? 'Friend streak started!' : 'Invite sent'); sfx('ding'); draw(); } catch (er) { toast(er.message); } };
      $$('[data-acc]', body).forEach(b => b.onclick = async () => { await api(`/game/buddies/${b.dataset.acc}/accept`, { body: {} }); celebrate({ kind: 'streak', title: 'Friend streak started!', sub: 'Do one thing every day — together.' }); draw(); });
      $$('[data-del]', body).forEach(b => b.onclick = async () => { if (await confirmSheet('Remove this streak buddy?', 'Your shared streak will end.', 'Remove', true)) { await api('/game/buddies/' + b.dataset.del, { method: 'DELETE' }); draw(); } });
    }
    if (tab === 'league') {
      const L = await api('/league').catch(() => null);
      if (!L) { body.innerHTML = '<div class="gm-empty">League unavailable right now.</div>'; return; }
      const me = L.board.findIndex(b => b.you), ahead = me > 0 ? L.board[me - 1] : null, gap = ahead ? ahead.xp - L.myXp + 1 : 0;
      const left = Math.max(0, L.endsAt - Date.now()), dd = Math.floor(left / 864e5), hh = Math.floor(left % 864e5 / 36e5);
      body.innerHTML = `<div class="card gm-league"><div class="gm-lg-head"><span class="gm-shield gm-t${L.tier}">${I.shield || I.star}</span><div class="grow"><b>${esc(L.tierName)} League</b><small>Ends in ${dd ? dd + 'd ' : ''}${hh}h · top ${L.promoteN} move up</small></div></div>
        ${ahead ? `<div class="gm-chase">${I.target} <b>${gap} XP</b> to pass ${esc(ahead.name)}!</div>` : me === 0 ? `<div class="gm-chase gm-chase-top">👑 You’re #1 — hold on to it!</div>` : ''}
        <ol class="gm-board">${L.board.map((b, i) => `<li class="${b.you ? 'you' : ''} ${i < L.promoteN ? 'up' : ''}"><span class="gm-rank">${i + 1}</span><span class="grow">${esc(b.name)}${b.you ? ' (you)' : ''}</span><b>${b.xp} XP</b></li>`).join('')}</ol>
        <a class="gm-btn" href="#/today">${I.flame} Earn XP on today’s path</a></div>`;
      if (L.lastResult && LS.get('gm.lr', '') !== L.endsAt + L.lastResult) { LS.set('gm.lr', L.endsAt + L.lastResult);
        if (L.lastResult === 'promoted') celebrate({ kind: 'level', big: `<span class="gm-shield gm-t${L.tier} big">${I.shield || I.star}</span>`, title: `Promoted to ${L.tierName}!`, sub: 'Top of your league last week. MashaAllah!' });
        if (L.lastResult === 'demoted') celebrate({ kind: 'sad', mood: 'sad', title: `Back to ${L.tierName}`, sub: 'A fresh week, a fresh start. You’ve got this.' }); }
    }
  };
  try { await draw(); } catch (e) { p.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

// ---------- boot hook ----------
export function initGame() {
  if (initGame.done) return; initGame.done = true; initJuice();
  const t = LS.get('gm.theme', null); if (t) applyGameTheme(t);
  window.addEventListener('hashchange', () => setTimeout(onRoute, 350));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(onRoute, 600); });
  setTimeout(onRoute, 900);
  // Instant feedback: when a worship action is saved anywhere in the app, re-check the path and celebrate.
  const WATCH = /\/api\/(prayer|dhikr|adhkar|blessings|ayat\/progress|quran\/read|journal|entries|arabic|fyp\/progress)/;
  let deb = 0; const of = window.fetch.bind(window);
  window.fetch = (u, o) => { const pr = of(u, o); try { const m = (o?.method || 'GET').toUpperCase(); if (m !== 'GET' && WATCH.test(String(u))) pr.then(r => { if (r.ok) { clearTimeout(deb); deb = setTimeout(() => { lastFetch = 0; onRoute(); }, 700); } }).catch(() => {}); } catch {} return pr; };
}
export const routes = [[/^\/game$/, (m, q) => viewGame(q), 'game']];
