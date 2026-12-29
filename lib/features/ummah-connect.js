// Ummah Connect (/ummah/connect): halaqah rooms (topic + city) with polling chat, Question of the Day, Dua circle,
// Salah buddies, Meet the Ummah cards and local meetups. Tables prefixed umc_. Routes /api/umc/*.
// Safety: every text passes ctx.profanity (flagged → rejected); gender-restricted spaces use a self-declared gender stored here.
const QOTD = [
  'What is one blessing you noticed today that you usually overlook?',
  'Which surah do you love reciting the most, and why?',
  'What small Sunnah have you started practising recently?',
  'Who taught you your first du‘a?',
  'What helps you wake up for Fajr?',
  'Share one good thing someone did for you this week.',
  'What is a du‘a you make every single day?',
  'Which name of Allah gives you the most comfort?',
  'What is your favourite memory from Ramadan?',
  'How do you keep your heart soft when life gets busy?',
  'What is one good habit you want to build this month?',
  'Which prophet’s story inspires you the most?',
  'What does gratitude look like in your home?',
  'What is the best advice an elder ever gave you?',
  'How do you make time for the Qur’an on busy days?',
  'What is one thing you love about your local masjid?',
  'Share a moment when you felt Allah’s help clearly.',
  'What is your go-to dhikr when you feel anxious?',
  'Which ayah would you put on your wall?',
  'How did you spend your last Jumu‘ah?',
  'What is one way you show kindness to your neighbours?',
  'What Islamic book or lecture changed how you think?',
  'What is your favourite way to spend time with family?',
  'What would you tell someone who just took their shahadah?',
  'How do you stay patient when a du‘a seems delayed?',
  'Which Arabic word do you wish more people knew?',
  'What is something you are learning about your deen right now?',
  'Share a halal recipe your family loves.',
  'What is a simple charity anyone can do today?',
  'How do you keep your phone from stealing your salah focus?',
  'Who is someone in your life you want to make du‘a for today?',
  'What does a perfect Sunday look like for you?',
  'What is your favourite time of day to make du‘a?',
  'How do you practise gratitude at work or school?',
  'What is one mistake that taught you something beautiful?',
  'Which companion of the Prophet ﷺ would you love to learn more about?',
  'What is your favourite thing about Eid?',
  'How do you reconnect after missing a prayer?',
  'What gives you hope when the news is heavy?',
  'What is a kind word that once made your whole day?',
  'How do you take care of your body as an amanah?',
  'What is one thing you want your children (or future children) to love about Islam?',
  'Share a place in nature that reminds you of Allah’s greatness.',
  'What does “tawakkul” mean to you in real life?',
  'What is the most beautiful recitation you have heard?',
  'How do you welcome new people at your masjid?',
  'What is one bad habit you are working to let go of?',
  'What is your favourite sound — the adhan, rain, or something else?',
  'Which du‘a from the Qur’an do you know by heart?',
  'How do you remember the people who have passed away?',
  'What is one way you serve your parents?',
  'Share a moment of sakinah (calm) you felt recently.',
  'What is something you are proud of this week, alhamdulillah?',
  'How do you choose good friends?',
  'What is your favourite Islamic greeting or phrase?',
  'If you could visit any masjid in the world, which would it be?',
  'How do you keep learning after formal classes end?',
  'What is one way you can make someone smile tomorrow?',
  'What reminder do you need to hear today?',
  'Write a short du‘a for the whole Ummah.'];

const TOPICS = [
  ['new-muslims', 'New Muslims', 'A gentle space for anyone new to Islam. No question is too small.', null],
  ['sisters', 'Sisters', 'For sisters only — share, support and grow together.', 'female'],
  ['brothers', 'Brothers', 'For brothers only — accountability and brotherhood.', 'male'],
  ['quran-journey', 'Qur’an journey', 'Memorising, reciting or reading for the first time — share your progress.', null],
  ['marriage-family', 'Marriage & family', 'Keeping homes full of mercy. Be kind, keep private matters private.', null],
  ['students', 'Students', 'Study, exams and faith on campus.', null],
  ['converts-qa', 'Converts Q&A', 'Ask questions and share experiences. For rulings, please ask a qualified scholar.', null]];
const PIN = 'Reminder: speak kindly, assume the best of each other, and never backbite. Report anything harmful — we review every report.';
const SLOW = 5; // seconds between messages per person

