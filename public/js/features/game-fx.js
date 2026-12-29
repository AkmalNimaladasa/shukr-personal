// Game juice: sounds (synthesised — no music, no instruments), haptics, confetti, count-ups,
// full-screen celebrations, the mascot "Shukri" and a session-results card. Shared by every game surface.
import { LS, state, I, esc } from '../core.js';

// ---------- sound (WebAudio tones; a soft chime, not music). Off when the user or game mode says so. ----------
let AC = null;
const soundOn = () => LS.get('gm.sound', true) !== false && !document.hidden;
function tone(freq, t0, dur, vol = .12, type = 'sine') {
  const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, AC.currentTime + t0); g.gain.linearRampToValueAtTime(vol, AC.currentTime + t0 + .012);
  g.gain.exponentialRampToValueAtTime(.0001, AC.currentTime + t0 + dur); o.connect(g).connect(AC.destination); o.start(AC.currentTime + t0); o.stop(AC.currentTime + t0 + dur + .02);
}
// Acapella sound effects: short voice-only clips (Shukr-original, made from TTS voice + vocal harmony; no instruments).
const VOX = ['tap', 'nav', 'ding', 'step', 'gem', 'combo', 'level', 'streak', 'chest', 'perfect', 'sad'], BUF = {}; let voxLoading = false;
function loadVox() { if (voxLoading || !AC) return; voxLoading = true;
  VOX.forEach(k => fetch('/sfx/' + k + '.mp3').then(r => r.ok ? r.arrayBuffer() : Promise.reject()).then(a => new Promise((ok, bad) => AC.decodeAudioData(a, ok, bad))).then(b => { BUF[k] = b; }).catch(() => {})); }
const VOL = { tap: .35, nav: .4, ding: .7, step: .8, gem: .7, combo: .85, level: .9, streak: .9, chest: .95, perfect: .9, sad: .6 };
function playVox(k) { const b = BUF[k]; if (!b) return false; const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = b; s.playbackRate.value = k === 'tap' || k === 'nav' ? .96 + Math.random() * .1 : 1; g.gain.value = VOL[k] || .7; s.connect(g).connect(AC.destination); s.start(); return true; }
export function sfx(kind = 'ding') {
  try {
    if (!soundOn()) return; AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume();
    // Quiet by design: no tap/nav sounds, and the same clip at most once every few seconds.
    if (kind === 'tap' || kind === 'nav') return;
    const now = Date.now(); sfx.last = sfx.last || {}; if (now - (sfx.last[kind] || 0) < (kind === 'step' || kind === 'ding' || kind === 'gem' ? 4000 : 1500)) return; sfx.last[kind] = now;
    loadVox(); if (playVox(kind)) return;
    if (kind === 'ding') { tone(880, 0, .18); tone(1320, .06, .22, .08); }
    else if (kind === 'tap') tone(660, 0, .06, .05, 'triangle');
    else if (kind === 'step') { tone(784, 0, .14); tone(1047, .08, .2, .09); }
    else if (kind === 'level') { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .09, .3, .1)); }
    else if (kind === 'streak') { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * .07, .35, .09, 'triangle')); }
    else if (kind === 'gem') { tone(1568, 0, .12, .07); tone(2093, .05, .18, .06); }
    else if (kind === 'chest') { [523, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * .06, .4, .08)); }
    else if (kind === 'sad') { tone(392, 0, .25, .07, 'triangle'); tone(330, .15, .35, .06, 'triangle'); }
  } catch {}
}
window.shukrSfx = k => sfx(k);
export const buzz = (p = 18) => { try { if (LS.get('gm.sound', true) !== false) navigator.vibrate?.(p); } catch {} };

