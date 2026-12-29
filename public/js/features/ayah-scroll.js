// Ayah Scroll (/ayat): "scroll the Quran, not your feed". Full-screen swipe feed of single ayat with one-tap
// explanation (Tafsir Ibn Kathir via Quran.com, cached), feelings filter, save/share/listen, a daily goal + streak,
// and honest in-app time tracking. No AI calls. CSS prefix ays-.
import { $, $$, esc, escAttr, I, api, toast, shell, go, sheet, onCleanup, loadJSON, LS, state, openDrawer, vibrate } from '../core.js';
import { mountSocialTabbar } from '../views-social-hub.js';
import { ayahAudioUrl } from '../views-knowledge.js';

let QD = null;
const quran = async () => QD || (QD = await Promise.all([loadJSON('/data/quran-ar.json'), loadJSON('/data/quran-en-pickthall.json'), loadJSON('/data/quran-meta.json'), loadJSON('/data/ayah-scroll.json')]).then(([ar, en, meta, d]) => ({ ar, en, meta: meta.surahs, juz: meta.juz, d })));
const clean = s => String(s || '').replace(/^\uFEFF/, '');
const arClean = s => clean(s).replace(/\s+([\u06D6-\u06DC])/g, '$1');
const HOTLINE = { 'Asia/Colombo': ['CCCline (24h, free)', '1333'], 'Europe/London': ['Samaritans', '116 123'], 'America/New_York': ['Suicide & Crisis Lifeline', '988'], 'America/Chicago': ['Suicide & Crisis Lifeline', '988'], 'America/Denver': ['Suicide & Crisis Lifeline', '988'], 'America/Los_Angeles': ['Suicide & Crisis Lifeline', '988'], 'Asia/Kolkata': ['Tele-MANAS', '14416'], 'Australia/Sydney': ['Lifeline', '13 11 14'], 'Asia/Karachi': ['Umang', '0311 7786264'] };
const fmtTime = s => s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round(s % 3600 / 60)}m` : s >= 60 ? `${Math.round(s / 60)} min` : `${s}s`;
const tafCache = {};
async function tafsir(s, a) {
  const k = s + ':' + a; if (tafCache[k]) return tafCache[k];
  const ls = LS.get('ays.taf.' + k, null); if (ls) return (tafCache[k] = ls);
  const r = await fetch(`https://api.quran.com/api/v4/tafsirs/169/by_ayah/${s}:${a}`); if (!r.ok) throw new Error('offline');
  const j = await r.json(); const html = j?.tafsir?.text || '';
  // Plain text only (never inject remote HTML). Keep it readable: first ~1200 chars, cut at a sentence.
  const div = document.createElement('div'); div.innerHTML = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|h\d|div|li)>|<br\s*\/?>/gi, '\n');
  let txt = (div.textContent || '').replace(/[ \t]+/g, ' ').replace(/ *\n+ */g, '\n\n').trim();
  if (!txt) txt = 'This ayah is explained together with the verses around it. Open the full tafsir to read the explanation for this passage.';
  const short = txt.length > 1200 ? txt.slice(0, 1200).replace(/[^.!?]*$/, '') + ' …' : txt;
  const out = { short, full: txt.length > short.length };
  try { LS.set('ays.taf.' + k, out); } catch {}
  return (tafCache[k] = out);
}

