// Connectors+ : creative free integrations (no OAuth reviews, no paid APIs).
//  1. Personal API key  -> Siri Shortcuts, Android Tasker, Zapier/Make/IFTTT/n8n, Home Assistant, Alexa routines
//       GET  /x/v1/today            (times, next prayer, hijri, what you've logged)
//       POST /x/v1/prayer {prayer,status?}   POST /x/v1/dhikr {phrase,count}   POST /x/v1/journal {text}
//  2. Outgoing webhooks -> Discord / Slack / Home Assistant / any https URL: prayer-time alerts + daily ayah
//  3. Live widget + TV "masjid display" pages (iframe-able, for Notion, smart displays, mosque screens, OBS)
//  4. Prayer-card SVG image (Notion, email signatures, READMEs)
//  5. Google Sheets / Excel live CSV (=IMPORTDATA) of prayers, dhikr, journal
//  6. Public RSS: daily ayah + hadith (Feedly, Slack/Discord RSS bots, newsletters)
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const fs = require('fs');
const path = require('path');
const { hijriOf } = require('./connectors.js')._test;

const PR = [['fajr', 'Fajr'], ['dhuhr', 'Dhuhr'], ['asr', 'Asr'], ['maghrib', 'Maghrib'], ['isha', 'Isha']];
const HMON = ['Muharram', 'Safar', 'Rabi‘ al-Awwal', 'Rabi‘ al-Thani', 'Jumada al-Ula', 'Jumada al-Akhirah', 'Rajab', 'Sha‘ban', 'Ramadan', 'Shawwal', 'Dhu al-Qa‘dah', 'Dhu al-Hijjah'];
const DHIKR_OK = /^[a-z_]{2,30}$/;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const xml = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
let AYAT = [], HADITH = [];
try { AYAT = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/data/ayat.json'), 'utf8')); } catch {}
try { HADITH = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/data/hadith40.json'), 'utf8')).nawawi || []; } catch {}
const dayIndex = day => Math.floor(Date.parse(day + 'T00:00:00Z') / 864e5);
const ayahFor = day => AYAT.length ? AYAT[dayIndex(day) % AYAT.length] : null;
const hadithFor = day => HADITH.length ? HADITH[dayIndex(day) % HADITH.length] : null;

// SSRF guard for outgoing webhooks: https only, public IPs only.
const privateIp = ip => { if (net.isIPv6(ip)) return /^(::1|fc|fd|fe80|::ffff:(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.))/i.test(ip) || ip === '::';
  const [a, b] = ip.split('.').map(Number); return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; };
async function safeUrl(u) {
  let x; try { x = new URL(u); } catch { return 'That isn’t a valid link.'; }
  if (x.protocol !== 'https:') return 'The link must start with https://';
  if (x.username || x.password) return 'Links with passwords aren’t allowed.';
  try { const addrs = await dns.lookup(x.hostname, { all: true }); if (!addrs.length || addrs.some(a => privateIp(a.address))) return 'That address isn’t reachable from the internet.'; } catch { return 'We couldn’t find that address.'; }
  return null;
}
const kindOf = u => /discord(app)?\.com\/api\/webhooks\//.test(u) ? 'discord' : /hooks\.slack\.com\//.test(u) ? 'slack' : 'json';

module.exports = function (ctx) {
  const { app, q, auth, wrap } = ctx;
  let ready;
  const ensure = () => ready ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS cn_tokens (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, token TEXT UNIQUE NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`);
    await q(`CREATE TABLE IF NOT EXISTS cnx_keys (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, key_hash TEXT UNIQUE NOT NULL, prefix TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), last_used TIMESTAMPTZ)`);
    await q(`CREATE TABLE IF NOT EXISTS cnx_hooks (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, url TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', prayers BOOLEAN NOT NULL DEFAULT true, ayah BOOLEAN NOT NULL DEFAULT true, fails INT NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ DEFAULT now())`);
    await q(`CREATE TABLE IF NOT EXISTS cnx_sent (hook_id INT, key TEXT, PRIMARY KEY(hook_id, key))`);
  })().catch(e => { ready = null; throw e; });
  const base = req => (process.env.APP_PUBLIC_URL || `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.get('host')}`).replace(/\/$/, '');
  const settingsOf = row => ({ ...(ctx.defaultSettings ? ctx.defaultSettings() : {}), ...(row.settings || {}) });
  const fmtT = (d, tz) => { try { return new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz || 'UTC' }); } catch { return new Date(d).toISOString().slice(11, 16); } };
  async function todayFor(row) {
    const s = settingsOf(row); const user = { id: row.id, settings: s };
    const day = ctx.todayFor(user); const tomorrow = ctx.addDays(day, 1);
    const t = s.lat != null ? await ctx.prayerTimesFor(s, day).catch(() => null) : null;
    const t2 = s.lat != null ? await ctx.prayerTimesFor(s, tomorrow).catch(() => null) : null;
    const now = Date.now(); let next = null;
    if (t) for (const [k, n] of PR) if (t[k] && new Date(t[k]).getTime() > now) { next = { key: k, name: n, at: new Date(t[k]).toISOString() }; break; }
    if (!next && t2?.fajr) next = { key: 'fajr', name: 'Fajr', at: new Date(t2.fajr).toISOString(), tomorrow: true };
    const h = hijriOf(day, +s.hijriAdjust || 0);
    const logged = (await q(`SELECT prayer,status FROM prayer_logs WHERE user_id=$1 AND day=$2`, [row.id, day]).catch(() => ({ rows: [] }))).rows;
    return { day, city: s.city || null, timezone: s.tz || 'UTC', hijri: { day: h.d, month: h.m, monthName: HMON[h.m - 1], year: h.y, text: `${h.d} ${HMON[h.m - 1]} ${h.y} AH` },
      times: t ? Object.fromEntries([...PR.map(([k]) => k), 'sunrise'].filter(k => t[k]).map(k => [k, fmtT(t[k], s.tz)])) : null,
      timesIso: t ? Object.fromEntries([...PR.map(([k]) => k), 'sunrise'].filter(k => t[k]).map(k => [k, new Date(t[k]).toISOString()])) : null,
      next: next ? { ...next, local: fmtT(next.at, s.tz), inMinutes: Math.max(0, Math.round((Date.parse(next.at) - now) / 60000)) } : null,
      logged: Object.fromEntries(logged.map(r => [r.prayer, r.status])), prayedCount: logged.filter(r => ['ontime', 'jamaah', 'late'].includes(r.status)).length,
      ayah: ayahFor(day) && { ref: ayahFor(day).ref, text: ayahFor(day).en, arabic: ayahFor(day).ar } };
  }
  const byToken = async tok => { if (!/^[\w-]{20,40}$/.test(tok || '')) return null; await ensure(); return (await q('SELECT u.id,u.settings FROM cn_tokens t JOIN users u ON u.id=t.user_id WHERE t.token=$1', [tok])).rows[0] || null; };
  const hits = new Map(); const limited = (req, max = 60) => { const k = req.ip + req.path.slice(0, 12); const now = Date.now(); const a = (hits.get(k) || []).filter(t => now - t < 60000); a.push(now); hits.set(k, a); return a.length > max; };
  setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some(t => now - t < 60000)) hits.delete(k); }, 300000).unref?.();

  // ---------- 1. Personal API key ----------
  async function byKey(req) {
    const h = String(req.headers.authorization || ''); const k = h.startsWith('Bearer ') ? h.slice(7).trim() : String(req.query.key || '');
    if (!/^shk_[\w-]{20,60}$/.test(k)) return null; await ensure();
    const r = (await q('SELECT u.id,u.settings FROM cnx_keys k JOIN users u ON u.id=k.user_id WHERE k.key_hash=$1', [sha(k)])).rows[0];
    if (r) q('UPDATE cnx_keys SET last_used=now() WHERE user_id=$1', [r.id]).catch(() => {});
    return r || null;
  }
  const xapi = fn => wrap(async (req, res) => { res.set('Cache-Control', 'no-store'); if (limited(req, 30)) return res.status(429).json({ error: 'Too many requests' }); const u = await byKey(req); if (!u) return res.status(401).json({ error: 'Missing or invalid API key. Create one in Shukr → Connectors.' }); return fn(req, res, u); });
  app.get('/x/v1/today', xapi(async (req, res, u) => res.json(await todayFor(u))));
  app.get('/x/v1/next', xapi(async (req, res, u) => { const t = await todayFor(u); res.type('text/plain').send(t.next ? `${t.next.name} is at ${t.next.local}${t.next.tomorrow ? ' tomorrow' : ''} — in ${t.next.inMinutes} minutes.` : 'Set your location in Shukr to get prayer times.'); }));
  app.post('/x/v1/prayer', xapi(async (req, res, u) => {
    const prayer = String(req.body?.prayer || req.query.prayer || '').toLowerCase(); const status = String(req.body?.status || req.query.status || 'ontime');
    if (!PR.some(([k]) => k === prayer)) return res.status(400).json({ error: 'prayer must be fajr, dhuhr, asr, maghrib or isha' });
    if (!['ontime', 'jamaah', 'late'].includes(status)) return res.status(400).json({ error: 'status must be ontime, jamaah or late' });
    const day = ctx.todayFor({ id: u.id, settings: settingsOf(u) });
    await q(`INSERT INTO prayer_logs(user_id,day,prayer,status) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,day,prayer) DO UPDATE SET status=$4`, [u.id, day, prayer, status]);
    const t = await todayFor(u); res.json({ ok: true, message: `${prayer[0].toUpperCase() + prayer.slice(1)} logged. ${t.prayedCount} of 5 today — may Allah accept it.`, prayedCount: t.prayedCount });
  }));
  app.post('/x/v1/dhikr', xapi(async (req, res, u) => {
    const phrase = String(req.body?.phrase || req.query.phrase || 'subhanallah').toLowerCase(); const n = Math.min(10000, Math.max(1, parseInt(req.body?.count ?? req.query.count ?? 1, 10) || 1));
    if (!DHIKR_OK.test(phrase)) return res.status(400).json({ error: 'phrase must be a short key like subhanallah, alhamdulillah, allahuakbar, astaghfirullah' });
    const day = ctx.todayFor({ id: u.id, settings: settingsOf(u) });
    const r = await q(`INSERT INTO dhikr_logs(user_id,day,phrase,count) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,day,phrase) DO UPDATE SET count=dhikr_logs.count+$4 RETURNING count`, [u.id, day, phrase, n]);
    res.json({ ok: true, phrase, today: r.rows[0].count });
  }));
  app.post('/x/v1/journal', xapi(async (req, res, u) => {
    const text = String(req.body?.text || '').replace(/[\u0000-\u0008]/g, '').trim().slice(0, 4000); if (text.length < 2) return res.status(400).json({ error: 'text is required' });
    const day = ctx.todayFor({ id: u.id, settings: settingsOf(u) });
    const r = await q(`INSERT INTO entries(user_id,day,text,kind) VALUES($1,$2,$3,'gratitude') RETURNING id`, [u.id, day, text]);
    res.json({ ok: true, id: r.rows[0].id, message: 'Saved to your gratitude journal. Alhamdulillah.' });
  }));
  app.get('/api/connectors/key', auth, wrap(async (req, res) => { await ensure(); const r = (await q('SELECT prefix,created_at,last_used FROM cnx_keys WHERE user_id=$1', [req.user.id])).rows[0]; res.json({ key: r || null }); }));
  app.post('/api/connectors/key', auth, wrap(async (req, res) => { await ensure(); const key = 'shk_' + crypto.randomBytes(24).toString('base64url');
    await q('INSERT INTO cnx_keys(user_id,key_hash,prefix) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET key_hash=$2,prefix=$3,created_at=now(),last_used=NULL', [req.user.id, sha(key), key.slice(0, 10)]);
    res.json({ key, base: base(req) }); }));
  app.delete('/api/connectors/key', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM cnx_keys WHERE user_id=$1', [req.user.id]); res.json({ ok: true }); }));

  // ---------- 2. Outgoing webhooks (Discord / Slack / JSON) ----------
  app.get('/api/connectors/hooks', auth, wrap(async (req, res) => { await ensure();
    res.json({ hooks: (await q('SELECT id,kind,label,prayers,ayah,active,fails,url FROM cnx_hooks WHERE user_id=$1 ORDER BY id', [req.user.id])).rows.map(h => ({ ...h, url: h.url.replace(/(webhooks\/\d+\/|services\/)[^/]+.*$/, '$1••••') })) }); }));
  app.post('/api/connectors/hooks', auth, wrap(async (req, res) => { await ensure();
    const url = String(req.body?.url || '').trim().slice(0, 500); const label = String(req.body?.label || '').replace(/[<>]/g, '').slice(0, 40);
    const n = (await q('SELECT count(*)::int n FROM cnx_hooks WHERE user_id=$1', [req.user.id])).rows[0].n; if (n >= 5) return res.status(400).json({ error: 'You can connect up to 5 places.' });
    const bad = await safeUrl(url); if (bad) return res.status(400).json({ error: bad });
    const r = await q('INSERT INTO cnx_hooks(user_id,url,kind,label,prayers,ayah) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,kind', [req.user.id, url, kindOf(url), label || kindOf(url), req.body?.prayers !== false, req.body?.ayah !== false]);
    res.json({ ok: true, hook: r.rows[0] }); }));
  app.delete('/api/connectors/hooks/:id', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM cnx_hooks WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); res.json({ ok: true }); }));
  app.post('/api/connectors/hooks/:id/test', auth, wrap(async (req, res) => { await ensure();
    const h = (await q('SELECT * FROM cnx_hooks WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id])).rows[0]; if (!h) return res.status(404).json({ error: 'Not found' });
    const ok = await deliver(h, { title: 'Shukr is connected ✅', text: 'You’ll get prayer-time reminders and a daily ayah here. JazakAllahu khayran.', event: 'test' });
    res.json({ ok }); }));
  async function deliver(h, m) {
    const bad = await safeUrl(h.url); if (bad) return false;
    const body = h.kind === 'discord' ? { username: 'Shukr', embeds: [{ title: m.title, description: m.text, color: 0x0F766E, footer: { text: 'Shukr · shukr-1467.roarai.app' } }] }
      : h.kind === 'slack' ? { text: `*${m.title}*\n${m.text}` } : { source: 'shukr', event: m.event, title: m.title, text: m.text, data: m.data || null, at: new Date().toISOString() };
    try { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000);
      const r = await fetch(h.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'ShukrApp/2.0 (+https://shukr-1467.roarai.app)' }, body: JSON.stringify(body), signal: ac.signal, redirect: 'error' }); clearTimeout(t);
      await q(`UPDATE cnx_hooks SET fails=${r.ok ? 0 : 'fails+1'}, active=${r.ok ? 'true' : 'fails+1<10'} WHERE id=$1`, [h.id]).catch(() => {}); return r.ok;
    } catch { await q('UPDATE cnx_hooks SET fails=fails+1, active=fails+1<10 WHERE id=$1', [h.id]).catch(() => {}); return false; }
  }
  // Every minute: prayer-time alerts and a daily ayah (after Fajr) for users with active hooks.
  let busy = false;
  setInterval(async () => { if (busy) return; busy = true; try { await ensure();
    const rows = (await q(`SELECT h.*, u.settings FROM cnx_hooks h JOIN users u ON u.id=h.user_id WHERE h.active LIMIT 2000`)).rows;
    const byUser = new Map(); for (const h of rows) { if (!byUser.has(h.user_id)) byUser.set(h.user_id, []); byUser.get(h.user_id).push(h); }
    const now = Date.now();
    for (const [uid, hooks] of byUser) {
      const s = settingsOf(hooks[0]); if (s.lat == null) continue;
      const day = ctx.todayFor({ id: uid, settings: s }); const t = await ctx.prayerTimesFor(s, day).catch(() => null); if (!t) continue;
      for (const [k, n] of PR) { const at = t[k] && new Date(t[k]).getTime(); if (!at || now < at || now - at > 5 * 60000) continue;
        for (const h of hooks) if (h.prayers) { const key = `p:${day}:${k}`; const ins = await q('INSERT INTO cnx_sent(hook_id,key) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING 1', [h.id, key]); if (!ins.rows.length) continue;
          await deliver(h, { event: 'prayer_time', title: `🕌 It’s time for ${n}`, text: `${n} has started in ${s.city || 'your area'} (${fmtT(t[k], s.tz)}). Hayya ‘ala-s-salah — come to prayer.`, data: { prayer: k, at: new Date(t[k]).toISOString(), city: s.city || null } }); } }
      const fajr = t.sunrise && new Date(t.sunrise).getTime(); const a = ayahFor(day);
      if (a && fajr && now > fajr && now - fajr < 3 * 3600e3) for (const h of hooks) if (h.ayah) { const ins = await q('INSERT INTO cnx_sent(hook_id,key) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING 1', [h.id, 'a:' + day]); if (!ins.rows.length) continue;
        await deliver(h, { event: 'daily_ayah', title: `📖 Ayah of the day · ${a.surah} ${a.ref}`, text: `${a.ar}\n\n“${a.en}”`, data: { ref: a.ref } }); }
    }
    await q(`DELETE FROM cnx_sent WHERE key < $1 AND key ~ '^[pa]:'`, ['p:' + new Date(now - 3 * 864e5).toISOString().slice(0, 10)]).catch(() => {});
  } catch {} finally { busy = false; } }, 60000).unref?.();

  // ---------- 3. Widget + TV display (public by secret token, iframe-able) ----------
  function page(res, title, body, css, data) {
    const nonce = crypto.randomBytes(12).toString('base64');
    res.set({ 'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'nonce-${nonce}'; img-src data:; frame-ancestors *`, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    res.removeHeader('X-Frame-Options'); res.removeHeader('Cross-Origin-Opener-Policy'); res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${xml(title)}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Figtree:wght@400;600;800&display=swap"><style>${css}</style></head><body>${body}
<script nonce="${nonce}">const D=${JSON.stringify(data).replace(/</g, '\\u003c')};
function tick(){const n=document.getElementById('cd');if(!n||!D.next)return;let s=Math.max(0,Math.round((Date.parse(D.next.at)-Date.now())/1000));if(s<=0){setTimeout(()=>location.reload(),3000);return n.textContent='now';}const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;n.textContent=(h?h+':':'')+String(m).padStart(h?2:1,'0')+':'+String(x).padStart(2,'0');
const c=document.getElementById('clk');if(c)c.textContent=new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:D.timezone});}
tick();setInterval(tick,1000);setTimeout(()=>location.reload(),15*60000);</script></body></html>`);
  }
  const theme = req => req.query.theme === 'light' ? { bg: '#FFFBF5', fg: '#1F1A24', mute: '#574F60', card: '#fff', acc: '#0F766E' } : { bg: '#0B1F1C', fg: '#F5F2EC', mute: '#C3D1CD', card: 'rgba(255,255,255,.06)', acc: '#34D399' };
  app.get('/w/:token/prayer', wrap(async (req, res) => {
    if (limited(req)) return res.status(429).send('Too many requests'); const u = await byToken(req.params.token); if (!u) return res.status(404).send('Not found');
    const d = await todayFor(u); const T = theme(req);
    const rows = d.times ? PR.map(([k, n]) => `<div class="r ${d.next?.key === k && !d.next?.tomorrow ? 'on' : ''}"><span>${n}</span><b>${d.times[k] || '—'}</b>${d.logged[k] && d.logged[k] !== 'missed' ? '<i>✓</i>' : ''}</div>`).join('') : '<p class="m">Open Shukr and set your location.</p>';
    page(res, 'Prayer times · Shukr', `<main><header><div><small>${xml(d.city || '')}</small><b>${xml(d.hijri.text)}</b></div>${d.next ? `<div class="nx"><small>${xml(d.next.name)} in</small><b id="cd">…</b></div>` : ''}</header>${rows}<footer>Shukr</footer></main>`,
      `*{box-sizing:border-box}body{margin:0;background:${T.bg};color:${T.fg};font:15px Figtree,system-ui,sans-serif}main{padding:14px;max-width:420px}header{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:10px}small{display:block;color:${T.mute};font-size:12px}header b{font-size:15px}.nx{text-align:right}.nx b{font-size:22px;color:${T.acc};font-variant-numeric:tabular-nums}.r{display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:12px;background:${T.card};margin-bottom:6px}.r span{flex:1}.r b{font-variant-numeric:tabular-nums}.r i{color:${T.acc};font-style:normal}.r.on{outline:2px solid ${T.acc}}footer{font-size:11px;color:${T.mute};text-align:right;margin-top:6px}.m{color:${T.mute}}`, d);
  }));
  app.get('/w/:token/display', wrap(async (req, res) => {
    if (limited(req)) return res.status(429).send('Too many requests'); const u = await byToken(req.params.token); if (!u) return res.status(404).send('Not found');
    const d = await todayFor(u); const T = theme(req); const name = xml(String(req.query.name || d.city || 'Prayer times').slice(0, 60));
    const cols = d.times ? [...PR.slice(0, 1), ['sunrise', 'Sunrise'], ...PR.slice(1)].map(([k, n]) => `<div class="c ${d.next?.key === k && !d.next?.tomorrow ? 'on' : ''}"><span>${n}</span><b>${d.times[k] || '—'}</b></div>`).join('') : '';
    page(res, name + ' · Shukr display', `<main><header><div><h1>${name}</h1><p>${xml(d.hijri.text)} · ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: d.timezone })}</p></div><div class="clk" id="clk"></div></header>
      ${d.next ? `<section class="nx"><span>Next: ${xml(d.next.name)} at ${xml(d.next.local)}</span><b id="cd">…</b></section>` : ''}<section class="row">${cols}</section>
      ${d.ayah ? `<section class="ay"><p class="ar" dir="rtl" lang="ar">${xml(d.ayah.arabic)}</p><p>“${xml(d.ayah.text)}” <i>— Qur’an ${xml(d.ayah.ref)}</i></p></section>` : ''}<footer>Shukr</footer></main>`,
      `*{box-sizing:border-box}html,body{height:100%}body{margin:0;background:radial-gradient(circle at 80% 0,rgba(52,211,153,.18),transparent 50%),${T.bg};color:${T.fg};font-family:Figtree,system-ui,sans-serif}main{min-height:100%;display:flex;flex-direction:column;gap:3vh;padding:4vh 4vw}header{display:flex;justify-content:space-between;align-items:center}h1{margin:0;font-size:5vh}header p{margin:.5vh 0 0;color:${T.mute};font-size:2.4vh}.clk{font-size:10vh;font-weight:800;font-variant-numeric:tabular-nums}.nx{display:flex;justify-content:space-between;align-items:center;padding:2.5vh 3vw;border-radius:3vh;background:${T.card};font-size:4.2vh;font-weight:600}.nx b{font-size:7vh;color:${T.acc};font-variant-numeric:tabular-nums}.row{display:grid;grid-template-columns:repeat(6,1fr);gap:1.5vw}.c{padding:3vh 1vw;border-radius:2.5vh;background:${T.card};text-align:center}.c span{display:block;color:${T.mute};font-size:2.6vh}.c b{font-size:5.5vh;font-variant-numeric:tabular-nums}.c.on{background:${T.acc};color:#04211b}.c.on span{color:#04211b}.ay{margin:auto 0;text-align:center;max-width:1100px;align-self:center}.ay .ar{font-family:Amiri,serif;font-size:7vh;margin:0 0 2vh;line-height:1.75;color:${T.fg};opacity:1}.ay p{font-size:3vh;color:${T.fg};opacity:.85;margin:0;line-height:1.45}footer{text-align:right;color:${T.mute};font-size:1.8vh}@media(max-width:700px){.row{grid-template-columns:repeat(3,1fr)}.clk{font-size:7vh}}`, d);
  }));

  // ---------- 4. Prayer-card SVG ----------
  app.get('/w/:token/card.svg', wrap(async (req, res) => {
    if (limited(req)) return res.status(429).send(''); const u = await byToken(req.params.token); if (!u) return res.status(404).send('');
    const d = await todayFor(u); const T = theme(req);
    const cells = d.times ? PR.map(([k, n], i) => { const x = 20 + i * 112; const on = d.next?.key === k && !d.next?.tomorrow; return `<rect x="${x}" y="92" width="104" height="80" rx="16" fill="${on ? T.acc : T.card}"/><text x="${x + 52}" y="122" text-anchor="middle" font-size="17" font-weight="600" fill="${on ? '#04211b' : T.fg}" opacity="${on ? 1 : .8}">${n}</text><text x="${x + 52}" y="154" text-anchor="middle" font-size="25" font-weight="800" fill="${on ? '#04211b' : T.fg}">${d.times[k] || '—'}</text>`; }).join('') : `<text x="20" y="135" font-size="18" fill="${T.fg}">Open Shukr and set your location</text>`;
    res.set({ 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
    res.send(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="192" viewBox="0 0 600 192" font-family="Figtree,Segoe UI,Arial,sans-serif"><rect width="600" height="192" rx="22" fill="${T.bg === '#FFFBF5' ? '#FFFBF5' : '#0B1F1C'}"/><text x="20" y="42" font-size="24" font-weight="800" fill="${T.fg}">${xml(d.city || 'Prayer times')}</text><text x="20" y="70" font-size="16" fill="${T.fg}" opacity=".85">${xml(d.hijri.text)}${d.next ? ' · next: ' + xml(d.next.name) + ' ' + xml(d.next.local) : ''}</text><text x="580" y="42" font-size="15" font-weight="700" text-anchor="end" fill="${T.acc}">Shukr</text>${cells}</svg>`);
  }));

  // ---------- 5. Google Sheets / Excel CSV ----------
  app.get('/w/:token/sheet/:kind.csv', wrap(async (req, res) => {
    if (limited(req, 30)) return res.status(429).send(''); const u = await byToken(req.params.token); if (!u) return res.status(404).send('');
    const days = Math.min(365, Math.max(7, +req.query.days || 90)); let out = [];
    if (req.params.kind === 'prayers') { out.push(['date', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'prayed']);
      const r = (await q(`SELECT day::text d, prayer, status FROM prayer_logs WHERE user_id=$1 AND day > CURRENT_DATE - $2::int ORDER BY day`, [u.id, days])).rows; const m = new Map();
      for (const x of r) { if (!m.has(x.d)) m.set(x.d, {}); m.get(x.d)[x.prayer] = x.status; }
      for (const [d, v] of m) out.push([d, ...PR.map(([k]) => v[k] || ''), PR.filter(([k]) => ['ontime', 'jamaah', 'late'].includes(v[k])).length]); }
    else if (req.params.kind === 'dhikr') { out.push(['date', 'phrase', 'count']); for (const x of (await q(`SELECT day::text d, phrase, count FROM dhikr_logs WHERE user_id=$1 AND day > CURRENT_DATE - $2::int ORDER BY day, phrase`, [u.id, days])).rows) out.push([x.d, x.phrase, x.count]); }
    else if (req.params.kind === 'journal') { out.push(['date', 'mood', 'entry']); for (const x of (await q(`SELECT day::text d, mood, text FROM entries WHERE user_id=$1 AND day > CURRENT_DATE - $2::int ORDER BY day, id`, [u.id, days])).rows) out.push([x.d, x.mood ?? '', x.text]); }
    else return res.status(404).send('');
    res.set({ 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, max-age=600' }).send('\ufeff' + out.map(r => r.map(csvCell).join(',')).join('\r\n'));
  }));

  // ---------- 7. TV pairing (Netflix-style: TV shows a code, phone enters it) ----------
  const tvCodes = new Map(); // code -> { exp, url }
  const sweep = () => { const n = Date.now(); for (const [k, v] of tvCodes) if (v.exp < n) tvCodes.delete(k); };
  app.get('/tv', wrap(async (req, res) => {
    if (limited(req, 20)) return res.status(429).send('Too many requests'); sweep();
    if (tvCodes.size > 5000) return res.status(503).send('Busy, try again in a minute');
    let code; do { code = String(crypto.randomInt(100000, 1000000)); } while (tvCodes.has(code));
    tvCodes.set(code, { exp: Date.now() + 15 * 60000, url: null });
    const nonce = crypto.randomBytes(12).toString('base64');
    res.set({ 'Content-Security-Policy': `default-src 'self'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'nonce-${nonce}'; img-src data:`, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shukr on TV</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;700;800&display=swap"><style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:radial-gradient(circle at 80% 0,rgba(52,211,153,.2),transparent 55%),#0B1F1C;color:#F5F2EC;font-family:Figtree,system-ui,sans-serif;text-align:center}h1{font-size:4.5vh;margin:0 0 3vh}.c{font-size:17vh;font-weight:800;letter-spacing:2vh;color:#34D399;font-variant-numeric:tabular-nums}p{font-size:3vh;color:#C3D1CD;max-width:80vw;margin:3vh auto 0;line-height:1.5}b{color:#fff}</style></head><body><main><h1>Show prayer times on this screen</h1><div class="c">${code.slice(0, 3)} ${code.slice(3)}</div><p>On your phone open <b>Shukr → Menu → Connectors → TV &amp; screens</b> and enter this code.</p></main>
<script nonce="${nonce}">const saved=localStorage.getItem('shukrDisplay');if(saved&&saved.startsWith('/w/'))location.replace(saved);
setInterval(async()=>{try{const r=await fetch('/tv/poll/${code}',{cache:'no-store'});const j=await r.json();if(j.url){localStorage.setItem('shukrDisplay',j.url);location.replace(j.url)}else if(j.expired)location.reload()}catch{}},3000);</script></body></html>`);
  }));
  app.get('/tv/poll/:code', (req, res) => { res.set('Cache-Control', 'no-store'); const v = tvCodes.get(req.params.code); if (!v || v.exp < Date.now()) return res.json({ expired: true }); if (v.url) { tvCodes.delete(req.params.code); return res.json({ url: v.url }); } res.json({ waiting: true }); });
  app.post('/api/connectors/tv', auth, wrap(async (req, res) => {
    if (limited(req, 10)) return res.status(429).json({ error: 'Too many tries. Wait a minute.' });
    const code = String(req.body?.code || '').replace(/\D/g, ''); const v = tvCodes.get(code);
    if (!v || v.exp < Date.now() || v.url) return res.status(400).json({ error: 'That code didn’t match. Check the number on your TV.' });
    await ensure(); const tok = (await q('SELECT token FROM cn_tokens WHERE user_id=$1', [req.user.id])).rows[0]?.token;
    if (!tok) return res.status(400).json({ error: 'Open Connectors once, then try again.' });
    const name = String(req.body?.name || '').replace(/[<>]/g, '').trim().slice(0, 60);
    v.url = `/w/${tok}/display` + (name ? '?name=' + encodeURIComponent(name) : ''); res.json({ ok: true });
  }));

  // ---------- 6. Public RSS: daily ayah + hadith ----------
  app.get('/feed/daily.rss', wrap(async (req, res) => {
    if (limited(req, 30)) return res.status(429).send(''); const b = base(req); const items = [];
    for (let i = 0; i < 14; i++) { const day = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); const a = ayahFor(day), h = hadithFor(day); const pub = new Date(day + 'T04:00:00Z').toUTCString();
      if (a) items.push(`<item><title>${xml(`Ayah of the day · ${a.surah} ${a.ref}`)}</title><link>${b}/#/quran/${xml(String(a.ref).split(':')[0])}</link><guid isPermaLink="false">shukr-ayah-${day}</guid><pubDate>${pub}</pubDate><description>${xml(`${a.ar}\n\n“${a.en}” — Qur’an ${a.ref}`)}</description></item>`);
      if (h) items.push(`<item><title>${xml(`Hadith of the day · 40 Hadith of an-Nawawi #${h.n}`)}</title><link>${b}/#/hadith</link><guid isPermaLink="false">shukr-hadith-${day}</guid><pubDate>${pub}</pubDate><description>${xml(String(h.en || '').slice(0, 1200))}</description></item>`); }
    res.set({ 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }).send(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Shukr · Daily ayah &amp; hadith</title><link>${b}</link><description>A verse of the Qur’an and a hadith every day, from the Shukr app.</description><language>en</language>${items.join('')}</channel></rss>`);
  }));
};
