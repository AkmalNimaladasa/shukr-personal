// Jobs Pro (server): LinkedIn/Indeed-level jobs on top of lib/jobs-market.js tables.
// Rich job posts (jobs.details JSONB + searchable columns), advanced search, saved searches + daily-capped push alerts,
// reusable CV profile, screening questions, seeker tracker, employer pipeline with private notes and DM.
// Paid access rule unchanged: job_access plans jobs-seek / jobs-hire (admins bypass); paying stays on /api/jobs/subscribe.
let PLANS = { 'jobs-seek': 2, 'jobs-hire': 8 };
try { PLANS = require('../jobs-market').JOB_PLANS || PLANS; } catch {}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS job_access (user_id INT REFERENCES users(id) ON DELETE CASCADE, plan TEXT, until TIMESTAMPTZ NOT NULL, PRIMARY KEY(user_id, plan))`,
  `CREATE TABLE IF NOT EXISTS jobs (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, company TEXT NOT NULL, location TEXT, remote BOOLEAN DEFAULT false,
    type TEXT DEFAULT 'full-time', salary TEXT, description TEXT NOT NULL, apply_email TEXT, apply_url TEXT, status TEXT NOT NULL DEFAULT 'open', created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS job_applications (id SERIAL PRIMARY KEY, job_id INT REFERENCES jobs(id) ON DELETE CASCADE, user_id INT REFERENCES users(id) ON DELETE CASCADE, note TEXT, cv_url TEXT,
    status TEXT NOT NULL DEFAULT 'sent', created_at TIMESTAMPTZ DEFAULT now(), UNIQUE(job_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS job_saved (user_id INT, job_id INT REFERENCES jobs(id) ON DELETE CASCADE, PRIMARY KEY(user_id, job_id))`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '{}'::jsonb`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS workplace TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS seniority TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS annual_min NUMERIC`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS annual_max NUMERIC`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS skills_lc JSONB NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS deadline DATE`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS views INT NOT NULL DEFAULT 0`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`,
  `ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS answers JSONB`,
  `ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS cv JSONB`,
  `ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS notes TEXT`,
  `ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS history JSONB NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE job_applications ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_open ON jobs(status, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS jbp_cv (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS jbp_searches (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, filters JSONB NOT NULL, alert BOOLEAN NOT NULL DEFAULT true,
    seen_at TIMESTAMPTZ DEFAULT now(), created_at TIMESTAMPTZ DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS jbp_alert_hits (search_id INT REFERENCES jbp_searches(id) ON DELETE CASCADE, job_id INT REFERENCES jobs(id) ON DELETE CASCADE, user_id INT, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(search_id, job_id))`,
  `CREATE TABLE IF NOT EXISTS jbp_push_log (user_id INT, day TEXT, PRIMARY KEY(user_id, day))`
];

const TYPES = ['full-time', 'part-time', 'contract', 'temporary', 'internship', 'volunteer'];
const WORK = ['remote', 'hybrid', 'onsite'];
const SEN = ['intern', 'entry', 'mid', 'senior', 'lead', 'manager', 'director', 'executive'];
const PERIODS = { hour: 2080, day: 260, week: 52, month: 12, year: 1 };
const PERKS = ['prayer_room', 'jummah_break', 'halal_food', 'modest_dress', 'ramadan_hours'];
const STATUSES = ['sent', 'viewed', 'shortlisted', 'interview', 'offer', 'rejected'];
const CUR = /^[A-Z]{3}$/;

const clean = (v, n) => typeof v === 'string' ? v.replace(/[<>\u0000-\u0008]/g, '').trim().slice(0, n) : '';
const list = (a, n, len) => (Array.isArray(a) ? a : typeof a === 'string' ? a.split(/\n|,/) : []).map(x => clean(String(x ?? ''), len)).filter(Boolean).slice(0, n);
const lines = (a, n, len) => (Array.isArray(a) ? a : typeof a === 'string' ? a.split('\n') : []).map(x => clean(String(x ?? '').replace(/^[-•*]\s*/, ''), len)).filter(Boolean).slice(0, n);
const num = (v, min, max) => { if (v === '' || v == null) return null; const n = +v; return isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null; };
const LINK = u => typeof u === 'string' && /^https:\/\/[^\s<>"]{3,300}$/.test(u);
const IMG = u => typeof u === 'string' && (/^\/ugc\/[a-f0-9-]{36}\.(jpg|jpeg|png|webp|gif)$/.test(u) || LINK(u));
const EMAIL = e => typeof e === 'string' && /^[^\s@<>]{1,64}@[^\s@<>]{1,120}\.[a-z]{2,}$/i.test(e);
const DAY = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) ? d : null;

function jobBody(b) {
  const title = clean(b.title, 100), company = clean(b.company, 100), description = clean(b.description, 6000);
  if (title.length < 3 || company.length < 2) return { error: 'Add a job title and the company name.' };
  if (description.length < 30) return { error: 'Add a description of at least 30 characters.' };
  const logo = clean(b.logo, 300), website = clean(b.website, 300), applyUrl = clean(b.applyUrl, 300), applyEmail = clean(b.applyEmail, 120);
  if (logo && !IMG(logo)) return { error: 'Logo must be an https:// image link.' };
  if (website && !LINK(website)) return { error: 'Website must start with https://' };
  const applyVia = ['inapp', 'email', 'url'].includes(b.applyVia) ? b.applyVia : 'inapp';
  if (applyVia === 'url' && !LINK(applyUrl)) return { error: 'Application link must start with https://' };
  if (applyVia === 'email' && !EMAIL(applyEmail)) return { error: 'Add a valid application email.' };
  const smin = num(b.salaryMin, 0, 1e9), smax = num(b.salaryMax, 0, 1e9);
  if (smin != null && smax != null && smax < smin) return { error: 'Maximum salary must be at least the minimum.' };
  const period = PERIODS[b.period] ? b.period : 'year', currency = CUR.test(String(b.currency || '').toUpperCase()) ? String(b.currency).toUpperCase() : 'USD';
  const deadline = DAY(b.deadline);
  const questions = (Array.isArray(b.questions) ? b.questions : []).slice(0, 8).map(x => ({ q: clean(x?.q, 200), type: x?.type === 'yesno' ? 'yesno' : 'text', required: !!x?.required })).filter(x => x.q.length >= 3);
  const skills = [...new Set(list(b.skills, 20, 40))];
  const details = { logo: logo || null, website: website || null, workplace: WORK.includes(b.workplace) ? b.workplace : 'onsite',
    seniority: SEN.includes(b.seniority) ? b.seniority : null, salaryMin: smin, salaryMax: smax, currency, period,
    benefits: lines(b.benefits, 15, 160), responsibilities: lines(b.responsibilities, 20, 240), mustHave: lines(b.mustHave, 15, 200), niceToHave: lines(b.niceToHave, 15, 200),
    skills, perks: (Array.isArray(b.perks) ? b.perks : []).filter(p => PERKS.includes(p)), deadline, applyVia, questions };
  const sal = smin != null || smax != null ? `${currency} ${smin != null ? smin.toLocaleString('en') : ''}${smin != null && smax != null ? '–' : ''}${smax != null ? smax.toLocaleString('en') : ''} / ${period}` : '';
  return { title, company, description, location: clean(b.location, 100), type: TYPES.includes(b.type) ? b.type : 'full-time', details, salary: sal.slice(0, 60),
    applyEmail: applyVia === 'email' ? applyEmail : null, applyUrl: applyVia === 'url' ? applyUrl : null,
    annualMin: smin != null ? smin * PERIODS[period] : null, annualMax: smax != null ? smax * PERIODS[period] : null };
}

function cvBody(b) {
  const links = (Array.isArray(b.links) ? b.links : []).slice(0, 6).map(l => ({ label: clean(l?.label, 40) || 'Link', url: clean(l?.url, 300) })).filter(l => LINK(l.url));
  const cvUrl = clean(b.cvUrl, 300);
  return {
    headline: clean(b.headline, 120), summary: clean(b.summary, 1500), location: clean(b.location, 100), phone: clean(b.phone, 40),
    experience: (Array.isArray(b.experience) ? b.experience : []).slice(0, 15).map(x => ({ title: clean(x?.title, 100), company: clean(x?.company, 100), start: clean(x?.start, 20), end: clean(x?.end, 20), current: !!x?.current, desc: clean(x?.desc, 800) })).filter(x => x.title || x.company),
    education: (Array.isArray(b.education) ? b.education : []).slice(0, 10).map(x => ({ school: clean(x?.school, 120), degree: clean(x?.degree, 100), field: clean(x?.field, 100), start: clean(x?.start, 20), end: clean(x?.end, 20) })).filter(x => x.school || x.degree),
    skills: [...new Set(list(b.skills, 40, 40))],
    languages: (Array.isArray(b.languages) ? b.languages : []).slice(0, 10).map(x => ({ name: clean(x?.name, 40), level: clean(x?.level, 30) })).filter(x => x.name),
    links, cvUrl: cvUrl && (/^\/ugc\//.test(cvUrl) || LINK(cvUrl)) ? cvUrl : ''
  };
}

function filtersOf(src) {
  const g = k => typeof src.get === 'function' ? src.get(k) : src[k];
  const f = {
    q: clean(g('q'), 80), loc: clean(g('loc'), 80), workplace: WORK.includes(g('workplace')) ? g('workplace') : '',
    type: TYPES.includes(g('type')) ? g('type') : '', seniority: SEN.includes(g('seniority')) ? g('seniority') : '',
    smin: num(g('smin'), 0, 1e10), smax: num(g('smax'), 0, 1e10), within: [1, 3, 7, 14, 30].includes(+g('within')) ? +g('within') : 0,
    skills: [...new Set(list(g('skills'), 10, 40).map(s => s.toLowerCase()))], perks: list(g('perks'), 5, 20).filter(p => PERKS.includes(p)),
    sort: ['recent', 'salary', 'deadline', 'relevance'].includes(g('sort')) ? g('sort') : 'recent'
  };
  return f;
}

// JS mirror of the SQL filter, for alerts.
function matches(f, j) {
  const d = j.details || {}, hay = `${j.title} ${j.company} ${j.description} ${(d.skills || []).join(' ')}`.toLowerCase();
  if (f.q && !f.q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w))) return false;
  if (f.loc && !String(j.location || '').toLowerCase().includes(f.loc.toLowerCase()) && !(j.workplace === 'remote' && /remote/i.test(f.loc))) return false;
  if (f.workplace && (j.workplace || (j.remote ? 'remote' : 'onsite')) !== f.workplace) return false;
  if (f.type && j.type !== f.type) return false;
  if (f.seniority && j.seniority !== f.seniority) return false;
  const top = j.annual_max ?? j.annual_min, bot = j.annual_min ?? j.annual_max;
  if (f.smin != null && !(top != null && +top >= f.smin)) return false;
  if (f.smax != null && !(bot != null && +bot <= f.smax)) return false;
  const sk = (j.skills_lc || []); if (f.skills?.length && !f.skills.some(s => sk.includes(s))) return false;
  if (f.perks?.length && !f.perks.every(p => (d.perks || []).includes(p))) return false;
  return true;
}

module.exports = function jobsPro(ctx) {
  const { app, q, auth, wrap } = ctx;
  const isAdmin = u => !!(u && ctx.isAdmin?.(u));
  let ready = null;
  const ensure = () => ready || (ready = SCHEMA.reduce((p, s) => p.then(() => q(s)), Promise.resolve()).catch(e => { ready = null; throw e; }));
  const fail = (res, s, e, extra) => res.status(s).json({ error: e, ...(extra || {}) });
  const access = async (u, plan) => isAdmin(u) || (plan === 'jobs-seek' && ctx.isPremium && await ctx.isPremium(u).catch(() => false)) || !!(await q('SELECT 1 FROM job_access WHERE user_id=$1 AND plan=$2 AND until>now()', [u.id, plan])).rows[0];
  const hits = new Map();
  const limited = (key, max, ms) => { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); a.push(now); hits.set(key, a); if (hits.size > 5000) hits.clear(); return a.length > max; };
  const P = '/api/jobs-pro';
  const preview = async () => (await q(`SELECT id,title,company,location,type,workplace,remote,created_at FROM jobs WHERE status='open' ORDER BY created_at DESC LIMIT 6`)).rows;
  const locked = async (res, plan, msg) => fail(res, 402, msg, { locked: true, plan, prices: PLANS, preview: plan === 'jobs-seek' ? await preview() : [] });
  const pub = j => { const d = j.details || {}; return { ...j, workplace: j.workplace || d.workplace || (j.remote ? 'remote' : 'onsite'), details: d }; };

  app.get(P + '/me', auth, wrap(async (req, res) => { await ensure();
    const cv = (await q('SELECT data FROM jbp_cv WHERE user_id=$1', [req.user.id])).rows[0];
    const until = (await q('SELECT plan, until FROM job_access WHERE user_id=$1 AND until>now()', [req.user.id])).rows;
    res.json({ prices: PLANS, admin: isAdmin(req.user), seeker: await access(req.user, 'jobs-seek'), hiring: await access(req.user, 'jobs-hire'), until, hasCv: !!cv?.data?.headline,
      meta: { types: TYPES, workplace: WORK, seniority: SEN, perks: PERKS, periods: Object.keys(PERIODS), statuses: STATUSES } }); }));

  // Admin: grant a membership (complimentary access / support).
  app.post(P + '/admin/grant', auth, wrap(async (req, res) => { await ensure(); if (!isAdmin(req.user)) return fail(res, 403, 'Admins only.');
    const plan = req.body?.plan, uid = +req.body?.userId, days = Math.min(366, Math.max(1, +req.body?.days || 31));
    if (!PLANS[plan] || !uid) return fail(res, 400, 'Choose a plan and user.');
    await q(`INSERT INTO job_access(user_id,plan,until) VALUES($1,$2,now()+($3||' days')::interval) ON CONFLICT(user_id,plan) DO UPDATE SET until=GREATEST(job_access.until,now())+($3||' days')::interval`, [uid, plan, String(days)]);
    res.json({ ok: true }); }));

  // ---------- Search ----------
  function whereOf(f, params) {
    const w = [`j.status='open'`, `(j.deadline IS NULL OR j.deadline >= CURRENT_DATE)`]; const add = v => (params.push(v), '$' + params.length);
    for (const word of f.q.split(/\s+/).filter(Boolean).slice(0, 6)) { const p = add(word); w.push(`(j.title ILIKE '%'||${p}||'%' OR j.company ILIKE '%'||${p}||'%' OR j.description ILIKE '%'||${p}||'%' OR j.skills_lc::text ILIKE '%'||${p}||'%')`); }
    if (f.loc) { const p = add(f.loc); w.push(`(j.location ILIKE '%'||${p}||'%' OR (${p} ILIKE 'remote' AND (j.remote OR j.workplace='remote')))`); }
    if (f.workplace === 'remote') w.push(`(j.workplace='remote' OR (j.workplace IS NULL AND j.remote))`);
    else if (f.workplace === 'onsite') w.push(`(j.workplace='onsite' OR (j.workplace IS NULL AND NOT COALESCE(j.remote,false)))`);
    else if (f.workplace) w.push(`j.workplace=${add(f.workplace)}`);
    if (f.type) w.push(`j.type=${add(f.type)}`);
    if (f.seniority) w.push(`j.seniority=${add(f.seniority)}`);
    if (f.smin != null) w.push(`COALESCE(j.annual_max,j.annual_min) >= ${add(f.smin)}`);
    if (f.smax != null) w.push(`COALESCE(j.annual_min,j.annual_max) <= ${add(f.smax)}`);
    if (f.within) w.push(`j.created_at > now() - (${add(String(f.within))}||' days')::interval`);
    if (f.skills.length) w.push(`j.skills_lc ?| ARRAY(SELECT jsonb_array_elements_text(${add(JSON.stringify(f.skills))}::jsonb))`);
    if (f.perks.length) w.push(`COALESCE(j.details->'perks','[]'::jsonb) @> ${add(JSON.stringify(f.perks))}::jsonb`);
    return w.join(' AND ');
  }
  app.get(P + '/search', auth, wrap(async (req, res) => { await ensure();
    if (!await access(req.user, 'jobs-seek')) return locked(res, 'jobs-seek', 'Job search needs a Job Seeker membership.');
    const f = filtersOf(req.query), params = [req.user.id], where = whereOf(f, params);
    const page = Math.min(20, Math.max(0, +req.query.page || 0));
    let order = 'j.created_at DESC';
    if (f.sort === 'salary') order = 'COALESCE(j.annual_max,j.annual_min) DESC NULLS LAST, j.created_at DESC';
    else if (f.sort === 'deadline') order = 'j.deadline ASC NULLS LAST, j.created_at DESC';
    else if (f.sort === 'relevance' && f.q) { params.push(f.q); order = `(j.title ILIKE '%'||$${params.length}||'%')::int DESC, j.created_at DESC`; }
    const rows = (await q(`SELECT j.id,j.user_id,j.title,j.company,j.location,j.remote,j.type,j.salary,j.workplace,j.seniority,j.details,j.deadline,j.created_at,
        EXISTS(SELECT 1 FROM job_saved s WHERE s.job_id=j.id AND s.user_id=$1) saved, (SELECT status FROM job_applications a WHERE a.job_id=j.id AND a.user_id=$1) applied
        FROM jobs j WHERE ${where} ORDER BY ${order} LIMIT 31 OFFSET ${page * 30}`, params)).rows;
    const total = (await q(`SELECT count(*)::int n FROM jobs j WHERE ${where} AND $1::int IS NOT NULL`, params.slice(0, params.length - (f.sort === 'relevance' && f.q ? 1 : 0)))).rows[0].n;
    res.json({ jobs: rows.slice(0, 30).map(pub), more: rows.length > 30, total, filters: f });
  }));

  // ---------- Detail ----------
  app.get(P + '/jobs/:id', auth, wrap(async (req, res) => { await ensure();
    const id = +req.params.id; const j = (await q(`SELECT j.*, COALESCE(p.display_name,u.name) poster, p.username poster_username FROM jobs j JOIN users u ON u.id=j.user_id LEFT JOIN profiles p ON p.user_id=j.user_id WHERE j.id=$1`, [id])).rows[0];
    if (!j || (j.status !== 'open' && j.user_id !== req.user.id && !isAdmin(req.user))) return fail(res, 404, 'This job is no longer available.');
    const mine = j.user_id === req.user.id;
    if (!mine && !await access(req.user, 'jobs-seek')) return locked(res, 'jobs-seek', 'Viewing jobs needs a Job Seeker membership.');
    if (!mine) q('UPDATE jobs SET views=views+1 WHERE id=$1', [id]).catch(() => {});
    const d = j.details || {}; const word = (j.title.split(/\s+/).find(w => w.length > 3) || j.title).slice(0, 30);
    const similar = (await q(`SELECT id,title,company,location,type,workplace,remote,salary,details,created_at FROM jobs WHERE id<>$1 AND status='open' AND (deadline IS NULL OR deadline>=CURRENT_DATE)
      AND (skills_lc ?| ARRAY(SELECT jsonb_array_elements_text($2::jsonb)) OR title ILIKE '%'||$3||'%' OR type=$4) ORDER BY (skills_lc ?| ARRAY(SELECT jsonb_array_elements_text($2::jsonb)))::int + (title ILIKE '%'||$3||'%')::int DESC, created_at DESC LIMIT 4`,
      [id, JSON.stringify((j.skills_lc || []).length ? j.skills_lc : ['~none~']), word, j.type])).rows.map(pub);
    const company = { name: j.company, logo: d.logo || null, website: d.website || null, openJobs: (await q(`SELECT count(*)::int n FROM jobs WHERE status='open' AND lower(company)=lower($1)`, [j.company])).rows[0].n,
      poster: j.poster, posterUsername: j.poster_username };
    const app_ = (await q('SELECT id,status,created_at FROM job_applications WHERE job_id=$1 AND user_id=$2', [id, req.user.id])).rows[0] || null;
    const saved = !!(await q('SELECT 1 FROM job_saved WHERE job_id=$1 AND user_id=$2', [id, req.user.id])).rows[0];
    const applicants = mine ? (await q('SELECT count(*)::int n FROM job_applications WHERE job_id=$1', [id])).rows[0].n : undefined;
    const applyVia = d.applyVia || (j.apply_url ? 'url' : j.apply_email ? 'email' : 'inapp');
    delete j.poster; delete j.poster_username;
    res.json({ job: { ...pub(j), applyVia }, company, similar, application: app_, saved, mine, applicants });
  }));

  // ---------- Post / edit ----------
  const saveJob = async (req, res, id) => {
    if (!await access(req.user, 'jobs-hire')) return locked(res, 'jobs-hire', 'Posting jobs needs a Hiring membership.');
    if (!id && limited('post' + req.user.id, 20, 86400000)) return fail(res, 429, 'You have posted a lot of jobs today. Try again tomorrow.');
    const x = jobBody(req.body || {}); if (x.error) return fail(res, 400, x.error);
    const d = x.details, vals = [x.title, x.company, x.location, d.workplace === 'remote', x.type, x.salary, x.description, x.applyEmail, x.applyUrl, JSON.stringify(d), d.workplace, d.seniority, x.annualMin, x.annualMax, JSON.stringify(d.skills.map(s => s.toLowerCase())), d.deadline];
    if (id) {
      const r = await q(`UPDATE jobs SET title=$3,company=$4,location=$5,remote=$6,type=$7,salary=$8,description=$9,apply_email=$10,apply_url=$11,details=$12,workplace=$13,seniority=$14,annual_min=$15,annual_max=$16,skills_lc=$17,deadline=$18,updated_at=now()
        WHERE id=$1 AND (user_id=$2 OR $19) RETURNING id`, [id, req.user.id, ...vals, isAdmin(req.user)]);
      return r.rows[0] ? res.json({ id }) : fail(res, 404, 'Job not found.');
    }
    const r = await q(`INSERT INTO jobs(user_id,title,company,location,remote,type,salary,description,apply_email,apply_url,details,workplace,seniority,annual_min,annual_max,skills_lc,deadline)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`, [req.user.id, ...vals]);
    const job = r.rows[0]; res.json({ id: job.id });
    runAlerts(job).catch(e => console.log('jobs-pro alerts', e.message));
  };
  app.post(P + '/jobs', auth, wrap(async (req, res) => { await ensure(); await saveJob(req, res, 0); }));
  app.put(P + '/jobs/:id', auth, wrap(async (req, res) => { await ensure(); await saveJob(req, res, +req.params.id); }));
  app.post(P + '/jobs/:id/status', auth, wrap(async (req, res) => { await ensure();
    const st = ['open', 'closed'].includes(req.body?.status) ? req.body.status : null; if (!st) return fail(res, 400, 'Bad status');
    const r = await q('UPDATE jobs SET status=$3,updated_at=now() WHERE id=$1 AND (user_id=$2 OR $4) RETURNING id', [+req.params.id, req.user.id, st, isAdmin(req.user)]);
    r.rows[0] ? res.json({ ok: true, status: st }) : fail(res, 404, 'Job not found.'); }));
  app.post(P + '/jobs/:id/save', auth, wrap(async (req, res) => { await ensure();
    const on = req.body?.save !== false; await q(on ? 'INSERT INTO job_saved VALUES($1,$2) ON CONFLICT DO NOTHING' : 'DELETE FROM job_saved WHERE user_id=$1 AND job_id=$2', [req.user.id, +req.params.id]); res.json({ saved: on }); }));

  // ---------- Alerts ----------
  async function runAlerts(job) {
    const searches = (await q(`SELECT id,user_id,name,filters FROM jbp_searches WHERE alert AND user_id<>$1 LIMIT 5000`, [job.user_id])).rows;
    const day = new Date().toISOString().slice(0, 10), users = new Map();
    for (const s of searches) {
      if (!matches({ ...filtersOf(s.filters || {}) }, job)) continue;
      await q('INSERT INTO jbp_alert_hits(search_id,job_id,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [s.id, job.id, s.user_id]);
      if (!users.has(s.user_id)) users.set(s.user_id, s);
    }
    for (const [uid, s] of users) {
      const first = (await q('INSERT INTO jbp_push_log(user_id,day) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING user_id', [uid, day])).rows[0];
      if (first) await ctx.pushUser?.(uid, { title: 'New job match', body: `${job.title} at ${job.company} matches “${s.name}”`, url: '/#/jobs/' + job.id, tag: 'job-alert' }).catch(() => 0);
    }
  }
  app.get(P + '/searches', auth, wrap(async (req, res) => { await ensure();
    res.json({ searches: (await q(`SELECT s.*, (SELECT count(*)::int FROM jbp_alert_hits h JOIN jobs j ON j.id=h.job_id AND j.status='open' WHERE h.search_id=s.id AND h.created_at>s.seen_at) new_count
      FROM jbp_searches s WHERE user_id=$1 ORDER BY created_at DESC`, [req.user.id])).rows }); }));
  app.post(P + '/searches', auth, wrap(async (req, res) => { await ensure();
    if (!await access(req.user, 'jobs-seek')) return locked(res, 'jobs-seek', 'Saved searches need a Job Seeker membership.');
    const n = (await q('SELECT count(*)::int n FROM jbp_searches WHERE user_id=$1', [req.user.id])).rows[0].n; if (n >= 20) return fail(res, 400, 'You can keep up to 20 saved searches.');
    const f = filtersOf(req.body?.filters || {}); const name = clean(req.body?.name, 60) || [f.q, f.loc, f.workplace].filter(Boolean).join(' · ') || 'All jobs';
    const r = await q('INSERT INTO jbp_searches(user_id,name,filters,alert) VALUES($1,$2,$3,$4) RETURNING *', [req.user.id, name, JSON.stringify(f), req.body?.alert !== false]);
    res.json({ search: r.rows[0] }); }));
  app.put(P + '/searches/:id', auth, wrap(async (req, res) => { await ensure();
    const b = req.body || {}; const r = await q(`UPDATE jbp_searches SET alert=COALESCE($3,alert), seen_at=CASE WHEN $4 THEN now() ELSE seen_at END WHERE id=$1 AND user_id=$2 RETURNING *`,
      [+req.params.id, req.user.id, typeof b.alert === 'boolean' ? b.alert : null, !!b.seen]);
    r.rows[0] ? res.json({ search: r.rows[0] }) : fail(res, 404, 'Not found'); }));
  app.delete(P + '/searches/:id', auth, wrap(async (req, res) => { await ensure(); await q('DELETE FROM jbp_searches WHERE id=$1 AND user_id=$2', [+req.params.id, req.user.id]); res.json({ ok: true }); }));

  // ---------- CV ----------
  app.get(P + '/cv', auth, wrap(async (req, res) => { await ensure();
    const r = (await q('SELECT data,updated_at FROM jbp_cv WHERE user_id=$1', [req.user.id])).rows[0]; res.json({ cv: r?.data || null, updated_at: r?.updated_at || null, name: req.user.name }); }));
  app.put(P + '/cv', auth, wrap(async (req, res) => { await ensure();
    if (limited('cv' + req.user.id, 60, 3600000)) return fail(res, 429, 'Slow down a little.');
    const cv = cvBody(req.body || {}); if (cv.headline.length < 3) return fail(res, 400, 'Add a headline, e.g. “Junior accountant”.');
    await q('INSERT INTO jbp_cv(user_id,data,updated_at) VALUES($1,$2,now()) ON CONFLICT(user_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()', [req.user.id, JSON.stringify(cv)]);
    res.json({ cv }); }));

  // ---------- Apply / tracker ----------
  app.post(P + '/jobs/:id/apply', auth, wrap(async (req, res) => { await ensure();
    if (!await access(req.user, 'jobs-seek')) return locked(res, 'jobs-seek', 'Applying needs a Job Seeker membership.');
    if (limited('apply' + req.user.id, 40, 86400000)) return fail(res, 429, 'That is a lot of applications today. Try again tomorrow.');
    const j = (await q(`SELECT id,user_id,title,company,details,deadline FROM jobs WHERE id=$1 AND status='open'`, [+req.params.id])).rows[0];
    if (!j) return fail(res, 404, 'This job is closed.');
    if (j.deadline && new Date(j.deadline) < new Date(new Date().toISOString().slice(0, 10))) return fail(res, 400, 'The application deadline has passed.');
    if (j.user_id === req.user.id) return fail(res, 400, 'You cannot apply to your own job.');
    const d = j.details || {}; if (d.applyVia === 'email' || d.applyVia === 'url') return fail(res, 400, 'This employer takes applications outside the app — use the apply link.');
    const cv = (await q('SELECT data FROM jbp_cv WHERE user_id=$1', [req.user.id])).rows[0]?.data;
    if (!cv?.headline) return fail(res, 400, 'Build your CV profile first — it is reused for every application.', { needCv: true });
    const given = Array.isArray(req.body?.answers) ? req.body.answers : [];
    const answers = (d.questions || []).map((qq, i) => ({ q: qq.q, type: qq.type, a: clean(String(given[i] ?? ''), 1000) }));
    const miss = (d.questions || []).findIndex((qq, i) => qq.required && !answers[i].a); if (miss >= 0) return fail(res, 400, `Please answer: ${d.questions[miss].q}`);
    const hist = JSON.stringify([{ status: 'sent', at: new Date().toISOString() }]);
    const r = await q(`INSERT INTO job_applications(job_id,user_id,note,cv_url,answers,cv,status,history,updated_at) VALUES($1,$2,$3,$4,$5,$6,'sent',$7,now())
      ON CONFLICT(job_id,user_id) DO UPDATE SET note=EXCLUDED.note,cv_url=EXCLUDED.cv_url,answers=EXCLUDED.answers,cv=EXCLUDED.cv,updated_at=now() RETURNING id,status`,
      [j.id, req.user.id, clean(req.body?.note, 2000), cv.cvUrl || null, JSON.stringify(answers), JSON.stringify(cv), hist]);
    ctx.notify?.(j.user_id, req.user.id, 'job', String(j.id), 'applied to your job');
    res.json({ ok: true, application: r.rows[0] }); }));
  app.get(P + '/applications', auth, wrap(async (req, res) => { await ensure();
    const apps = (await q(`SELECT a.id,a.status,a.created_at,a.updated_at,a.history,j.id job_id,j.title,j.company,j.location,j.status job_status,j.details->>'logo' logo FROM job_applications a JOIN jobs j ON j.id=a.job_id
      WHERE a.user_id=$1 AND a.status<>'withdrawn' ORDER BY COALESCE(a.updated_at,a.created_at) DESC LIMIT 200`, [req.user.id])).rows;
    const saved = (await q(`SELECT j.id,j.title,j.company,j.location,j.type,j.workplace,j.remote,j.salary,j.details,j.created_at,j.status FROM job_saved s JOIN jobs j ON j.id=s.job_id WHERE s.user_id=$1 ORDER BY j.created_at DESC LIMIT 100`, [req.user.id])).rows.map(pub);
    res.json({ applications: apps, saved }); }));
  app.post(P + '/applications/:id/withdraw', auth, wrap(async (req, res) => { await ensure();
    const r = await q(`UPDATE job_applications SET status='withdrawn',updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING id`, [+req.params.id, req.user.id]); r.rows[0] ? res.json({ ok: true }) : fail(res, 404, 'Not found'); }));

  // ---------- Employer ----------
  app.get(P + '/hire', auth, wrap(async (req, res) => { await ensure();
    const jobs = (await q(`SELECT j.id,j.title,j.company,j.location,j.status,j.type,j.workplace,j.remote,j.views,j.created_at,j.deadline,j.details->>'logo' logo,
      (SELECT jsonb_object_agg(status, n) FROM (SELECT status, count(*)::int n FROM job_applications a WHERE a.job_id=j.id AND a.status<>'withdrawn' GROUP BY status) x) counts
      FROM jobs j WHERE j.user_id=$1 ORDER BY j.created_at DESC LIMIT 100`, [req.user.id])).rows;
    res.json({ jobs, hiring: await access(req.user, 'jobs-hire'), prices: PLANS }); }));
  const ownApp = async (req, id) => (await q(`SELECT a.*, j.user_id owner, j.title job_title, j.id jid FROM job_applications a JOIN jobs j ON j.id=a.job_id WHERE a.id=$1`, [id])).rows.find(a => a.owner === req.user.id || isAdmin(req.user));
  app.get(P + '/jobs/:id/applicants', auth, wrap(async (req, res) => { await ensure();
    const j = (await q('SELECT id,user_id,title,company,status,details FROM jobs WHERE id=$1', [+req.params.id])).rows[0];
    if (!j || (j.user_id !== req.user.id && !isAdmin(req.user))) return fail(res, 404, 'Job not found.');
    const apps = (await q(`SELECT a.id,a.user_id,a.note,a.cv_url,a.status,a.created_at,a.updated_at,a.answers,a.cv,a.notes,COALESCE(p.display_name,u.name) name,p.username,p.avatar
      FROM job_applications a JOIN users u ON u.id=a.user_id LEFT JOIN profiles p ON p.user_id=a.user_id WHERE a.job_id=$1 AND a.status<>'withdrawn' ORDER BY a.created_at DESC`, [j.id])).rows;
    res.json({ job: { id: j.id, title: j.title, company: j.company, status: j.status, questions: (j.details || {}).questions || [] }, applicants: apps, statuses: STATUSES }); }));
  app.get(P + '/applications/:id', auth, wrap(async (req, res) => { await ensure();
    const a = await ownApp(req, +req.params.id); if (!a) return fail(res, 404, 'Application not found.');
    if (a.status === 'sent') { await q(`UPDATE job_applications SET status='viewed',updated_at=now(),history=history||$2::jsonb WHERE id=$1`, [a.id, JSON.stringify([{ status: 'viewed', at: new Date().toISOString() }])]); a.status = 'viewed'; }
    const u = (await q('SELECT COALESCE(p.display_name,u.name) name,p.username,p.avatar FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1', [a.user_id])).rows[0] || {};
    res.json({ application: { id: a.id, job_id: a.jid, job_title: a.job_title, user_id: a.user_id, status: a.status, note: a.note, cv_url: a.cv_url, answers: a.answers, cv: a.cv, notes: a.notes, history: a.history, created_at: a.created_at, ...u } }); }));
  app.put(P + '/applications/:id', auth, wrap(async (req, res) => { await ensure();
    const a = await ownApp(req, +req.params.id); if (!a) return fail(res, 404, 'Application not found.');
    const b = req.body || {}; const st = STATUSES.includes(b.status) ? b.status : null; const notes = typeof b.notes === 'string' ? clean(b.notes, 3000) : null;
    if (!st && notes == null) return fail(res, 400, 'Nothing to change.');
    if (a.status === 'withdrawn') return fail(res, 400, 'The applicant withdrew this application.');
    await q(`UPDATE job_applications SET status=COALESCE($2,status), notes=COALESCE($3,notes), updated_at=now(), history=CASE WHEN $2 IS NOT NULL AND $2<>status THEN history||$4::jsonb ELSE history END WHERE id=$1`,
      [a.id, st, notes, JSON.stringify([{ status: st, at: new Date().toISOString() }])]);
    if (st && st !== a.status && st !== 'viewed') {
      const label = { shortlisted: 'shortlisted you', interview: 'invited you to interview', offer: 'made you an offer', rejected: 'updated your application' }[st] || 'updated your application';
      ctx.notify?.(a.user_id, req.user.id, 'job', String(a.jid), `${label} for ${a.job_title}`);
      ctx.pushUser?.(a.user_id, { title: 'Application update', body: `${a.job_title}: ${st === 'rejected' ? 'the employer has moved on with other candidates' : label.replace(' you', '').replace(/^./, c => c.toUpperCase())}`, url: '/#/jobs/me', tag: 'job-app-' + a.id }).catch(() => 0);
    }
    res.json({ ok: true, status: st || a.status }); }));
  app.post(P + '/applications/:id/message', auth, wrap(async (req, res) => { await ensure();
    const a = await ownApp(req, +req.params.id); if (!a) return fail(res, 404, 'Application not found.');
    if (!ctx.openDm) return fail(res, 503, 'Messaging is unavailable right now.');
    if (limited('dm' + req.user.id, 60, 3600000)) return fail(res, 429, 'Slow down a little.');
    const cid = await ctx.openDm(req.user.id, a.user_id); const text = clean(req.body?.text, 1500);
    if (text && ctx.sendDm) await ctx.sendDm(cid, req.user.id, { kind: 'text', body: text });
    res.json({ conversationId: cid }); }));
};
module.exports._test = { jobBody, filtersOf, matches };
