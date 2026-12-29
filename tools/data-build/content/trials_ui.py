import subprocess
R = '/opt/data/projects/shukr/'
f = R + 'public/js/features/knowledge-plus.js'; s = open(f).read()
# 1) Seerah page: add a "Trials" entry card at the top
old = "      <div class=\"chips\"><button class=\"chip ${era === 'all' ? 'on' : ''}\" data-era=\"all\">All</button>"
assert old in s
s = s.replace(old, """      ${D.trials ? `<a class="sr-trials-cta" href="#/seerah/trials"><span class="sr-tic">${I.heart}</span><span class="grow"><b>His trials ﷺ</b><small>Orphaned, bereaved, stoned, starved — and still mercy to all. ${D.trials.groups.reduce((n, g) => n + g.items.length, 0)} authentic accounts.</small></span>${I.fwd || '›'}</a>` : ''}
      <div class="chips"><button class="chip ${era === 'all' ? 'on' : ''}" data-era="all">All</button>""", 1)
# 2) Trials view + route
s = s.replace("export const routes = [", r'''export async function viewTrials() {
  const p = shell('His trials ﷺ', { back: '/seerah' });
  p.innerHTML = loadingHTML();
  const D = await loadJSON('/data/kp-seerah.json'); const T = D.trials;
  let tab = 'all', open = null;
  const paint = () => {
    const groups = T.groups.filter(g => tab === 'all' || g.id === tab);
    p.innerHTML = `
    <div class="sr-hero"><small>The life of the best of creation</small><h2>He was tested more than anyone</h2><p>${esc(T.intro)}</p></div>
    <div class="sr-stats">${T.stats.map(([n, l]) => `<div><b>${esc(n)}</b><small>${esc(l)}</small></div>`).join('')}</div>
    <div class="chips sr-tabs"><button class="chip ${tab === 'all' ? 'on' : ''}" data-tb="all">All trials</button>${T.groups.map(g => `<button class="chip ${tab === g.id ? 'on' : ''}" data-tb="${g.id}">${esc(g.title)}</button>`).join('')}</div>
    ${groups.map(g => `<h3 class="sr-gh">${I[g.icon] || I.star} ${esc(g.title)}</h3><div class="sr-tl">${g.items.map((x, i) => { const k = g.id + i; return `
      <div class="sr-it ${open === k ? 'open' : ''}"><i></i><button class="sr-ih" data-it="${k}"><span class="sr-age">${esc(x.age)}</span><b>${esc(x.t)}</b></button>
        <div class="sr-ib"><p>${esc(x.s)}</p><div class="sr-you"><span>Compare</span>${esc(x.you)}</div><div class="sr-src">${I.book} ${esc(x.src)}</div></div></div>`; }).join('')}</div>`).join('')}
    <div class="sr-card sr-deeds"><h3>${I.star} And yet — his character</h3>${T.deeds.map(([h, t]) => `<div class="sr-d"><b>${esc(h)}</b><p>${esc(t)}</p></div>`).join('')}</div>
    <div class="sr-card sr-forus"><h3>${I.heart} What he did for you</h3>${T.forus.map(([h, t]) => `<div class="sr-d"><b>${esc(h)}</b><p>${esc(t)}</p></div>`).join('')}</div>
    <div class="sr-reflect"><p>${esc(T.reflect)}</p><button class="btn accent block" id="srSal">ﷺ Send salawat now</button><button class="btn ghost block" id="srAsk" style="margin-top:8px">${I.chat} Ask Alim about his patience</button></div>
    <p class="faint small" style="text-align:center;margin:12px 0 24px">Sources: Sahih al-Bukhari, Sahih Muslim, Jamiʿ at-Tirmidhi, Sunan Ibn Majah (standard sunnah.com numbering), the Qur’an, and the classical seerah of Ibn Hisham, Ibn Saʿd and Ibn Kathir.</p>`;
    $$('[data-tb]', p).forEach(b => b.onclick = () => { tab = b.dataset.tb; open = null; paint(); });
    $$('[data-it]', p).forEach(b => b.onclick = () => { open = open === b.dataset.it ? null : b.dataset.it; paint(); const el = $(`[data-it="${b.dataset.it}"]`, p); el && el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
    $('#srSal', p).onclick = () => { try { location.hash = '#/dhikr?phrase=salawat'; } catch {} };
    $('#srAsk', p).onclick = () => askAlim('How did the Prophet ﷺ stay patient through losing his parents, his wife Khadijah, his uncle and six of his children? What can I learn for my own grief?');
  };
  paint();
}

export const routes = [
  [/^\/seerah\/trials$/, () => viewTrials(), 'seerah'],''', 1)
