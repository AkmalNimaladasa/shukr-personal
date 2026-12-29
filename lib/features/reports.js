// Unified safety & reporting: POST /api/reports, admin queue, profanity filter (ctx.profanity), DM auto-flag (ctx.onDmSent).
const path = require('path');
const LIST = (() => { try { return require(path.join(__dirname, '..', 'data', 'profanity.json')); } catch { return { words: [], prefixes: [], phrases: [] }; } })();

const KINDS = ['post', 'comment', 'message', 'user', 'listing', 'gig', 'job', 'room', 'story', 'ai', 'other'];
const REASONS = ['spam', 'harassment', 'hate', 'profanity', 'nudity', 'violence', 'scam', 'misinformation', 'impersonation', 'self-harm', 'bug', 'other'];
const STATUSES = ['open', 'reviewing', 'actioned', 'dismissed'];
const FEEDBACK_TO = 'akmal@terminusapp.ai';
const DAILY_LIMIT = 20;
const CRISIS = 'If you or someone else is in immediate danger, call your local emergency number now (999 UK · 911 US/Canada · 112 EU · 000 Australia). ' +
  'You can talk to someone today: Samaritans 116 123 (UK & Ireland, free, 24/7), 988 Suicide & Crisis Lifeline (US, call or text 988), ' +
  'or find a free helpline in your country at findahelpline.com. You are not alone — reaching out is a sign of strength.';

// ---- Profanity: whole-token matching so 'assalamu', 'class', 'Scunthorpe' never trip it ----
const WORDS = new Set((LIST.words || []).map(w => w.toLowerCase()));
const PREFIXES = (LIST.prefixes || []).map(w => w.toLowerCase());
const PHRASES = (LIST.phrases || []).map(p => p.map(w => w.toLowerCase()));
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
function tokens(text) {
  const s = String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').slice(0, 5000);
  return s.split(/[^a-z0-9@$!*]+/).map(t => t.replace(/^[!$@*]+|[!$@*]+$/g, '')).filter(Boolean).map(t => {
    // fold leetspeak only for tokens that contain letters (so '911' or '2024' stay numbers)
    let w = /[a-z]/.test(t) ? t.replace(/[013457@$!]/g, c => LEET[c]) : t;
    w = w.replace(/\*/g, '').replace(/[^a-z0-9]/g, '');
    return w.replace(/([a-z])\1{2,}/g, '$1$1'); // 'fuuuuck' -> 'fuuck'
  }).filter(Boolean);
}
function profanity(text) {
  const toks = tokens(text), found = new Set();
  for (const t of toks) {
    const t1 = t.replace(/([a-z])\1+/g, '$1'); // also try fully de-duplicated ('fuuck' -> 'fuck')
    if (WORDS.has(t) || WORDS.has(t1)) found.add(WORDS.has(t) ? t : t1);
    else if (PREFIXES.some(p => t.startsWith(p))) found.add(t);
  }
  for (const ph of PHRASES) for (let i = 0; i + ph.length <= toks.length; i++) if (ph.every((w, j) => toks[i + j] === w)) { found.add(ph.join(' ')); break; }
  const words = [...found].slice(0, 10);
  return { flagged: words.length > 0, words };
}