// ---------- confetti (canvas, ~1.4 s, respects reduced motion) ----------
export function confetti({ n = 120, colors = ['#F4C95D', '#E3164E', '#FF6B3D', '#10B981', '#7C4DFF', '#fff'] } = {}) {
  if (matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas'); c.className = 'gm-confetti'; const W = c.width = innerWidth * devicePixelRatio, H = c.height = innerHeight * devicePixelRatio;
  document.body.append(c); const g = c.getContext('2d'), dpr = devicePixelRatio;
  const ps = Array.from({ length: n }, () => ({ x: W / 2 + (Math.random() - .5) * W * .3, y: H * .35, vx: (Math.random() - .5) * 16 * dpr, vy: (-Math.random() * 16 - 6) * dpr, s: (5 + Math.random() * 6) * dpr, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: colors[Math.random() * colors.length | 0], sh: Math.random() > .5 }));
  const t0 = performance.now();
  (function f(t) { const k = (t - t0) / 1400; g.clearRect(0, 0, W, H);
    for (const p of ps) { p.vy += .55 * dpr; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; g.save(); g.globalAlpha = Math.max(0, 1 - k * .9); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; p.sh ? g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2) : (g.beginPath(), g.arc(0, 0, p.s / 2.4, 0, 7), g.fill()); g.restore(); }
    if (k < 1) requestAnimationFrame(f); else c.remove(); })(t0);
}
// ---------- count-up ----------
export function countUp(el, to, ms = 700, from = 0) {
  if (!el) return; const t0 = performance.now();
  (function f(t) { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e).toLocaleString(); if (k < 1) requestAnimationFrame(f); })(t0);
}
// ---------- mascot: Shukri, a little crescent-moon owl (own design, inline SVG) ----------
export function mascot(mood = 'happy', size = 96) {
  const eyes = mood === 'sleepy' ? '<path d="M37 47q5 4 10 0M53 47q5 4 10 0" stroke="#2A1B0F" stroke-width="3" fill="none" stroke-linecap="round"/>'
    : mood === 'sad' ? '<circle cx="42" cy="47" r="5" fill="#2A1B0F"/><circle cx="58" cy="47" r="5" fill="#2A1B0F"/><path d="M35 39l12 3M65 39l-12 3" stroke="#2A1B0F" stroke-width="2.5" stroke-linecap="round"/>'
    : '<circle cx="42" cy="47" r="6" fill="#2A1B0F"/><circle cx="58" cy="47" r="6" fill="#2A1B0F"/><circle cx="44" cy="45" r="2" fill="#fff"/><circle cx="60" cy="45" r="2" fill="#fff"/>';
  const beak = '<path d="M47 55l3 5 3-5z" fill="#F59E0B"/>';
  const extra = mood === 'party' ? '<path d="M30 20l8 12-12-2z" fill="#E3164E"/><circle cx="30" cy="19" r="2.5" fill="#F4C95D"/>' : mood === 'sleepy' ? '<text x="70" y="28" font-size="12" font-weight="800" fill="#7C4DFF">z</text><text x="78" y="20" font-size="9" font-weight="800" fill="#7C4DFF">z</text>' : '';
  return `<svg class="gm-mascot gm-m-${mood}" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
    <ellipse cx="50" cy="92" rx="24" ry="4" fill="rgba(0,0,0,.12)"/>
    <path d="M50 18c-19 0-30 15-30 33 0 20 13 37 30 37s30-17 30-37c0-18-11-33-30-33z" fill="#10A37F"/>
    <path d="M50 50c-11 0-17 9-17 19 0 9 7 15 17 15s17-6 17-15c0-10-6-19-17-19z" fill="#D8F5E9"/>
    <path d="M28 28l-4-12 12 7zM72 28l4-12-12 7z" fill="#0B7D61"/>
    <circle cx="42" cy="47" r="10" fill="#fff"/><circle cx="58" cy="47" r="10" fill="#fff"/>${eyes}${beak}
    <path d="M62 66a9 9 0 1 0 7 -12a7 7 0 1 1 -7 12z" fill="#F4C95D"/>${extra}</svg>`;
}
// ---------- full-screen celebration ----------
export function celebrate({ kind = 'step', title, sub = '', big = '', mood = 'party', cta = 'Continue', onClose, secondary } = {}) {
  sfx(kind === 'level' ? 'level' : kind === 'streak' ? 'streak' : kind === 'chest' ? 'chest' : kind === 'gem' ? 'gem' : kind === 'sad' ? 'sad' : 'perfect'); buzz([20, 40, 20]); if (kind !== 'sad') confetti();
  const el = document.createElement('div'); el.className = `gm-cel gm-cel-${kind}`; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="gm-cel-in"><div class="gm-cel-m">${mascot(mood, 120)}</div>${big ? `<div class="gm-cel-big">${big}</div>` : ''}<h2>${esc(title)}</h2>${sub ? `<p>${sub}</p>` : ''}
    <button class="gm-btn gm-btn-lg" data-ok>${esc(cta)}</button>${secondary ? `<button class="gm-link" data-sec>${esc(secondary.label)}</button>` : ''}</div>`;
  document.body.append(el); requestAnimationFrame(() => el.classList.add('open'));
  const close = () => { el.classList.remove('open'); setTimeout(() => el.remove(), 250); onClose?.(); };
  el.querySelector('[data-ok]').onclick = close; el.querySelector('[data-sec]')?.addEventListener('click', () => { el.remove(); secondary.go(); });
  return el;
}
// Streak flame tier: grows with the streak.
export const flameTier = n => n >= 100 ? 'gold' : n >= 30 ? 'blue' : n >= 7 ? 'hot' : 'base';
export function flameHTML(n, size = 'md') { return `<span class="gm-flame gm-fl-${flameTier(n)} gm-fl-${size}">${I.flame}<b>${n}</b></span>`; }
// Press feedback for every .btn / .gm-btn / chips (springy press + tiny tap sound on game buttons).
export function initJuice() {
  if (initJuice.done) return; initJuice.done = true;
  document.addEventListener('pointerdown', e => { const b = e.target.closest('.gm-btn,.gm-node,.gm-dot,.hq-it,.gm-pill'); if (b) sfx('tap'); }, { passive: true });
  // Warm the voice clips on the first touch so the first celebration is not silent.
  document.addEventListener('pointerdown', () => { try { if (!soundOn()) return; AC = AC || new (window.AudioContext || window.webkitAudioContext)(); loadVox(); } catch {} }, { once: true, passive: true });
}
export { state };
