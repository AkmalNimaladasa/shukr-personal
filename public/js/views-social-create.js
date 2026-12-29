// Create hub: camera with modes (Post / Story / Video 15s-60s-3m / Templates / Text / Live soon), labelled side rail (flip, speed, beauty,
// filters, timer, flash, grid, effects, layout), sound picker, Recents gallery multi-select, then the editor, then caption & post.
import { sheet, $, $$, esc, escAttr, I, api, go, toast, onCleanup, loadingHTML } from './core.js';
import { openEditor, exportPhoto, exportVideo, defaultEdit, renderJob, EFFECTS, FONTS } from './editor.js';
import './fx.js';
import { crpPanelHTML, crpBind, crpAfterPost, crpApplyStickers } from './features/create-plus.js';
const FX = globalThis.ShukrFX;

const TOPICS = [['wellbeing','Wellbeing'],['quran','Quran'],['sunnah','Sunnah'],['character','Character'],['learning','Learning'],['world','World']];
const MAX_VIDEO_MS = 60000;
const FLIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7h-3l-2-3H9L7 7H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1Z"/><path d="M15.5 12.5a3.5 3.5 0 0 1-6.3 2M8.5 12.5a3.5 3.5 0 0 1 6.3-2"/><path d="m15 9 .2 1.6-1.6.2M9 16l-.2-1.6 1.6-.2"/></svg>';
const GALLERY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/></svg>';

function readMeta(file) {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    if (file.type.startsWith('video/')) {
      const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.playsInline = true; v.src = url;
      let fin = false; const done = (poster) => { if (fin) return; fin = true; resolve({ url, width: v.videoWidth || null, height: v.videoHeight || null, duration: isFinite(v.duration) ? Math.round(v.duration * 1000) : null, poster }); };
      // MediaRecorder WebM files report Infinity until seeked to the end — resolve the real length first
      v.onloadeddata = () => { try { if (!isFinite(v.duration)) { v.ondurationchange = () => { if (isFinite(v.duration)) { v.ondurationchange = null; v.currentTime = Math.min(0.5, v.duration / 3); } }; v.currentTime = 1e7; setTimeout(() => { if (!isFinite(v.duration)) v.currentTime = 0.1; }, 2500); } else v.currentTime = Math.min(0.5, (v.duration || 1) / 3); } catch { done(null); } };
      setTimeout(() => done(null), 8000);
      v.onseeked = () => {
        try { const c = document.createElement('canvas'), s = Math.min(1, 1080 / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(b => done(b), 'image/jpeg', .85); }
        catch { done(null); }
      };
      v.onerror = () => done(null); setTimeout(() => done(null), 8000);
    } else {
      const img = new Image(); img.onload = () => resolve({ url, width: img.naturalWidth, height: img.naturalHeight }); img.onerror = () => resolve({ url }); img.src = url;
    }
  });
}
// Phone photos can be 10+ MB; shrink to 1920px JPEG before upload (keeps GIFs as-is).
async function shrinkImage(file, meta) {
  if (file.type === 'image/gif' || !meta.width || Math.max(meta.width, meta.height) <= 1920 && file.size < 2.5e6) return file;
  const img = new Image(); img.src = meta.url; await img.decode().catch(() => {});
  const s = 1920 / Math.max(meta.width, meta.height), c = document.createElement('canvas');
  c.width = Math.round(meta.width * Math.min(1, s)); c.height = Math.round(meta.height * Math.min(1, s));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .88));
  if (!blob) return file;
  meta.width = c.width; meta.height = c.height;
  return new File([blob], (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}
function upload(blob, meta, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(); x.open('POST', '/api/social/media'); x.withCredentials = true;
    x.setRequestHeader('Content-Type', blob.type);
    if (meta?.width) x.setRequestHeader('X-Media-Width', String(meta.width));
    if (meta?.height) x.setRequestHeader('X-Media-Height', String(meta.height));
    if (meta?.duration) x.setRequestHeader('X-Media-Duration', String(meta.duration));
    x.upload.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch {} if (x.status >= 200 && x.status < 300) resolve(d.media); else reject(new Error(d.error || `Upload failed (${x.status})`)); };
    x.onerror = () => reject(new Error('Network error while uploading. Check your connection.'));
    x.send(blob);
  });
}

// ---- Create hub (crh): modes, side rail, layouts, sound, text posts, gallery picker ----
const MODES = [['post', 'Post'], ['story', 'Story'], ['video', 'Video'], ['templates', 'Templates'], ['text', 'Text'], ['live', 'Live']];
const LENS = [[15, '15s'], [60, '60s'], [180, '3m']];
const SPEEDS = [0.3, 0.5, 1, 2, 3];
const BEAUTY = [['off', 'Off', 0, null], ['soft', 'Soft', .5, { bri: 5, con: -6 }], ['glow', 'Glow', .9, { bri: 9, con: -12, sat: 6 }]];
const LAYOUTS = [['off', 'Off'], ['2v', 'Side by side'], ['2h', 'Top & bottom'], ['3', '3 strip'], ['4', '4 grid']];
const CELLS = { '2v': [[0, 0, .5, 1], [.5, 0, .5, 1]], '2h': [[0, 0, 1, .5], [0, .5, 1, .5]], '3': [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]], '4': [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]] };
const TBG = [['coral', '#FF6B5B', '#B3134F'], ['violet', '#2E1F5E', '#5B3FA8'], ['teal', '#0F9B8E', '#0B486B'], ['gold', '#F7C548', '#C2721B'], ['night', '#141E30', '#243B55'], ['rose', '#F6C1CF', '#E07AA0'], ['sky', '#74B9FF', '#2F5DD8'], ['olive', '#5A7D2A', '#1F3A13'], ['ink', '#111111', '#111111'], ['paper', '#FAF7F0', '#FAF7F0'], ['sand', '#E9D8B4', '#E9D8B4'], ['crimson', '#B3134F', '#B3134F']];
const TEMPLATES = [['c2v', 'Side by side', 'layout', '2v'], ['c2h', 'Before & after', 'layout', '2h'], ['c3', '3-photo strip', 'layout', '3'], ['c4', '4-photo grid', 'layout', '4'], ['dump', 'Photo dump', 'pick', ''], ['slides', 'Slideshow + sound', 'slides', ''],
  ['remind', 'Reminder card', 'text', 'Today’s reminder:\n'], ['grateful', 'Grateful for', 'text', 'Alhamdulillah for:\n1. \n2. \n3. '], ['dua', 'Dua request', 'text', 'Please make dua for…']];
const SVG = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const RI = { speed: SVG('<path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>'), beauty: SVG('<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/>'),
  eff: SVG('<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>'), lay: SVG('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M3 12h9"/>'),
  more: SVG('<path d="m6 9 6 6 6-6"/>'), less: SVG('<path d="m6 15 6-6 6 6"/>'), music: SVG('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
  align: { center: SVG('<path d="M4 6h16M7 12h10M5 18h14"/>'), left: SVG('<path d="M4 6h16M4 12h10M4 18h14"/>'), right: SVG('<path d="M4 6h16M10 12h10M6 18h14"/>') } };
const isLightHex = c => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * .299 + (n >> 8 & 255) * .587 + (n & 255) * .114) > 160; };
const recent = []; // photos/videos picked from the phone this session (newest first) — the "Recents" grid
const sameFile = (a, b) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

