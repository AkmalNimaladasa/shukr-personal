// Social publishing hooks for the Shukr team's own IG/TikTok accounts (not user-facing).
// - /oauth/instagram/callback, /oauth/tiktok/callback: show the one-time login code so Hermes can finish connecting.
// - /webhooks/instagram: Meta webhook. GET = verification (IG_WEBHOOK_VERIFY_TOKEN). POST = signed events
//   (X-Hub-Signature-256 with IG_APP_SECRET). A comment containing the keyword (IG_DM_KEYWORD, default SHUKR)
//   gets one private-reply DM with the app link + a short public reply. Each comment is handled once.
// Env: IG_ACCESS_TOKEN, IG_APP_SECRET, IG_WEBHOOK_VERIFY_TOKEN, optional IG_DM_KEYWORD, IG_DM_TEXT, IG_DM_OFF=1.
const crypto = require('crypto');
module.exports = function (ctx) {
  const { app, q, wrap } = ctx;
  const G = 'https://graph.instagram.com/v21.0';
  const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ready;
  const ensure = () => ready ||= q(`CREATE TABLE IF NOT EXISTS ig_auto_dm (comment_id TEXT PRIMARY KEY, username TEXT, status TEXT, at TIMESTAMPTZ DEFAULT now())`).catch(e => { ready = null; throw e; });
  setInterval(() => { ensure().then(() => q(`DELETE FROM ig_auto_dm WHERE at < now() - interval '90 days'`)).catch(() => {}); }, 6 * 3600e3).unref?.();

  const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Shukr</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#17121F}code{display:block;word-break:break-all;background:#f4eef9;padding:14px;border-radius:12px;font-size:14px}button{margin-top:12px;padding:10px 18px;border:0;border-radius:999px;background:#E0405E;color:#fff;font-weight:700}</style></head><body>${body}</body></html>`;
  const callback = name => (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer');
    const code = String(req.query.code || '').slice(0, 2000), err = String(req.query.error_description || req.query.error || '').slice(0, 300);
    if (!code) return res.status(400).send(page(name, `<h2>${esc(name)} not connected</h2><p>${esc(err || 'No code was returned.')}</p>`));
    res.send(page(name, `<h2>${esc(name)} connected ✓</h2><p>Copy this one-time code and paste it to Hermes. It expires in a few minutes and only works once.</p><code id="c">${esc(code)}</code><button onclick="navigator.clipboard.writeText(document.getElementById('c').textContent);this.textContent='Copied'">Copy code</button>`));
  };
  // ---------- Instagram: server-side token store + publishing (team account only) ----------
  const FB = 'https://graph.facebook.com/v21.0', APP_ID = process.env.IG_APP_ID || '1516789823598925';
  const ensureTok = () => q(`CREATE TABLE IF NOT EXISTS social_tokens (provider TEXT PRIMARY KEY, token TEXT NOT NULL, account_id TEXT, username TEXT, expires_at TIMESTAMPTZ, updated_at TIMESTAMPTZ DEFAULT now())`);
  const getJ = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error?.message || 'HTTP ' + r.status); return j; };
  const igTok = async () => { await ensureTok(); const r = (await q(`SELECT * FROM social_tokens WHERE provider='instagram'`)).rows[0] || null;
    if (r && !r.account_id && process.env.IG_USER_ID) { r.account_id = process.env.IG_USER_ID; r.username = r.username || process.env.IG_USERNAME || null; } return r; };
  ctx.igToken = async () => (await igTok())?.token || process.env.IG_ACCESS_TOKEN || null;
  const igCallback = wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer');
    const code = String(req.query.code || '').slice(0, 2000), secret = process.env.IG_APP_SECRET;
    if (!code || !secret) return callback('Instagram')(req, res);
    try {
      const redirect = (process.env.APP_PUBLIC_URL || 'https://shukr-1467.roarai.app') + '/oauth/instagram/callback';
      const short = await getJ(`${FB}/oauth/access_token?client_id=${APP_ID}&client_secret=${encodeURIComponent(secret)}&redirect_uri=${encodeURIComponent(redirect)}&code=${encodeURIComponent(code)}`);
      const long = await getJ(`${FB}/oauth/access_token?grant_type=fb_exchange_token&client_id=${APP_ID}&client_secret=${encodeURIComponent(secret)}&fb_exchange_token=${encodeURIComponent(short.access_token)}`);
      const tok = long.access_token || short.access_token;
      const pages = await getJ(`${FB}/me/accounts?fields=name,access_token,instagram_business_account{id,username}&limit=50&access_token=${encodeURIComponent(tok)}`);
      let acct = null, ptoken = null;
      for (const pg of pages.data || []) if (pg.instagram_business_account) { acct = pg.instagram_business_account; ptoken = pg.access_token; if (/shukr/i.test(acct.username || '')) break; }
      if (!acct) { // Business-portfolio-owned IG without a Page: look it up via the businesses the user granted
        const biz = await getJ(`${FB}/me/businesses?fields=id,name,owned_instagram_accounts{id,username}&access_token=${encodeURIComponent(tok)}`).catch(() => ({}));
        for (const b of biz.data || []) for (const a of b.owned_instagram_accounts?.data || []) if (!acct || /shukr/i.test(a.username || '')) acct = a;
      }
      await ensureTok();
      await q(`INSERT INTO social_tokens(provider,token,account_id,username,expires_at) VALUES('instagram',$1,$2,$3,$4)
        ON CONFLICT (provider) DO UPDATE SET token=$1, account_id=$2, username=$3, expires_at=$4, updated_at=now()`,
        [ptoken || tok, acct?.id || null, acct?.username || null, long.expires_in ? new Date(Date.now() + long.expires_in * 1000) : null]);
      me = null;
      res.send(page('Instagram', `<h2>Instagram connected ✓</h2><p>${acct ? 'Account: <b>@' + esc(acct.username) + '</b>' : 'Token saved, but no Instagram business account was found. Make sure the Shukr IG was selected.'}</p><p>You can close this tab and tell Hermes it's done.</p>`));
    } catch (e) { res.status(400).send(page('Instagram', `<h2>Instagram not connected</h2><p>${esc(e.message)}</p><p>Try connecting again.</p>`)); }
  });
  app.get('/oauth/instagram/callback', igCallback);

  // Team-only API for Hermes (Bearer SOCIAL_API_KEY): status, publish image/carousel/video, check a container.
  const team = (req, res, next) => { const k = process.env.SOCIAL_API_KEY, h = String(req.headers.authorization || '');
    if (!k || h.length !== k.length + 7 || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from('Bearer ' + k))) return res.status(401).json({ error: 'unauthorised' }); next(); };
  const gpost = async (path, params, tok) => { const r = await fetch(`${FB}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...params, access_token: tok }), signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error?.message || 'HTTP ' + r.status); return j; };
  const waitReady = async (id, tok) => { for (let i = 0; i < 40; i++) { const j = await getJ(`${FB}/${id}?fields=status_code,status&access_token=${encodeURIComponent(tok)}`);
      if (j.status_code === 'FINISHED') return; if (j.status_code === 'ERROR' || j.status_code === 'EXPIRED') throw new Error('Media failed: ' + (j.status || j.status_code)); await new Promise(r => setTimeout(r, 3000)); } throw new Error('Media still processing'); };
  app.get('/api/team/social/status', team, wrap(async (req, res) => { const t = await igTok();
    let live = null; if (t) live = await getJ(`${FB}/${t.account_id}?fields=username,followers_count,media_count&access_token=${encodeURIComponent(t.token)}`).catch(e => ({ error: e.message }));
    res.json({ instagram: t ? { connected: !live?.error, username: t.username, accountId: t.account_id, expiresAt: t.expires_at, live } : { connected: false }, tiktok: await ttTok().then(x => x ? { connected: true, username: x.username, expiresAt: x.expires_at } : { connected: false }).catch(e => ({ connected: false, error: e.message })) }); }));
  app.post('/api/team/social/instagram/publish', team, wrap(async (req, res) => {
    const t = await igTok(); if (!t?.account_id) return res.status(409).json({ error: 'Instagram not connected' });
    const b = req.body || {}, items = (Array.isArray(b.media) ? b.media : []).slice(0, 10), caption = String(b.caption || '').slice(0, 2200);
    const okUrl = u => typeof u?.url === 'string' && /^https:\/\//.test(u.url);
    if (!items.length || !items.every(okUrl)) return res.status(400).json({ error: 'media: [{url, type:"image"|"video"}] (https, 1-10)' });
    try {
      let creation;
      if (b.kind === 'story') creation = (await gpost(`${t.account_id}/media`, { media_type: 'STORIES', [items[0].type === 'video' ? 'video_url' : 'image_url']: items[0].url }, t.token)).id;
      else if (items.length === 1) { const reel = { media_type: 'REELS', video_url: items[0].url, caption, share_to_feed: true };
        if (typeof b.cover_url === 'string' && /^https:\/\//.test(b.cover_url)) reel.cover_url = b.cover_url; else if (Number.isFinite(b.thumb_offset)) reel.thumb_offset = Math.max(0, Math.round(b.thumb_offset));
        if (b.trial === 'MANUAL' || b.trial === 'SS_PERFORMANCE') { reel.trial_params = { graduation_strategy: b.trial }; delete reel.share_to_feed; }
        creation = (await gpost(`${t.account_id}/media`, items[0].type === 'video' ? reel : { image_url: items[0].url, caption }, t.token)).id; }
      else { const kids = []; for (const m of items) { const id = (await gpost(`${t.account_id}/media`, m.type === 'video' ? { media_type: 'VIDEO', video_url: m.url, is_carousel_item: true } : { image_url: m.url, is_carousel_item: true }, t.token)).id; if (m.type === 'video') await waitReady(id, t.token); kids.push(id); }
        creation = (await gpost(`${t.account_id}/media`, { media_type: 'CAROUSEL', children: kids.join(','), caption }, t.token)).id; }
      await waitReady(creation, t.token);
      const pub = await gpost(`${t.account_id}/media_publish`, { creation_id: creation }, t.token);
      const info = await getJ(`${FB}/${pub.id}?fields=permalink&access_token=${encodeURIComponent(t.token)}`).catch(() => ({}));
      res.json({ ok: true, id: pub.id, permalink: info.permalink || null });
    } catch (e) { res.status(502).json({ error: e.message }); }
  }));
  // Subscribe the connected IG account to this app's webhooks (comments, messages) — same as the dashboard toggle.
  app.post('/api/team/social/instagram/subscribe', team, wrap(async (req, res) => {
    const t = await igTok(); if (!t?.account_id) return res.status(409).json({ error: 'Instagram not connected' });
    const fields = 'comments,messages';
    const tries = [`${FB}/${t.account_id}/subscribed_apps`, `${G}/${t.account_id}/subscribed_apps`, `${G}/me/subscribed_apps`];
    const out = [];
    for (const u of tries) {
      const r = await fetch(`${u}?subscribed_fields=${fields}&access_token=${encodeURIComponent(t.token)}`, { method: 'POST', signal: AbortSignal.timeout(20000) });
      const j = await r.json().catch(() => ({})); out.push({ via: u.split('/v21.0')[0], ok: r.ok && j.success !== false, error: j.error?.message });
      if (r.ok && j.success !== false) break;
    }
    const check = await getJ(`${FB}/${t.account_id}/subscribed_apps?access_token=${encodeURIComponent(t.token)}`).catch(e => ({ error: e.message }));
    res.json({ attempts: out, current: check });
  }));
  // Recent posts + per-post insights (team only) — feeds Hermes' content feedback loop.
  app.get('/api/team/social/instagram/media', team, wrap(async (req, res) => {
    const t = await igTok(); if (!t?.account_id) return res.status(409).json({ error: 'Instagram not connected' });
    const lim = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20)), tk = encodeURIComponent(t.token);
    const list = await getJ(`${FB}/${t.account_id}/media?fields=id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count&limit=${lim}&access_token=${tk}`);
    const out = [];
    for (const m of list.data || []) {
      const metrics = m.media_product_type === 'REELS' ? 'reach,views,saved,shares,total_interactions,ig_reels_avg_watch_time' : 'reach,views,saved,shares,total_interactions';
      const ins = await getJ(`${FB}/${m.id}/insights?metric=${metrics}&access_token=${tk}`).catch(e => ({ error: e.message }));
      const o = {}; for (const x of ins.data || []) o[x.name] = x.values?.[0]?.value ?? x.total_value?.value;
      out.push({ ...m, caption: String(m.caption || '').slice(0, 120), insights: ins.error ? { error: ins.error } : o });
    }
    res.json({ media: out });
  }));
  // Recent comments on our latest posts + reply (public, optional private) — lets Hermes answer keyword comments
  // while webhook auto-DM is limited to app-role accounts (pre App Review).
  app.get('/api/team/social/instagram/comments', team, wrap(async (req, res) => {
    const t = await igTok(); if (!t?.account_id) return res.status(409).json({ error: 'Instagram not connected' });
    const tk = encodeURIComponent(t.token), n = Math.min(15, Math.max(1, parseInt(req.query.posts, 10) || 6));
    const list = await getJ(`${FB}/${t.account_id}/media?fields=id,permalink,timestamp&limit=${n}&access_token=${tk}`);
    const out = [];
    for (const m of list.data || []) {
      const c = await getJ(`${FB}/${m.id}/comments?fields=id,text,username,timestamp,replies{username}&limit=50&access_token=${tk}`).catch(e => ({ error: e.message }));
      for (const x of c.data || []) out.push({ media: m.id, permalink: m.permalink, id: x.id, text: x.text, username: x.username, at: x.timestamp, replied: (x.replies?.data || []).some(r => r.username === t.username) });
      if (c.error) out.push({ media: m.id, error: c.error });
    }
    res.json({ me: t.username, comments: out });
  }));
  app.post('/api/team/social/instagram/reply', team, wrap(async (req, res) => {
    const t = await igTok(); if (!t?.account_id) return res.status(409).json({ error: 'Instagram not connected' });
    const id = String(req.body?.comment_id || ''), msg = String(req.body?.message || '').slice(0, 900), dm = String(req.body?.dm || '').slice(0, 900);
    if (!/^\d{5,30}$/.test(id) || !msg) return res.status(400).json({ error: 'comment_id and message required' });
    const out = {};
    try { out.reply = await gpost(`${id}/replies`, { message: msg }, t.token); } catch (e) { out.replyError = e.message; }
    if (dm) { try { out.dm = await gpost(`${t.account_id}/messages`, { recipient: { comment_id: id }, message: { text: dm } }, t.token); } catch (e) { out.dmError = e.message; } }
    res.json(out);
  }));
  // Recent auto-DM log (team only)
  app.get('/api/team/social/instagram/autodm', team, wrap(async (req, res) => { await ensure(); res.json({ rows: (await q('SELECT * FROM ig_auto_dm ORDER BY at DESC LIMIT 20')).rows }); }));
  // Edit a published post's caption (Instagram allows caption edits on feed posts).
  app.post('/api/team/social/instagram/caption', team, wrap(async (req, res) => {
    const t = await igTok(); if (!t?.account_id) return res.status(409).json({ error: 'Instagram not connected' });
    const id = String(req.body?.id || ''), caption = String(req.body?.caption || '').slice(0, 2200);
    if (!/^\d{5,30}$/.test(id) || !caption) return res.status(400).json({ error: 'id and caption required' });
    try { res.json(await gpost(id, { caption }, t.token)); } catch (e) { res.status(502).json({ error: e.message }); }
  }));
  // Team image upload → public /ugc URL (Instagram must fetch media from a public https URL).
  app.post('/api/team/social/upload', team, require('express').raw({ type: ['image/*', 'video/mp4'], limit: '60mb' }), wrap(async (req, res) => {
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'video/mp4': 'mp4' }[String(req.headers['content-type']).split(';')[0]];
    if (!ext || !Buffer.isBuffer(req.body) || req.body.length < 100) return res.status(400).json({ error: 'png, jpg or mp4 body' });
    const file = `${crypto.randomUUID()}.${ext}`; await ctx.storeUgcFile(file, req.body, req.headers['content-type']);
    res.json({ url: (process.env.APP_PUBLIC_URL || 'https://shukr-1467.roarai.app') + '/ugc/' + file }); }));
  // ---------- TikTok: Login Kit + Content Posting API (team account only) ----------
  // Env: TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET. Start at /oauth/tiktok/start (logged-in TikTok user must be the
  // team account; in Sandbox it must also be a target user). Token + refresh token live in social_tokens('tiktok').
  const TT = 'https://open.tiktokapis.com/v2', ttStates = new Map();
  const ttRedirect = () => (process.env.APP_PUBLIC_URL || 'https://shukr-1467.roarai.app') + '/oauth/tiktok/callback';
  const ttForm = async (body) => { const r = await fetch(`${TT}/oauth/token/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.error || !j.access_token) throw new Error(j.error_description || j.error || 'HTTP ' + r.status); return j; };
  const ttSave = async (j, prev) => { await ensureTok(); await q(`ALTER TABLE social_tokens ADD COLUMN IF NOT EXISTS refresh TEXT`);
    let name = prev?.username || null; try { const u = await ttApi('GET', '/user/info/?fields=open_id,display_name,username', null, j.access_token); name = u.data?.user?.username || u.data?.user?.display_name || name; } catch {}
    await q(`INSERT INTO social_tokens(provider,token,account_id,username,expires_at,refresh) VALUES('tiktok',$1,$2,$3,$4,$5)
      ON CONFLICT (provider) DO UPDATE SET token=$1, account_id=$2, username=$3, expires_at=$4, refresh=$5, updated_at=now()`,
      [j.access_token, j.open_id || prev?.account_id || null, name, new Date(Date.now() + (j.expires_in || 86400) * 1000), j.refresh_token || prev?.refresh || null]);
    return name; };
  const ttApi = async (method, path, body, tok) => { const r = await fetch(TT + path, { method, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json; charset=UTF-8' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || (j.error && j.error.code && j.error.code !== 'ok')) throw new Error([j.error?.code, j.error?.message].filter(Boolean).join(': ') || 'HTTP ' + r.status); return j; };
  const ttTok = async () => { await ensureTok(); await q(`ALTER TABLE social_tokens ADD COLUMN IF NOT EXISTS refresh TEXT`);
    const t = (await q(`SELECT * FROM social_tokens WHERE provider='tiktok'`)).rows[0]; if (!t) return null;
    if (t.refresh && (!t.expires_at || new Date(t.expires_at) - Date.now() < 3600e3)) {
      const j = await ttForm({ client_key: process.env.TIKTOK_CLIENT_KEY, client_secret: process.env.TIKTOK_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: t.refresh });
      await ttSave(j, t); return (await q(`SELECT * FROM social_tokens WHERE provider='tiktok'`)).rows[0]; }
    return t; };
  app.get('/oauth/tiktok/start', (req, res) => { const k = process.env.TIKTOK_CLIENT_KEY; if (!k) return res.status(503).send(page('TikTok', '<h2>TikTok not configured</h2>'));
    const st = crypto.randomBytes(16).toString('hex'); ttStates.set(st, Date.now()); for (const [s, t] of ttStates) if (Date.now() - t > 900e3) ttStates.delete(s);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(`https://www.tiktok.com/v2/auth/authorize/?client_key=${encodeURIComponent(k)}&scope=user.info.basic,video.upload,video.publish&response_type=code&redirect_uri=${encodeURIComponent(ttRedirect())}&state=${st}`); });
  app.get('/oauth/tiktok/callback', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer');
    const code = String(req.query.code || '').slice(0, 2000), st = String(req.query.state || '');
    if (st.startsWith('u') && ctx.tiktokUserCallback && await ctx.tiktokUserCallback(req, res)) return; // member "Share to TikTok" (tiktok-share.js)
    if (!code || !process.env.TIKTOK_CLIENT_SECRET || !ttStates.has(st)) return callback('TikTok')(req, res);
    ttStates.delete(st);
    try { const j = await ttForm({ client_key: process.env.TIKTOK_CLIENT_KEY, client_secret: process.env.TIKTOK_CLIENT_SECRET, code, grant_type: 'authorization_code', redirect_uri: ttRedirect() });
      if (!/video\.publish/.test(j.scope || '')) throw new Error('Posting permission was not granted. Tick every permission and try again.');
      const name = await ttSave(j);
      res.send(page('TikTok', `<h2>TikTok connected ✓</h2><p>Account: <b>@${esc(name || 'unknown')}</b></p><p>You can close this tab and tell Hermes it's done.</p>`));
    } catch (e) { res.status(400).send(page('TikTok', `<h2>TikTok not connected</h2><p>${esc(e.message)}</p><p>Try connecting again.</p>`)); }
  }));
  app.get('/api/team/social/tiktok/status', team, wrap(async (req, res) => { const t = await ttTok().catch(e => ({ error: e.message }));
    if (!t || t.error) return res.json({ connected: false, error: t?.error });
    const ci = await ttApi('POST', '/post/publish/creator_info/query/', {}, t.token).then(j => ({ data: j.data })).catch(e => ({ error: e.message }));
    const uname = ci.data?.creator_username || t.username;
    if (uname && uname !== t.username) await q(`UPDATE social_tokens SET username=$1 WHERE provider='tiktok'`, [uname]).catch(() => {});
    res.json({ connected: !ci.error, username: uname, expiresAt: t.expires_at, creator: ci.data || ci }); }));
  // Publish a video: {url (https mp4, ≤60 MB), caption, privacy?}. Uploads the bytes (push_by_file, no domain verification needed).
  app.post('/api/team/social/tiktok/publish', team, wrap(async (req, res) => {
    const t = await ttTok(); if (!t) return res.status(409).json({ error: 'TikTok not connected' });
    const b = req.body || {}, url = String(b.url || ''); if (!/^https:\/\//.test(url)) return res.status(400).json({ error: 'url (https mp4) required' });
    try {
      const ci = (await ttApi('POST', '/post/publish/creator_info/query/', {}, t.token)).data || {};
      const opts = ci.privacy_level_options || ['SELF_ONLY'];
      // Unaudited TikTok apps may only post SELF_ONLY; set TIKTOK_AUDITED=1 once the app passes review.
      const privacy = opts.includes(b.privacy) ? b.privacy : (process.env.TIKTOK_AUDITED === '1' && opts.includes('PUBLIC_TO_EVERYONE')) ? 'PUBLIC_TO_EVERYONE' : 'SELF_ONLY';
      const vr = await fetch(url, { signal: AbortSignal.timeout(120000) }); if (!vr.ok) throw new Error('Could not fetch video: HTTP ' + vr.status);
      const buf = Buffer.from(await vr.arrayBuffer()); if (buf.length > 60e6 || buf.length < 1000) throw new Error('Video must be 1 KB–60 MB');
      const src = { source: 'FILE_UPLOAD', video_size: buf.length, chunk_size: buf.length, total_chunk_count: 1 };
      // mode 'draft' = send to the account's TikTok inbox to finish in the app (works before audit / on public accounts).
      const init = b.mode === 'draft' ? await ttApi('POST', '/post/publish/inbox/video/init/', { source_info: src }, t.token) : await ttApi('POST', '/post/publish/video/init/', { post_info: { title: String(b.caption || '').slice(0, 2200), privacy_level: privacy,
        disable_comment: !!b.disableComment || !!ci.comment_disabled, disable_duet: !!ci.duet_disabled, disable_stitch: !!ci.stitch_disabled },
        source_info: { source: 'FILE_UPLOAD', video_size: buf.length, chunk_size: buf.length, total_chunk_count: 1 } }, t.token);
      const up = await fetch(init.data.upload_url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(buf.length), 'Content-Range': `bytes 0-${buf.length - 1}/${buf.length}` }, body: buf, signal: AbortSignal.timeout(180000) });
      if (!up.ok) throw new Error('Upload failed: HTTP ' + up.status);
      res.json({ ok: true, publishId: init.data.publish_id, mode: b.mode === 'draft' ? 'draft' : 'direct', privacy: b.mode === 'draft' ? null : privacy });
    } catch (e) { res.status(422).json({ error: e.message }); }
  }));
  app.get('/api/team/social/tiktok/publish/:id', team, wrap(async (req, res) => { const t = await ttTok(); if (!t) return res.status(409).json({ error: 'TikTok not connected' });
    try { res.json((await ttApi('POST', '/post/publish/status/fetch/', { publish_id: String(req.params.id).slice(0, 100) }, t.token)).data); } catch (e) { res.status(422).json({ error: e.message }); } }));

  app.get('/webhooks/instagram', (req, res) => {
    const t = process.env.IG_WEBHOOK_VERIFY_TOKEN;
    if (t && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === t) return res.type('text/plain').send(String(req.query['hub.challenge'] || ''));
    res.sendStatus(403);
  });

  let me = null;
  const igId = async tok => me ||= await fetch(`${G}/me?fields=user_id,username`, { headers: { Authorization: 'Bearer ' + tok } }).then(r => r.json()).then(j => j.user_id ? j : null).catch(() => null);
  const postIG = (tok, path, body) => fetch(G + path, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }).then(async r => ({ ok: r.ok, j: await r.json().catch(() => ({})) }));
  const REPLIES = ['Sent! Check your DMs 🤍', 'Just sent it to your DMs 🤍', 'In your inbox now 💌', 'Check your messages 🤍'];

  const handle = async (v) => {
    const t = await igTok().catch(() => null), tok = t?.token || process.env.IG_ACCESS_TOKEN; if (!tok || process.env.IG_DM_OFF === '1') return;
    const key = (process.env.IG_DM_KEYWORD || 'SHUKR').toLowerCase();
    const cid = String(v?.id || ''), text = String(v?.text || '').toLowerCase();
    if (!/^\d{5,30}$/.test(cid) || !text.includes(key)) return;
    const acct = t?.account_id ? { user_id: t.account_id } : await igId(tok); if (acct && String(v?.from?.id) === String(acct.user_id)) return; // our own replies
    await ensure();
    const ins = await q(`INSERT INTO ig_auto_dm(comment_id,username,status) VALUES($1,$2,'pending') ON CONFLICT DO NOTHING RETURNING comment_id`, [cid, String(v?.from?.username || '').slice(0, 60)]);
    if (!ins.rows.length) return; // already handled
    const link = process.env.APP_PUBLIC_URL || 'https://shukr-1467.roarai.app';
    const msg = process.env.IG_DM_TEXT || `Assalamu alaikum! Here's Shukr 👉 ${link}\n\nOpen it, then tap Share → "Add to Home Screen". It's free.\n\nWhich feature will you try first? 🤍`;
    const post = t?.account_id ? (tk, path, body) => fetch(FB + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, access_token: tk }), signal: AbortSignal.timeout(15000) }).then(async r => ({ ok: r.ok, j: await r.json().catch(() => ({})) })) : postIG;
    const dm = await post(tok, `/${acct?.user_id || 'me'}/messages`, { recipient: { comment_id: cid }, message: { text: msg } });
    let status = dm.ok ? 'sent' : 'dm_failed:' + String(dm.j?.error?.message || '').slice(0, 120);
    if (dm.ok) { const r = await post(tok, `/${cid}/replies`, { message: REPLIES[crypto.randomInt(REPLIES.length)] }); if (!r.ok) status += ' reply_failed'; }
    await q('UPDATE ig_auto_dm SET status=$2 WHERE comment_id=$1', [cid, status]);
  };

  app.post('/webhooks/instagram', require('express').raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
    const secret = process.env.IG_APP_SECRET, sig = String(req.headers['x-hub-signature-256'] || '');
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const want = secret ? 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex') : '';
    if (!secret || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return res.sendStatus(401);
    res.sendStatus(200); // ack fast; Meta retries slow endpoints
    let body; try { body = JSON.parse(raw.toString('utf8')); } catch { return; }
    for (const e of (body?.entry || []).slice(0, 50)) for (const c of (e?.changes || []).slice(0, 50))
      if (c?.field === 'comments' || c?.field === 'live_comments') await handle(c.value).catch(err => console.error('ig-auto-dm', err.message));
  }));
};