module.exports = function (ctx) {
  const { app, q, auth, wrap } = ctx;
  ctx.profanity = profanity;
  const isAdmin = u => !!(u && ctx.isAdmin?.(u));
  const fail = (res, s, error) => res.status(s).json({ error });
  let ready; const ensure = () => ready ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS rp_reports (id SERIAL PRIMARY KEY, reporter INT REFERENCES users(id) ON DELETE SET NULL,
      kind TEXT NOT NULL, target_id TEXT NOT NULL DEFAULT '', target_owner INT, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
      snapshot JSONB, status TEXT NOT NULL DEFAULT 'open', admin_note TEXT, action TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ)`);
    await q('CREATE INDEX IF NOT EXISTS rp_reports_status ON rp_reports(status, created_at DESC)');
    await q('CREATE INDEX IF NOT EXISTS rp_reports_dedupe ON rp_reports(reporter, kind, target_id, created_at)');
  })().catch(e => { ready = null; throw e; });

  const one = async (sql, p) => (await q(sql, p).catch(() => ({ rows: [] }))).rows[0];
  const cut = (s, n) => String(s == null ? '' : s).slice(0, n);
  const isInt = s => /^\d{1,9}$/.test(s);

  // Server-side copy of the reported content + its owner (best effort; never trusts the client).
  async function snapshotOf(kind, id, viewer) {
    let r;
    switch (kind) {
      case 'post':
        if (isInt(id) && (r = await one('SELECT user_id, body, image FROM posts WHERE id=$1', [+id]))) return { owner: r.user_id, snap: { src: 'posts', text: cut(r.body, 2000), image: r.image || null } };
        if ((r = await one('SELECT user_id, content FROM fyp_publications WHERE id=$1', [id]))) { const c = r.content || {}; return { owner: r.user_id, snap: { src: 'fyp_publications', text: cut([c.title, c.hook, c.caption, c.body].filter(Boolean).join(' · '), 2000), media: cut(c.media?.src || c.media?.slides?.[0]?.src || '', 300) || null } }; }
        return {};
      case 'comment':
        if (!isInt(id)) { const m = /^c:(\d{1,9})$/.exec(id); if (m && (r = await one('SELECT user_id, body, post_id FROM comments WHERE id=$1', [+m[1]]))) return { owner: r.user_id, snap: { src: 'comments', text: cut(r.body, 2000), postId: r.post_id } }; return {}; }
        if ((r = await one('SELECT user_id, body, lesson_id FROM fyp_comments WHERE id=$1', [+id]))) return { owner: r.user_id, snap: { src: 'fyp_comments', text: cut(r.body, 2000), postId: r.lesson_id } };
        if ((r = await one('SELECT user_id, body, post_id FROM comments WHERE id=$1', [+id]))) return { owner: r.user_id, snap: { src: 'comments', text: cut(r.body, 2000), postId: r.post_id } };
        return {};
      case 'message':
        if ((r = await one('SELECT sender, body, kind, media, conversation_id FROM social_messages WHERE id=$1', [id]))) return { owner: r.sender, conv: r.conversation_id, snap: { src: 'social_messages', text: cut(r.body, 2000), kind: r.kind || 'text', media: r.media?.url || null, conversationId: r.conversation_id } };
        return {};
      case 'listing':
        if (isInt(id) && (r = await one('SELECT user_id, title, description, price, currency FROM listings WHERE id=$1', [+id]))) return { owner: r.user_id, snap: { src: 'listings', text: cut(r.title + ' — ' + (r.description || ''), 2000), price: r.price + ' ' + r.currency } };
        return {};
      case 'gig':
        if (isInt(id) && (r = await one('SELECT client, title, description FROM gigs WHERE id=$1', [+id]))) return { owner: r.client, snap: { src: 'gigs', text: cut(r.title + ' — ' + (r.description || ''), 2000) } };
        return {};
      case 'job':
        if (isInt(id) && (r = await one('SELECT user_id, title, company, description FROM jobs WHERE id=$1', [+id]))) return { owner: r.user_id, snap: { src: 'jobs', text: cut(`${r.title} @ ${r.company} — ${r.description || ''}`, 2000) } };
        return {};
      case 'story':
        if ((r = await one('SELECT user_id, caption FROM social_stories WHERE id=$1', [id]))) return { owner: r.user_id, snap: { src: 'social_stories', text: cut(r.caption, 500) } };
        return {};
      case 'user':
        r = isInt(id) ? await one('SELECT p.user_id, p.username, COALESCE(p.display_name,u.name) name, p.bio FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1', [+id])
          : await one('SELECT p.user_id, p.username, p.display_name name, p.bio FROM profiles p WHERE lower(p.username)=lower($1)', [id.replace(/^@/, '')]);
        if (r) return { owner: r.user_id, snap: { src: 'users', username: r.username || null, name: cut(r.name, 80), text: cut(r.bio, 500) } };
        return {};
      case 'ai': // an Alim answer (AI output). Owner stays null: the reporter is the only person who saw it.
        if (isInt(id) && (r = await one("SELECT m.content, m.conversation_id FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.id=$1 AND m.role='assistant' AND c.user_id=$2", [+id, viewer || 0]))) return { snap: { src: 'messages', text: cut(r.content, 3000), conv: r.conversation_id } };
        return {};
      default: return {};
    }
  }

  async function mailReport(r, reporterEmail) {
    if (!(ctx.mailConfigured?.() && ctx.sendMail)) return false;
    const body = [`Report #${r.id}`, `Kind: ${r.kind}`, `Reason: ${r.reason}`, `Target: ${r.target_id || '-'}`, `Target owner user id: ${r.target_owner ?? '-'}`,
      `Reporter: ${reporterEmail || (r.reporter ? 'user ' + r.reporter : 'automatic filter')}`, '', 'Details:', r.details || '(none)', '',
      'Snapshot:', r.snapshot ? JSON.stringify(r.snapshot, null, 1).slice(0, 3000) : '(none)', '', 'Review: /#/admin/reports'].join('\n');
    try { await ctx.sendMail(FEEDBACK_TO, `[Shukr report] ${r.kind}/${r.reason}`, body); return true; } catch (e) { console.error('report mail', e.message); return false; }
  }

  async function createReport({ reporter, reporterEmail, kind, targetId, reason, details, extra }) {
    await ensure();
    const s = kind === 'other' ? {} : await snapshotOf(kind, targetId, reporter);
    const snap = s.snap || extra ? { ...(s.snap || {}), ...(extra || {}) } : null;
    const r = (await q('INSERT INTO rp_reports(reporter,kind,target_id,target_owner,reason,details,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [reporter, kind, targetId, s.owner ?? null, reason, details, snap ? JSON.stringify(snap) : null])).rows[0];
    mailReport(r, reporterEmail).catch(() => {});
    return r;
  }

  app.post('/api/reports', auth, wrap(async (req, res) => {
    await ensure(); const b = req.body || {};
    const kind = String(b.kind || ''), reason = String(b.reason || '');
    let targetId = b.targetId == null ? '' : String(b.targetId).trim();
    const details = typeof b.details === 'string' ? b.details.trim() : '';
    if (!KINDS.includes(kind)) return fail(res, 400, 'Choose what you are reporting.');
    if (!REASONS.includes(reason)) return fail(res, 400, 'Choose a reason.');
    if (b.details != null && typeof b.details !== 'string') return fail(res, 400, 'Invalid details.');
    if (details.length > 1000) return fail(res, 400, 'Please keep details under 1000 characters.');
    if (targetId.length > 120 || /[\u0000-\u001f]/.test(targetId)) return fail(res, 400, 'Invalid target.');
    if (kind !== 'other' && !targetId) return fail(res, 400, 'Missing target.');
    if (kind === 'other' && !details && !targetId) return fail(res, 400, 'Please describe the problem.');
    let extra = null;
    if (kind === 'other') {
      const cat = String(b.category || '').slice(0, 20), link = typeof b.link === 'string' ? b.link.trim().slice(0, 300) : '';
      extra = { category: ['bug', 'abuse', 'scam', 'content', 'account', 'other'].includes(cat) ? cat : 'other', link: /^https?:\/\/\S+$/i.test(link) ? link : null, page: cut(b.page, 200) || null, ua: cut(req.headers['user-agent'], 200) };
      if (!targetId) targetId = 'form-' + Date.now();
    }
    // Dedupe: same reporter + kind + target within 24h
    if (kind !== 'other') {
      const dup = (await q("SELECT id FROM rp_reports WHERE reporter=$1 AND kind=$2 AND target_id=$3 AND created_at>now()-interval '24 hours' LIMIT 1", [req.user.id, kind, targetId])).rows[0];
      if (dup) return res.json({ ok: true, id: dup.id, duplicate: true, message: 'You already reported this. We are on it.', ...(reason === 'self-harm' ? { crisis: CRISIS } : {}) });
    }
    const n = (await q("SELECT count(*)::int n FROM rp_reports WHERE reporter=$1 AND created_at>now()-interval '24 hours'", [req.user.id])).rows[0].n;
    if (n >= DAILY_LIMIT) return fail(res, 429, 'You have sent a lot of reports today. Please try again tomorrow.');
    const r = await createReport({ reporter: req.user.id, reporterEmail: req.user.email, kind, targetId, reason, details, extra });
    if (r.target_owner && r.target_owner === req.user.id && kind !== 'other') { /* reporting own content is allowed (e.g. to flag a bug) */ }
    res.status(201).json({ ok: true, id: r.id, ownerKnown: !!r.target_owner, message: 'We review every report. Thank you for keeping Shukr safe.', ...(reason === 'self-harm' ? { crisis: CRISIS } : {}) });
  }));

  // Who owns this target? (lets the client offer "Also block this user" with a username)
  app.get('/api/reports/owner', auth, wrap(async (req, res) => {
    const kind = String(req.query.kind || ''), id = String(req.query.id || '').slice(0, 120);
    if (!KINDS.includes(kind) || kind === 'other' || !id) return res.json({ username: null });
    const s = await snapshotOf(kind, id); if (!s.owner || s.owner === req.user.id) return res.json({ username: null });
    const p = await one('SELECT username FROM profiles WHERE user_id=$1', [s.owner]);
    res.json({ username: p?.username || null });
  }));

  // DM auto-flag hook: call after a DM is stored. Never throws.
  ctx.onDmSent = async (convId, senderId, text, msgId) => {
    try {
      const pf = profanity(text); if (!pf.flagged) return null;
      await ensure();
      const target = msgId ? String(msgId) : 'conv:' + String(convId);
      const dup = (await q("SELECT id FROM rp_reports WHERE reporter IS NULL AND kind='message' AND target_owner=$1 AND snapshot->>'conversationId'=$2 AND created_at>now()-interval '1 hour' LIMIT 1", [senderId, String(convId)])).rows[0];
      if (dup) return dup.id; // one auto-flag per sender per conversation per hour
      const s = msgId ? await snapshotOf('message', target) : {};
      const snap = { ...(s.snap || { src: 'social_messages', text: cut(text, 2000), conversationId: String(convId) }), conversationId: String(convId), auto: true, words: pf.words };
      const r = (await q('INSERT INTO rp_reports(reporter,kind,target_id,target_owner,reason,details,snapshot) VALUES(NULL,$1,$2,$3,$4,$5,$6) RETURNING *',
        ['message', target, senderId, 'profanity', 'Auto-flagged by profanity filter: ' + pf.words.join(', '), JSON.stringify(snap)])).rows[0];
      mailReport(r, null).catch(() => {});
      return r.id;
    } catch (e) { console.error('onDmSent', e.message); return null; }
  };

  // ---- Profanity check for clients (e.g. warn before posting) ----
  app.post('/api/reports/check', auth, wrap(async (req, res) => { const t = typeof req.body?.text === 'string' ? req.body.text.slice(0, 5000) : ''; res.json(profanity(t)); }));

  // ---- Admin ----
  const hidden = {
    post: async (id, snap) => (snap?.src === 'posts' || (isInt(id) && !snap)) ? q("UPDATE posts SET status='hidden', mod_reason='Hidden after report' WHERE id=$1", [+id])
      : q(`UPDATE fyp_publications SET content=jsonb_set(content,'{visibility}','"private"') || '{"moderated":true}'::jsonb WHERE id=$1`, [id]),
    comment: async (id, snap) => { const m = /^c:(\d+)$/.exec(id); if (m || snap?.src === 'comments') return q("UPDATE comments SET status='hidden' WHERE id=$1", [+(m ? m[1] : id)]); return q('UPDATE fyp_comments SET hidden=true WHERE id=$1', [+id]); },
    message: async id => q('UPDATE social_messages SET deleted=true WHERE id=$1', [id]),
    listing: async id => q("UPDATE listings SET status='removed', updated_at=now() WHERE id=$1", [+id]),
    gig: async id => q("UPDATE gigs SET status='removed' WHERE id=$1", [+id]),
    job: async id => q("UPDATE jobs SET status='removed' WHERE id=$1", [+id]),
    story: async id => q('UPDATE social_stories SET expires_at=now() WHERE id=$1', [id]),
  };

  app.get('/api/reports/admin', auth, wrap(async (req, res) => {
    if (!isAdmin(req.user)) return fail(res, 403, 'Admins only');
    await ensure(); const st = String(req.query.status || 'open'), kind = String(req.query.kind || '');
    const rows = (await q(`SELECT r.*, ru.email reporter_email, rp.username reporter_username, op.username owner_username, COALESCE(op.display_name, ou.name) owner_name
      FROM rp_reports r LEFT JOIN users ru ON ru.id=r.reporter LEFT JOIN profiles rp ON rp.user_id=r.reporter
      LEFT JOIN users ou ON ou.id=r.target_owner LEFT JOIN profiles op ON op.user_id=r.target_owner
      WHERE ($1='all' OR r.status=$1) AND ($2='' OR r.kind=$2) ORDER BY r.created_at DESC LIMIT 200`, [STATUSES.includes(st) ? st : 'all', KINDS.includes(kind) ? kind : ''])).rows;
    const counts = Object.fromEntries((await q('SELECT status, count(*)::int n FROM rp_reports GROUP BY status')).rows.map(r => [r.status, r.n]));
    res.json({ reports: rows, counts, mail: !!ctx.mailConfigured?.() });
  }));

  app.post('/api/reports/admin/:id', auth, wrap(async (req, res) => {
    if (!isAdmin(req.user)) return fail(res, 403, 'Admins only');
    await ensure(); if (!isInt(req.params.id)) return fail(res, 400, 'Bad id');
    const b = req.body || {}, status = String(b.status || ''), action = String(b.action || 'none'), note = typeof b.note === 'string' ? b.note.trim().slice(0, 1000) : null;
    if (!STATUSES.includes(status)) return fail(res, 400, 'Invalid status');
    if (!['hide', 'none'].includes(action)) return fail(res, 400, 'Invalid action');
    const r = (await q('SELECT * FROM rp_reports WHERE id=$1', [+req.params.id])).rows[0]; if (!r) return fail(res, 404, 'Report not found');
    let hiddenOk = false;
    if (action === 'hide') {
      const h = hidden[r.kind]; if (!h) return fail(res, 400, `Hiding is not supported for ${r.kind} reports.`);
      const out = await h(r.target_id, r.snapshot); hiddenOk = !!(out && out.affectedRows !== 0);
    }
    const u = (await q('UPDATE rp_reports SET status=$2, admin_note=COALESCE($3, admin_note), action=CASE WHEN $4 THEN $5 ELSE action END, updated_at=now() WHERE id=$1 RETURNING *',
      [r.id, status, note, action === 'hide', 'hidden'])).rows[0];
    // Resolve sibling reports on the same target together
    if (action === 'hide' || status === 'actioned') await q("UPDATE rp_reports SET status=$3, updated_at=now() WHERE kind=$1 AND target_id=$2 AND status IN ('open','reviewing') AND id<>$4", [r.kind, r.target_id, status, r.id]);
    res.json({ ok: true, report: u, hidden: action === 'hide' ? hiddenOk : undefined });
  }));
};
module.exports.profanity = profanity;
