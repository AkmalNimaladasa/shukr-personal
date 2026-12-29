// Feature: courses — "Shukr Courses", a marketplace where anyone can sell recorded courses (any topic: Excel, design, Arabic, cooking…).
// Teachers build a course (sections → video / PDF / text lessons), submit it for review, the developer approves it, students buy it
// through ctx.createCheckout (respects PAYMENTS_OPEN + demo mode). On payment the teacher's net share goes to the Shukr wallet
// (ctx.walletCredit, kind 'course') and they cash out from /wallet. The platform commission is server-side only and never sent to members:
//   COURSE_PLATFORM_PCT (default 30) for sales found inside Shukr, COURSE_REF_PCT (default 15) when the buyer came through the teacher's own link.
// Lesson files live in the private bucket under crs/ and are streamed only to the owner, the developer, enrolled students or for free-preview lessons.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const TAKE = +(process.env.COURSE_PLATFORM_PCT || 30) / 100; // hidden
const TAKE_REF = +(process.env.COURSE_REF_PCT || 15) / 100;  // hidden: teacher brought the buyer
const MAX_MB = +(process.env.COURSE_LESSON_MAX_MB || 300);
const QUOTA_GB = +(process.env.COURSE_QUOTA_GB || 5);
const CATS = ['business', 'excel-office', 'tech', 'design', 'marketing', 'finance', 'languages', 'arabic', 'islamic-studies', 'quran', 'academics', 'personal-development', 'health-fitness', 'cooking', 'crafts', 'photo-video', 'parenting', 'other'];
const LEVELS = ['beginner', 'intermediate', 'advanced', 'all'];
const TYPES = { 'video/mp4': ['mp4', 'video'], 'video/quicktime': ['mov', 'video'], 'video/webm': ['webm', 'video'], 'application/pdf': ['pdf', 'pdf'] };
const MIME_BY_EXT = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', pdf: 'application/pdf' };
const FILE_RE = /^[a-f0-9-]{36}\.(mp4|mov|webm|pdf)$/;
const IMG = u => typeof u === 'string' && /^\/ugc\/[a-f0-9-]{36}\.(jpg|jpeg|png|webp|gif)$/.test(u);
const clean = (v, n) => typeof v === 'string' ? v.replace(/[<>\u0000-\u0008]/g, '').trim().slice(0, n) : '';
const list = (a, n, len) => (Array.isArray(a) ? a : typeof a === 'string' ? a.split('\n') : []).map(x => clean(String(x), len)).filter(Boolean).slice(0, n);
const money = n => Math.round(n * 100) / 100;
function sniff(h) {
  const s = (a, b) => h.subarray(a, b).toString('latin1');
  if (s(0, 4) === '%PDF') return 'application/pdf';
  if (h[0] === 0x1A && h[1] === 0x45 && h[2] === 0xDF && h[3] === 0xA3) return 'video/webm';
  if (s(4, 8) === 'ftyp') return s(8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4';
  return null;
}
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS crs_courses (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, subtitle TEXT, description TEXT,
    category TEXT NOT NULL DEFAULT 'other', level TEXT NOT NULL DEFAULT 'all', language TEXT NOT NULL DEFAULT 'English', price NUMERIC(10,2) NOT NULL DEFAULT 0, cover TEXT,
    outcomes JSONB NOT NULL DEFAULT '[]'::jsonb, requirements JSONB NOT NULL DEFAULT '[]'::jsonb, status TEXT NOT NULL DEFAULT 'draft', review_note TEXT,
    created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now(), published_at TIMESTAMPTZ)`,
  `CREATE INDEX IF NOT EXISTS idx_crs_status ON crs_courses(status, category, published_at DESC)`,
  `CREATE TABLE IF NOT EXISTS crs_sections (id SERIAL PRIMARY KEY, course_id INT NOT NULL REFERENCES crs_courses(id) ON DELETE CASCADE, title TEXT NOT NULL, pos INT NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS crs_lessons (id SERIAL PRIMARY KEY, course_id INT NOT NULL REFERENCES crs_courses(id) ON DELETE CASCADE, section_id INT NOT NULL REFERENCES crs_sections(id) ON DELETE CASCADE,
    title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'video', file TEXT, bytes BIGINT, duration_s INT, body TEXT, preview BOOLEAN NOT NULL DEFAULT false, pos INT NOT NULL DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS idx_crs_lessons ON crs_lessons(course_id, section_id, pos)`,
  `CREATE TABLE IF NOT EXISTS crs_files (file TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, mime TEXT NOT NULL, bytes BIGINT NOT NULL, duration_s INT, created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS crs_enrollments (id SERIAL PRIMARY KEY, course_id INT NOT NULL REFERENCES crs_courses(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending', price NUMERIC(10,2) NOT NULL DEFAULT 0, teacher_net NUMERIC(10,2) NOT NULL DEFAULT 0, via TEXT, paid BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(), activated_at TIMESTAMPTZ, completed_at TIMESTAMPTZ, UNIQUE(course_id, user_id))`,
  `CREATE INDEX IF NOT EXISTS idx_crs_enr_user ON crs_enrollments(user_id, status)`,
  `CREATE TABLE IF NOT EXISTS crs_progress (user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id INT NOT NULL REFERENCES crs_lessons(id) ON DELETE CASCADE, course_id INT NOT NULL,
    done BOOLEAN NOT NULL DEFAULT false, pos_s INT NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(user_id, lesson_id))`,
  `CREATE TABLE IF NOT EXISTS crs_reviews (course_id INT NOT NULL REFERENCES crs_courses(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, stars INT NOT NULL, body TEXT,
    created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(course_id, user_id))`
];

module.exports = function courses(ctx) {
  const { app, q, auth, wrap } = ctx;
  const s3 = ctx.s3 || null, bucket = process.env.S3_BUCKET;
  const dir = path.join(__dirname, '..', '..', '.uploads', 'crs');
  let ready = null;
  const ensure = () => ready || (ready = Promise.resolve(ctx.monetizeReady?.()).then(() => SCHEMA.reduce((p, s) => p.then(() => q(s)), Promise.resolve())).catch(e => { ready = null; throw e; }));
  ctx.coursesReady = ensure;
  const fail = (res, s, error, extra) => res.status(s).json({ error, ...(extra || {}) });
  const rows = async (s, p) => (await q(s, p)).rows;
  const one = async (s, p) => (await q(s, p)).rows[0];
  const isAdmin = u => !!(u && ctx.isAdmin?.(u));
  const bad = t => !!(t && ctx.profanity?.(t)?.flagged);
  const notify = (to, from, ref, text) => ctx.notify?.(to, from, 'course', String(ref), text);
  const R = '/api/courses';
  const hits = new Map();
  const limited = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); a.push(now); hits.set(key, a); if (hits.size > 5000) hits.clear(); return a.length > max; };

  // ---------- storage ----------
  async function put(file, tmp, mime, bytes) {
    if (s3) { const { PutObjectCommand } = require('@aws-sdk/client-s3');
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: 'crs/' + file, Body: fs.createReadStream(tmp), ContentLength: bytes, ContentType: mime })); await fsp.unlink(tmp).catch(() => {}); }
    else { await fsp.mkdir(dir, { recursive: true }); await fsp.rename(tmp, path.join(dir, file)).catch(async () => { await fsp.copyFile(tmp, path.join(dir, file)); await fsp.unlink(tmp); }); }
  }
  async function removeFile(file) {
    if (!FILE_RE.test(file || '')) return;
    try { if (s3) { const { DeleteObjectCommand } = require('@aws-sdk/client-s3'); await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: 'crs/' + file })); } else await fsp.unlink(path.join(dir, file)); } catch {}
    await q('DELETE FROM crs_files WHERE file=$1', [file]).catch(() => {});
  }

  // ---------- helpers ----------
  const who = async uid => one(`SELECT u.id, COALESCE(p.display_name,u.name) name, p.username, p.avatar, p.bio FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1`, [uid]);
  const CARD = `SELECT c.id,c.title,c.subtitle,c.category,c.level,c.language,c.price::float price,c.cover,c.user_id,c.published_at,COALESCE(p.display_name,u.name) teacher,p.username,
    (SELECT count(*)::int FROM crs_enrollments e WHERE e.course_id=c.id AND e.status='active') students,
    (SELECT COALESCE(avg(stars),0)::float FROM crs_reviews r WHERE r.course_id=c.id) rating, (SELECT count(*)::int FROM crs_reviews r WHERE r.course_id=c.id) reviews,
    (SELECT count(*)::int FROM crs_lessons l WHERE l.course_id=c.id) lessons, (SELECT COALESCE(sum(duration_s),0)::int FROM crs_lessons l WHERE l.course_id=c.id) seconds
    FROM crs_courses c JOIN users u ON u.id=c.user_id LEFT JOIN profiles p ON p.user_id=c.user_id`;
  const card = c => ({ ...c, rating: Math.round(c.rating * 10) / 10 });
  const getCourse = id => one('SELECT *, price::float price FROM crs_courses WHERE id=$1', [+id]);
  const ownCourse = async (req, res) => { const c = await getCourse(req.params.id); if (!c || (c.user_id !== req.user.id && !isAdmin(req.user))) { fail(res, 404, 'Course not found.'); return null; } return c; };
  const enrollment = (cid, uid) => one('SELECT * FROM crs_enrollments WHERE course_id=$1 AND user_id=$2', [cid, uid]);
  const hasAccess = async (c, user) => c.user_id === user.id || isAdmin(user) || (await enrollment(c.id, user.id))?.status === 'active';
  async function curriculum(cid, full) {
    const secs = await rows('SELECT id,title,pos FROM crs_sections WHERE course_id=$1 ORDER BY pos,id', [cid]);
    const ls = await rows(`SELECT id,section_id,title,kind,duration_s,preview,pos${full ? ',file,body,bytes' : ''} FROM crs_lessons WHERE course_id=$1 ORDER BY pos,id`, [cid]);
    return secs.map(s => ({ ...s, lessons: ls.filter(l => l.section_id === s.id).map(l => ({ ...l, bytes: l.bytes != null ? +l.bytes : undefined, url: full && l.file ? `${R}/media/${l.file}` : undefined, file: full ? l.file : undefined })) }));
  }
  async function progressOf(cid, uid) {
    const t = (await one('SELECT count(*)::int n FROM crs_lessons WHERE course_id=$1', [cid])).n;
    const d = (await one('SELECT count(*)::int n FROM crs_progress p JOIN crs_lessons l ON l.id=p.lesson_id WHERE p.course_id=$1 AND p.user_id=$2 AND p.done', [cid, uid])).n;
    return { total: t, done: d, pct: t ? Math.round(100 * d / t) : 0 };
  }

  app.get(R + '/meta', auth, (req, res) => res.json({ categories: CATS, levels: LEVELS, maxMb: MAX_MB }));

  // ---------- catalogue ----------
  app.get(R, auth, wrap(async (req, res) => { await ensure(); const f = req.query, a = [], w = [`c.status='published'`]; const P = v => { a.push(v); return '$' + a.length; };
    const t = clean(f.q, 80); if (t) { const p = P(t); w.push(`(c.title ILIKE '%'||${p}||'%' OR c.subtitle ILIKE '%'||${p}||'%' OR c.description ILIKE '%'||${p}||'%')`); }
    if (CATS.includes(f.cat)) w.push(`c.category=${P(f.cat)}`);
    if (f.price === 'free') w.push('c.price=0'); else if (f.price === 'paid') w.push('c.price>0');
    if (LEVELS.includes(f.level)) w.push(`c.level=${P(f.level)}`);
    const sort = f.sort === 'new' ? 'published_at DESC' : f.sort === 'rating' ? 'rating DESC, reviews DESC' : f.sort === 'price' ? 'price ASC' : 'students DESC, rating DESC, published_at DESC';
    const off = Math.max(0, Math.min(5000, +f.offset || 0));
    const list = await rows(`SELECT * FROM (${CARD} WHERE ${w.join(' AND ')}) x ORDER BY ${sort} LIMIT 21 OFFSET ${off}`, a);
    res.json({ courses: list.slice(0, 20).map(card), more: list.length > 20 }); }));

  app.get(R + '/:id(\\d+)', auth, wrap(async (req, res) => { await ensure();
    const c = await getCourse(req.params.id); const mine = c && c.user_id === req.user.id;
    if (!c || (c.status !== 'published' && !mine && !isAdmin(req.user) && (await enrollment(c.id, req.user.id))?.status !== 'active')) return fail(res, 404, 'This course isn’t available.');
    const base = card(await one(`${CARD} WHERE c.id=$1`, [c.id]));
    const e = await enrollment(c.id, req.user.id);
    const reviews = await rows(`SELECT r.stars,r.body,r.created_at,COALESCE(p.display_name,u.name) name,p.username,p.avatar,u.id user_id FROM crs_reviews r JOIN users u ON u.id=r.user_id LEFT JOIN profiles p ON p.user_id=r.user_id WHERE r.course_id=$1 ORDER BY r.created_at DESC LIMIT 30`, [c.id]);
    const myReview = (await one('SELECT stars,body FROM crs_reviews WHERE course_id=$1 AND user_id=$2', [c.id, req.user.id])) || null;
    const teacher = await who(c.user_id);
    const tStats = await one(`SELECT count(DISTINCT c.id)::int courses, (SELECT count(*)::int FROM crs_enrollments e JOIN crs_courses k ON k.id=e.course_id WHERE k.user_id=$1 AND e.status='active') students FROM crs_courses c WHERE c.user_id=$1 AND c.status='published'`, [c.user_id]);
    res.json({ course: { ...base, description: c.description, outcomes: c.outcomes, requirements: c.requirements, status: c.status, reviewNote: mine ? c.review_note : undefined },
      sections: await curriculum(c.id, false), teacher: { ...teacher, ...tStats }, enrolled: e?.status === 'active', pending: e?.status === 'pending', mine, admin: isAdmin(req.user),
      progress: e?.status === 'active' ? await progressOf(c.id, req.user.id) : null, reviews, myReview }); }));

  // ---------- buy / enroll ----------
  ctx.onPaid = ctx.onPaid || {};
  ctx.onPaid['crs-buy'] = async ref => { await ensure();
    const e = (await q(`UPDATE crs_enrollments SET status='active',paid=true,activated_at=now() WHERE id=$1 AND status<>'active' RETURNING *`, [+ref])).rows[0]; if (!e) return;
    const c = await getCourse(e.course_id); if (!c) return;
    const net = money(+e.price * (1 - (e.via === 'teacher' ? TAKE_REF : TAKE)));
    await q('UPDATE crs_enrollments SET teacher_net=$2 WHERE id=$1', [e.id, net]);
    if (ctx.walletCredit) await ctx.walletCredit(c.user_id, net, 'course', 'crs-' + e.id, `Course sale: ${c.title.slice(0, 80)}`);
    notify(c.user_id, e.user_id, c.id, `enrolled in “${c.title.slice(0, 60)}”`);
  };
  app.post(R + '/:id(\\d+)/enroll', auth, wrap(async (req, res) => { await ensure();
    if (limited('enr:' + req.user.id, 30, 3600e3)) return fail(res, 429, 'Too many attempts. Try again later.');
    const c = await getCourse(req.params.id); if (!c || c.status !== 'published') return fail(res, 404, 'This course isn’t available.');
    if (c.user_id === req.user.id) return fail(res, 400, 'This is your own course.');
    let e = await enrollment(c.id, req.user.id); if (e?.status === 'active') return res.json({ enrolled: true });
    const ref = clean(req.body?.ref, 40).replace(/^@/, '').toLowerCase();
    const t = ref ? await one('SELECT user_id FROM profiles WHERE lower(username)=$1', [ref]) : null;
    const via = t && t.user_id === c.user_id ? 'teacher' : 'shukr';
    e = (await q(`INSERT INTO crs_enrollments(course_id,user_id,price,via,status) VALUES($1,$2,$3,$4,'pending') ON CONFLICT(course_id,user_id) DO UPDATE SET price=$3, via=CASE WHEN crs_enrollments.via='teacher' THEN 'teacher' ELSE $4 END RETURNING *`, [c.id, req.user.id, c.price, via])).rows[0];
    if (!(c.price > 0)) { await q(`UPDATE crs_enrollments SET status='active',activated_at=now() WHERE id=$1`, [e.id]); notify(c.user_id, req.user.id, c.id, `joined your free course “${c.title.slice(0, 60)}”`); return res.json({ enrolled: true }); }
    if (!ctx.createCheckout) return fail(res, 503, 'Payments are being set up. Checkout will open soon.');
    res.json({ enrolled: false, checkout: await ctx.createCheckout(req, req.user, 'crs-buy', e.id, c.price, `Course: ${c.title.slice(0, 90)}`) }); }));

  // ---------- learning ----------
  app.get(R + '/:id(\\d+)/learn', auth, wrap(async (req, res) => { await ensure();
    const c = await getCourse(req.params.id); if (!c) return fail(res, 404, 'Course not found.');
    const access = await hasAccess(c, req.user);
    const secs = await curriculum(c.id, true);
    if (!access) secs.forEach(s => s.lessons.forEach(l => { if (!l.preview) { l.url = undefined; l.body = undefined; l.locked = true; } l.file = undefined; }));
    else secs.forEach(s => s.lessons.forEach(l => { l.file = undefined; }));
    const prog = await rows('SELECT lesson_id,done,pos_s FROM crs_progress WHERE course_id=$1 AND user_id=$2', [c.id, req.user.id]);
    const enrolled = (await enrollment(c.id, req.user.id))?.status === 'active';
    res.json({ course: { id: c.id, title: c.title, user_id: c.user_id, cover: c.cover, price: c.price, status: c.status }, access, enrolled, sections: secs,
      progress: Object.fromEntries(prog.map(p => [p.lesson_id, { done: p.done, pos: p.pos_s }])), summary: access ? await progressOf(c.id, req.user.id) : null }); }));
  app.post(R + '/progress', auth, wrap(async (req, res) => { await ensure();
    const l = await one('SELECT id,course_id FROM crs_lessons WHERE id=$1', [+req.body?.lessonId]); if (!l) return fail(res, 404, 'Lesson not found.');
    const c = await getCourse(l.course_id); if (!(await hasAccess(c, req.user))) return fail(res, 403, 'Enroll to track progress.');
    const pos = Math.max(0, Math.min(86400, Math.round(+req.body?.pos || 0)));
    const done = req.body?.done === true ? true : req.body?.done === false ? false : null;
    await q(`INSERT INTO crs_progress(user_id,lesson_id,course_id,done,pos_s) VALUES($1,$2,$3,COALESCE($4,false),$5) ON CONFLICT(user_id,lesson_id) DO UPDATE SET pos_s=$5, done=COALESCE($4,crs_progress.done), updated_at=now()`, [req.user.id, l.id, l.course_id, done, pos]);
    const p = await progressOf(l.course_id, req.user.id);
    if (p.total && p.done === p.total) await q(`UPDATE crs_enrollments SET completed_at=COALESCE(completed_at,now()) WHERE course_id=$1 AND user_id=$2 AND status='active'`, [l.course_id, req.user.id]);
    res.json({ ok: true, summary: p }); }));
  app.get(R + '/mine/learning', auth, wrap(async (req, res) => { await ensure();
    const list = await rows(`SELECT x.*, e.completed_at FROM (${CARD}) x JOIN crs_enrollments e ON e.course_id=x.id WHERE e.user_id=$1 AND e.status='active' ORDER BY e.activated_at DESC`, [req.user.id]);
    const out = []; for (const c of list) out.push({ ...card(c), progress: await progressOf(c.id, req.user.id), completed: !!c.completed_at });
    res.json({ courses: out }); }));
  app.post(R + '/:id(\\d+)/review', auth, wrap(async (req, res) => { await ensure();
    const c = await getCourse(req.params.id); const e = c && await enrollment(c.id, req.user.id); if (e?.status !== 'active') return fail(res, 403, 'Only students of this course can review it.');
    const stars = Math.round(+req.body?.stars); if (!(stars >= 1 && stars <= 5)) return fail(res, 400, 'Choose 1–5 stars.');
    const body = clean(req.body?.body, 1500); if (bad(body)) return fail(res, 400, 'Please keep reviews respectful.');
    await q(`INSERT INTO crs_reviews(course_id,user_id,stars,body) VALUES($1,$2,$3,$4) ON CONFLICT(course_id,user_id) DO UPDATE SET stars=$3, body=$4, created_at=now()`, [c.id, req.user.id, stars, body || null]);
    notify(c.user_id, req.user.id, c.id, `left a ${stars}-star review on “${c.title.slice(0, 60)}”`);
    res.json({ ok: true }); }));
  app.get(R + '/:id(\\d+)/certificate', auth, wrap(async (req, res) => { await ensure();
    const c = await getCourse(req.params.id); const e = c && await enrollment(c.id, req.user.id); if (e?.status !== 'active') return fail(res, 404, 'Certificate not found.');
    const p = await progressOf(c.id, req.user.id); if (!p.total || p.done < p.total) return fail(res, 403, 'Finish every lesson to get your certificate.', { progress: p });
    const t = await who(c.user_id), me = await who(req.user.id);
    res.json({ course: c.title, teacher: t?.name || 'Teacher', student: me?.name || req.user.name || 'Student', completedAt: e.completed_at || new Date(), id: `SHK-C${c.id}-${e.id}` }); }));

  // ---------- media (gated) ----------
  app.get(R + '/media/:file', auth, wrap(async (req, res) => { await ensure();
    const file = req.params.file; if (!FILE_RE.test(file)) return res.status(404).end();
    const l = await one('SELECT l.preview, l.course_id FROM crs_lessons l WHERE l.file=$1 LIMIT 1', [file]);
    let ok = false;
    if (l) { const c = await getCourse(l.course_id); ok = l.preview && c.status === 'published' || await hasAccess(c, req.user); }
    if (!ok) { const f = await one('SELECT user_id FROM crs_files WHERE file=$1', [file]); ok = !!f && (f.user_id === req.user.id || isAdmin(req.user)); }
    if (!ok) return fail(res, 403, 'Enroll to watch this lesson.');
    const mime = MIME_BY_EXT[file.split('.').pop()];
    res.setHeader('Content-Type', mime); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (mime === 'application/pdf') { res.setHeader('Content-Disposition', 'inline'); res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:"); }
    else res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (s3) { const { GetObjectCommand } = require('@aws-sdk/client-s3'); let r;
      try { r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: 'crs/' + file, ...(range ? { Range: req.headers.range } : {}) })); }
      catch (e) { const st = e?.$metadata?.httpStatusCode; return res.status(st === 416 ? 416 : 404).end(); }
      if (r.ContentRange) { res.status(206); res.setHeader('Content-Range', r.ContentRange); }
      if (r.ContentLength != null) res.setHeader('Content-Length', r.ContentLength);
      r.Body.on('error', () => res.destroy()); r.Body.pipe(res); return; }
    const full = path.join(dir, file); let st; try { st = await fsp.stat(full); } catch { return res.status(404).end(); }
    let start = 0, end = st.size - 1;
    if (range) { if (range[1] === '' && range[2] !== '') start = Math.max(0, st.size - +range[2]); else { start = +range[1] || 0; if (range[2] !== '') end = Math.min(end, +range[2]); }
      if (start > end || start >= st.size) { res.setHeader('Content-Range', `bytes */${st.size}`); return res.status(416).end(); }
      res.status(206); res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`); }
    res.setHeader('Content-Length', end - start + 1); fs.createReadStream(full, { start, end }).pipe(res); }));

  // Raw-body upload: POST /api/courses/upload, Content-Type = file MIME (video or PDF).
  app.post(R + '/upload', auth, wrap(async (req, res) => { await ensure();
    const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!TYPES[mime]) return fail(res, 415, 'Upload a video (MP4, MOV, WebM) or a PDF.');
    const [ext, kind] = TYPES[mime], limit = MAX_MB * 1024 * 1024;
    if (+(req.headers['content-length'] || 0) > limit) return fail(res, 413, `Files can be up to ${MAX_MB} MB. Split long videos into shorter lessons.`);
    const p = await one('SELECT banned FROM profiles WHERE user_id=$1', [req.user.id]); if (p?.banned) return fail(res, 403, 'Your account cannot upload right now.');
    if ((await one(`SELECT count(*)::int n FROM crs_files WHERE user_id=$1 AND created_at>now()-interval '1 hour'`, [req.user.id])).n >= 40) return fail(res, 429, 'Upload limit reached. Try again in an hour.');
    const used = +(await one('SELECT COALESCE(sum(bytes),0)::float b FROM crs_files WHERE user_id=$1', [req.user.id])).b;
    if (used > QUOTA_GB * 1024 ** 3) return fail(res, 413, `You’ve used your ${QUOTA_GB} GB of course storage. Delete unused lessons or contact us.`);
    const file = `${randomUUID()}.${ext}`, tmp = path.join(os.tmpdir(), 'crs-up-' + file);
    let bytes = 0, head = Buffer.alloc(0), tooBig = false;
    await new Promise((resolve, reject) => { const out = fs.createWriteStream(tmp);
      req.on('data', c => { bytes += c.length; if (head.length < 16) head = Buffer.concat([head, c]).subarray(0, 16); if (bytes > limit && !tooBig) { tooBig = true; req.unpipe(out); out.end(); req.resume(); } });
      req.on('error', reject); out.on('error', reject); out.on('finish', resolve); req.on('end', () => { if (tooBig) resolve(); }); req.pipe(out); });
    const bye = async (s, m) => { await fsp.unlink(tmp).catch(() => {}); return fail(res, s, m); };
    if (tooBig) return bye(413, `Files can be up to ${MAX_MB} MB.`);
    if (bytes < 32) return bye(400, 'That file is empty.');
    const actual = sniff(head);
    const okType = actual && (actual === mime || (TYPES[actual]?.[1] === 'video' && kind === 'video' && actual !== 'video/webm' && mime !== 'video/webm'));
    if (!okType) return bye(415, 'That file doesn’t look like a supported video or PDF.');
    const dur = Math.round(+req.headers['x-media-duration'] || 0);
    await put(file, tmp, mime, bytes);
    await q('INSERT INTO crs_files(file,user_id,kind,mime,bytes,duration_s) VALUES($1,$2,$3,$4,$5,$6)', [file, req.user.id, kind, mime, bytes, dur > 0 && dur < 86400 ? dur : null]);
    res.status(201).json({ file, kind, bytes, duration: dur > 0 && dur < 86400 ? dur : null }); }));

  // ---------- teaching ----------
  const details = b => {
    const out = {}, e = [];
    if (b.title !== undefined) { out.title = clean(b.title, 120); if (out.title.length < 5) e.push('Give the course a title (at least 5 characters).'); }
    if (b.subtitle !== undefined) out.subtitle = clean(b.subtitle, 200);
    if (b.description !== undefined) out.description = clean(b.description, 8000);
    if (b.category !== undefined) out.category = CATS.includes(b.category) ? b.category : 'other';
    if (b.level !== undefined) out.level = LEVELS.includes(b.level) ? b.level : 'all';
    if (b.language !== undefined) out.language = clean(b.language, 40) || 'English';
    if (b.price !== undefined) { const n = Math.round(+b.price * 100) / 100; if (!(n === 0 || (n >= 1 && n <= 500))) e.push('Price must be free ($0) or between $1 and $500.'); else out.price = n; }
    if (b.cover !== undefined) out.cover = IMG(b.cover) ? b.cover : null;
    if (b.outcomes !== undefined) out.outcomes = JSON.stringify(list(b.outcomes, 12, 160));
    if (b.requirements !== undefined) out.requirements = JSON.stringify(list(b.requirements, 8, 160));
    if ([out.title, out.subtitle, out.description].some(bad)) e.push('Please remove offensive words from the course text.');
    return { out, error: e[0] };
  };
  app.post(R + '/new', auth, wrap(async (req, res) => { await ensure();
    if (limited('new:' + req.user.id, 10, 86400e3)) return fail(res, 429, 'You’ve started a lot of courses today. Try again tomorrow.');
    const { out, error } = details({ title: req.body?.title ?? '', category: req.body?.category ?? 'other', price: req.body?.price ?? 0 }); if (error) return fail(res, 400, error);
    await ctx.ensureProfile?.(req.user).catch(() => {});
    const c = (await q('INSERT INTO crs_courses(user_id,title,category,price) VALUES($1,$2,$3,$4) RETURNING id', [req.user.id, out.title, out.category, out.price])).rows[0];
    await q(`INSERT INTO crs_sections(course_id,title,pos) VALUES($1,'Introduction',0)`, [c.id]);
    res.json({ id: c.id }); }));
  app.get(R + '/:id(\\d+)/edit', auth, wrap(async (req, res) => { await ensure(); const c = await ownCourse(req, res); if (!c) return;
    const files = await rows(`SELECT f.file,f.kind,f.bytes::float bytes,f.duration_s FROM crs_files f WHERE f.user_id=$1 AND NOT EXISTS (SELECT 1 FROM crs_lessons l WHERE l.file=f.file) ORDER BY f.created_at DESC LIMIT 20`, [c.user_id]);
    const students = (await one(`SELECT count(*)::int n FROM crs_enrollments WHERE course_id=$1 AND status='active'`, [c.id])).n;
    res.json({ course: { ...c, review_note: c.review_note }, sections: await curriculum(c.id, true), unusedFiles: files, students, categories: CATS, levels: LEVELS, maxMb: MAX_MB }); }));
  app.put(R + '/:id(\\d+)', auth, wrap(async (req, res) => { await ensure(); const c = await ownCourse(req, res); if (!c) return;
    const { out, error } = details(req.body || {}); if (error) return fail(res, 400, error);
    const keys = Object.keys(out); if (!keys.length) return res.json({ ok: true });
    await q(`UPDATE crs_courses SET ${keys.map((k, i) => `${k}=$${i + 2}${['outcomes', 'requirements'].includes(k) ? '::jsonb' : ''}`).join(',')}, updated_at=now() WHERE id=$1`, [c.id, ...keys.map(k => out[k])]);
    res.json({ ok: true }); }));
  app.post(R + '/:id(\\d+)/sections', auth, wrap(async (req, res) => { await ensure(); const c = await ownCourse(req, res); if (!c) return;
    const title = clean(req.body?.title, 120); if (!title) return fail(res, 400, 'Name the section.');
    if ((await one('SELECT count(*)::int n FROM crs_sections WHERE course_id=$1', [c.id])).n >= 50) return fail(res, 400, 'Up to 50 sections per course.');
    const pos = (await one('SELECT COALESCE(max(pos),-1)+1 p FROM crs_sections WHERE course_id=$1', [c.id])).p;
    res.json((await q('INSERT INTO crs_sections(course_id,title,pos) VALUES($1,$2,$3) RETURNING id,title,pos', [c.id, title, pos])).rows[0]); }));
  const ownSection = async (req, res) => { const s = await one('SELECT s.*, c.user_id FROM crs_sections s JOIN crs_courses c ON c.id=s.course_id WHERE s.id=$1', [+req.params.sid]);
    if (!s || (s.user_id !== req.user.id && !isAdmin(req.user))) { fail(res, 404, 'Section not found.'); return null; } return s; };
  app.put(R + '/sections/:sid(\\d+)', auth, wrap(async (req, res) => { await ensure(); const s = await ownSection(req, res); if (!s) return;
    const title = clean(req.body?.title, 120); if (!title) return fail(res, 400, 'Name the section.');
    await q('UPDATE crs_sections SET title=$2 WHERE id=$1', [s.id, title]); res.json({ ok: true }); }));
  app.delete(R + '/sections/:sid(\\d+)', auth, wrap(async (req, res) => { await ensure(); const s = await ownSection(req, res); if (!s) return;
    const n = (await one('SELECT count(*)::int n FROM crs_lessons WHERE section_id=$1', [s.id])).n; if (n) return fail(res, 400, 'Delete or move the lessons in this section first.');
    await q('DELETE FROM crs_sections WHERE id=$1', [s.id]); res.json({ ok: true }); }));
  const lessonIn = async (b, uid, admin) => {
    const kind = ['video', 'pdf', 'text'].includes(b.kind) ? b.kind : 'video';
    const title = clean(b.title, 140); if (!title) return { error: 'Give the lesson a title.' };
    if (bad(title)) return { error: 'Please remove offensive words from the title.' };
    const out = { title, kind, preview: b.preview === true, body: clean(b.body, 20000) || null, file: null, bytes: null, duration_s: null };
    if (kind === 'text') { if (!out.body || out.body.length < 20) return { error: 'Write the lesson text (at least 20 characters).' }; if (bad(out.body)) return { error: 'Please remove offensive words from the lesson.' }; }
    else { const f = FILE_RE.test(b.file || '') && await one('SELECT * FROM crs_files WHERE file=$1', [b.file]);
      if (!f || (f.user_id !== uid && !admin)) return { error: kind === 'pdf' ? 'Upload the PDF first.' : 'Upload the video first.' };
      if (f.kind !== kind) return { error: kind === 'pdf' ? 'That file isn’t a PDF.' : 'That file isn’t a video.' };
      Object.assign(out, { file: f.file, bytes: +f.bytes, duration_s: kind === 'video' ? (Math.round(+b.duration || 0) || f.duration_s || null) : null }); }
    return { out };
  };
  app.post(R + '/:id(\\d+)/lessons', auth, wrap(async (req, res) => { await ensure(); const c = await ownCourse(req, res); if (!c) return;
    const sid = +req.body?.sectionId; if (!(await one('SELECT 1 FROM crs_sections WHERE id=$1 AND course_id=$2', [sid, c.id]))) return fail(res, 400, 'Choose a section.');
    if ((await one('SELECT count(*)::int n FROM crs_lessons WHERE course_id=$1', [c.id])).n >= 300) return fail(res, 400, 'Up to 300 lessons per course.');
    const { out, error } = await lessonIn(req.body || {}, req.user.id, isAdmin(req.user)); if (error) return fail(res, 400, error);
    const pos = (await one('SELECT COALESCE(max(pos),-1)+1 p FROM crs_lessons WHERE section_id=$1', [sid])).p;
    const l = (await q('INSERT INTO crs_lessons(course_id,section_id,title,kind,file,bytes,duration_s,body,preview,pos) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [c.id, sid, out.title, out.kind, out.file, out.bytes, out.duration_s, out.body, out.preview, pos])).rows[0];
    await q('UPDATE crs_courses SET updated_at=now() WHERE id=$1', [c.id]); res.json({ id: l.id }); }));
  const ownLesson = async (req, res) => { const l = await one('SELECT l.*, c.user_id FROM crs_lessons l JOIN crs_courses c ON c.id=l.course_id WHERE l.id=$1', [+req.params.lid]);
    if (!l || (l.user_id !== req.user.id && !isAdmin(req.user))) { fail(res, 404, 'Lesson not found.'); return null; } return l; };
  app.put(R + '/lessons/:lid(\\d+)', auth, wrap(async (req, res) => { await ensure(); const l = await ownLesson(req, res); if (!l) return;
    const b = { kind: l.kind, file: l.file, duration: l.duration_s, body: l.body, title: l.title, preview: l.preview, ...(req.body || {}) };
    const { out, error } = await lessonIn(b, l.user_id, isAdmin(req.user)); if (error) return fail(res, 400, error);
    let sid = l.section_id; if (req.body?.sectionId && +req.body.sectionId !== l.section_id) { if (!(await one('SELECT 1 FROM crs_sections WHERE id=$1 AND course_id=$2', [+req.body.sectionId, l.course_id]))) return fail(res, 400, 'Choose a section.'); sid = +req.body.sectionId; }
    await q('UPDATE crs_lessons SET title=$2,kind=$3,file=$4,bytes=$5,duration_s=$6,body=$7,preview=$8,section_id=$9 WHERE id=$1', [l.id, out.title, out.kind, out.file, out.bytes, out.duration_s, out.body, out.preview, sid]);
    if (l.file && l.file !== out.file) await removeFile(l.file);
    res.json({ ok: true }); }));
  app.post(R + '/lessons/:lid(\\d+)/move', auth, wrap(async (req, res) => { await ensure(); const l = await ownLesson(req, res); if (!l) return;
    const sib = await rows('SELECT id FROM crs_lessons WHERE section_id=$1 ORDER BY pos,id', [l.section_id]); const i = sib.findIndex(x => x.id === l.id), j = i + (req.body?.dir === 'up' ? -1 : 1);
    if (j >= 0 && j < sib.length) { [sib[i], sib[j]] = [sib[j], sib[i]]; for (let k = 0; k < sib.length; k++) await q('UPDATE crs_lessons SET pos=$2 WHERE id=$1', [sib[k].id, k]); }
    res.json({ ok: true }); }));
  app.delete(R + '/lessons/:lid(\\d+)', auth, wrap(async (req, res) => { await ensure(); const l = await ownLesson(req, res); if (!l) return;
    await q('DELETE FROM crs_lessons WHERE id=$1', [l.id]); if (l.file) await removeFile(l.file); res.json({ ok: true }); }));
  app.delete(R + '/files/:file', auth, wrap(async (req, res) => { await ensure(); const f = await one('SELECT * FROM crs_files WHERE file=$1', [req.params.file]);
    if (!f || (f.user_id !== req.user.id && !isAdmin(req.user))) return fail(res, 404, 'File not found.');
    if (await one('SELECT 1 FROM crs_lessons WHERE file=$1', [f.file])) return fail(res, 400, 'This file is used by a lesson.');
    await removeFile(f.file); res.json({ ok: true }); }));
  app.post(R + '/:id(\\d+)/submit', auth, wrap(async (req, res) => { await ensure(); const c = await ownCourse(req, res); if (!c) return;
    if (c.status === 'published') return res.json({ status: 'published' });
    const miss = [];
    if (!c.cover) miss.push('a cover image'); if (!c.description || c.description.length < 80) miss.push('a description (at least 80 characters)');
    if (!(c.outcomes || []).length) miss.push('what students will learn');
    const n = (await one(`SELECT count(*)::int n, count(*) FILTER (WHERE kind='video')::int v FROM crs_lessons WHERE course_id=$1`, [c.id]));
    if (n.n < 3) miss.push('at least 3 lessons'); if (!n.v) miss.push('at least one video lesson');
    if (miss.length) return fail(res, 400, 'Before submitting, add ' + miss.join(', ') + '.', { missing: miss });
    await q(`UPDATE crs_courses SET status='review', review_note=NULL, updated_at=now() WHERE id=$1`, [c.id]);
    for (const a of (ctx.adminEmails || [])) { const u = await one('SELECT id FROM users WHERE lower(email)=$1', [a]).catch(() => null); if (u) notify(u.id, c.user_id, c.id, `submitted the course “${c.title.slice(0, 60)}” for review`); }
    res.json({ status: 'review' }); }));
  app.post(R + '/:id(\\d+)/visibility', auth, wrap(async (req, res) => { await ensure(); const c = await ownCourse(req, res); if (!c) return;
    const hide = req.body?.hidden === true;
    if (hide && c.status === 'published') await q(`UPDATE crs_courses SET status='unlisted' WHERE id=$1`, [c.id]);
    else if (!hide && c.status === 'unlisted') await q(`UPDATE crs_courses SET status='published' WHERE id=$1`, [c.id]);
    res.json({ ok: true }); }));
  app.delete(R + '/:id(\\d+)', auth, wrap(async (req, res) => { await ensure(); const c = await ownCourse(req, res); if (!c) return;
    if ((await one(`SELECT count(*)::int n FROM crs_enrollments WHERE course_id=$1 AND (status='active' OR paid)`, [c.id])).n) return fail(res, 400, 'Students are enrolled, so this course can’t be deleted. Hide it from the catalogue instead — your students keep access.');
    const files = await rows('SELECT file FROM crs_lessons WHERE course_id=$1 AND file IS NOT NULL', [c.id]);
    await q('DELETE FROM crs_courses WHERE id=$1', [c.id]); for (const f of files) await removeFile(f.file);
    res.json({ ok: true }); }));
  app.get(R + '/teach', auth, wrap(async (req, res) => { await ensure();
    const list = await rows(`SELECT c.id,c.title,c.status,c.price::float price,c.cover,c.review_note,c.updated_at,
      (SELECT count(*)::int FROM crs_enrollments e WHERE e.course_id=c.id AND e.status='active') students,
      (SELECT COALESCE(sum(teacher_net),0)::float FROM crs_enrollments e WHERE e.course_id=c.id AND e.paid) earned,
      (SELECT count(*)::int FROM crs_lessons l WHERE l.course_id=c.id) lessons,
      (SELECT COALESCE(avg(stars),0)::float FROM crs_reviews r WHERE r.course_id=c.id) rating FROM crs_courses c WHERE c.user_id=$1 ORDER BY c.updated_at DESC`, [req.user.id]);
    const month = (await one(`SELECT COALESCE(sum(e.teacher_net),0)::float s, count(*)::int n FROM crs_enrollments e JOIN crs_courses c ON c.id=e.course_id WHERE c.user_id=$1 AND e.paid AND e.activated_at>date_trunc('month',now())`, [req.user.id]));
    const me = await who(req.user.id);
    res.json({ courses: list.map(c => ({ ...c, rating: Math.round(c.rating * 10) / 10 })), totals: { earned: money(list.reduce((s, c) => s + c.earned, 0)), students: list.reduce((s, c) => s + c.students, 0), monthEarned: money(month.s), monthSales: month.n }, username: me?.username || null, admin: isAdmin(req.user) }); }));

  // ---------- developer review + revenue ----------
  const adminOnly = (req, res) => { if (!isAdmin(req.user)) { fail(res, 403, 'Admins only'); return false; } return true; };
  app.get(R + '/admin/queue', auth, wrap(async (req, res) => { await ensure(); if (!adminOnly(req, res)) return;
    const st = ['review', 'published', 'unlisted', 'rejected', 'draft'].includes(req.query.status) ? req.query.status : 'review';
    res.json({ courses: (await rows(`SELECT * FROM (${CARD}) x JOIN (SELECT id cid,status,updated_at FROM crs_courses) s ON s.cid=x.id WHERE s.status=$1 ORDER BY s.updated_at DESC LIMIT 100`, [st])).map(card) }); }));
  app.post(R + '/admin/:id(\\d+)/decide', auth, wrap(async (req, res) => { await ensure(); if (!adminOnly(req, res)) return;
    const c = await getCourse(req.params.id); if (!c) return fail(res, 404, 'Course not found.');
    const act = req.body?.action, note = clean(req.body?.note, 600) || null;
    if (act === 'approve') { await q(`UPDATE crs_courses SET status='published', review_note=NULL, published_at=COALESCE(published_at,now()) WHERE id=$1`, [c.id]); notify(c.user_id, req.user.id, c.id, `approved your course “${c.title.slice(0, 60)}” — it’s live`); }
    else if (act === 'reject' || act === 'unpublish') { if (!note) return fail(res, 400, 'Tell the teacher what to change.'); await q(`UPDATE crs_courses SET status='rejected', review_note=$2 WHERE id=$1`, [c.id, note]); notify(c.user_id, req.user.id, c.id, `asked for changes to “${c.title.slice(0, 60)}”: ${note.slice(0, 120)}`); }
    else return fail(res, 400, 'Unknown action');
    res.json({ ok: true }); }));
  app.get(R + '/admin/stats', auth, wrap(async (req, res) => { await ensure(); if (!adminOnly(req, res)) return;
    const s = await one(`SELECT COALESCE(sum(price),0)::float gross, COALESCE(sum(teacher_net),0)::float teachers, count(*)::int sales, count(*) FILTER (WHERE via='teacher')::int teacher_link_sales FROM crs_enrollments WHERE paid`);
    const c = await one(`SELECT count(*) FILTER (WHERE status='published')::int published, count(*) FILTER (WHERE status='review')::int in_review, count(DISTINCT user_id)::int teacher_count FROM crs_courses`);
    res.json({ ...s, commission: money(s.gross - s.teachers), ...c, rates: { platformPct: TAKE * 100, teacherLinkPct: TAKE_REF * 100 } }); }));

  // ---------- Alim connector ----------
  if (ctx.alimData) ctx.alimData.courses = async user => { await ensure();
    const l = await rows(`SELECT c.id,c.title FROM crs_enrollments e JOIN crs_courses c ON c.id=e.course_id WHERE e.user_id=$1 AND e.status='active' ORDER BY e.activated_at DESC LIMIT 6`, [user.id]);
    const out = []; for (const c of l) out.push({ title: c.title.slice(0, 80), progressPct: (await progressOf(c.id, user.id)).pct, link: `/courses/learn/${c.id}` });
    return { enrolled: out, teaching: (await one(`SELECT count(*)::int n FROM crs_courses WHERE user_id=$1`, [user.id])).n }; };
};