open(f, 'w').write(s)
# menu submenu
c = R + 'public/js/core.js'; v = open(c).read()
if "'/seerah/trials'" not in v:
    import re
    m = re.search(r"\['/seerah', '[^']*', '[^']*', 'seerah'\]", v)
    if m: v = v.replace(m.group(0), m.group(0) + ", ['/seerah/trials', 'His trials ﷺ', 'heart', 'seerah']", 1); open(c, 'w').write(v); print('menu added')
    else: print('menu entry not found')
open(R + 'public/styles.css', 'a').write("""
/* ===== Seerah: trials ===== */
.sr-trials-cta{display:flex;align-items:center;gap:12px;padding:14px;margin:0 0 12px;border-radius:20px;text-decoration:none;color:#fff;background:linear-gradient(140deg,#1E3A5F,#0F766E);box-shadow:0 12px 26px -14px #0F766E}
.sr-trials-cta b{display:block;font-size:16px}.sr-trials-cta small{display:block;font-size:12.5px;opacity:.85;line-height:1.35}.sr-trials-cta>svg{width:18px;opacity:.8}
.sr-tic{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:rgba(255,255,255,.16);flex:none}.sr-tic svg{width:22px;height:22px}
.sr-hero{border-radius:24px;padding:20px 18px;color:#fff;background:radial-gradient(circle at 85% 10%,rgba(255,255,255,.18),transparent 45%),linear-gradient(150deg,#0B1F33,#1E3A5F 55%,#0F766E);margin-bottom:12px}
.sr-hero small{font-size:11.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;opacity:.75}.sr-hero h2{font:800 24px var(--display,inherit);margin:4px 0 8px;line-height:1.15}.sr-hero p{font-size:14px;line-height:1.55;margin:0;opacity:.92}
.sr-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:12px}.sr-stats>div{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:10px 8px;text-align:center}
.sr-stats b{display:block;font:800 22px var(--display,inherit);color:#0F766E}.sr-stats small{display:block;font-size:11px;line-height:1.3;color:var(--text-3)}
.sr-tabs{margin-bottom:6px}.sr-gh{display:flex;align-items:center;gap:8px;margin:16px 0 8px;font-size:17px}.sr-gh svg{width:20px;height:20px;color:#0F766E}
.sr-tl{position:relative;padding-left:18px}.sr-tl::before{content:'';position:absolute;left:5px;top:6px;bottom:6px;width:2px;background:linear-gradient(#0F766E,color-mix(in srgb,#0F766E 20%,transparent))}
.sr-it{position:relative;margin-bottom:8px;background:var(--surface);border:1px solid var(--border);border-radius:16px}.sr-it>i{position:absolute;left:-18px;top:16px;width:12px;height:12px;border-radius:50%;background:var(--bg);border:3px solid #0F766E}
.sr-ih{display:block;width:100%;text-align:left;border:0;background:none;padding:12px 14px;color:var(--text)}.sr-age{display:block;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:#0F766E}.sr-ih b{font-size:15px;line-height:1.3}
.sr-ib{display:none;padding:0 14px 14px}.sr-it.open .sr-ib{display:block}.sr-it.open{border-color:#0F766E;box-shadow:0 8px 20px -14px #0F766E}
.sr-ib p{margin:0 0 10px;font-size:14.5px;line-height:1.6}.sr-you{padding:10px 12px;border-radius:12px;background:color-mix(in srgb,#F59E0B 14%,transparent);font-size:13.5px;line-height:1.45;margin-bottom:8px}
.sr-you span{display:block;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:#B45309;margin-bottom:2px}.sr-src{display:flex;gap:6px;align-items:center;font-size:12px;color:var(--text-3)}.sr-src svg{width:14px;flex:none}
.sr-card{background:var(--surface);border:1px solid var(--border);border-radius:20px;padding:14px;margin-top:14px}.sr-card h3{display:flex;gap:8px;align-items:center;margin:0 0 6px;font-size:16.5px}.sr-card h3 svg{width:19px;color:#0F766E}
.sr-forus{background:linear-gradient(160deg,color-mix(in srgb,#0F766E 10%,var(--surface)),var(--surface))}
.sr-d{padding:9px 0;border-top:1px solid var(--border)}.sr-d b{font-size:14.5px}.sr-d p{margin:3px 0 0;font-size:13.5px;line-height:1.5;color:var(--text-2)}
.sr-reflect{margin-top:14px;padding:16px;border-radius:20px;background:var(--surface-2);text-align:center}.sr-reflect p{font-size:14.5px;line-height:1.55;margin:0 0 12px;font-style:italic}
""")
print(subprocess.run(['bash', '-c', f'cd {R} && node --check public/js/features/knowledge-plus.js && grep -c "seerah/trials" public/js/core.js && bash build.sh | head -1'], capture_output=True, text=True))