module.exports = function (ctx) {
  const { app, q, auth, wrap } = ctx;
  let ready;
  const ensure = () => ready ||= (async () => {
    for (const s of [
      // user_blocks is normally created lazily by lib/social-graph.js; create the identical table here so block filters never fail.
      `CREATE TABLE IF NOT EXISTS user_blocks (blocker INT REFERENCES users(id) ON DELETE CASCADE, blocked INT REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(blocker,blocked))`,
      `CREATE TABLE IF NOT EXISTS umc_profile (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, gender TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', tz TEXT NOT NULL DEFAULT '',
        bio TEXT NOT NULL DEFAULT '', interests JSONB NOT NULL DEFAULT '[]', languages JSONB NOT NULL DEFAULT '[]', meet BOOLEAN NOT NULL DEFAULT false, buddy BOOLEAN NOT NULL DEFAULT false, updated_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS umc_rooms (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', gender TEXT, city TEXT, pinned TEXT NOT NULL DEFAULT '', slow INT NOT NULL DEFAULT 5, created_by INT, created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS umc_msgs (id SERIAL PRIMARY KEY, room_id TEXT NOT NULL, user_id INT REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS umc_msgs_room ON umc_msgs(room_id, id)`,
      `CREATE TABLE IF NOT EXISTS umc_presence (room_id TEXT, user_id INT, seen_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(room_id, user_id))`,
      `CREATE TABLE IF NOT EXISTS umc_mutes (user_id INT, muted INT, PRIMARY KEY(user_id, muted))`,
      `CREATE TABLE IF NOT EXISTS umc_answers (id SERIAL PRIMARY KEY, day TEXT NOT NULL, user_id INT REFERENCES users(id) ON DELETE CASCADE, parent_id INT, body TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS umc_jzk (answer_id INT, user_id INT, PRIMARY KEY(answer_id, user_id))`,
      `CREATE TABLE IF NOT EXISTS umc_duas (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL, anonymous BOOLEAN NOT NULL DEFAULT false, made INT NOT NULL DEFAULT 0, last_push TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS umc_dua_made (dua_id INT, user_id INT, PRIMARY KEY(dua_id, user_id))`,
      `CREATE TABLE IF NOT EXISTS umc_buddies (a INT, b INT, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY(a, b))`,
      `CREATE TABLE IF NOT EXISTS umc_nudges (from_id INT, to_id INT, day TEXT, n INT NOT NULL DEFAULT 0, PRIMARY KEY(from_id, to_id, day))`,
      `CREATE TABLE IF NOT EXISTS umc_events (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', city TEXT NOT NULL, place TEXT NOT NULL DEFAULT '', starts_at TIMESTAMPTZ NOT NULL, gender TEXT NOT NULL DEFAULT 'all', created_at TIMESTAMPTZ DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS umc_rsvps (event_id INT, user_id INT, PRIMARY KEY(event_id, user_id))`]) await q(s);
    for (const [id, title, about, gender] of TOPICS)
      await q('INSERT INTO umc_rooms(id,kind,title,about,gender,pinned,slow) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING', [id, 'topic', title, about, gender, PIN, SLOW]);
  })().catch(e => { ready = null; throw e; });

  const fail = (res, s, error) => res.status(s).json({ error });
  const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
  const bad = t => !!(t && ctx.profanity?.(t)?.flagged);
  const slugCity = c => clean(c, 60).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const r = (route, method, fn) => app[method]('/api/umc' + route, auth, wrap(async (req, res) => { await ensure(); return fn(req, res); }));
  const count = async (sql, p) => (await q(sql, p)).rows[0].n;

  async function prof(user) {
    let p = (await q('SELECT * FROM umc_profile WHERE user_id=$1', [user.id])).rows[0];
    if (!p) {
      const g = (await q('SELECT gender FROM profiles WHERE user_id=$1', [user.id]).catch(() => ({ rows: [] }))).rows[0]?.gender;
      await q('INSERT INTO umc_profile(user_id,gender,city,tz) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO NOTHING',
        [user.id, ['female', 'male'].includes(g) ? g : '', clean(user.settings?.city, 60), clean(user.settings?.tz, 60)]);
      p = (await q('SELECT * FROM umc_profile WHERE user_id=$1', [user.id])).rows[0];
    }
    if (!p.city && user.settings?.city) p.city = clean(user.settings.city, 60);
    if (!p.tz) p.tz = clean(user.settings?.tz, 60) || 'UTC';
    return p;
  }
  const who = `COALESCE(p.username,'member') username, COALESCE(p.display_name,u.name,'Member') name, p.avatar`;
  const notBlocked = (col) => `NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker=$1 AND b.blocked=${col}) OR (b.blocker=${col} AND b.blocked=$1))`;
  const canEnter = (room, p) => !room.gender || room.gender === p.gender;

  // ---------- Profile / settings ----------
  r('/me', 'get', async (req, res) => { const p = await prof(req.user); res.json({ profile: p }); });
  r('/me', 'put', async (req, res) => {
    const b = req.body || {}, p = await prof(req.user);
    const gender = b.gender === undefined ? p.gender : (['female', 'male', ''].includes(b.gender) ? b.gender : null);
    if (gender === null) return fail(res, 400, 'Invalid gender.');
    const city = b.city === undefined ? p.city : clean(b.city, 60), bio = b.bio === undefined ? p.bio : clean(b.bio, 300);
    const list = (v, old, n) => v === undefined ? old : (Array.isArray(v) ? [...new Set(v.map(x => clean(x, 30)).filter(Boolean))].slice(0, n) : []);
    const interests = list(b.interests, p.interests, 8), languages = list(b.languages, p.languages, 6);
    if ([city, bio, ...interests, ...languages].some(bad)) return fail(res, 400, 'Please keep it kind — some words aren’t allowed.');
    const tz = b.tz === undefined ? p.tz : clean(b.tz, 60);
    const meet = typeof b.meet === 'boolean' ? b.meet : p.meet, buddy = typeof b.buddy === 'boolean' ? b.buddy : p.buddy;
    await q(`UPDATE umc_profile SET gender=$2,city=$3,bio=$4,interests=$5,languages=$6,meet=$7,buddy=$8,tz=$9,updated_at=now() WHERE user_id=$1`,
      [req.user.id, gender, city, bio, JSON.stringify(interests), JSON.stringify(languages), meet, buddy, tz]);
    res.json({ profile: await prof(req.user) });
  });

  // ---------- Rooms ----------
  async function cityRoom(city, uid) {
    const slug = slugCity(city); if (!slug) return null; const id = 'city-' + slug;
    await q('INSERT INTO umc_rooms(id,kind,title,about,city,pinned,slow,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO NOTHING',
      [id, 'city', clean(city, 60), `Muslims in ${clean(city, 60)} — meet, share local news and help each other.`, clean(city, 60), PIN, SLOW, uid]);
    return id;
  }
  r('/rooms', 'get', async (req, res) => {
    const p = await prof(req.user); if (p.city) await cityRoom(p.city, req.user.id);
    const rows = (await q(`SELECT r.id,r.kind,r.title,r.about,r.gender,r.city,
      (SELECT count(*)::int FROM umc_presence x WHERE x.room_id=r.id AND x.seen_at>now()-interval '30 seconds') online,
      (SELECT max(created_at) FROM umc_msgs m WHERE m.room_id=r.id) last_at
      FROM umc_rooms r WHERE r.kind='topic' OR r.city=$1 OR r.id IN (SELECT room_id FROM umc_presence WHERE user_id=$2) ORDER BY r.kind DESC, r.created_at`, [p.city || '-', req.user.id])).rows;
    res.json({ rooms: rows.map(x => ({ ...x, locked: !canEnter(x, p) })), profile: { gender: p.gender, city: p.city } });
  });
  r('/rooms', 'post', async (req, res) => { // join/create a city room
    const city = clean(req.body?.city, 60); if (city.length < 2) return fail(res, 400, 'Enter a city name.');
    if (bad(city)) return fail(res, 400, 'Please choose another name.');
    const n = await count(`SELECT count(*)::int n FROM umc_rooms WHERE created_by=$1 AND created_at>now()-interval '1 day'`, [req.user.id]);
    const id = 'city-' + slugCity(city);
    if (n >= 5 && !(await q('SELECT 1 FROM umc_rooms WHERE id=$1', [id])).rows[0]) return fail(res, 429, 'You have created a lot of rooms today.');
    const rid = await cityRoom(city, req.user.id); if (!rid) return fail(res, 400, 'Enter a city name.');
    await q('INSERT INTO umc_presence(room_id,user_id) VALUES($1,$2) ON CONFLICT(room_id,user_id) DO UPDATE SET seen_at=now()', [rid, req.user.id]);
    res.status(201).json({ room: (await q('SELECT id,kind,title,about,city FROM umc_rooms WHERE id=$1', [rid])).rows[0] });
  });
  async function roomFor(req, res) {
    const id = String(req.params.id || '').slice(0, 60);
    const room = (await q('SELECT * FROM umc_rooms WHERE id=$1', [id])).rows[0]; if (!room) { fail(res, 404, 'Room not found.'); return null; }
    const p = await prof(req.user);
    if (!canEnter(room, p)) { fail(res, 403, room.gender === 'female' ? 'This room is for sisters. Set your gender in Ummah Connect settings.' : 'This room is for brothers. Set your gender in Ummah Connect settings.'); return null; }
    return room;
  }
  r('/rooms/:id/messages', 'get', async (req, res) => {
    const room = await roomFor(req, res); if (!room) return;
    const after = Math.max(0, parseInt(req.query.after, 10) || 0), me = req.user.id;
    await q('INSERT INTO umc_presence(room_id,user_id) VALUES($1,$2) ON CONFLICT(room_id,user_id) DO UPDATE SET seen_at=now()', [room.id, me]);
    const msgs = (await q(`SELECT * FROM (SELECT m.id,m.body,m.created_at,m.user_id,${who} FROM umc_msgs m JOIN users u ON u.id=m.user_id LEFT JOIN profiles p ON p.user_id=u.id
      WHERE m.room_id=$2 AND m.id>$3 AND NOT COALESCE(p.banned,false) AND m.user_id NOT IN (SELECT muted FROM umc_mutes WHERE user_id=$1) AND ${notBlocked('m.user_id')}
      ORDER BY m.id DESC LIMIT 60) t ORDER BY id`, [me, room.id, after])).rows;
    const online = await count(`SELECT count(*)::int n FROM umc_presence WHERE room_id=$1 AND seen_at>now()-interval '30 seconds'`, [room.id]);
    res.json({ room: { id: room.id, title: room.title, about: room.about, pinned: room.pinned, slow: room.slow, gender: room.gender, kind: room.kind }, online,
      messages: msgs.map(m => ({ id: m.id, body: m.body, at: m.created_at, mine: m.user_id === me, userId: m.user_id, username: m.username, name: m.name, avatar: m.avatar })) });
  });
  r('/rooms/:id/messages', 'post', async (req, res) => {
    const room = await roomFor(req, res); if (!room) return;
    const body = clean(req.body?.body, 500); if (!body) return fail(res, 400, 'Write a message.');
    if (bad(body)) return fail(res, 400, 'Please keep it kind — that message contains words that aren’t allowed.');
    const banned = (await q('SELECT banned FROM profiles WHERE user_id=$1', [req.user.id])).rows[0]?.banned; if (banned) return fail(res, 403, 'Your account cannot post right now.');
    const last = (await q('SELECT extract(epoch from now()-created_at)::float s FROM umc_msgs WHERE room_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 1', [room.id, req.user.id])).rows[0];
    if (last && last.s < room.slow) return fail(res, 429, `Slow mode is on — wait ${Math.ceil(room.slow - last.s)}s.`);
    const m = (await q('INSERT INTO umc_msgs(room_id,user_id,body) VALUES($1,$2,$3) RETURNING id,created_at', [room.id, req.user.id, body])).rows[0];
    res.status(201).json({ message: { id: m.id, body, at: m.created_at, mine: true } });
  });
  r('/mute/:uid', 'post', async (req, res) => {
    const uid = parseInt(req.params.uid, 10); if (!uid || uid === req.user.id) return fail(res, 400, 'Invalid user.');
    if (req.body?.on === false) await q('DELETE FROM umc_mutes WHERE user_id=$1 AND muted=$2', [req.user.id, uid]);
    else await q('INSERT INTO umc_mutes(user_id,muted) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user.id, uid]);
    res.json({ ok: true, muted: req.body?.on !== false });
  });

  // ---------- Question of the Day ----------
  const dayOf = user => ctx.todayFor ? ctx.todayFor(user) : new Date().toISOString().slice(0, 10);
  const promptFor = day => QOTD[Math.floor(Date.parse(day + 'T00:00:00Z') / 864e5) % QOTD.length];
  r('/qotd', 'get', async (req, res) => {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(req.query.day || '') ? req.query.day : dayOf(req.user), me = req.user.id;
    const rows = (await q(`SELECT a.id,a.parent_id,a.body,a.created_at,a.user_id,${who},(SELECT count(*)::int FROM umc_jzk j WHERE j.answer_id=a.id) jzk,
      EXISTS(SELECT 1 FROM umc_jzk j WHERE j.answer_id=a.id AND j.user_id=$1) mine_jzk
      FROM umc_answers a JOIN users u ON u.id=a.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE a.day=$2 AND NOT COALESCE(p.banned,false) AND ${notBlocked('a.user_id')} ORDER BY a.id LIMIT 400`, [me, day])).rows;
    const shape = a => ({ id: a.id, body: a.body, at: a.created_at, username: a.username, name: a.name, avatar: a.avatar, mine: a.user_id === me, jzk: a.jzk, jzkByMe: a.mine_jzk });
    const top = rows.filter(a => !a.parent_id).map(a => ({ ...shape(a), replies: rows.filter(x => x.parent_id === a.id).map(shape) }));
    top.sort((a, b) => b.jzk - a.jzk || b.id - a.id);
    res.json({ day, prompt: promptFor(day), answers: top, count: rows.length });
  });
  r('/qotd/answers', 'post', async (req, res) => {
    const day = dayOf(req.user), body = clean(req.body?.body, 600), parentId = req.body?.parentId == null ? null : parseInt(req.body.parentId, 10);
    if (body.length < 2) return fail(res, 400, 'Write an answer.'); if (bad(body)) return fail(res, 400, 'Please keep it kind — some words aren’t allowed.');
    if (parentId && !(await q('SELECT 1 FROM umc_answers WHERE id=$1 AND parent_id IS NULL', [parentId])).rows[0]) return fail(res, 404, 'Answer not found.');
    if (await count(`SELECT count(*)::int n FROM umc_answers WHERE user_id=$1 AND created_at>now()-interval '1 day'`, [req.user.id]) >= 40) return fail(res, 429, 'That’s a lot of answers today — come back tomorrow.');
    const a = (await q('INSERT INTO umc_answers(day,user_id,parent_id,body) VALUES($1,$2,$3,$4) RETURNING id', [day, req.user.id, parentId, body])).rows[0];
    res.status(201).json({ answer: { id: a.id, body, parentId } });
  });
  r('/qotd/answers/:id/jzk', 'post', async (req, res) => {
    const id = parseInt(req.params.id, 10); const a = (await q('SELECT user_id FROM umc_answers WHERE id=$1', [id || 0])).rows[0]; if (!a) return fail(res, 404, 'Answer not found.');
    const had = (await q('DELETE FROM umc_jzk WHERE answer_id=$1 AND user_id=$2 RETURNING 1', [id, req.user.id])).rows[0];
    if (!had) await q('INSERT INTO umc_jzk(answer_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [id, req.user.id]);
    res.json({ on: !had, jzk: await count('SELECT count(*)::int n FROM umc_jzk WHERE answer_id=$1', [id]) });
  });

  // ---------- Dua circle ----------
  r('/duas', 'get', async (req, res) => {
    const me = req.user.id;
    const rows = (await q(`SELECT d.id,d.body,d.anonymous,d.made,d.created_at,d.user_id,${who},EXISTS(SELECT 1 FROM umc_dua_made x WHERE x.dua_id=d.id AND x.user_id=$1) did
      FROM umc_duas d JOIN users u ON u.id=d.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE d.created_at>now()-interval '30 days' AND NOT COALESCE(p.banned,false) AND ${notBlocked('d.user_id')}
      ORDER BY d.created_at DESC LIMIT 80`, [me])).rows;
    res.json({ duas: rows.map(d => ({ id: d.id, body: d.body, made: d.made, at: d.created_at, did: d.did, mine: d.user_id === me, anonymous: d.anonymous,
      ...(d.anonymous && d.user_id !== me ? { name: 'A brother or sister', username: null } : { name: d.name, username: d.username, avatar: d.avatar }) })) });
  });
  r('/duas', 'post', async (req, res) => {
    const body = clean(req.body?.body, 400); if (body.length < 5) return fail(res, 400, 'Share a little about what you need du‘a for.');
    if (bad(body)) return fail(res, 400, 'Please keep it kind — some words aren’t allowed.');
    if (await count(`SELECT count(*)::int n FROM umc_duas WHERE user_id=$1 AND created_at>now()-interval '1 day'`, [req.user.id]) >= 3) return fail(res, 429, 'You can post 3 du‘a requests a day.');
    const d = (await q('INSERT INTO umc_duas(user_id,body,anonymous) VALUES($1,$2,$3) RETURNING id', [req.user.id, body, req.body?.anonymous === true])).rows[0];
    res.status(201).json({ dua: { id: d.id } });
  });
  r('/duas/:id/made', 'post', async (req, res) => {
    const id = parseInt(req.params.id, 10); const d = (await q('SELECT * FROM umc_duas WHERE id=$1', [id || 0])).rows[0]; if (!d) return fail(res, 404, 'Request not found.');
    const ins = (await q('INSERT INTO umc_dua_made(dua_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING 1', [id, req.user.id])).rows[0];
    if (!ins) return res.json({ made: d.made, already: true });
    const u = (await q(`UPDATE umc_duas SET made=made+1 WHERE id=$1 RETURNING made, (last_push IS NULL OR last_push<now()-interval '1 hour') can_push`, [id])).rows[0];
    let pushed = false;
    if (u.can_push && d.user_id !== req.user.id) {
      await q('UPDATE umc_duas SET last_push=now() WHERE id=$1', [id]); pushed = true;
      ctx.pushUser?.(d.user_id, { title: 'Someone made du‘a for you', body: `${u.made} ${u.made === 1 ? 'person has' : 'people have'} made du‘a for your request. Ameen.`, url: '/#/ummah/connect?tab=dua', tag: 'umc-dua-' + id })?.catch?.(() => {});
    }
    res.json({ made: u.made, pushed });
  });

  // ---------- Salah buddies ----------
  const FARD = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  async function fardToday(uid) {
    const u = (await q('SELECT settings FROM users WHERE id=$1', [uid])).rows[0]; const day = ctx.localParts ? ctx.localParts(u?.settings?.tz).day : new Date().toISOString().slice(0, 10);
    return count(`SELECT count(*)::int n FROM prayer_logs WHERE user_id=$1 AND day=$2 AND prayer = ANY($3::text[]) AND status<>'missed'`, [uid, day, FARD]).catch(() => 0);
  }
  const buddiesOf = async uid => (await q(`SELECT CASE WHEN a=$1 THEN b ELSE a END id FROM umc_buddies WHERE a=$1 OR b=$1`, [uid])).rows.map(x => x.id);
  r('/buddies', 'get', async (req, res) => {
    const p = await prof(req.user), ids = await buddiesOf(req.user.id);
    const rows = ids.length ? (await q(`SELECT u.id,${who} FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id = ANY($1::int[])`, [ids])).rows : [];
    const buddies = []; for (const b of rows) buddies.push({ id: b.id, username: b.username, name: b.name, avatar: b.avatar, fardToday: await fardToday(b.id) });
    res.json({ optedIn: p.buddy, gender: p.gender, city: p.city, tz: p.tz, me: { fardToday: await fardToday(req.user.id) }, buddies });
  });
  r('/buddies/match', 'post', async (req, res) => {
    const p = await prof(req.user);
    if (!['female', 'male'].includes(p.gender)) return fail(res, 400, 'Set your gender first — buddies are matched brother with brother, sister with sister.');
    if (!p.buddy) await q('UPDATE umc_profile SET buddy=true WHERE user_id=$1', [req.user.id]);
    const mine = await buddiesOf(req.user.id); if (mine.length >= 3) return fail(res, 400, 'You already have 3 salah buddies.');
    const c = (await q(`SELECT x.user_id id, (CASE WHEN lower(x.city)=lower($3) AND $3<>'' THEN 0 WHEN x.tz=$4 THEN 1 ELSE 2 END) score FROM umc_profile x LEFT JOIN profiles p ON p.user_id=x.user_id
      WHERE x.buddy AND x.gender=$2 AND x.user_id<>$1 AND NOT COALESCE(p.banned,false) AND ${notBlocked('x.user_id')} AND NOT (x.user_id = ANY($5::int[]))
      AND (SELECT count(*) FROM umc_buddies WHERE a=x.user_id OR b=x.user_id) < 3 AND ((lower(x.city)=lower($3) AND $3<>'') OR x.tz=$4)
      ORDER BY score, x.updated_at DESC LIMIT 1`, [req.user.id, p.gender, p.city || '', p.tz || 'UTC', mine])).rows[0];
    if (!c) return res.json({ matched: false, message: 'No buddy available yet in your city or time zone. You’re in the queue — check back soon.' });
    const [a, b] = [req.user.id, c.id].sort((x, y) => x - y);
    await q('INSERT INTO umc_buddies(a,b) VALUES($1,$2) ON CONFLICT DO NOTHING', [a, b]);
    ctx.pushUser?.(c.id, { title: 'You have a new salah buddy', body: 'Encourage each other to pray on time.', url: '/#/ummah/connect?tab=buddies', tag: 'umc-buddy' })?.catch?.(() => {});
    res.json({ matched: true, buddyId: c.id });
  });
  r('/buddies/optout', 'post', async (req, res) => { await q('UPDATE umc_profile SET buddy=false WHERE user_id=$1', [req.user.id]); res.json({ ok: true }); });
  r('/buddies/:id', 'delete', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0; const [a, b] = [req.user.id, id].sort((x, y) => x - y);
    await q('DELETE FROM umc_buddies WHERE a=$1 AND b=$2', [a, b]); res.json({ ok: true });
  });
  r('/buddies/:id/nudge', 'post', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0; if (!(await buddiesOf(req.user.id)).includes(id)) return fail(res, 404, 'Not your buddy.');
    const day = dayOf(req.user);
    const n = (await q(`INSERT INTO umc_nudges(from_id,to_id,day,n) VALUES($1,$2,$3,1) ON CONFLICT(from_id,to_id,day) DO UPDATE SET n=umc_nudges.n+1 RETURNING n`, [req.user.id, id, day])).rows[0].n;
    if (n > 3) return fail(res, 429, 'You can nudge a buddy 3 times a day.');
    const nm = (await q('SELECT COALESCE(p.display_name,u.name) n FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1', [req.user.id])).rows[0]?.n || 'Your buddy';
    ctx.pushUser?.(id, { title: `${nm} nudged you`, body: 'Time to pray — your salah buddy is cheering you on.', url: '/#/prayer', tag: 'umc-nudge' })?.catch?.(() => {});
    res.json({ ok: true, left: 3 - n });
  });

  // ---------- Meet the Ummah ----------
  r('/meet', 'get', async (req, res) => {
    const p = await prof(req.user);
    if (!['female', 'male'].includes(p.gender)) return res.json({ needGender: true, me: p, people: [] });
    const city = clean(req.query.city, 60);
    const rows = (await q(`SELECT x.user_id id,x.bio,x.city,x.interests,x.languages,${who} FROM umc_profile x JOIN users u ON u.id=x.user_id LEFT JOIN profiles p ON p.user_id=x.user_id
      WHERE x.meet AND x.gender=$2 AND x.user_id<>$1 AND NOT COALESCE(p.banned,false) AND ${notBlocked('x.user_id')} AND ($3='' OR lower(x.city)=lower($3))
      ORDER BY (lower(x.city)=lower($4)) DESC, x.updated_at DESC LIMIT 60`, [req.user.id, p.gender, city, p.city || ''])).rows;
    res.json({ me: p, people: rows });
  });
  r('/meet/:id/salaam', 'post', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0, p = await prof(req.user);
    const t = (await q('SELECT x.* FROM umc_profile x LEFT JOIN profiles p ON p.user_id=x.user_id WHERE x.user_id=$1 AND x.meet AND NOT COALESCE(p.banned,false)', [id])).rows[0];
    if (!t || id === req.user.id) return fail(res, 404, 'Profile not found.');
    if (t.gender !== p.gender) return fail(res, 403, 'Say salaam is available between brothers or between sisters.');
    if ((await q('SELECT 1 FROM user_blocks WHERE (blocker=$1 AND blocked=$2) OR (blocker=$2 AND blocked=$1)', [req.user.id, id]).catch(() => ({ rows: [] }))).rows[0]) return fail(res, 404, 'Profile not found.');
    if (!ctx.openDm) return fail(res, 503, 'Messaging unavailable.');
    const cid = await ctx.openDm(req.user.id, id);
    await ctx.sendDm(cid, req.user.id, { kind: 'text', body: 'Assalamu alaikum! I found you on Meet the Ummah.' });
    res.json({ conversationId: cid });
  });

  // ---------- Local meetups / events ----------
  r('/events', 'get', async (req, res) => {
    const p = await prof(req.user), city = clean(req.query.city, 60) || p.city || '';
    const rows = (await q(`SELECT e.*,${who},(SELECT count(*)::int FROM umc_rsvps r WHERE r.event_id=e.id) going,EXISTS(SELECT 1 FROM umc_rsvps r WHERE r.event_id=e.id AND r.user_id=$1) me_going
      FROM umc_events e JOIN users u ON u.id=e.user_id LEFT JOIN profiles p ON p.user_id=u.id
      WHERE e.starts_at>now()-interval '3 hours' AND ($2='' OR lower(e.city)=lower($2)) AND (e.gender='all' OR e.gender=$3) AND NOT COALESCE(p.banned,false) AND ${notBlocked('e.user_id')}
      ORDER BY e.starts_at LIMIT 60`, [req.user.id, city, p.gender || 'none'])).rows;
    res.json({ city, events: rows.map(e => ({ id: e.id, title: e.title, details: e.details, city: e.city, place: e.place, startsAt: e.starts_at, gender: e.gender, going: e.going, meGoing: e.me_going, mine: e.user_id === req.user.id, host: { username: e.username, name: e.name } })) });
  });
  r('/events', 'post', async (req, res) => {
    const b = req.body || {}, p = await prof(req.user);
    const title = clean(b.title, 100), details = clean(b.details, 1000), city = clean(b.city, 60) || p.city, place = clean(b.place, 140);
    const at = Date.parse(b.startsAt), gender = ['all', 'female', 'male'].includes(b.gender) ? b.gender : 'all';
    if (title.length < 3 || !city) return fail(res, 400, 'Add a title and a city.');
    if (!at || at < Date.now() - 36e5 || at > Date.now() + 366 * 864e5) return fail(res, 400, 'Choose a date within the next year.');
    if ([title, details, city, place].some(bad)) return fail(res, 400, 'Please keep it kind — some words aren’t allowed.');
    if (gender !== 'all' && gender !== p.gender) return fail(res, 400, gender === 'female' ? 'Only sisters can host sisters-only events.' : 'Only brothers can host brothers-only events.');
    if (await count(`SELECT count(*)::int n FROM umc_events WHERE user_id=$1 AND created_at>now()-interval '1 day'`, [req.user.id]) >= 3) return fail(res, 429, 'You can create 3 events a day.');
    const e = (await q('INSERT INTO umc_events(user_id,title,details,city,place,starts_at,gender) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [req.user.id, title, details, city, place, new Date(at).toISOString(), gender])).rows[0];
    await q('INSERT INTO umc_rsvps(event_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [e.id, req.user.id]);
    res.status(201).json({ event: { id: e.id } });
  });
  r('/events/:id/rsvp', 'post', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0, p = await prof(req.user);
    const e = (await q('SELECT * FROM umc_events WHERE id=$1', [id])).rows[0]; if (!e) return fail(res, 404, 'Event not found.');
    if (e.gender !== 'all' && e.gender !== p.gender) return fail(res, 403, e.gender === 'female' ? 'This event is for sisters.' : 'This event is for brothers.');
    const had = (await q('DELETE FROM umc_rsvps WHERE event_id=$1 AND user_id=$2 RETURNING 1', [id, req.user.id])).rows[0];
    if (!had) await q('INSERT INTO umc_rsvps(event_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [id, req.user.id]);
    res.json({ going: !had, count: await count('SELECT count(*)::int n FROM umc_rsvps WHERE event_id=$1', [id]) });
  });
  r('/events/:id', 'delete', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0; const e = (await q('SELECT user_id FROM umc_events WHERE id=$1', [id])).rows[0];
    if (!e) return fail(res, 404, 'Event not found.'); if (e.user_id !== req.user.id && !ctx.isAdmin?.(req.user)) return fail(res, 403, 'Only the host can cancel.');
    await q('DELETE FROM umc_rsvps WHERE event_id=$1', [id]); await q('DELETE FROM umc_events WHERE id=$1', [id]); res.json({ ok: true });
  });

  // Small summary for the /ummah hub card.
  r('/summary', 'get', async (req, res) => {
    const day = dayOf(req.user);
    res.json({ prompt: promptFor(day), online: await count(`SELECT count(DISTINCT user_id)::int n FROM umc_presence WHERE seen_at>now()-interval '30 seconds'`, []),
      duas: await count(`SELECT count(*)::int n FROM umc_duas WHERE created_at>now()-interval '1 day'`, []) });
  });
};
module.exports.QOTD = QOTD;
