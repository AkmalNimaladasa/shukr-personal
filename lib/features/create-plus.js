// Create Plus: extra upload options saved right after a post is created (PUT /api/create-plus/post/:id/meta).
// Stores options in crp_* tables AND merges a public-safe `crp` object into fyp_publications.content so feed/profile renderers can show it.
// Scheduling reuses the existing visibility rule: a scheduled post is stored as visibility='private' (author-only) and a timer publishes it when due.
// Close friends: stored as visibility='private' too, plus crp.audience='close'; ctx.crpCanSee(item, viewerId) lets the feed show it to listed friends.
const { randomUUID } = require('crypto');

module.exports = function (ctx) {
  const { app, q, auth, wrap } = ctx;
  let ready;
  const ensure = () => ready ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS user_blocks (blocker INT REFERENCES users(id) ON DELETE CASCADE, blocked INT REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(blocker,blocked))`);
    await q(`CREATE TABLE IF NOT EXISTS crp_meta (post_id TEXT PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, meta JSONB NOT NULL DEFAULT '{}', scheduled_at TIMESTAMPTZ, published BOOLEAN NOT NULL DEFAULT true, updated_at TIMESTAMPTZ DEFAULT now())`);
    await q(`CREATE TABLE IF NOT EXISTS crp_polls (post_id TEXT PRIMARY KEY, question TEXT NOT NULL DEFAULT '', options JSONB NOT NULL)`);
    await q(`CREATE TABLE IF NOT EXISTS crp_votes (post_id TEXT, user_id INT, option INT NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(post_id, user_id))`);
    await q(`CREATE TABLE IF NOT EXISTS crp_close_friends (user_id INT, friend INT, PRIMARY KEY(user_id, friend))`);
    await loadClose();
  })().catch(e => { ready = null; throw e; });

  const fail = (res, s, error) => res.status(s).json({ error });
  const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  const bad = t => !!(t && ctx.profanity?.(t)?.flagged);
  const r = (route, method, fn) => app[method]('/api/create-plus' + route, auth, wrap(async (req, res) => { await ensure(); return fn(req, res); }));

  // In-memory close-friends cache for the synchronous feed filter.
  const close = new Map();
  async function loadClose() { close.clear(); for (const row of (await q('SELECT user_id,friend FROM crp_close_friends')).rows) { if (!close.has(row.user_id)) close.set(row.user_id, new Set()); close.get(row.user_id).add(row.friend); } }
  ctx.crpCanSee = (x, viewerId) => { const c = x?.crp; if (!c) return null; const a = x.author?.userId || x.authorId;
    if (a === viewerId) return true; if (c.scheduledAt && !c.live) return false; if (c.audience === 'close') return !!close.get(a)?.has(viewerId); return null; };

  const VIS = { everyone: 'everyone', followers: 'followers', close: 'private' };

  r('/post/:id/meta', 'put', async (req, res) => {
    const id = clean(req.params.id, 80);
    const row = (await q('SELECT user_id,content FROM fyp_publications WHERE id=$1', [id])).rows[0];
    if (!row) return fail(res, 404, 'Post not found.'); if (row.user_id !== req.user.id) return fail(res, 403, 'You can only edit your own posts.');
    const b = req.body || {}, c = { ...row.content }, prev = c.crp || {};
    const location = b.location === undefined ? prev.location || '' : clean(b.location, 80);
    const alt = b.altText === undefined ? null : clean(b.altText, 300);
    const audience = ['everyone', 'followers', 'close'].includes(b.audience) ? b.audience : prev.audience || 'everyone';
    let poll = null;
    if (b.poll && Array.isArray(b.poll.options)) {
      const opts = b.poll.options.map(o => clean(o, 60)).filter(Boolean);
      if (opts.length < 2 || opts.length > 4) return fail(res, 400, 'A poll needs 2–4 options.');
      if (new Set(opts.map(o => o.toLowerCase())).size !== opts.length) return fail(res, 400, 'Poll options must be different.');
      poll = { question: clean(b.poll.question, 120), options: opts };
    }
    // Interactive stickers from the editor (picture is burned into the media; this is the tappable metadata).
    let stickers = prev.stickers;
    if (Array.isArray(b.stickers)) {
      stickers = [];
      for (const k of b.stickers.slice(0, 6)) {
        if (!k || !['link', 'countdown', 'question'].includes(k.kind)) continue;
        const o = { kind: k.kind, text: clean(k.text, 90) };
        if (k.kind === 'link') { let u; try { u = new URL(String(k.url || '').slice(0, 300)); } catch { return fail(res, 400, 'That link isn’t valid.'); } if (u.protocol !== 'https:' || u.username || u.password) return fail(res, 400, 'Links must start with https://'); o.url = u.href; o.text = o.text || u.hostname; }
        if (k.kind === 'countdown') { const t = Date.parse(k.at); if (!t || t > Date.now() + 5 * 365 * 864e5) return fail(res, 400, 'Pick a countdown date within 5 years.'); o.at = new Date(t).toISOString(); }
        stickers.push(o);
      }
      if (!stickers.length) stickers = undefined;
    }
    if ([location, alt, poll?.question, ...(poll?.options || []), ...(stickers || []).map(k => k.text)].some(bad)) return fail(res, 400, 'Please keep it kind — some words aren’t allowed.');
    let collab = prev.collab || null;
    if (typeof b.collaborator === 'string' && b.collaborator.trim()) {
      const un = b.collaborator.trim().replace(/^@/, '').toLowerCase().slice(0, 30);
      const cu = (await q('SELECT user_id,username FROM profiles WHERE lower(username)=$1 AND NOT banned', [un])).rows[0];
      if (!cu || cu.user_id === req.user.id) return fail(res, 400, 'Collaborator not found.');
      if ((await q('SELECT 1 FROM user_blocks WHERE (blocker=$1 AND blocked=$2) OR (blocker=$2 AND blocked=$1)', [req.user.id, cu.user_id]).catch(() => ({ rows: [] }))).rows[0]) return fail(res, 400, 'Collaborator not found.');
      collab = { username: cu.username, userId: cu.user_id };
    } else if (b.collaborator === null || b.collaborator === '') collab = null;
    let scheduledAt = null;
    if (b.scheduledAt) { const t = Date.parse(b.scheduledAt); if (!t || t > Date.now() + 60 * 864e5) return fail(res, 400, 'Schedule within the next 60 days.'); if (t > Date.now() + 30e3) scheduledAt = new Date(t).toISOString(); }
    const crp = { location: location || undefined, audience, hideLikes: b.hideLikes === true, allowRemix: b.allowRemix !== false, sensitive: b.sensitive === true,
      poll: poll ? { question: poll.question, options: poll.options } : prev.poll, collab: collab ? { username: collab.username } : undefined,
      crossStory: b.crossStory === true, scheduledAt: scheduledAt || undefined, live: !scheduledAt, stickers };
    Object.keys(crp).forEach(k => crp[k] === undefined && delete crp[k]);
    c.crp = crp;
    if (typeof b.allowComments === 'boolean') c.allowComments = b.allowComments;
    if (typeof b.allowDownload === 'boolean') c.allowDownload = b.allowDownload;
    if (alt) { c.media = { ...(c.media || {}) }; if (c.media.slides) c.media.slides = c.media.slides.map((s, i) => ({ ...s, alt: `${alt} (${i + 1}/${c.media.slides.length})` })); else c.media.alt = alt; c.altText = alt; }
    const targetVis = VIS[audience];
    c.visibility = scheduledAt ? 'private' : targetVis;
    await q('UPDATE fyp_publications SET content=$2 WHERE id=$1', [id, JSON.stringify(c)]);
    await q(`INSERT INTO crp_meta(post_id,user_id,meta,scheduled_at,published) VALUES($1,$2,$3,$4,$5) ON CONFLICT(post_id) DO UPDATE SET meta=$3,scheduled_at=$4,published=$5,updated_at=now()`,
      [id, req.user.id, JSON.stringify({ ...crp, targetVis, collabId: collab?.userId || null }), scheduledAt, !scheduledAt]);
    if (poll) await q('INSERT INTO crp_polls(post_id,question,options) VALUES($1,$2,$3) ON CONFLICT(post_id) DO UPDATE SET question=$2,options=$3', [id, poll.question, JSON.stringify(poll.options)]);
    if (!scheduledAt) await afterLive(id, req.user.id, c, crp, collab, prev);
    res.json({ publication: { id, crp, visibility: c.visibility, allowComments: c.allowComments, allowDownload: c.allowDownload } });
  });

  async function afterLive(id, uid, c, crp, collab, prev = {}) {
    if (collab && collab.userId && prev.collab?.username !== collab.username) ctx.notify?.(collab.userId, uid, 'collab', id, 'added you as a collaborator on a post');
    if (crp.crossStory && !prev.storyShared) {
      const sid = 'story-' + randomUUID();
      await q('INSERT INTO social_stories(id,user_id,lesson_id,caption,content) VALUES($1,$2,$3,$4,$5)', [sid, uid, sid, clean(c.hook || c.title, 300) || 'New post', JSON.stringify({ ...c, id: sid, sharedPost: id })]).catch(() => {});
      c.crp = { ...c.crp, storyShared: true }; await q('UPDATE fyp_publications SET content=$2 WHERE id=$1', [id, JSON.stringify(c)]);
    }
  }

  // Publish scheduled posts when due.
  async function publishDue() {
    if (typeof ctx.dbReady === 'function' && !ctx.dbReady()) return;
    await ensure();
    const due = (await q('SELECT post_id,user_id,meta FROM crp_meta WHERE NOT published AND scheduled_at<=now() LIMIT 20')).rows;
    for (const d of due) {
      await q('UPDATE crp_meta SET published=true WHERE post_id=$1', [d.post_id]);
      const row = (await q('SELECT content FROM fyp_publications WHERE id=$1', [d.post_id])).rows[0]; if (!row) continue;
      const c = { ...row.content }, now = new Date().toISOString();
      c.visibility = d.meta.targetVis || 'everyone'; c.publishedAt = now; c.crp = { ...(c.crp || {}), live: true };
      await q('UPDATE fyp_publications SET content=$2, published_at=now() WHERE id=$1', [d.post_id, JSON.stringify(c)]);
      await afterLive(d.post_id, d.user_id, c, c.crp, d.meta.collabId ? { userId: d.meta.collabId, username: c.crp.collab?.username } : null, {});
      ctx.pushUser?.(d.user_id, { title: 'Your scheduled post is live', body: c.title || 'Tap to see it', url: '/#/fyp?post=' + encodeURIComponent(d.post_id), tag: 'crp-' + d.post_id })?.catch?.(() => {});
    }
  }
  ctx.crpPublishDue = publishDue;
  const timer = setInterval(() => publishDue().catch(e => console.log('crp schedule', e.message)), 20000); timer.unref?.();

  r('/scheduled', 'get', async (req, res) => {
    res.json({ posts: (await q(`SELECT m.post_id id, m.scheduled_at, p.content->>'title' title FROM crp_meta m JOIN fyp_publications p ON p.id=m.post_id WHERE m.user_id=$1 AND NOT m.published ORDER BY m.scheduled_at`, [req.user.id])).rows });
  });
  r('/post/:id/publish-now', 'post', async (req, res) => {
    const m = (await q('SELECT user_id FROM crp_meta WHERE post_id=$1 AND NOT published', [clean(req.params.id, 80)])).rows[0];
    if (!m || m.user_id !== req.user.id) return fail(res, 404, 'Scheduled post not found.');
    await q('UPDATE crp_meta SET scheduled_at=now() WHERE post_id=$1', [clean(req.params.id, 80)]); await publishDue(); res.json({ ok: true });
  });

  // ---- Polls ----
  async function pollResults(id, uid) {
    const p = (await q('SELECT question,options FROM crp_polls WHERE post_id=$1', [id])).rows[0]; if (!p) return null;
    const counts = (await q('SELECT option, count(*)::int n FROM crp_votes WHERE post_id=$1 GROUP BY option', [id])).rows;
    const mine = (await q('SELECT option FROM crp_votes WHERE post_id=$1 AND user_id=$2', [id, uid])).rows[0];
    const votes = p.options.map((_, i) => counts.find(c => c.option === i)?.n || 0), total = votes.reduce((a, b) => a + b, 0);
    return { question: p.question, options: p.options, votes, total, mine: mine ? mine.option : null };
  }
  r('/post/:id/poll', 'get', async (req, res) => { const p = await pollResults(clean(req.params.id, 80), req.user.id); if (!p) return fail(res, 404, 'No poll on this post.'); res.json({ poll: p }); });
  r('/post/:id/vote', 'post', async (req, res) => {
    const id = clean(req.params.id, 80), o = Number(req.body?.option);
    const p = (await q('SELECT options FROM crp_polls WHERE post_id=$1', [id])).rows[0]; if (!p) return fail(res, 404, 'No poll on this post.');
    if (!Number.isInteger(o) || o < 0 || o >= p.options.length) return fail(res, 400, 'Choose an option.');
    const pub = (await q('SELECT user_id,content FROM fyp_publications WHERE id=$1', [id])).rows[0];
    if (!pub || (pub.user_id !== req.user.id && ctx.crpCanSee({ ...pub.content, authorId: pub.user_id }, req.user.id) === false)) return fail(res, 404, 'Post not found.');
    await q('INSERT INTO crp_votes(post_id,user_id,option) VALUES($1,$2,$3) ON CONFLICT(post_id,user_id) DO UPDATE SET option=$3, created_at=now()', [id, req.user.id, o]);
    res.json({ poll: await pollResults(id, req.user.id) });
  });

  // ---- Collaborator can remove themselves ----
  r('/post/:id/collab', 'delete', async (req, res) => {
    const id = clean(req.params.id, 80); const m = (await q('SELECT meta FROM crp_meta WHERE post_id=$1', [id])).rows[0];
    if (!m || m.meta.collabId !== req.user.id) return fail(res, 404, 'Not a collaborator.');
    const row = (await q('SELECT content FROM fyp_publications WHERE id=$1', [id])).rows[0];
    if (row) { const c = { ...row.content, crp: { ...(row.content.crp || {}) } }; delete c.crp.collab; await q('UPDATE fyp_publications SET content=$2 WHERE id=$1', [id, JSON.stringify(c)]); }
    await q(`UPDATE crp_meta SET meta = meta - 'collab' - 'collabId' WHERE post_id=$1`, [id]); res.json({ ok: true });
  });

  // ---- Close friends ----
  r('/close-friends', 'get', async (req, res) => {
    res.json({ users: (await q(`SELECT p.username, COALESCE(p.display_name,u.name) name, p.avatar FROM crp_close_friends c JOIN users u ON u.id=c.friend JOIN profiles p ON p.user_id=c.friend WHERE c.user_id=$1 ORDER BY p.username`, [req.user.id])).rows });
  });
  r('/close-friends', 'put', async (req, res) => {
    const names = Array.isArray(req.body?.usernames) ? [...new Set(req.body.usernames.map(x => String(x).replace(/^@/, '').toLowerCase().slice(0, 30)))].slice(0, 200) : null;
    if (!names) return fail(res, 400, 'Send a list of usernames.');
    const ids = names.length ? (await q('SELECT user_id FROM profiles WHERE lower(username) = ANY($1::text[]) AND user_id<>$2', [names, req.user.id])).rows.map(r => r.user_id) : [];
    await q('DELETE FROM crp_close_friends WHERE user_id=$1', [req.user.id]);
    for (const f of ids) await q('INSERT INTO crp_close_friends(user_id,friend) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user.id, f]);
    close.set(req.user.id, new Set(ids)); res.json({ count: ids.length });
  });

  // ---- Hashtag autocomplete (from recent captions) ----
  let tagCache = { at: 0, tags: [] };
  r('/hashtags', 'get', async (req, res) => {
    if (Date.now() - tagCache.at > 5 * 60e3) {
      const counts = new Map();
      for (const row of (await q(`SELECT content->>'hook' h FROM fyp_publications ORDER BY published_at DESC LIMIT 600`)).rows)
        for (const t of String(row.h || '').match(/#[\p{L}\p{N}_]{2,30}/gu) || []) { const k = t.slice(1).toLowerCase(); counts.set(k, (counts.get(k) || 0) + 1); }
      for (const t of ['alhamdulillah', 'quran', 'sunnah', 'dua', 'jummah', 'ramadan', 'shukr', 'reminder', 'deen', 'subhanallah', 'mashallah', 'islam', 'salah', 'dhikr', 'ummah']) if (!counts.has(t)) counts.set(t, 0);
      tagCache = { at: Date.now(), tags: [...counts].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ tag: t, n })) };
    }
    const term = clean(req.query.q, 30).replace(/^#/, '').toLowerCase();
    res.json({ tags: tagCache.tags.filter(t => !term || t.tag.startsWith(term)).slice(0, 8) });
  });
};