export async function viewAyahScroll(query) {
  const p = shell('Ayah Scroll', { flush: true, noPad: true });
  document.documentElement.classList.add('immersive'); mountSocialTabbar('fyp');
  onCleanup(() => document.documentElement.classList.remove('immersive'));
  p.className = 'ays-page'; p.innerHTML = '<div class="fyp-loading"><span class="spin"></span></div>';
  const Q = await quran(); const D = Q.d;
  let alive = true; onCleanup(() => { alive = false; });
  let feel = query?.get('feel') || '', kh = null, kCur = [1, 1], kPend = [], kDone = new Set(), kTimer = 0, savedSet = new Set(), stats = null, items = [], index = 0, playing = null;
  const audio = new Audio(); audio.preload = 'none'; onCleanup(() => { audio.pause(); audio.src = ''; });
  const V = (s, a) => ({ s, a, ar: arClean(Q.ar[s - 1][a - 1]), en: clean(Q.en[s - 1][a - 1]), surah: Q.meta[s - 1].en, tr: Q.meta[s - 1].tr });
  // ---------- feed building (endless) ----------
  let passIdx = LS.get('ays.pass', 0) % D.passages.length;
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function batch() {
    if (feel === 'saved') return [...savedSet].map(k => k.split(':').map(Number));
    if (feel === 'khatam') { const out = []; let [s, a] = kCur; for (let i = 0; i < 30 && s <= 114; i++) { out.push([s, a]); a++; if (a > Q.meta[s - 1].ayahs) { s++; a = 1; } } kCur = [s, a]; return out; }
    if (feel) { const f = D.feelings.find(x => x.k === feel); return f ? shuffle(f.ayat.slice()) : []; }
    // Mix: a famous ayah, a feeling ayah, then a short run of a passage read in order (keeps context).
    const out = [];
    for (let r = 0; r < 3; r++) {
      out.push(D.popular[Math.random() * D.popular.length | 0]);
      const f = D.feelings[Math.random() * D.feelings.length | 0]; out.push(f.ayat[Math.random() * f.ayat.length | 0]);
      const [s, a, b] = D.passages[passIdx]; passIdx = (passIdx + 1) % D.passages.length;
      for (let x = a; x <= Math.min(b, a + 4); x++) out.push([s, x]);
    }
    LS.set('ays.pass', passIdx); return out;
  }
  function more() { const b = batch(); const start = items.length; items.push(...b.map(([s, a]) => V(s, a))); return start; }
  // ---------- progress tracking ----------
  const seen = new Set(); let pendSeen = [], secs = 0, lastTick = Date.now(), visible = !document.hidden;
  const tickTime = () => { const n = Date.now(); if (visible && alive) secs += Math.min(30, (n - lastTick) / 1000); lastTick = n; };
  const timer = setInterval(tickTime, 5000); onCleanup(() => clearInterval(timer));
  const onVis = () => { tickTime(); visible = !document.hidden; if (!visible) flush(); }; document.addEventListener('visibilitychange', onVis); onCleanup(() => document.removeEventListener('visibilitychange', onVis));
  async function flush() {
    tickTime(); const s = Math.round(secs); if (!pendSeen.length && s < 5) return;
    const body = { seen: pendSeen.splice(0), secs: s }; secs -= s;
    try { const r = await api('/ayat/progress', { body }); const wasMet = stats?.goalMet; stats = r; paintStats(); if (!wasMet && r.goalMet && alive) celebrate(); } catch {}
  }
  const fl = setInterval(flush, 20000); onCleanup(() => { clearInterval(fl); flush(); });
  const kDwell = v => Math.min(8000, 1500 + v.en.split(/\s+/).length * 120);
  function khatamWatch(v) {
    clearTimeout(kTimer); if (feel !== 'khatam' || !v) return; const k = v.s + ':' + v.a; if (kDone.has(k)) return;
    kTimer = setTimeout(() => { if (!alive || items[index] !== v) return; kDone.add(k); kPend.push([v.s, v.a]); if (kh) { kh.read++; paintKh(); } if (kPend.length >= 5) kFlush(); }, kDwell(v));
  }
  async function kFlush() {
    if (!kPend.length) return; const body = { ayat: kPend.splice(0) };
    try { const r = await api('/quran/read', { body }); if (kh) { kh.read = r.cycleRead; kh.pct = +(r.cycleRead / 6236 * 100).toFixed(2); paintKh(); }
      if (r.khatam && alive) { vibrate?.([40, 60, 40, 60, 80]); kh = await api('/ayat/khatam').catch(() => kh); paintKh();
        sheet(`<div class="ays-sh ays-khdone"><span class="ays-khbig">${I.check}</span><h3>Khatam complete. Alhamdulillah!</h3><p>You finished the whole Quran, one ayah at a time. ${kh ? `That makes ${kh.khatams} khatam${kh.khatams === 1 ? '' : 's'}.` : ''}</p><p class="faint small">Your next khatam starts from Al-Fatihah.</p></div>`); } } catch { kPend.unshift(...body.ayat); }
  }
  const kf = setInterval(kFlush, 15000); onCleanup(() => { clearInterval(kf); clearTimeout(kTimer); kFlush(); });
  function paintKh() {
    const b = $('#aysKh', p); if (!b || !kh) return; const pct = Math.min(100, kh.read / 6236 * 100);
    const v = items[index]; b.innerHTML = `<div class="ays-khtop"><b>Khatam ${kh.khatams + 1}</b><span>${kh.read.toLocaleString()} / 6,236 ayat · ${pct.toFixed(pct < 10 ? 1 : 0)}%</span></div><div class="ays-khbar"><i style="width:${pct}%"></i></div>${v ? `<small>${esc(v.surah)} ${v.s}:${v.a} · juz ${juzOf(v.s, v.a)}</small>` : ''}`;
  }
  const juzOf = (s, a) => { const J = Q.juz || []; let n = 1; for (const j of J) { if (j.s < s || (j.s === s && j.a <= a)) n = j.n; else break; } return n; };
  function markSeen(v) { const k = v.s + ':' + v.a; if (seen.has(k)) return; seen.add(k); pendSeen.push([v.s, v.a]); if (pendSeen.length >= 5) flush(); }
  // ---------- render ----------
  const feelChips = () => `<div class="ays-feels" role="group" aria-label="How do you feel?"><button data-feel="khatam" class="ays-khchip ${feel === 'khatam' ? 'on' : ''}">${I.quran} Finish the Quran</button><button data-feel="" class="${!feel ? 'on' : ''}">For you</button>${D.feelings.map(f => `<button data-feel="${f.k}" class="${feel === f.k ? 'on' : ''}">${esc(f.label)}</button>`).join('')}<button data-feel="saved" class="${feel === 'saved' ? 'on' : ''}">${I.bookmark} Saved</button></div>`;
  const card = (v, n) => { const k = v.s + ':' + v.a, sv = savedSet.has(k); const long = v.ar.length > 420;
    return `<article class="ays-card" data-i="${n}" data-k="${k}"><div class="ays-bg ays-bg${(v.s + v.a) % 6}"></div>
      <div class="ays-body${long ? ' long' : ''}">${feel === 'khatam' && v.a === 1 ? `<div class="ays-khsurah">Surah ${v.s} · ${esc(v.surah)} · ${Q.meta[v.s - 1].ayahs} ayat</div>` : ''}<div class="ays-ref">${esc(v.surah)} · ${esc(v.tr)} <b>${v.s}:${v.a}</b></div>
        <div class="ays-ar" lang="ar" dir="rtl">${esc(v.ar)}</div><p class="ays-en">${esc(v.en)}</p>
        <button class="ays-explain" data-act="explain">${I.book} Explain this ayah</button></div>
      <div class="ays-rail" role="group" aria-label="Ayah actions">
        <button class="ays-a ${sv ? 'on' : ''}" data-act="save" aria-pressed="${sv}" aria-label="Save">${I.heartFill}<span>Save</span></button>
        <button class="ays-a" data-act="listen" aria-label="Listen">${I.play}<span>Listen</span></button>
        <button class="ays-a" data-act="share" aria-label="Share">${I.share}<span>Share</span></button>
        <button class="ays-a" data-act="read" aria-label="Read in context">${I.quran}<span>Context</span></button></div></article>`; };
  function paintStats() {
    const b = $('#aysStats', p); if (!b || !stats) return;
    const pct = Math.min(100, Math.round(stats.today.ayat / stats.goal * 100));
    b.innerHTML = `<span class="ays-ring" style="--p:${pct}">${stats.goalMet ? I.check : `${stats.today.ayat}/${stats.goal}`}</span><span class="ays-streak">${I.flame} ${stats.streak}</span>`;
  }
  function why() {
    if (feel === 'khatam') return '';
    const f = D.feelings.find(x => x.k === feel); if (!f) return '';
    const crisis = feel === 'hopeless' ? (() => { const tz = state.user?.settings?.tz || Intl.DateTimeFormat().resolvedOptions().timeZone; const h = HOTLINE[tz]; return `<div class="ays-crisis">${I.phone}<div><b>If you’re thinking of ending your life, please reach out now.</b> ${h ? `${esc(h[0])}: <a href="tel:${escAttr(h[1].replace(/\s/g, ''))}">${esc(h[1])}</a>` : `<a href="https://findahelpline.com" target="_blank" rel="noopener">Find a free helpline in your country</a>`} <br>In danger right now? Call your local emergency number. You matter, and Allah’s mercy is near.</div></div>`; })() : '';
    return `<article class="ays-card ays-intro" data-intro><div class="ays-bg ays-bg0"></div><div class="ays-body"><div class="ays-ref">${esc(f.label)} · ${f.ayat.length} ayat for you</div>${crisis}<p class="ays-why-t">${esc(f.why)}</p><p class="ays-swipe">Swipe up ↑</p></div></article>`; }
  function draw() {
    items = []; index = 0; if (feel === 'khatam') kCur = (kh?.next || [1, 1]).slice(); more(); if (feel && feel !== 'saved') more();
    p.innerHTML = `<header class="fyp-toolbar ays-top"><button class="fyp-top-btn" data-open-drawer aria-label="Open menu">${I.menu}</button>
      <div class="fyp-tabs" role="group" aria-label="Feed selection"><button data-go="/fyp">For You</button><button class="on">Quran</button></div>
      <button class="ays-stats" id="aysStats" aria-label="Today’s ayat and streak"></button></header>
      ${feelChips()}
      ${feel === 'khatam' ? '<div class="ays-kh" id="aysKh" aria-live="polite"></div>' : ''}
      <div class="fyp-scroller ays-scroller" id="aysDeck" tabindex="0" aria-label="Ayah scroll">${why()}${items.length ? items.map(card).join('') : `<div class="ays-empty">${feel === 'saved' ? 'Tap Save on any ayah to keep it here.' : 'Nothing here yet.'}</div>`}</div>`;
    paintStats();
    $('[data-open-drawer]', p).onclick = openDrawer;
    $('[data-go]', p).onclick = () => go('/fyp');
    $('#aysStats', p).onclick = statsSheet;
    $$('[data-feel]', p).forEach(b => b.onclick = async () => { kFlush(); feel = b.dataset.feel; if (feel === 'khatam') kh = await api('/ayat/khatam').catch(() => kh); history.replaceState(null, '', feel ? `#/ayat?feel=${feel}` : '#/ayat'); draw(); });
    const on = $('.ays-feels .on', p); on?.scrollIntoView({ inline: 'center', block: 'nearest' });
    const deck = $('#aysDeck', p); let st = 0;
    deck.onscroll = () => { clearTimeout(st); st = setTimeout(() => { const off = deck.querySelector('[data-intro]') ? 1 : 0; const n = Math.round(deck.scrollTop / deck.clientHeight) - off; if (n !== index) { index = n; stopAudio(); } const v = items[index]; if (v) markSeen(v);
      if (feel === 'khatam') { khatamWatch(items[index]); paintKh(); }
      if ((!feel || feel === 'khatam') && index > items.length - 6 && kCur[0] <= 114) { const s0 = more(); deck.insertAdjacentHTML('beforeend', items.slice(s0).map((v2, i) => card(v2, s0 + i)).join('')); } }, 120); };
    deck.onclick = e => { const b = e.target.closest('[data-act]'); if (!b) return; const c = b.closest('[data-i]'); const v = items[+c.dataset.i]; act(b.dataset.act, v, b); };
    if (items[0] && !$('[data-intro]', p)) markSeen(items[0]);
    if (feel === 'khatam') { paintKh(); khatamWatch(items[0]); }
  }
  function stopAudio() { audio.pause(); playing = null; $$('.ays-a[data-act="listen"].on', p).forEach(b => { b.classList.remove('on'); b.innerHTML = `${I.play}<span>Listen</span>`; }); }
  async function act(kind, v, b) {
    if (kind === 'explain') return explain(v);
    if (kind === 'read') return go(`/quran/${v.s}?a=${v.a}`);
    if (kind === 'save') { const k = v.s + ':' + v.a, on = !savedSet.has(k); on ? savedSet.add(k) : savedSet.delete(k); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); vibrate?.(12);
      api('/ayat/save', { body: { s: v.s, a: v.a, on } }).then(() => toast(on ? 'Saved' : 'Removed')).catch(e => toast(e.message)); return; }
    if (kind === 'listen') { const k = v.s + ':' + v.a; if (playing === k) return stopAudio(); stopAudio();
      audio.src = await ayahAudioUrl(v.s, v.a); playing = k; b.classList.add('on'); b.innerHTML = `${I.pause}<span>Pause</span>`;
      audio.onended = stopAudio; audio.play().catch(() => { stopAudio(); toast('Couldn’t play recitation'); }); return; }
    if (kind === 'share') return share(v);
  }
  async function explain(v) {
    sheet(`<div class="ays-sh"><div class="ays-ref">${esc(v.surah)} <b>${v.s}:${v.a}</b></div><p class="ays-en">${esc(v.en)}</p>
      <h4>${I.book} What it means</h4><div id="aysTaf" class="ays-taf"><span class="spin"></span></div>
      <p class="faint small">Source: Tafsir Ibn Kathir (abridged English), via Quran.com.</p>
      <div class="row wrap" style="gap:8px"><a class="btn ghost sm" href="#/tafsir/${v.s}/${v.a}">Summary & lessons</a><a class="btn ghost sm" href="#/quran/${v.s}?a=${v.a}">Read in context</a></div></div>`, sh => {
      tafsir(v.s, v.a).then(t => { const box = $('#aysTaf', sh); if (!box) return; box.innerHTML = esc(t.short).replace(/([\u0600-\u06FF][\u0600-\u06FF\u064B-\u0670\u06D6-\u06ED\s،]*[\u0600-\u06FF\u064B-\u0670\u06D6-\u06ED])/g, '<bdi class="ays-tar" lang="ar" dir="rtl">$1</bdi>'); if (t.full) box.insertAdjacentHTML('beforeend', `<p><a href="https://quran.com/${v.s}:${v.a}/tafsirs/en-tafisr-ibn-kathir" target="_blank" rel="noopener">Read the full tafsir ${I.external}</a></p>`); })
        .catch(() => { const box = $('#aysTaf', sh); if (box) box.innerHTML = `You’re offline. <a href="#/tafsir/${v.s}/${v.a}">Open Tafsir</a> when you’re back online.`; });
    });
  }
  async function share(v) {
    const text = `${v.ar}\n\n“${v.en}”\n— Quran ${v.s}:${v.a}\n\nScroll the Quran, not your feed: ${location.origin}/#/ayat?s=${v.s}&a=${v.a}`;
    try {
      const c = document.createElement('canvas'); c.width = 1080; c.height = 1350; const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 1080, 1350); gr.addColorStop(0, '#0B3D3A'); gr.addColorStop(1, '#1B1236'); g.fillStyle = gr; g.fillRect(0, 0, 1080, 1350);
      await document.fonts?.load?.('64px "Amiri Quran"').catch(() => {});
      const wrap = (t, font, maxW, lh, y, align, color, rtl) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.direction = rtl ? 'rtl' : 'ltr'; const words = t.split(/\s+/); let line = '', lines = [];
        for (const w of words) { const tl = line ? line + ' ' + w : w; if (g.measureText(tl).width > maxW && line) { lines.push(line); line = w; } else line = tl; } if (line) lines.push(line);
        lines.forEach((l, i) => g.fillText(l, align === 'center' ? 540 : 90, y + i * lh)); return y + lines.length * lh; };
      const arSize = v.ar.length > 300 ? 44 : v.ar.length > 160 ? 54 : 64, enSize = v.en.length > 400 ? 30 : v.en.length > 220 ? 34 : 40;
      let y = 260; y = wrap(v.ar, `${arSize}px "Amiri Quran","Amiri",serif`, 900, arSize * 1.9, y, 'center', '#FFFFFF', true);
      y = wrap('“' + v.en + '”', `500 ${enSize}px Figtree, system-ui, sans-serif`, 900, enSize * 1.4, y + 60, 'center', 'rgba(255,255,255,.88)', false);
      g.font = '700 34px Figtree, system-ui, sans-serif'; g.fillStyle = '#F4C95D'; g.textAlign = 'center'; g.fillText(`${v.surah} ${v.s}:${v.a}`, 540, Math.min(1180, y + 70));
      g.font = '600 28px Figtree, system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText('Shukr · scroll the Quran, not your feed', 540, 1290);
      const blob = await new Promise(r => c.toBlob(r, 'image/png')); const file = new File([blob], `quran-${v.s}-${v.a}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text); toast('Copied');
    } catch (e) { if (e?.name !== 'AbortError') { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Couldn’t share'); } } }
  }
  function celebrate() { vibrate?.([30, 40, 30]); toast(`🔥 Daily goal done: ${stats.goal} ayat! Streak: ${stats.streak} day${stats.streak === 1 ? '' : 's'}`, 3500); }
  function statsSheet() {
    if (!stats) return; const max = Math.max(1, ...stats.week.map(d => d.ayat));
    sheet(`<div class="ays-sh"><h3>Your Quran scroll</h3>
      ${kh ? `<div class="ays-khs"><b>Khatam progress: ${kh.read.toLocaleString()} / 6,236 ayat (${kh.pct}%)</b><small>${kh.khatams ? `${kh.khatams} completed · ` : ''}Pick “Finish the Quran” and just keep scrolling. It continues from ${esc(Q.meta[kh.next[0] - 1].en)} ${kh.next[0]}:${kh.next[1]}.</small></div>` : ''}<div class="ays-kpis"><div><b>${stats.today.ayat}</b><small>ayat today</small></div><div><b>${stats.streak}</b><small>day streak</small></div><div><b>${stats.month}</b><small>ayat in 30 days</small></div></div>
      <div class="ays-week">${stats.week.map(d => `<div><i style="height:${Math.round(d.ayat / max * 100)}%"></i><small>${new Date(d.day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' })}</small></div>`).join('')}</div>
      <p class="muted small">Time in Ayah Scroll this week: <b>${fmtTime(stats.weekSecs)}</b> (today ${fmtTime(stats.today.secs)}). Counted inside Shukr only.</p>
      <h4>Daily goal</h4><div class="chips">${stats.goals.map(g => `<button class="chip ${g === stats.goal ? 'on' : ''}" data-goal="${g}">${g} ayat</button>`).join('')}</div>
      <h4>Ayah reminders</h4><p class="faint small">Up to 3 a day — a short ayah instead of opening your feed.</p>
      <div class="row wrap" style="gap:6px">${[0, 1, 2].map(i => `<input class="input" type="time" data-t value="${escAttr(stats.times[i] || '')}" style="width:120px">`).join('')}</div>
      <label class="row" style="gap:8px;margin-top:10px"><input type="checkbox" id="aysOpen" ${stats.onOpen ? 'checked' : ''}> Show an ayah when I open Shukr</label>
      <button class="btn accent block" id="aysSave" style="margin-top:12px">Save</button></div>`, (sh, close) => {
      let goal = stats.goal; $$('[data-goal]', sh).forEach(b => b.onclick = () => { goal = +b.dataset.goal; $$('[data-goal]', sh).forEach(x => x.classList.toggle('on', x === b)); });
      $('#aysSave', sh).onclick = async () => { const times = $$('[data-t]', sh).map(i => i.value).filter(Boolean);
        try { stats = await api('/ayat/prefs', { method: 'PUT', body: { goal, times, onOpen: $('#aysOpen', sh).checked } }); LS.set('ays.onOpen', stats.onOpen); paintStats(); close(); toast(times.length ? 'Saved. Make sure notifications are on in Settings.' : 'Saved'); } catch (e) { toast(e.message); } };
    });
  }
  // ---------- boot ----------
  const [st, sv, k0] = await Promise.all([api('/ayat/stats').catch(() => null), api('/ayat/saved').catch(() => ({ saved: [] })), api('/ayat/khatam').catch(() => null)]);
  kh = k0;
  if (!alive) return; stats = st; savedSet = new Set(sv.saved.map(x => x.join(':'))); LS.set('ays.onOpen', stats?.onOpen !== false);
  const s0 = +query?.get('s'), a0 = +query?.get('a');
  draw();
  if (s0 >= 1 && s0 <= 114 && a0 >= 1 && a0 <= Q.meta[s0 - 1].ayahs) { items.unshift(V(s0, a0)); $('#aysDeck', p).insertAdjacentHTML('afterbegin', card(items[0], 0)); $$('#aysDeck [data-i]', p).forEach((el, i) => el.dataset.i = i); markSeen(items[0]); }
  requestAnimationFrame(() => { const d = $('#aysDeck', p); if (d) d.scrollTop = 0; });
}

// "Ayah of the moment" card shown once per app open (dismissable, never blocks). Called from app boot.
export async function ayahOnOpen() {
  try {
    if (LS.get('ays.onOpen', true) === false || sessionStorage.getItem('ays.shown')) return; sessionStorage.setItem('ays.shown', '1');
    const last = LS.get('ays.lastOpen', 0); if (Date.now() - last < 45 * 60e3) return; LS.set('ays.lastOpen', Date.now());
    const Q = await quran(); const pool = [...Q.d.popular, ...Q.d.feelings.flatMap(f => f.ayat)]; const [s, a] = pool[Math.random() * pool.length | 0];
    const ar = arClean(Q.ar[s - 1][a - 1]), en = clean(Q.en[s - 1][a - 1]); if (ar.length > 360) return;
    const el = document.createElement('div'); el.className = 'ays-pop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Ayah of the moment');
    el.innerHTML = `<div class="ays-pop-in"><div class="ays-ref">Before you scroll · <b>${Q.meta[s - 1].en} ${s}:${a}</b></div><div class="ays-ar" lang="ar" dir="rtl">${esc(ar)}</div><p class="ays-en">${esc(en)}</p>
      <div class="row" style="gap:8px"><a class="btn accent sm" href="#/ayat?s=${s}&a=${a}">${I.book} Scroll the Quran</a><button class="btn ghost sm" data-x>Continue</button></div></div>`;
    document.body.append(el); requestAnimationFrame(() => el.classList.add('open'));
    const close = () => { el.classList.remove('open'); setTimeout(() => el.remove(), 260); };
    el.addEventListener('click', e => { if (e.target === el || e.target.closest('[data-x]') || e.target.closest('a')) close(); });
  } catch {}
}

export const routes = [[/^\/ayat$/, (m, q) => viewAyahScroll(q), 'ayahscroll']];