export async function viewCreate(query) {
  const app = $('#app');
  const prev = document.documentElement.classList.contains('immersive');
  document.documentElement.classList.add('immersive', 'creating');
  let showFx = false, camFilter = 'normal', timerSec = 0, grid = false, torch = false, alive = true, stream = null, facing = 'environment', recorder = null, chunks = [], recStart = 0, recTimer = null, holdTimer = null;
  const qm = query?.get('mode') || query?.get('type');
  let mode = ['story', 'video', 'text'].includes(qm) ? qm : 'post', kind = mode === 'story' ? 'story' : 'post', items = [];
  let vlen = 60, speed = 1, beauty = 'off', effect = 'none', layout = 'off', shots = [], sound = null, railOpen = false, panel = null, sndAudio = null, recMax = MAX_VIDEO_MS;
  const host = document.createElement('div'); host.className = 'create-screen'; document.body.append(host);
  // Free the phone's video decoders & memory: pause and unload every background video (feed, stories) while creating.
  const parked = [...document.querySelectorAll('video')].filter(v => !host.contains(v)).map(v => { const s = v.getAttribute('src'); try { v.pause(); } catch {} if (s) { v.dataset.parkedSrc = s; v.removeAttribute('src'); try { v.load(); } catch {} } return v; });
  const unpark = () => parked.forEach(v => { if (v.dataset.parkedSrc && v.isConnected) { v.setAttribute('src', v.dataset.parkedSrc); delete v.dataset.parkedSrc; } });
  const stopStream = () => { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
  const stopSnd = () => { if (sndAudio) { try { sndAudio.pause(); } catch {} } };
  const clearShots = () => { shots.forEach(s => URL.revokeObjectURL(s.url)); shots = []; };
  const cleanup = () => { alive = false; unpark(); stopStream(); stopSnd(); sndAudio = null; clearShots(); clearInterval(recTimer); clearTimeout(holdTimer); items.forEach(i => URL.revokeObjectURL(i.meta.url)); host.remove(); document.documentElement.classList.remove('creating'); if (!prev) document.documentElement.classList.remove('immersive'); window.removeEventListener('hashchange', cleanup); };
  window.addEventListener('hashchange', cleanup); onCleanup(cleanup);
  // Close always leaves the camera: go back only if the previous page was inside the app and not /create, else open the feed.
  const entryHash = sessionStorage.getItem('shukr.prevHash') || '';
  const close = () => { const before = location.hash; if (entryHash && !/^#\/create/.test(entryHash) && history.length > 1) { history.back(); setTimeout(() => { if (location.hash === before) go('/fyp'); }, 350); } else go('/fyp'); };

  // Live preview: CSS filter functions (GPU, work on <video> on Android/iOS — SVG url() filters don't). Photos/videos get the exact filter after capture.
  const CSSF = { normal: '', noor: 'brightness(1.06) contrast(1.08) saturate(1.15)', madinah: 'sepia(.25) saturate(1.2) contrast(1.1) hue-rotate(-8deg)', oasis: 'saturate(1.4) contrast(1.12)',
    dawn: 'sepia(.2) saturate(1.1) brightness(1.06) hue-rotate(-12deg) contrast(.95)', dusk: 'sepia(.35) saturate(1.05) contrast(1.15) brightness(.95)', sahara: 'sepia(.5) contrast(1.08) saturate(1.1)',
    silk: 'brightness(1.08) contrast(.92) saturate(.9)', teal: 'hue-rotate(-14deg) saturate(1.3) contrast(1.2)', vivid: 'saturate(1.6) contrast(1.18)', cool: 'saturate(1.1) hue-rotate(12deg) brightness(1.03)',
    retro: 'sepia(.45) contrast(1.1) saturate(.85)', mono: 'grayscale(1) contrast(1.12)', noir: 'grayscale(1) contrast(1.45) brightness(.95)', moon: 'grayscale(1) brightness(1.1) contrast(.85)', night: 'brightness(.9) contrast(1.25) saturate(.9) hue-rotate(10deg)' };
  const EFFCSS = { glitch: 'saturate(1.3) contrast(1.15)', vhs: 'contrast(1.1) saturate(.8) sepia(.15)', dreamy: 'brightness(1.08) saturate(1.1) blur(.8px)', zoom: '', fade: 'brightness(.92)', mirror: '' };
  const beautyOf = () => BEAUTY.find(b => b[0] === beauty) || BEAUTY[0];
  const applyCamFx = () => { const v = $('.cam-view', host); if (!v) return; const b = beautyOf(), a = b[3];
    v.style.filter = [CSSF[camFilter] || '', a ? `blur(${b[2]}px) brightness(${1 + a.bri / 100}) contrast(${1 + a.con / 100})` : '', EFFCSS[effect] || ''].filter(Boolean).join(' '); };
  // Edits the camera choices carry into the editor (speed/beauty/effect/sound are applied on export, like TikTok)
  function presetFor(isVideo, src, first) {
    const p = {}; const b = beautyOf()[3];
    if (src === 'cam') { if (isVideo) { if (camFilter !== 'normal') p.filter = camFilter; if (speed !== 1) p.speed = speed; } if (b) p.adjust = { ...b }; if (effect !== 'none' && (isVideo || !['zoom', 'fade'].includes(effect))) p.effect = effect; }
    if (sound && first) p.audio = { ...defaultEdit().audio, sound: { id: sound.id, title: sound.title, artist: sound.artist || '', url: sound.url }, nasheedId: sound.nasheedId || null, music: 0.6, mute: src === 'cam' && isVideo };
    return Object.keys(p).length ? { ...defaultEdit(), ...p } : null;
  }
  const railBtn = (attr, icon, label, on, val) => `<button class="cam-icon crh-rb ${on ? 'on' : ''}" ${attr} aria-label="${escAttr(label)}">${icon}<small>${esc(label)}${val != null ? ` <em data-v>${esc(val)}</em>` : ''}</small></button>`;
  const recentThumb = () => { const r = recent.find(x => x.f.type.startsWith('image/')); return r ? `<img class="crh-gthumb" src="${escAttr(r.url)}" alt="">` : GALLERY; };

  function cameraUI() {
    host.innerHTML = `<div class="cam">
      <video class="cam-view ${facing === 'user' ? 'mirror' : ''}" playsinline muted autoplay></video>
      <div class="cam-msg" hidden></div>
      <header class="cam-top"><button class="cam-icon" data-close aria-label="Close">${I.x}</button><div class="crh-topc"><div class="cam-timer" hidden>0:00</div><div class="crh-sndw"><button class="crh-snd ${sound ? 'on' : ''}" data-crh-sound>${RI.music}<span>${sound ? esc(sound.title) : 'Add sound'}</span></button>${sound ? `<button class="crh-sndx" data-crh-sndx aria-label="Remove sound">${I.x}</button>` : ''}</div></div><span></span></header>
      <div class="cam-side crh-rail ${railOpen ? 'open' : ''}">${railBtn('data-flip', FLIP, 'Flip')}${railBtn('data-crh-speed', RI.speed, 'Speed', speed !== 1, speed + 'x')}${railBtn('data-crh-beauty', RI.beauty, 'Beauty', beauty !== 'off', beautyOf()[1])}
        ${railBtn('data-fxbtn', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="9" r="6"/><circle cx="15" cy="9" r="6"/><circle cx="12" cy="15" r="6"/></svg>', 'Filters', camFilter !== 'normal')}
        ${railBtn('data-timer', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>', 'Timer', !!timerSec, timerSec ? timerSec + 's' : 'Off')}
        ${railBtn('data-torch', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7Z"/></svg>', 'Flash', torch)}
        <div class="crh-more-items">${railBtn('data-grid', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>', 'Grid', grid)}
        ${railBtn('data-crh-eff', RI.eff, 'Effects', effect !== 'none')}${railBtn('data-crh-lay', RI.lay, 'Layout', layout !== 'off')}</div>
        ${railBtn('data-crh-rail', railOpen ? RI.less : RI.more, railOpen ? 'Less' : 'More')}</div>
      <div class="cam-grid" ${grid ? '' : 'hidden'}></div><div class="crh-lay" hidden></div><div class="cam-count" hidden></div><div class="crh-badge" hidden></div>
      <svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="camF" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="table" tableValues="0 1"/><feFuncG type="table" tableValues="0 1"/><feFuncB type="table" tableValues="0 1"/></feComponentTransfer></filter></svg>
      <div class="cam-bottom">
        <div class="cam-fx" ${camFilter !== 'normal' || showFx ? '' : 'hidden'}>${FX.FILTERS.map(([k, l]) => `<button data-cf="${k}" class="${camFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="cam-fx crh-pan" data-crh-panel="speed" hidden>${SPEEDS.map(s => `<button data-crh-sp="${s}" class="${speed === s ? 'on' : ''}">${s}x</button>`).join('')}</div>
        <div class="cam-fx crh-pan" data-crh-panel="eff" hidden>${EFFECTS.map(([k, l, w]) => `<button data-crh-ek="${k}" class="${effect === k ? 'on' : ''}">${esc(l)}${w === 'video' ? ' · video' : ''}</button>`).join('')}</div>
        <div class="cam-fx crh-pan" data-crh-panel="lay" hidden>${LAYOUTS.map(([k, l]) => `<button data-crh-lk="${k}" class="${layout === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
        <div class="cam-hint"></div>
        <div class="cam-row">
          <label class="cam-gallery" aria-label="Upload from your gallery">${recentThumb()}<b>Upload</b><input type="file" accept="image/*,video/*" multiple hidden data-pick data-crh-gal></label>
          <button class="cam-shutter" data-shutter aria-label="Take photo or hold to record"><span></span><svg viewBox="0 0 100 100" class="cam-ring"><circle cx="50" cy="50" r="46"/></svg></button>
          <button class="cam-gallery cam-flip2" data-flip2 aria-label="Switch to selfie / back camera">${FLIP}<b>Flip</b></button>
          <input type="file" accept="image/*" capture="environment" hidden data-pick data-cap-photo><input type="file" accept="video/*" capture="environment" hidden data-pick data-cap-video>
        </div>
        <div class="crh-lens" ${mode === 'video' ? '' : 'hidden'}>${LENS.map(([s, l]) => `<button data-crh-len="${s}" class="${vlen === s ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="cam-modes crh-modes" role="tablist"><div class="crh-mtrack">${MODES.map(([k, l]) => `<button data-crh-mode="${k}" ${k === 'post' || k === 'story' ? `data-kind="${k}"` : ''} class="${mode === k ? 'on' : ''} ${k === 'live' ? 'crh-soon' : ''}" role="tab">${l}${k === 'live' ? '<i>Soon</i>' : ''}</button>`).join('')}</div></div>
      </div></div>`;
    $('[data-close]', host).onclick = close;
    $$('[data-pick]', host).forEach(i => i.onchange = () => { const f = [...(i.files || [])]; i.value = ''; if (!f.length) return; if (i.hasAttribute('data-crh-gal')) pickFlow(f); else addFiles(f, 'cam'); });
    // Flip (bottom-right, big target). If the live camera can't run here, it opens the phone's own camera instead.
    $('[data-flip2]', host).onclick = () => { if (!stream) return $(mode === 'video' ? '[data-cap-video]' : '[data-cap-photo]', host).click(); facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
    $('[data-flip]', host).onclick = () => { if (!stream) return $(mode === 'video' ? '[data-cap-video]' : '[data-cap-photo]', host).click(); facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
    $$('[data-crh-mode]', host).forEach(b => b.onclick = () => setMode(b.dataset.crhMode));
    $$('[data-crh-len]', host).forEach(b => b.onclick = () => { vlen = +b.dataset.crhLen; $$('[data-crh-len]', host).forEach(x => x.classList.toggle('on', x === b)); hint(); });
    applyCamFx();
    const togglePanel = k => { const fxBar = $('.cam-fx:not(.crh-pan)', host); if (k === 'fx' && panel == null && !fxBar.hidden) panel = 'fx'; panel = panel === k ? null : k; showFx = panel === 'fx'; fxBar.hidden = !showFx;
      $$('[data-crh-panel]', host).forEach(p => p.hidden = p.dataset.crhPanel !== panel); };
    panel = camFilter !== 'normal' || showFx ? 'fx' : null;
    $('[data-fxbtn]', host).onclick = () => togglePanel('fx');
    $('[data-crh-speed]', host).onclick = () => togglePanel('speed');
    $('[data-crh-eff]', host).onclick = () => togglePanel('eff');
    $('[data-crh-lay]', host).onclick = () => togglePanel('lay');
    $('[data-crh-rail]', host).onclick = e => { railOpen = !railOpen; const r = $('.crh-rail', host); r.classList.toggle('open', railOpen); e.currentTarget.innerHTML = `${railOpen ? RI.less : RI.more}<small>${railOpen ? 'Less' : 'More'}</small>`; e.currentTarget.setAttribute('aria-label', railOpen ? 'Less' : 'More'); };
    const setVal = (sel, on, v) => { const b = $(sel, host); if (!b) return; b.classList.toggle('on', on); const em = b.querySelector('[data-v]'); if (em && v != null) em.textContent = v; };
    $$('[data-cf]', host).forEach(b => b.onclick = () => { camFilter = b.dataset.cf; $$('[data-cf]', host).forEach(x => x.classList.toggle('on', x === b)); setVal('[data-fxbtn]', camFilter !== 'normal'); applyCamFx(); });
    $$('[data-crh-sp]', host).forEach(b => b.onclick = () => { speed = +b.dataset.crhSp; $$('[data-crh-sp]', host).forEach(x => x.classList.toggle('on', x === b)); setVal('[data-crh-speed]', speed !== 1, speed + 'x'); flashLabel(speed === 1 ? 'Normal speed' : `${speed}x speed`); hint(); });
    $$('[data-crh-ek]', host).forEach(b => b.onclick = () => { effect = b.dataset.crhEk; $$('[data-crh-ek]', host).forEach(x => x.classList.toggle('on', x === b)); setVal('[data-crh-eff]', effect !== 'none'); applyCamFx(); badge(); });
    $$('[data-crh-lk]', host).forEach(b => b.onclick = () => { setLayout(b.dataset.crhLk); });
    $('[data-crh-beauty]', host).onclick = () => { const i = BEAUTY.findIndex(b => b[0] === beauty); beauty = BEAUTY[(i + 1) % BEAUTY.length][0]; setVal('[data-crh-beauty]', beauty !== 'off', beautyOf()[1]); applyCamFx(); flashLabel('Beauty: ' + beautyOf()[1]); };
    $('[data-timer]', host).onclick = () => { timerSec = timerSec === 0 ? 3 : timerSec === 3 ? 10 : 0; setVal('[data-timer]', !!timerSec, timerSec ? timerSec + 's' : 'Off'); flashLabel(timerSec ? `Timer ${timerSec}s` : 'Timer off'); };
    $('[data-grid]', host).onclick = () => { grid = !grid; setVal('[data-grid]', grid); $('.cam-grid', host).hidden = !grid; };
    $('[data-torch]', host).onclick = async e => { const t = stream?.getVideoTracks()[0]; torch = !torch; e.currentTarget.classList.toggle('on', torch);
      try { if (t?.getCapabilities?.().torch) await t.applyConstraints({ advanced: [{ torch }] }); else if (torch) toast(facing === 'user' ? 'Front flash: the screen lights up when you shoot' : 'Flash isn’t available on this camera — the screen flashes instead'); } catch {} };
    $('[data-crh-sound]', host).onclick = () => soundSheet();
    $('[data-crh-sndx]', host) && ($('[data-crh-sndx]', host).onclick = () => { stopSnd(); sound = null; sndAudio = null; refreshSound(); });
    // swipe left/right on the preview to change filter (like Instagram)
    { const v = $('.cam-view', host); let sx = null; v.addEventListener('pointerdown', e => sx = e.clientX); v.addEventListener('pointerup', e => { if (sx == null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) < 60) return;
      const i = FX.FILTERS.findIndex(f => f[0] === camFilter), n = (i + (dx < 0 ? 1 : -1) + FX.FILTERS.length) % FX.FILTERS.length; camFilter = FX.FILTERS[n][0]; $$('[data-cf]', host).forEach(x => x.classList.toggle('on', x.dataset.cf === camFilter)); setVal('[data-fxbtn]', camFilter !== 'normal'); applyCamFx();
      flashLabel(FX.FILTERS[n][1]); }); }
    // pinch-zoom on the preview
    { const v = $('.cam-view', host); const P = new Map(); let d0 = 0, z0 = 1;
      v.addEventListener('pointerdown', e => { P.set(e.pointerId, [e.clientX, e.clientY]); if (P.size === 2) { const [a, b] = [...P.values()]; d0 = Math.hypot(a[0] - b[0], a[1] - b[1]); const t = stream?.getVideoTracks()[0]; z0 = t?.getSettings?.().zoom || 1; } });
      v.addEventListener('pointermove', async e => { if (!P.has(e.pointerId)) return; P.set(e.pointerId, [e.clientX, e.clientY]); if (P.size !== 2) return; const [a, b] = [...P.values()]; const t = stream?.getVideoTracks()[0], cap = t?.getCapabilities?.();
        if (cap?.zoom) { const z = Math.min(cap.zoom.max, Math.max(cap.zoom.min, z0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(20, d0))); try { await t.applyConstraints({ advanced: [{ zoom: z }] }); } catch {} } });
      const up = e => P.delete(e.pointerId); v.addEventListener('pointerup', up); v.addEventListener('pointercancel', up); }
    const sh = $('[data-shutter]', host);
    // Post/Story: tap = photo, hold = video. Video mode: tap to start, tap again to stop.
    const down = e => { e.preventDefault(); if (!stream) return; if (mode === 'video' || layout !== 'off') return; holdTimer = setTimeout(startRecording, 320); };
    const up = e => { e.preventDefault();
      if (!stream) { if (layout === 'off') $(mode === 'video' ? '[data-cap-video]' : '[data-cap-photo]', host).click(); else toast('Allow camera access to fill the layout, or use Upload.'); return; }
      if (recorder) return stopRecording(); if (host.classList.contains('crh-counting')) return;
      if (layout !== 'off') return countdown(takePhoto);
      if (mode === 'video') return countdown(startRecording);
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; countdown(takePhoto); } };
    sh.addEventListener('pointerdown', down); sh.addEventListener('pointerup', up); sh.addEventListener('pointerleave', e => { if (mode === 'video') return; if (recorder) up(e); else { clearTimeout(holdTimer); holdTimer = null; } });
    sh.addEventListener('contextmenu', e => e.preventDefault());
    hint(); badge(); layoutUI();
    startCamera();
  }
  function flashLabel(t) { const lab = $('.cam-count', host); if (!lab || host.classList.contains('crh-counting')) return; lab.hidden = false; lab.textContent = t; lab.classList.add('label'); clearTimeout(lab._t); lab._t = setTimeout(() => { lab.hidden = true; lab.classList.remove('label'); }, 900); }
  function countdown(fn) { if (!timerSec) return fn(); const el = $('.cam-count', host); let n = timerSec; host.classList.add('crh-counting'); el.hidden = false; el.classList.remove('label'); el.textContent = n;
    const t = setInterval(() => { if (!alive || !el.isConnected) return clearInterval(t); n--; if (n <= 0) { clearInterval(t); el.hidden = true; host.classList.remove('crh-counting'); fn(); } else el.textContent = n; }, 1000); }
  function hint() { const h = $('.cam-hint', host); if (!h) return; const L = LENS.find(x => x[0] === vlen)[1];
    h.textContent = layout !== 'off' ? `Tap to fill photo ${Math.min(shots.length + 1, CELLS[layout].length)} of ${CELLS[layout].length}` : mode === 'video' ? `Tap to record up to ${L}${speed !== 1 ? ` · ${speed}x` : ''}` : mode === 'story' ? 'Tap for photo · hold for video · shared for 24h' : `Tap for photo · hold for video${speed !== 1 ? ` · ${speed}x` : ''}`; }
  function badge() { const b = $('.crh-badge', host); if (!b) return; const e = EFFECTS.find(x => x[0] === effect); b.hidden = effect === 'none'; if (e) b.textContent = `Effect: ${e[1]}`; }
  function refreshSound() { const w = $('.crh-sndw', host); if (!w) return; w.innerHTML = `<button class="crh-snd ${sound ? 'on' : ''}" data-crh-sound>${RI.music}<span>${sound ? esc(sound.title) : 'Add sound'}</span></button>${sound ? `<button class="crh-sndx" data-crh-sndx aria-label="Remove sound">${I.x}</button>` : ''}`;
    $('[data-crh-sound]', w).onclick = () => soundSheet(); const x = $('[data-crh-sndx]', w); if (x) x.onclick = () => { stopSnd(); sound = null; sndAudio = null; refreshSound(); }; }
  function setMode(k) {
    if (recorder) return;
    if (k === 'live') return toast('Live is coming soon to Shukr. For now, share a video or a story.', 3200);
    if (k === 'templates') return templatesSheet();
    if (k === 'text') return textUI();
    mode = k; kind = k === 'story' ? 'story' : 'post';
    $$('[data-crh-mode]', host).forEach(x => x.classList.toggle('on', x.dataset.crhMode === k));
    $('.crh-lens', host).hidden = k !== 'video'; host.classList.toggle('crh-vmode', k === 'video'); hint();
    $(`[data-crh-mode="${k}"]`, host)?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }
  function setLayout(k) { layout = k; clearShots(); $$('[data-crh-lk]', host).forEach(x => x.classList.toggle('on', x.dataset.crhLk === k)); const b = $('[data-crh-lay]', host); if (b) b.classList.toggle('on', k !== 'off');
    if (k !== 'off' && mode === 'video') setMode('post'); layoutUI(); hint(); if (k !== 'off') flashLabel(`${CELLS[k].length} photos — tap to shoot`); }
  function layoutUI() { const box = $('.crh-lay', host); if (!box) return; const C = CELLS[layout] || []; box.hidden = !C.length; host.classList.toggle('crh-laying', !!C.length);
    box.innerHTML = C.map((c, i) => `<div class="crh-cell ${i === shots.length ? 'next' : ''} ${shots[i] ? 'full' : ''}" style="left:${c[0] * 100}%;top:${c[1] * 100}%;width:${c[2] * 100}%;height:${c[3] * 100}%">${shots[i] ? `<img src="${escAttr(shots[i].url)}" alt="">` : i === shots.length ? '' : `<b>${i + 1}</b>`}</div>`).join('')
      + (shots.length ? `<button class="crh-lundo" data-crh-lundo>${I.undo} Undo</button>` : '');
    const u = $('[data-crh-lundo]', box); if (u) u.onclick = () => { const s = shots.pop(); if (s) URL.revokeObjectURL(s.url); layoutUI(); hint(); }; }
  async function addShot(blob) { shots.push({ blob, url: URL.createObjectURL(blob) }); layoutUI(); hint(); if (shots.length >= CELLS[layout].length) await composeLayout(); }
  async function composeLayout() {
    const C = CELLS[layout], W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#0b0b0b'; g.fillRect(0, 0, W, H); const gap = 6;
    for (let i = 0; i < C.length; i++) { const s = shots[i]; if (!s) continue; const im = new Image(); im.src = s.url; await im.decode().catch(() => {}); const [x, y, w, h] = C[i], cx = x * W + gap, cy = y * H + gap, cw = w * W - 2 * gap, ch = h * H - 2 * gap;
      const sw = im.naturalWidth || 1, shh = im.naturalHeight || 1, r = Math.max(cw / sw, ch / shh), dw = cw / r, dh = ch / r; g.drawImage(im, (sw - dw) / 2, (shh - dh) / 2, dw, dh, cx, cy, cw, ch); }
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); if (!blob) return toast('Couldn’t make the layout');
    clearShots(); layout = 'off'; await addFiles([new File([blob], 'layout.jpg', { type: 'image/jpeg' })], 'layout');
  }
  async function startCamera() {
    stopStream(); const v = $('.cam-view', host), msg = $('.cam-msg', host); if (!v) return;
    v.classList.toggle('mirror', facing === 'user'); host.classList.toggle('cam-front', facing === 'user');
    if (!navigator.mediaDevices?.getUserMedia) { msg.hidden = false; msg.innerHTML = `<b>Camera preview isn’t available here.</b><span>Use <em>Upload</em> below, or tap <em>Flip</em> to open your phone camera.</span>`; return; }
    try {
      // Ask for the sensor's natural framing. Forcing a 9:16 aspect ratio makes Android crop the middle of the
      // sensor (looks zoomed in); the browser rotates the frame to portrait by itself when the phone is upright.
      const video = facing === 'user' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 30 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
      stream = await navigator.mediaDevices.getUserMedia({ video, audio: true })
        .catch(() => navigator.mediaDevices.getUserMedia({ video, audio: false }))
        .catch(() => navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false }));
      if (!alive) return stopStream();
      // Reset any digital zoom to 1× (some Android phones remember a zoom level).
      const track = stream.getVideoTracks()[0];
      try { const cap = track.getCapabilities?.(); if (cap && cap.zoom) await track.applyConstraints({ advanced: [{ zoom: cap.zoom.min }] }); } catch {}
      v.srcObject = stream; await v.play().catch(() => {}); msg.hidden = true;
      const fit = () => { if (!v.videoWidth) return; const portrait = v.videoHeight > v.videoWidth; host.classList.toggle('cam-landscape-frame', !portrait); };
      v.onloadedmetadata = fit; v.onresize = fit; fit();
    } catch (e) {
      msg.hidden = false; msg.innerHTML = `<b>Allow camera access to shoot in Shukr.</b><span>Or use <em>Upload</em> below.</span><button class="cam-retry">Try again</button>`;
      $('.cam-retry', msg).onclick = startCamera;
    }
  }
  function takePhoto() {
    const v = $('.cam-view', host); if (!v?.videoWidth) return;
    // Crop to the visible (cover-fitted) area so the photo matches the full-screen preview.
    const vw = v.videoWidth, vh = v.videoHeight, ar = v.clientWidth / Math.max(1, v.clientHeight); let sw = vw, sh2 = vh;
    if (facing !== 'user') { if (vw / vh > ar) sw = Math.round(vh * ar); else sh2 = Math.round(vw / ar); }
    const sx = (vw - sw) / 2, sy = (vh - sh2) / 2;
    const c = document.createElement('canvas'); c.width = sw; c.height = sh2; const g = c.getContext('2d');
    if (facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }
    if (torch && (facing === 'user' || !stream?.getVideoTracks()[0]?.getCapabilities?.().torch)) { host.classList.add('selfie-flash'); setTimeout(() => host.classList.remove('selfie-flash'), 400); }
    const bl = beautyOf()[2]; if (bl && 'filter' in g) g.filter = `blur(${(bl * sw / Math.max(1, v.clientWidth)).toFixed(2)}px)`;
    g.drawImage(v, sx, sy, sw, sh2, 0, 0, sw, sh2); if ('filter' in g) g.filter = 'none';
    if (camFilter !== 'normal') { const d = g.getImageData(0, 0, c.width, c.height); FX.applyPixels(d, FX.build(camFilter, 100, {})); g.putImageData(d, 0, 0); }
    host.classList.add('flash'); setTimeout(() => host.classList.remove('flash'), 180);
    c.toBlob(b => { if (!b) return; if (layout !== 'off') addShot(b); else addFiles([new File([b], 'photo.jpg', { type: 'image/jpeg' })], 'cam'); }, 'image/jpeg', .9);
  }
  function startRecording() {
    holdTimer = null; if (!stream || !window.MediaRecorder) return toast('Video recording isn’t supported here — use Upload.');
    const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    try { recorder = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 4e6 } : undefined); } catch { recorder = null; return toast('Couldn’t start recording.'); }
    // Length limit is for the FINISHED video: slow motion (0.5x) records less, fast (2x) records more (max 3 min of camera time).
    recMax = Math.min(180000, (mode === 'video' ? vlen * 1000 : MAX_VIDEO_MS) * speed);
    chunks = []; recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => { const mime = (recorder?.mimeType || type || 'video/webm').split(';')[0]; const blob = new Blob(chunks, { type: mime }); recorder = null; if (blob.size > 1000) addFiles([new File([blob], 'video.' + (mime.includes('mp4') ? 'mp4' : 'webm'), { type: mime })], 'cam'); };
    recorder.start(250); recStart = Date.now(); host.classList.add('recording');
    if (sound) { try { sndAudio = sndAudio || new Audio(sound.url); sndAudio.currentTime = 0; sndAudio.playbackRate = Math.min(4, Math.max(.25, 1 / speed)); sndAudio.play().catch(() => {}); } catch {} }
    const t = $('.cam-timer', host); t.hidden = false;
    recTimer = setInterval(() => { const ms = Date.now() - recStart, s = Math.floor(ms / 1000); t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; host.style.setProperty('--rec', Math.min(1, ms / recMax)); if (ms >= recMax) stopRecording(); }, 100);
  }
  function stopRecording() { clearInterval(recTimer); stopSnd(); host.classList.remove('recording'); const t = $('.cam-timer', host); if (t) t.hidden = true; host.style.removeProperty('--rec'); if (recorder && recorder.state !== 'inactive') recorder.stop(); }

  // ---- Sound picker (the app's licence-clean library: voice-only nasheeds, vocals, nature) ----
  function soundSheet(after) {
    let cat = 'trending', pa = null;
    sheet(`<h3>Add sound</h3><p class="muted small">Voice-only nasheeds, vocals and nature sounds. No instruments.</p><input class="input" data-crh-sq placeholder="Search sounds" maxlength="40"><div class="chips crh-scats" style="margin:8px 0;overflow-x:auto;flex-wrap:nowrap"></div><div class="crh-slist">${loadingHTML()}</div><a class="small" href="#/sounds/credits">Sound credits & licences</a>`, (sh, closeSh) => {
      const list = $('.crh-slist', sh), cats = $('.crh-scats', sh); let qs = '', req = 0;
      const stop = () => { if (pa) { pa.pause(); pa = null; } $$('[data-crh-sp2]', sh).forEach(x => x.innerHTML = I.play); };
      const load = async () => { const my = ++req; let r; try { r = await api('/sounds?' + new URLSearchParams({ cat, q: qs })); } catch (e) { list.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; } if (my !== req || !sh.isConnected) return;
        cats.innerHTML = r.categories.map(([k, l]) => `<button class="chip ${cat === k && !qs ? 'on' : ''}" data-crh-sc="${escAttr(k)}">${esc(l)}</button>`).join('');
        $$('[data-crh-sc]', cats).forEach(b => b.onclick = () => { cat = b.dataset.crhSc; qs = ''; $('[data-crh-sq]', sh).value = ''; load(); });
        list.innerHTML = r.sounds.length ? r.sounds.map((s, i) => `<div class="crh-srow ${sound?.id === s.id ? 'on' : ''}"><button class="crh-splay" data-crh-sp2="${i}" aria-label="Preview">${I.play}</button><div class="grow"><b>${esc(s.title)}</b><small>${esc(s.artist || '')}</small></div><button class="btn sm ${sound?.id === s.id ? 'ghost' : 'accent'}" data-crh-use="${i}">${sound?.id === s.id ? 'Added' : 'Use'}</button></div>`).join('') : `<p class="muted">No sounds found.</p>`;
        $$('[data-crh-sp2]', list).forEach(b => b.onclick = () => { const s = r.sounds[+b.dataset.crhSp2], same = pa && pa._u === s.url; stop(); if (same) return; pa = new Audio(s.url); pa._u = s.url; pa.ontimeupdate = () => { if (!sh.isConnected && pa) { pa.pause(); } }; pa.play().catch(() => {}); b.innerHTML = I.pause || '❚❚'; });
        $$('[data-crh-use]', list).forEach(b => b.onclick = () => { const s = r.sounds[+b.dataset.crhUse]; stop(); sound = { id: s.id, title: s.title, artist: s.artist || '', url: s.url, nasheedId: s.nasheedId || null }; sndAudio = null; refreshSound(); closeSh(); toast('Sound added'); if (after) after(); }); };
      let t; $('[data-crh-sq]', sh).oninput = e => { clearTimeout(t); t = setTimeout(() => { qs = e.target.value.trim(); load(); }, 300); };
      load();
    });
  }
  // ---- Templates ----
  function templatesSheet() {
    sheet(`<h3>Templates</h3><p class="muted small">Pick a starting point — you can change everything after.</p><div class="crh-tpls">${TEMPLATES.map(([k, l, t, v]) => `<button class="crh-tpl" data-crh-tpl="${k}"><span class="crh-tplv crh-tv-${t === 'layout' ? 'l' + v : t}">${t === 'layout' ? (CELLS[v] || []).map(() => '<i></i>').join('') : t === 'text' ? '<i>Aa</i>' : t === 'slides' ? RI.music : '<i></i><i></i><i></i>'}</span><small>${esc(l)}</small></button>`).join('')}</div>`, (sh, closeSh) => {
      $$('[data-crh-tpl]', sh).forEach(b => b.onclick = () => { const [, , t, v] = TEMPLATES.find(x => x[0] === b.dataset.crhTpl);
        if (t === 'pick') { $('[data-crh-gal]', host)?.click(); closeSh(); return; }
        closeSh();
        if (t === 'layout') { setMode('post'); setLayout(v); }
        else if (t === 'text') textUI(v);
        else if (t === 'slides') soundSheet(() => { toast('Now choose up to 10 photos'); setTimeout(() => { const g = $('[data-crh-gal]', host); if (g) { g.accept = 'image/*'; g.click(); setTimeout(() => { g.accept = 'image/*,video/*'; }, 1500); } }, 50); });
      }); });
  }
  // ---- Text post (like Instagram "Create" / TikTok text) ----
  function textUI(preset = '') {
    stopStream(); let bg = TBG[0], font = 'classic', align = 'center';
    host.innerHTML = `<div class="crh-text" data-crh-textui><header class="cam-top"><button class="cam-icon" data-crh-tback aria-label="Back to camera">${I.x}</button><b class="crh-tt">Text post</b><button class="crh-next" data-crh-tnext>Next</button></header>
      <div class="crh-tstage"><textarea data-crh-ta maxlength="400" rows="5" placeholder="Tap to type…">${esc(preset)}</textarea></div>
      <div class="crh-tbar"><div class="crh-trow">${FONTS.map(([k, l, f]) => `<button class="crh-chip ${k === font ? 'on' : ''}" data-crh-font="${k}" style="font:${f.replace('{s}', 14)}">${esc(l)}</button>`).join('')}</div>
        <div class="crh-trow"><button class="crh-chip crh-al" data-crh-talign aria-label="Text alignment">${RI.align.center}</button>${TBG.map(([k, a, b2]) => `<button class="crh-sw ${k === bg[0] ? 'on' : ''}" data-crh-bg="${k}" aria-label="${k} background" style="background:linear-gradient(135deg,${a},${b2})"></button>`).join('')}</div></div></div>`;
    const box = $('.crh-text', host), ta = $('[data-crh-ta]', host);
    const sty = () => { const n = ta.value.length, size = n < 50 ? 34 : n < 140 ? 26 : 20; box.style.background = `linear-gradient(135deg,${bg[1]},${bg[2]})`;
      ta.style.font = (FONTS.find(f => f[0] === font) || FONTS[0])[2].replace('{s}', size); ta.style.textAlign = align; const light = isLightHex(bg[1]); ta.style.color = light ? '#1A1A1A' : '#fff'; box.classList.toggle('light', light);
      ta.style.textShadow = font === 'neon' ? `0 0 14px ${light ? '#B3134F' : '#fff'}` : 'none'; };
    sty(); setTimeout(() => ta.focus(), 50); ta.oninput = sty;
    $$('[data-crh-font]', host).forEach(b => b.onclick = () => { font = b.dataset.crhFont; $$('[data-crh-font]', host).forEach(x => x.classList.toggle('on', x === b)); sty(); });
    $$('[data-crh-bg]', host).forEach(b => b.onclick = () => { bg = TBG.find(x => x[0] === b.dataset.crhBg); $$('[data-crh-bg]', host).forEach(x => x.classList.toggle('on', x === b)); sty(); });
    $('[data-crh-talign]', host).onclick = e => { align = align === 'center' ? 'left' : align === 'left' ? 'right' : 'center'; e.currentTarget.innerHTML = RI.align[align]; sty(); };
    $('[data-crh-tback]', host).onclick = () => cameraUI();
    $('[data-crh-tnext]', host).onclick = async () => { const text = ta.value.trim(); if (!text) return toast('Type something first');
      const W = 1080, H = kind === 'story' ? 1920 : 1350, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, bg[1]); gr.addColorStop(1, bg[2]); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      const light = isLightHex(bg[1]), ff = (FONTS.find(f => f[0] === font) || FONTS[0])[2], maxW = W * .82; let size = 104, lines = [];
      try { await document.fonts?.ready; } catch {}
      for (; size >= 34; size -= 4) { g.font = ff.replace('{s}', size); lines = [];
        for (const para of text.split('\n')) { let line = ''; for (const w of para.split(/\s+/)) { const tt = line ? line + ' ' + w : w; if (line && g.measureText(tt).width > maxW) { lines.push(line); line = w; } else line = tt; } lines.push(line); }
        if (lines.length * size * 1.3 <= H * .78 && lines.every(l => g.measureText(l).width <= maxW)) break; }
      g.textBaseline = 'middle'; g.textAlign = align; const x = align === 'left' ? (W - maxW) / 2 : align === 'right' ? (W + maxW) / 2 : W / 2, lh = size * 1.3, y0 = H / 2 - (lines.length - 1) * lh / 2;
      g.fillStyle = light ? '#1A1A1A' : '#fff'; if (font === 'neon') { g.shadowColor = light ? '#B3134F' : '#fff'; g.shadowBlur = size * .45; }
      lines.forEach((l, i) => g.fillText(l, x, y0 + i * lh));
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); if (!blob) return toast('Couldn’t create the image');
      await addFiles([new File([blob], 'text.jpg', { type: 'image/jpeg' })], 'text'); };
  }
  // ---- Gallery: Recents grid with multi-select and order numbers (carousel up to 10, or one video) ----
  function pickFlow(files) {
    const valid = files.filter(f => /^(image|video)\//.test(f.type)); if (!valid.length) return toast('Only photos and videos can be posted.');
    if (layout !== 'off') { (async () => { for (const f of valid.filter(f => f.type.startsWith('image/'))) { if (shots.length >= CELLS[layout].length) break; await addShot(f); } })(); return; }
    const picked = valid.map(f => { let r = recent.find(x => sameFile(x.f, f)); if (!r) { r = { f, url: URL.createObjectURL(f) }; } else recent.splice(recent.indexOf(r), 1); return r; });
    recent.unshift(...picked); recent.splice(30).forEach(r => URL.revokeObjectURL(r.url));
    if (valid.length === 1) return addFiles(valid, 'pick'); // one file: straight to the editor; several: order them in the Recents grid
    let multi = true, sel = [];
    for (const r of picked) { const v = r.f.type.startsWith('video/'); if (v) { if (!sel.length) { sel = [r]; break; } continue; } if (sel.some(x => x.f.type.startsWith('video/'))) continue; if (sel.length < 10) sel.push(r); }
    sheet(`<div class="crh-ghead"><h3>Recents</h3><button class="chip on" data-crh-multi>Select multiple</button></div>
      <div class="crh-ggrid"><label class="crh-gadd">${I.plus}<small>Add from phone</small><input type="file" accept="image/*,video/*" multiple hidden data-crh-gmore></label>${recent.map((r, i) => `<button class="crh-gi" data-crh-g="${i}">${r.f.type.startsWith('video/') ? `<video src="${escAttr(r.url)}#t=0.1" muted playsinline preload="metadata"></video><span class="crh-gv">${I.play}</span>` : `<img src="${escAttr(r.url)}" alt="" loading="lazy">`}<i class="crh-gn"></i></button>`).join('')}</div>
      <p class="muted small">Up to 10 photos for a carousel, or one video. Tap in the order you want them shown.</p><button class="btn accent block" data-crh-gnext>Next</button>`, (sh, closeSh) => {
      const paint = () => { $$('[data-crh-g]', sh).forEach(b => { const n = sel.indexOf(recent[+b.dataset.crhG]); b.classList.toggle('on', n >= 0); b.querySelector('.crh-gn').textContent = n >= 0 && multi ? n + 1 : ''; });
        const nb = $('[data-crh-gnext]', sh); nb.textContent = sel.length ? `Next (${sel.length})` : 'Next'; nb.disabled = !sel.length; };
      $('[data-crh-multi]', sh).onclick = e => { multi = !multi; e.currentTarget.classList.toggle('on', multi); if (!multi) sel = sel.slice(0, 1); paint(); };
      $$('[data-crh-g]', sh).forEach(b => b.onclick = () => { const r = recent[+b.dataset.crhG], v = r.f.type.startsWith('video/'), i = sel.indexOf(r);
        if (!multi) { sel = [r]; paint(); closeSh(); addFiles([r.f], 'pick'); return; }
        if (i >= 0) sel.splice(i, 1);
        else if (v) { if (sel.length) toast('A post can have one video, or up to 10 photos.'); sel = [r]; }
        else { if (sel.some(x => x.f.type.startsWith('video/'))) { toast('A post can have one video, or up to 10 photos.'); sel = []; } if (sel.length >= 10) return toast('Up to 10 photos per post.'); sel.push(r); }
        paint(); });
      $('[data-crh-gmore]', sh).onchange = e => { const f = [...e.target.files]; e.target.value = ''; closeSh(); if (f.length) setTimeout(() => pickFlow(f), 300); };
      $('[data-crh-gnext]', sh).onclick = () => { if (!sel.length) return; closeSh(); addFiles(sel.map(r => r.f), 'pick'); };
      paint(); });
  }

  async function addFiles(files, src = 'pick') {
    for (const f of files) {
      if (!/^(image|video)\//.test(f.type)) { toast('Only photos and videos can be posted.'); continue; }
      const isVideo = f.type.startsWith('video/');
      if (isVideo && (items.length || files.length > 1)) { toast('Post one video at a time.'); if (items.length) continue; }
      if (!isVideo && items.some(i => i.video)) { toast('Post one video at a time, or up to 10 photos.'); continue; }
      if (items.length >= 10) { toast('Up to 10 photos per post.'); break; }
      const meta = await readMeta(f);
      if (isVideo && meta.duration && meta.duration > 180000) { URL.revokeObjectURL(meta.url); toast('Videos can be up to 3 minutes.'); continue; }
      const it = { file: f, meta, video: isVideo }; const pre = presetFor(isVideo, src, !items.length); if (pre) it.edit = pre; items.push(it);
      if (pre?.audio?.mute) toast('Your sound is added. Original audio is muted — turn it on in Sound.', 3200);
      if (isVideo) break;
    }
    if (items.length) { stopStream(); const r = await openEditor(items, 0); if (!alive) return; if (!r) { items.forEach(i => URL.revokeObjectURL(i.meta.url)); items = []; cameraUI(); return; } editUI(); }
  }  // Picked up from the phone share sheet (other apps → Shukr).
  if (query?.get('shared') && 'caches' in window) { (async () => { try { const cc = await caches.open('share-inbox'); const keys = await cc.keys(); const fs = [];
    for (const k of keys) { const r = await cc.match(k); const b = await r.blob(); fs.push(new File([b], decodeURIComponent(r.headers.get('X-Name') || 'shared'), { type: b.type })); }
    await Promise.all(keys.map(k => cc.delete(k))); if (fs.length) await addFiles(fs); else if (query.get('text')) toast('Shared links can’t be reposted — save the video to your phone, then share the file to Shukr.'); } catch {} })(); }


  function editUI() {
    const first = items[0];
    host.innerHTML = `<div class="create-edit">
      <header class="cam-top solid"><button class="cam-icon" data-back aria-label="Back to camera">${I.back}</button><b>${kind === 'story' ? 'New story' : 'New post'}</b><span></span></header>
      <div class="create-body">
        <div class="create-preview">${first.video ? `<video src="${escAttr(first.meta.url)}" playsinline muted loop autoplay class="cp-vid"></video>` : `<div class="create-strip">${items.map((it, i) => `<div class="create-thumb" data-ei="${i}"><img src="${escAttr(it.preview || it.meta.url)}" alt="">${items.length > 1 ? `<b class="crh-ord">${i + 1}</b>` : ''}${it.edited ? '<i class="cp-edited">Edited</i>' : ''}<button data-remove="${i}" aria-label="Remove photo">${I.x}</button></div>`).join('')}${items.length < 10 ? `<label class="create-add" aria-label="Add more photos">${I.plus}<input type="file" accept="image/*" multiple hidden data-more></label>` : ''}</div>`}
          <button class="cp-edit" data-reedit>${'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>'} Edit</button>
          ${first.edit?.audio?.sound ? `<span class="create-badge">♪ ${esc(first.edit.audio.sound.title)}</span>` : ''}<span class="create-badge">${first.video ? `${I.play} Video${first.meta.duration ? ' · ' + Math.round(first.meta.duration / 1000) + 's' : ''}` : items.length > 1 ? `${items.length} photos · carousel` : 'Photo'}</span></div>
        <textarea class="create-caption" maxlength="2200" rows="4" placeholder="Write a caption… share a reminder, a lesson, a moment of shukr."></textarea>
        <div class="create-label">Topic</div>
        <div class="chips wrap create-topics">${TOPICS.map(([v, l], i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-topic="${v}">${esc(l)}</button>`).join('')}</div>
        <div class="tag-row"><button type="button" class="opt" id="tagBtn"><span class="e">${I.tag||"@"}</span><div>Tag people<small id="tagList">Nobody tagged</small></div></button></div>
        <div class="seg create-kind"><button data-kind="post" class="${kind === 'post' ? 'on' : ''}">Post to feed</button><button data-kind="story" class="${kind === 'story' ? 'on' : ''}">Story · 24h</button></div>
        <button type="button" class="crp-more-hint crh-mhint" data-crh-mhint ${kind === 'story' ? 'hidden' : ''}>More options: location, audience, poll, schedule ↓</button>${crpPanelHTML(kind)}
        <label class="create-rights"><input type="checkbox" data-rights> <span>This is my own photo/video (or I have permission), and it follows the community guidelines.</span></label>
        <div class="create-progress" hidden><div><i></i></div><span>Uploading…</span></div>
        <p class="err" role="alert"></p>
      </div>
      <footer class="create-foot"><button class="btn ghost" data-back>Retake</button><button class="btn accent" data-post>${I.send || ''} ${kind === 'story' ? 'Share story' : 'Post'}</button></footer>
    </div>`;
    let topic = 'wellbeing';
    crpBind(host);
    crpApplyStickers(items.flatMap(x => (x.edit?.layers || []).map(L => L.meta).filter(Boolean)), host);
    $('[data-crh-mhint]', host).onclick = () => { const b = $('[data-crp]', host); if (b) b.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    $$('.create-kind [data-kind]', host).forEach(b => b.addEventListener('click', () => { const h = $('[data-crh-mhint]', host); if (h) h.hidden = b.dataset.kind === 'story'; }));
    // photo previews with edits baked in; video preview with live filter
    (async () => { for (const it of items) if (!it.video && it.edited) { try { const r = await exportPhoto(it); it.preview && URL.revokeObjectURL(it.preview); it.preview = URL.createObjectURL(r.file); it.exported = r; const im = $(`[data-ei="${items.indexOf(it)}"] img`, host); if (im) im.src = it.preview; } catch {} } })();
    if (first.video && first.edit && first.edit.filter !== 'normal') { const v = $('.cp-vid', host); const fx = FX.build(first.edit.filter, first.edit.strength, first.edit.adjust); v.style.filter = `saturate(${1 + (first.edit.adjust.sat || 0) / 100}) brightness(${1 + (first.edit.adjust.bri || 0) / 200})`; void fx; }
    $('[data-reedit]', host).onclick = async () => { const cap = $('.create-caption', host).value; const r = await openEditor(items, 0); if (r) { items.forEach(i => { i.exported = null; }); editUI(); const c2 = $('.create-caption', host); if (c2) c2.value = cap; } };
    $$('[data-ei]', host).forEach(t => t.querySelector('img').onclick = async () => { const cap = $('.create-caption', host).value; const r = await openEditor(items, +t.dataset.ei); if (r) { items.forEach(i => { i.exported = null; }); editUI(); const c2 = $('.create-caption', host); if (c2) c2.value = cap; } });
    $$('[data-back]', host).forEach(b => b.onclick = () => { items.forEach(i => URL.revokeObjectURL(i.meta.url)); items = []; cameraUI(); });
    $$('[data-topic]', host).forEach(b => b.onclick = () => { topic = b.dataset.topic; $$('[data-topic]', host).forEach(x => x.classList.toggle('on', x === b)); });
    let tags = [];
    $('#tagBtn', host).onclick = () => sheet(`<h3>Tag people</h3><input class="input" id="tq" placeholder="Search username or name" autocomplete="off"><div id="tr"></div><div id="tsel" class="chips wrap" style="margin-top:8px"></div><button class="btn accent block" data-close style="margin-top:10px">Done</button>`, (sh, close) => {
      const sel = () => { $('#tsel', sh).innerHTML = tags.map(t => `<button class="chip on" data-un="${escAttr(t)}">@${esc(t)} ✕</button>`).join(''); $$('[data-un]', sh).forEach(b => b.onclick = () => { tags = tags.filter(x => x !== b.dataset.un); sel(); }); $('#tagList', host).textContent = tags.length ? tags.map(t => '@' + t).join(', ') : 'Nobody tagged'; };
      let t; $('#tq', sh).oninput = e => { clearTimeout(t); t = setTimeout(async () => { const v = e.target.value.trim(); if (!v) { $('#tr', sh).innerHTML = ''; return; } const d = await api('/search/people?q=' + encodeURIComponent(v)).catch(() => ({ users: [] }));
        $('#tr', sh).innerHTML = d.users.slice(0, 8).map(u => `<button class="opt" data-tg="${escAttr(u.username)}"><span class="e">@</span><div>${esc(u.username)}<small>${esc(u.name || '')}</small></div></button>`).join('');
        $$('[data-tg]', sh).forEach(b => b.onclick = () => { if (!tags.includes(b.dataset.tg) && tags.length < 20) tags.push(b.dataset.tg); sel(); }); }, 220); };
      sel(); $('[data-close]', sh).onclick = close; });
    $$('[data-kind]', host).forEach(b => b.onclick = () => { kind = b.dataset.kind; $$('[data-kind]', host).forEach(x => x.classList.toggle('on', x === b)); $('[data-post]', host).innerHTML = `${I.send || ''} ${kind === 'story' ? 'Share story' : 'Post'}`; $('.cam-top b', host).textContent = kind === 'story' ? 'New story' : 'New post'; });
    $$('[data-remove]', host).forEach(b => b.onclick = () => { const [it] = items.splice(+b.dataset.remove, 1); URL.revokeObjectURL(it.meta.url); if (items.length) editUI(); else cameraUI(); });
    const more = $('[data-more]', host); if (more) more.onchange = () => { const files = [...more.files]; more.value = ''; const caption = $('.create-caption', host).value; addFiles(files).then(() => { const c = $('.create-caption', host); if (c) c.value = caption; }); };
    $('[data-post]', host).onclick = async () => {
      const btn = $('[data-post]', host), errEl = $('.err', host), prog = $('.create-progress', host), bar = $('.create-progress i', host), label = $('.create-progress span', host);
      errEl.textContent = '';
      if (!$('[data-rights]', host).checked) { errEl.textContent = 'Please confirm this is your own content.'; return; }
      btn.disabled = true; prog.hidden = false; let wake = null; try { wake = await navigator.wakeLock?.request('screen'); } catch {}
      try {
        const ids = []; let posterId = null; const total = items.length;
        const photoSound = !items[0].video && items[0].edit?.audio?.sound ? items[0].edit.audio : null;
        for (let i = 0; i < total; i++) {
          const it = items[i]; label.textContent = total > 1 ? `Uploading ${i + 1} of ${total}…` : 'Uploading…';
          if (it.video && it.edited) { // server renders the edit
            const r = await exportVideo(it, () => upload(it.file, it.meta, p => { bar.style.width = (60 * p).toFixed(1) + '%'; }), s => { label.textContent = s; if (/Render/.test(s)) bar.style.width = '75%'; });
            ids.push(r.media.id); posterId = r.poster?.id || null; continue; }
          let blob = it.file, meta = it.meta;
          if (!it.video && it.edited) { const r = it.exported || await exportPhoto(it); blob = r.file; meta = r.meta; }
          else if (!it.video) blob = await shrinkImage(it.file, it.meta);
          const m = it.video && it.uploaded ? it.uploaded : await upload(blob, meta, p => { bar.style.width = ((photoSound ? 60 : 100) * (i + p) / total).toFixed(1) + '%'; });
          ids.push(m.id);
          if (it.video && it.meta.poster) { try { posterId = (await upload(new File([it.meta.poster], 'poster.jpg', { type: 'image/jpeg' }), {})).id; } catch {} }
        }
        if (photoSound) { label.textContent = 'Adding your sound…'; bar.style.width = '70%';
          const r = await renderJob('/video/photos', { mediaIds: ids, sound: photoSound.sound, nasheedId: photoSound.nasheedId, volume: photoSound.music }, st => { label.textContent = st.replace('your edit', 'your video'); });
          ids.length = 0; ids.push(r.media.id); posterId = r.poster?.id || null; }
        label.textContent = 'Publishing…'; bar.style.width = '100%';
        const caption = $('.create-caption', host).value.trim();
        const r = await api('/social/posts', { body: { mediaIds: ids, posterId, caption, topic, kind, tags, rightsConfirmed: true } });
        if (kind !== 'story') { try { await crpAfterPost(r.publication.id); } catch (e2) { toast('Posted, but some options didn’t save: ' + e2.message, 4000); } }
        toast(kind === 'story' ? 'Story shared' : 'Posted!');
        go(kind === 'story' ? '/stories' : '/fyp?post=' + encodeURIComponent(r.publication.id));
      } catch (e) { errEl.textContent = e.message; btn.disabled = false; prog.hidden = true; bar.style.width = '0'; }
      finally { try { wake?.release(); } catch {} }
    };
  }
  if (mode === 'text') { mode = 'post'; textUI(); } else cameraUI();
}
