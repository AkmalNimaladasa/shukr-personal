import subprocess
R = '/opt/data/projects/shukr/'
f = R + 'public/js/features/worship-plus.js'; s = open(f).read()
old = "    <div class=\"card\"><h3>Words of istighfar</h3>"
assert old in s and 'ist-gem' not in s
s = s.replace(old, """    ${gemHTML(data.gem, AR, EN)}
    <div class="card"><h3>Words of istighfar</h3>""", 1)
s = s.replace("    <div class=\"card\"><h3>What istighfar opens up</h3>${benefits}</div>\n", "", 1)
old2 = "  const paintPhrase = () =>"
assert old2 in s
s = s.replace(old2, """  bindGem(p, data, id => { s.phrase = id; api('/worship-plus/istighfar', { body: { phrase: id } }).catch(() => {}); paintPhrase(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  const paintPhrase = () =>""", 1)
s += r'''

// ===== Istighfar & Tahajjud secrets — the gem of Shukr (Qur'an + sahih hadith; weak narrations labelled) =====
function gemHTML(G, AR, EN) {
  if (!G) return '';
  const day = new Date().toISOString().slice(0, 10), done = LS.get('ist.plan.' + day, {});
  const n = G.plan.filter(x => done[x.id]).length;
  const ay = b => `<div class="ar ist-ar" lang="ar">${b.a.map(a => esc(AR[b.s - 1][a - 1]) + ` ﴿${a.toLocaleString('ar-EG')}﴾`).join(' ')}</div><p class="ist-en">${b.a.map(a => esc(EN[b.s - 1][a - 1])).join(' ')}</p><div class="ist-ref">Qur’an ${b.s}:${b.a[0]}${b.a.length > 1 ? '–' + b.a[b.a.length - 1] : ''}</div>`;
  return `<section class="ist-gem">
    <div class="ist-hero"><div class="ist-gemic">${I.gem || I.sparkle}</div><small>The gem of Shukr</small><h2>Istighfar & Tahajjud secrets</h2>
      <p>“Ask your Lord for forgiveness… He will send rain upon you in abundance, give you wealth and children, and give you gardens and rivers.”</p><span>Nuh 71:10–12</span></div>
    <div class="ist-card"><h3>${I.calendar || I.check} Today’s istighfar plan <b class="ist-n" id="istN">${n}/${G.plan.length}</b></h3>
      <div class="ist-pbar"><i id="istBar" style="width:${n / G.plan.length * 100}%"></i></div>
      ${G.plan.map(x => `<label class="ist-step ${done[x.id] ? 'on' : ''}"><input type="checkbox" data-ip="${x.id}" ${done[x.id] ? 'checked' : ''}><span class="ist-chk">${I.check}</span><span class="grow"><small>${esc(x.time)}</small><b>${esc(x.what)}</b><em>${esc(x.why)}</em></span><button class="ist-use" data-use="${x.formula}" type="button">Use</button></label>`).join('')}
      <p class="ist-tip">Minimum that works: <b>100 a day</b>, like the Prophet ﷺ. Ambitious: 1,000 a day spread across your day. Best time: <b>sahar</b> — the last hour before Fajr.</p></div>
    <div class="ist-card"><h3>${I.quran || I.book} What the Qur’an promises</h3>${G.promise.map((b, i) => `<details class="ist-d" ${i === 0 ? 'open' : ''}><summary>${esc(b.head)}</summary>${ay(b)}<p class="ist-note">${esc(b.note)}</p></details>`).join('')}</div>
    <div class="ist-card"><h3>${I.moon} Tahajjud — the hidden door</h3>${G.tahajjud.map(([h, t]) => `<div class="ist-row"><b>${esc(h)}</b><p>${esc(t)}</p></div>`).join('')}
      <button class="btn accent block" id="istTah" style="margin-top:10px">${I.bell || I.clock} Calculate tonight’s last third</button><div id="istTahOut"></div></div>
    <div class="ist-card"><h3>${I.key || I.check} How to make it work — 5 conditions</h3>${G.conditions.map(([h, t], i) => `<div class="ist-cond"><span>${i + 1}</span><div><b>${esc(h)}</b><p>${esc(t)}</p></div></div>`).join('')}</div>
    <div class="ist-card"><h3>${I.users} The early Muslims knew</h3>${G.salaf.map(x => `<blockquote class="ist-q"><b>${esc(x.who)}</b><p>${esc(x.text)}</p><small>${esc(x.src)}</small></blockquote>`).join('')}</div>
    <div class="ist-card"><h3>${I.star} From the Prophet ﷺ</h3>${G.hadith.map(([t, r]) => `<div class="ist-h"><p>${esc(t)}</p><small>${esc(r)}</small></div>`).join('')}</div>
    <div class="ist-honest"><b>${I.info || 'ⓘ'} Honest note</b><p>${esc(G.honesty)}</p></div>
  </section>`;
}
function bindGem(p, data, usePhrase) {
  const G = data.gem; if (!G) return;
  const day = new Date().toISOString().slice(0, 10), key = 'ist.plan.' + day;
  $$('[data-ip]', p).forEach(c => c.onchange = () => { const d = LS.get(key, {}); d[c.dataset.ip] = c.checked; LS.set(key, d); c.closest('.ist-step').classList.toggle('on', c.checked);
    const n = G.plan.filter(x => d[x.id]).length; $('#istN', p).textContent = `${n}/${G.plan.length}`; $('#istBar', p).style.width = n / G.plan.length * 100 + '%';
    if (c.checked) vibrate(12); if (n === G.plan.length) toast('MashaAllah — full istighfar plan done today 🤍'); });
  $$('[data-use]', p).forEach(b => b.onclick = e => { e.preventDefault(); usePhrase(b.dataset.use); toast('Counter set to this phrase'); });
  const tb = $('#istTah', p); if (tb) tb.onclick = async () => {
    const out = $('#istTahOut', p); out.innerHTML = '<p class="faint small">Calculating…</p>';
    try { const t = await api('/prayer/times'); const tm = t.times || t; const toMin = v => { const m = String(v || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
      const mg = toMin(tm.maghrib || tm.Maghrib), fj = toMin(tm.fajr || tm.Fajr); if (mg == null || fj == null) throw new Error('no times');
      const night = (fj + 1440 - mg) % 1440, start = (mg + Math.round(night * 2 / 3)) % 1440, f = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      out.innerHTML = `<div class="ist-tah"><div><small>Last third starts</small><b>${f(start)}</b></div><div><small>Fajr</small><b>${f(fj)}</b></div><div><small>Night length</small><b>${Math.floor(night / 60)}h ${night % 60}m</b></div></div><p class="faint small">Set an alarm for ${f(start)}. Pray 2 + 2 rakʿat and Witr, then istighfar until Fajr.</p>`;
    } catch { out.innerHTML = '<p class="faint small">Set your location in Settings to calculate prayer times.</p>'; } };
}
'''
open(f, 'w').write(s)
css = R + 'public/styles.css'
open(css, 'a').write("""
/* ===== Istighfar gem ===== */
.ist-gem{display:grid;gap:12px;margin:4px 0 14px}
.ist-hero{position:relative;overflow:hidden;border-radius:26px;padding:22px 18px 18px;text-align:center;color:#2B1A00;
  background:radial-gradient(circle at 20% 0%,#FFF3C4,transparent 55%),linear-gradient(150deg,#FDE68A,#F5B301 45%,#D97706);box-shadow:0 16px 36px -16px #D97706}
.ist-hero::after{content:'';position:absolute;inset:0;background:linear-gradient(120deg,transparent 35%,rgba(255,255,255,.45) 50%,transparent 65%);transform:translateX(-100%);animation:istsh 4.5s infinite}
@keyframes istsh{60%,100%{transform:translateX(100%)}}
.ist-gemic{width:54px;height:54px;margin:0 auto 6px;border-radius:18px;display:grid;place-items:center;background:#1F1300;color:#FDE68A;box-shadow:0 0 0 4px rgba(255,255,255,.35)}.ist-gemic svg{width:28px;height:28px}
.ist-hero small{font-size:11.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;opacity:.75}.ist-hero h2{font:800 25px var(--display,inherit);margin:2px 0 8px}
.ist-hero p{font-size:15px;line-height:1.5;margin:0 0 6px;font-style:italic}.ist-hero span{font-size:12px;font-weight:800;opacity:.75}
.ist-card{background:var(--surface);border:1px solid color-mix(in srgb,#F5B301 35%,var(--border));border-radius:20px;padding:14px}
.ist-card h3{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:16.5px}.ist-card h3 svg{width:19px;height:19px;color:#D97706}.ist-n{margin-left:auto;font-size:13px;color:#D97706}
.ist-pbar{height:8px;border-radius:99px;background:var(--surface-2);overflow:hidden;margin-bottom:10px}.ist-pbar i{display:block;height:100%;background:linear-gradient(90deg,#F5B301,#D97706);border-radius:99px;transition:width .4s}
.ist-step{display:flex;gap:10px;align-items:flex-start;padding:10px 4px;border-top:1px solid var(--border);cursor:pointer}.ist-step input{display:none}
.ist-chk{width:24px;height:24px;border-radius:8px;border:2px solid var(--border);display:grid;place-items:center;color:transparent;flex:none;margin-top:2px}.ist-chk svg{width:15px}
.ist-step.on .ist-chk{background:#D97706;border-color:#D97706;color:#fff}.ist-step.on b{text-decoration:line-through;opacity:.6}
.ist-step small{display:block;font-size:11px;font-weight:800;color:#D97706;text-transform:uppercase;letter-spacing:.05em}.ist-step b{display:block;font-size:14.5px}.ist-step em{display:block;font-style:normal;font-size:12.5px;color:var(--text-3);line-height:1.4;margin-top:2px}
.ist-use{border:1px solid var(--border);background:var(--surface-2);border-radius:99px;padding:4px 10px;font-size:12px;font-weight:700;color:var(--text);flex:none}
.ist-tip{margin:10px 0 0;padding:10px;border-radius:12px;background:color-mix(in srgb,#FDE68A 30%,transparent);font-size:13px;line-height:1.45}
.ist-d{border-top:1px solid var(--border);padding:8px 0}.ist-d summary{font-weight:700;cursor:pointer;font-size:14.5px;list-style:none}.ist-d summary::before{content:'＋ ';color:#D97706}.ist-d[open] summary::before{content:'－ '}
.ist-ar{font-family:'Amiri Quran','Amiri',serif;direction:rtl;text-align:center;font-size:22px;line-height:2.1;margin:8px 0}.ist-en{font-size:14px;line-height:1.5;margin:0}.ist-ref{font-size:12px;color:var(--text-3);margin-top:4px}.ist-note{font-size:13px;color:var(--text-2);margin:6px 0 0;padding-left:10px;border-left:3px solid #F5B301}
.ist-row{padding:8px 0;border-top:1px solid var(--border)}.ist-row b{font-size:14px}.ist-row p{margin:2px 0 0;font-size:13.5px;line-height:1.45;color:var(--text-2)}
.ist-tah{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}.ist-tah>div{background:var(--surface-2);border-radius:14px;padding:10px 6px;text-align:center}.ist-tah small{display:block;font-size:11px;color:var(--text-3)}.ist-tah b{font:800 18px var(--display,inherit)}
.ist-cond{display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--border)}.ist-cond>span{width:26px;height:26px;border-radius:50%;background:#1F1300;color:#FDE68A;display:grid;place-items:center;font-weight:800;font-size:13px;flex:none}.ist-cond p{margin:2px 0 0;font-size:13px;color:var(--text-2);line-height:1.45}
.ist-q{margin:0 0 10px;padding:10px 12px;border-radius:14px;background:var(--surface-2);border-left:4px solid #F5B301}.ist-q p{margin:4px 0;font-size:13.5px;line-height:1.5}.ist-q small{color:var(--text-3);font-size:11.5px}
.ist-h{padding:8px 0;border-top:1px solid var(--border)}.ist-h p{margin:0;font-size:14px;line-height:1.5;font-style:italic}.ist-h small{color:#D97706;font-weight:700;font-size:12px}
.ist-honest{padding:12px 14px;border-radius:16px;background:var(--surface-2);font-size:12.5px;line-height:1.5;color:var(--text-2)}.ist-honest b{display:flex;align-items:center;gap:6px;color:var(--text)}.ist-honest b svg{width:15px}.ist-honest p{margin:4px 0 0}
""")
print(subprocess.run(['bash', '-c', f'cd {R} && node --check public/js/features/worship-plus.js && grep -n "^import" public/js/features/worship-plus.js | cut -c1-200 && grep -n "app.get(\\x27/api/prayer/times\\|/api/prayer/times\\|/api/prayertimes\\|app.get(\\x27/api/prayers\\x27" server.js lib/*.js | head -3 | cut -c1-120'], capture_output=True, text=True))
