// Share to TikTok for every Shukr member (TikTok Content Posting API, Direct Post).
// A member connects their own TikTok account (Login Kit), then posts their OWN Shukr videos to it from
// #/tiktok/share?post=<id>. Follows TikTok's Content Sharing Guidelines: fresh creator_info on every page load,
// creator nickname shown, user picks privacy (no default) and interactions (all off by default), commercial
// content disclosure, music-usage declaration, preview, explicit consent, status polling.
// Env: TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET (same app as the team hook in social-oauth.js).
const crypto = require('crypto');
module.exports = function (ctx) {
  const { app, q, auth, wrap } = ctx;
  const TT = 'https://open.tiktokapis.com/v2';
  const base = () => process.env.APP_PUBLIC_URL || 'https://shukr-1467.roarai.app';
  const redirect = () => base() + '/oauth/tiktok/callback';
  let ready;
  const ensure = () => ready ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS tiktok_links (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, open_id TEXT, token TEXT NOT NULL,
      refresh TEXT, expires_at TIMESTAMPTZ, refresh_expires_at TIMESTAMPTZ, scope TEXT, updated_at TIMESTAMPTZ DEFAULT now())`);
    await q(`CREATE TABLE IF NOT EXISTS tiktok_shares (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, post_id TEXT,
      publish_id TEXT, status TEXT, created_at TIMESTAMPTZ DEFAULT now())`);
  })().catch(e => { ready = null; throw e; });

  const form = async body => { const r = await fetch(`${TT}/oauth/token/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.error || !j.access_token) throw new Error(j.error_description || j.error || 'HTTP ' + r.status); return j; };
  const api = async (method, path, body, tok) => { const r = await fetch(TT + path, { method, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json; charset=UTF-8' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || (j.error && j.error.code && j.error.code !== 'ok')) { const e = new Error(j.error?.message || 'TikTok error'); e.code = j.error?.code || 'http_' + r.status; throw e; } return j; };
  const save = async (uid, j, prev) => { await ensure();
    await q(`INSERT INTO tiktok_links(user_id,open_id,token,refresh,expires_at,refresh_expires_at,scope) VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (user_id) DO UPDATE SET open_id=$2,token=$3,refresh=$4,expires_at=$5,refresh_expires_at=$6,scope=$7,updated_at=now()`,
      [uid, j.open_id || prev?.open_id || null, j.access_token, j.refresh_token || prev?.refresh || null, new Date(Date.now() + (j.expires_in || 86400) * 1000),
        j.refresh_expires_in ? new Date(Date.now() + j.refresh_expires_in * 1000) : prev?.refresh_expires_at || null, j.scope || prev?.scope || null]); };
  const link = async uid => { await ensure(); const t = (await q('SELECT * FROM tiktok_links WHERE user_id=$1', [uid])).rows[0]; if (!t) return null;
    if (t.refresh && (!t.expires_at || new Date(t.expires_at) - Date.now() < 3600e3)) {
      try { await save(uid, await form({ client_key: process.env.TIKTOK_CLIENT_KEY, client_secret: process.env.TIKTOK_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: t.refresh }), t); }
      catch { await q('DELETE FROM tiktok_links WHERE user_id=$1', [uid]); return null; }
      return (await q('SELECT * FROM tiktok_links WHERE user_id=$1', [uid])).rows[0]; }
    return t; };

  // OAuth: state → user id (10 min). social-oauth.js's /oauth/tiktok/callback hands unknown states to ctx.tiktokUserCallback.
  const states = new Map();
  app.post('/api/tiktok/connect', auth, (req, res) => {
    if (!process.env.TIKTOK_CLIENT_KEY) return res.status(503).json({ error: 'TikTok sharing is not available yet' });
    for (const [s, v] of states) if (Date.now() - v.at > 600e3) states.delete(s);
    const st = 'u' + crypto.randomBytes(16).toString('hex'); states.set(st, { uid: req.user.id, at: Date.now(), back: String(req.body?.back || '').replace(/[^\w\-=?&/%.]/g, '').slice(0, 200) });
    res.json({ url: `https://www.tiktok.com/v2/auth/authorize/?client_key=${encodeURIComponent(process.env.TIKTOK_CLIENT_KEY)}&scope=user.info.basic,video.upload,video.publish&response_type=code&redirect_uri=${encodeURIComponent(redirect())}&state=${st}` });
  });
  ctx.tiktokUserCallback = async (req, res) => {
    const st = String(req.query.state || ''), s = states.get(st); if (!s) return false; states.delete(st);
    const back = s.back && s.back.startsWith('/tiktok/') ? s.back : '/tiktok/share';
    const code = String(req.query.code || '').slice(0, 2000);
    if (!code) { res.redirect(`/#${back}${back.includes('?') ? '&' : '?'}tt=denied`); return true; }
    try { const j = await form({ client_key: process.env.TIKTOK_CLIENT_KEY, client_secret: process.env.TIKTOK_CLIENT_SECRET, code, grant_type: 'authorization_code', redirect_uri: redirect() });
      await save(s.uid, j); res.redirect(`/#${back}${back.includes('?') ? '&' : '?'}tt=connected`);
    } catch (e) { res.redirect(`/#${back}${back.includes('?') ? '&' : '?'}tt=error`); }
    return true;
  };

  const ownVideo = async (uid, id) => { const item = (await ctx.fypContent()).find(x => x.id === id);
    if (!item) return { err: [404, 'Post not found'] };
    if ((item.author?.userId || item.authorId) !== uid) return { err: [403, 'You can only share your own videos to TikTok'] };
    const src = item.media?.src || ''; if (!/^\/ugc\/[\w-]+\.(mp4|mov|webm)$/.test(src)) return { err: [400, 'Only your own video posts can be shared to TikTok'] };
    return { item, src, duration: Math.round(item.durationSeconds || item.media?.durationSeconds || 0) }; };

  // Fresh creator info every time the share page renders.
  app.get('/api/tiktok/creator', auth, wrap(async (req, res) => {
    const t = await link(req.user.id); if (!t) return res.json({ connected: false });
    try { const ci = (await api('POST', '/post/publish/creator_info/query/', {}, t.token)).data || {};
      res.json({ connected: true, creator: { nickname: ci.creator_nickname, username: ci.creator_username, avatar: ci.creator_avatar_url, privacyOptions: ci.privacy_level_options || [],
        commentDisabled: !!ci.comment_disabled, duetDisabled: !!ci.duet_disabled, stitchDisabled: !!ci.stitch_disabled, maxDuration: ci.max_video_post_duration_sec || 60 }, canPost: true });
    } catch (e) {
      if (/access_token_invalid|scope_not_authorized/.test(e.code)) { await q('DELETE FROM tiktok_links WHERE user_id=$1', [req.user.id]); return res.json({ connected: false }); }
      res.json({ connected: true, canPost: false, reason: /spam_risk|reached_active_user_cap|too_many/.test(e.code) ? 'This TikTok account can’t post more right now. Please try again later.' : e.message });
    }
  }));
  // The member's own video posts (picker on the share page).
  app.get('/api/tiktok/my-videos', auth, wrap(async (req, res) => {
    const mine = (await ctx.fypContent()).filter(x => (x.author?.userId || x.authorId) === req.user.id && /^\/ugc\/[\w-]+\.(mp4|mov|webm)$/.test(x.media?.src || ''));
    mine.sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
    res.json({ videos: mine.slice(0, 30).map(x => ({ id: x.id, title: String(x.title || x.hook || 'Video').slice(0, 80), src: x.media.src, poster: x.media.poster || null })) }); }));
  app.get('/api/tiktok/post/:id', auth, wrap(async (req, res) => { const v = await ownVideo(req.user.id, String(req.params.id));
    if (v.err) return res.status(v.err[0]).json({ error: v.err[1] });
    res.json({ id: v.item.id, src: v.src, poster: v.item.media?.poster || null, caption: String(v.item.hook || v.item.body || '').slice(0, 2200), duration: v.duration }); }));

  app.post('/api/tiktok/share', auth, wrap(async (req, res) => {
    const b = req.body || {}, t = await link(req.user.id); if (!t) return res.status(409).json({ error: 'Connect your TikTok account first' });
    const v = await ownVideo(req.user.id, String(b.postId || '')); if (v.err) return res.status(v.err[0]).json({ error: v.err[1] });
    if (b.consent !== true) return res.status(400).json({ error: 'Please confirm before posting' });
    let ci; try { ci = (await api('POST', '/post/publish/creator_info/query/', {}, t.token)).data || {}; }
    catch (e) { return res.status(429).json({ error: 'This TikTok account can’t post more right now. Please try again later.' }); }
    const privacy = String(b.privacy || ''); if (!(ci.privacy_level_options || []).includes(privacy)) return res.status(400).json({ error: 'Choose who can view this video' });
    if (v.duration && ci.max_video_post_duration_sec && v.duration > ci.max_video_post_duration_sec) return res.status(400).json({ error: `TikTok allows videos up to ${ci.max_video_post_duration_sec} seconds for this account` });
    const cc = b.commercial || {}, on = !!cc.on, yours = on && !!cc.yourBrand, branded = on && !!cc.branded;
    if (on && !yours && !branded) return res.status(400).json({ error: 'You need to indicate if your content promotes yourself, a third party, or both.' });
    if (branded && privacy === 'SELF_ONLY') return res.status(400).json({ error: 'Branded content visibility cannot be set to private.' });
    try {
      const vr = await fetch(base() + v.src, { signal: AbortSignal.timeout(120000) }); if (!vr.ok) throw new Error('Could not read your video');
      const buf = Buffer.from(await vr.arrayBuffer()); if (buf.length > 250e6 || buf.length < 1000) throw new Error('Video size is not supported');
      const init = await api('POST', '/post/publish/video/init/', {
        post_info: { title: String(b.title || '').slice(0, 2200), privacy_level: privacy,
          disable_comment: ci.comment_disabled ? true : !b.allowComment, disable_duet: ci.duet_disabled ? true : !b.allowDuet, disable_stitch: ci.stitch_disabled ? true : !b.allowStitch,
          brand_content_toggle: branded, brand_organic_toggle: yours },
        source_info: { source: 'FILE_UPLOAD', video_size: buf.length, chunk_size: buf.length, total_chunk_count: 1 } }, t.token);
      const up = await fetch(init.data.upload_url, { method: 'PUT', headers: { 'Content-Type': ({ mov: 'video/quicktime', webm: 'video/webm' })[v.src.split('.').pop()] || 'video/mp4', 'Content-Length': String(buf.length), 'Content-Range': `bytes 0-${buf.length - 1}/${buf.length}` }, body: buf, signal: AbortSignal.timeout(300000) });
      if (!up.ok) throw new Error('Upload to TikTok failed');
      await q('INSERT INTO tiktok_shares(user_id,post_id,publish_id,status) VALUES($1,$2,$3,$4)', [req.user.id, v.item.id, init.data.publish_id, 'PROCESSING_UPLOAD']);
      res.json({ ok: true, publishId: init.data.publish_id });
    } catch (e) {
      const msg = e.code === 'unaudited_client_can_only_post_to_private_accounts' ? 'Shukr’s TikTok sharing is in review. Until it’s approved, only private TikTok accounts can post, with “Only me” visibility.' : e.message;
      res.status(422).json({ error: msg });
    }
  }));
  app.get('/api/tiktok/share/:pid', auth, wrap(async (req, res) => {
    const t = await link(req.user.id); if (!t) return res.status(409).json({ error: 'Not connected' }); await ensure();
    const row = (await q('SELECT * FROM tiktok_shares WHERE user_id=$1 AND publish_id=$2', [req.user.id, String(req.params.pid).slice(0, 100)])).rows[0];
    if (!row) return res.status(404).json({ error: 'Not found' });
    try { const d = (await api('POST', '/post/publish/status/fetch/', { publish_id: row.publish_id }, t.token)).data || {};
      if (d.status) await q('UPDATE tiktok_shares SET status=$1 WHERE id=$2', [d.status, row.id]);
      res.json({ status: d.status, failReason: d.fail_reason || null });
    } catch (e) { res.status(422).json({ error: e.message }); }
  }));
  app.delete('/api/tiktok/link', auth, wrap(async (req, res) => { const t = await link(req.user.id);
    if (t) { await fetch(`${TT}/oauth/revoke/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY || '', client_secret: process.env.TIKTOK_CLIENT_SECRET || '', token: t.token }), signal: AbortSignal.timeout(10000) }).catch(() => {});
      await q('DELETE FROM tiktok_links WHERE user_id=$1', [req.user.id]); }
    res.json({ ok: true }); }));
};
