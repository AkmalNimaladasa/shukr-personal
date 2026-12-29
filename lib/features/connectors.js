// Connectors: private calendar subscription feeds (iCalendar / .ics) that work with Google Calendar,
// Apple Calendar, Outlook and any calendar app — free, no OAuth review, auto-updating.
// Feeds: prayer times (fard 5 + optional sunrise), Jummah, Islamic dates (Ramadan, Eid, Ashura, white days…),
// budget bills/subscriptions, Ummah meetups you RSVP'd. Each user gets a secret token; they can rotate it.
const crypto = require('crypto');

const PR = [['fajr', 'Fajr'], ['dhuhr', 'Dhuhr'], ['asr', 'Asr'], ['maghrib', 'Maghrib'], ['isha', 'Isha']];
const FEEDS = {
  prayers: { name: 'Shukr · Prayer times', desc: 'The five daily prayers at your location' },
  islamic: { name: 'Shukr · Islamic calendar', desc: 'Ramadan, Eid, Ashura, Arafah, white days, Laylat al-Qadr nights' },
  jummah: { name: 'Shukr · Jummah', desc: 'Every Friday prayer with a reminder' },
  bills: { name: 'Shukr · Bills & subscriptions', desc: 'Due dates from your Budget' },
  events: { name: 'Shukr · Ummah meetups', desc: 'Meetups you said you’re going to' },
};

// --- iCalendar helpers ---
const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = line => { const out = []; let s = line; while (Buffer.byteLength(s) > 74) { let n = 74; while (Buffer.byteLength(s.slice(0, n)) > 74) n--; out.push(s.slice(0, n)); s = ' ' + s.slice(n); } out.push(s); return out.join('\r\n'); };
const utc = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dateOnly = day => day.replace(/-/g, '');
function vcal(name, desc, events, ttlHours = 12) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shukr//Connectors//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`, `X-WR-CALDESC:${esc(desc)}`, `REFRESH-INTERVAL;VALUE=DURATION:PT${ttlHours}H`, `X-PUBLISHED-TTL:PT${ttlHours}H`];
  const stamp = utc(Date.now());
  for (const e of events) {
    L.push('BEGIN:VEVENT', `UID:${e.uid}@shukr.app`, `DTSTAMP:${stamp}`);
    if (e.allDay) { L.push(`DTSTART;VALUE=DATE:${dateOnly(e.day)}`); const n = new Date(e.day + 'T00:00:00Z'); n.setUTCDate(n.getUTCDate() + 1); L.push(`DTEND;VALUE=DATE:${dateOnly(n.toISOString().slice(0, 10))}`); }
    else { L.push(`DTSTART:${utc(e.start)}`, `DTEND:${utc(e.end || new Date(new Date(e.start).getTime() + (e.mins || 15) * 60000))}`); }
    L.push(`SUMMARY:${esc(e.title)}`);
    if (e.desc) L.push(`DESCRIPTION:${esc(e.desc)}`);
    if (e.loc) L.push(`LOCATION:${esc(e.loc)}`);
    L.push('TRANSP:' + (e.busy ? 'OPAQUE' : 'TRANSPARENT'));
    if (e.alarm != null) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${e.alarm}M`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

// --- Hijri (Umm al-Qura via ICU; adjustable by the user's hijri offset) ---
const hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
function hijriOf(day, offset = 0) {
  const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + offset);
  const p = Object.fromEntries(hijriFmt.formatToParts(d).filter(x => x.type !== 'literal').map(x => [x.type, +String(x.value).replace(/\D/g, '')]));
  return { d: p.day, m: p.month, y: p.year };
}
// Key dates: [hijri month, day, title, description]
const ISLAMIC = [
  [1, 1, 'Islamic New Year', 'The first day of Muharram.'],
  [1, 9, 'Tasu‘a — fast recommended', 'The Prophet ﷺ intended to fast the 9th along with the 10th of Muharram (reported in Sahih Muslim).'],
  [1, 10, 'Ashura — fast recommended', 'Fasting Ashura expiates the sins of the previous year (Sahih Muslim, from Abu Qatada).'],
  [9, 1, 'Ramadan begins', 'Ramadan Mubarak! The month of fasting begins (date depends on moon sighting in your area).'],
  [9, 21, 'Last ten nights — seek Laylat al-Qadr', 'Seek Laylat al-Qadr in the odd nights of the last ten (Sahih al-Bukhari 2017).'],
  [9, 27, 'Night of the 27th — Laylat al-Qadr?', 'One of the odd nights in which Laylat al-Qadr is sought.'],
  [10, 1, 'Eid al-Fitr', 'Eid Mubarak! (Date depends on moon sighting in your area.)'],
  [12, 1, 'First ten days of Dhul Hijjah', 'The best days of the year for good deeds (Sahih al-Bukhari 969).'],
  [12, 9, 'Day of Arafah — fast recommended', 'Fasting the day of Arafah expiates the sins of the previous and coming year (Sahih Muslim, from Abu Qatada).'],
  [12, 10, 'Eid al-Adha', 'Eid Mubarak! (Date depends on moon sighting in your area.)'],
];

module.exports = function (ctx) {
  const { app, q, auth, wrap } = ctx;
  let ready; const ensure = () => ready ||= (async () => { await q(`CREATE TABLE IF NOT EXISTS cn_tokens (user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, token TEXT UNIQUE NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`); await q(`ALTER TABLE cn_tokens ADD COLUMN IF NOT EXISTS feeds TEXT NOT NULL DEFAULT 'prayers,islamic'`); })().catch(e => { ready = null; throw e; });
  const newTok = () => crypto.randomBytes(18).toString('base64url');
  async function tokenFor(uid, rotate = false) {
    await ensure();
    if (!rotate) { const r = (await q('SELECT token FROM cn_tokens WHERE user_id=$1', [uid])).rows[0]; if (r) return r.token; }
    const t = newTok(); await q('INSERT INTO cn_tokens(user_id,token) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET token=$2, created_at=now()', [uid, t]); return t;
  }
  const base = req => (process.env.APP_PUBLIC_URL || `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.get('host')}`).replace(/\/$/, '');

  app.get('/api/connectors', auth, wrap(async (req, res) => {
    const t = await tokenFor(req.user.id); const b = base(req);
    const s = req.user.settings || {};
    const sel = ((await q('SELECT feeds FROM cn_tokens WHERE user_id=$1', [req.user.id])).rows[0]?.feeds || '').split(',').filter(k => FEEDS[k]);
    const links = (https, name) => { const webcal = https.replace(/^https?:/, 'webcal:'); return { url: https, webcal, google: 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(webcal), outlook: 'https://outlook.live.com/calendar/0/addfromweb?url=' + encodeURIComponent(https) + '&name=' + encodeURIComponent(name) }; };
    res.json({ hasLocation: s.lat != null, token: t, mine: { feeds: sel, ...links(`${b}/cal/${t}/shukr.ics`, 'Shukr') }, feeds: Object.entries(FEEDS).map(([k, v]) => {
      const https = `${b}/cal/${t}/${k}.ics`; const webcal = https.replace(/^https?:/, 'webcal:');
      return { key: k, ...v, url: https, webcal, google: 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(webcal), outlook: 'https://outlook.live.com/calendar/0/addfromweb?url=' + encodeURIComponent(https) + '&name=' + encodeURIComponent(v.name) };
    }) });
  }));
  app.put('/api/connectors/feeds', auth, wrap(async (req, res) => {
    const sel = [...new Set((Array.isArray(req.body?.feeds) ? req.body.feeds : []).map(String).filter(k => FEEDS[k]))];
    await tokenFor(req.user.id); await q('UPDATE cn_tokens SET feeds=$2 WHERE user_id=$1', [req.user.id, sel.join(',')]); res.json({ ok: true, feeds: sel });
  }));
  app.post('/api/connectors/rotate', auth, wrap(async (req, res) => { await tokenFor(req.user.id, true); res.json({ ok: true }); }));

  async function eventsFor(feed, row) {
    const s = { ...(ctx.defaultSettings ? ctx.defaultSettings() : {}), ...(row.settings || {}) };
    const user = { id: row.id, settings: s };
    const today = ctx.todayFor ? ctx.todayFor(user) : new Date().toISOString().slice(0, 10);
    const add = (d, n) => ctx.addDays ? ctx.addDays(d, n) : new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
    const loc = s.city || '';
    let ev = [], ttl = 12;
    if (feed === 'prayers' || feed === 'jummah') {
      if (s.lat == null) ev = [{ uid: 'noloc-' + today, allDay: true, day: today, title: 'Open Shukr and set your location to get prayer times' }];
      else for (let i = -1; i < 45; i++) {
        const day = add(today, i); const t = await ctx.prayerTimesFor(s, day).catch(() => null); if (!t) continue;
        const fri = new Date(day + 'T12:00:00Z').getUTCDay() === 5;
        if (feed === 'prayers') for (const [k, n] of PR) { if (!t[k]) continue; ev.push({ uid: `pr-${row.id}-${day}-${k}`, start: t[k], mins: 20, title: (fri && k === 'dhuhr' ? 'Jumu‘ah / Dhuhr' : n) + ' 🕌', desc: 'Prayer time from Shukr. Tap to open: https://shukr-1467.roarai.app/#/prayer', loc, alarm: 0 }); }
        else if (fri && t.dhuhr) ev.push({ uid: `jm-${row.id}-${day}`, start: t.dhuhr, mins: 60, busy: true, title: 'Jumu‘ah prayer 🕌', desc: 'Friday prayer. Read Surah al-Kahf today and send abundant salawat. Find a mosque: https://shukr-1467.roarai.app/#/jummah', loc, alarm: 45 });
      }
    } else if (feed === 'islamic') {
      ttl = 24; const off = +s.hijriAdjust || 0;
      for (let i = -10; i < 400; i++) {
        const day = add(today, i); const h = hijriOf(day, off);
        for (const [m, d, title, desc] of ISLAMIC) if (h.m === m && h.d === d) ev.push({ uid: `isl-${h.y}-${m}-${d}`, allDay: true, day, title: title + ` (${d}/${m}/${h.y} AH)`, desc: desc + ' Dates follow the Umm al-Qura calendar and may differ by a day locally.' });
        if ([13, 14, 15].includes(h.d) && h.m !== 9 && !(h.m === 12 && h.d === 13)) ev.push({ uid: `wd-${h.y}-${h.m}-${h.d}`, allDay: true, day, title: 'White day — sunnah fast', desc: 'Fasting the 13th, 14th and 15th of each lunar month is a sunnah (Sunan an-Nasa’i 2420, hasan).' });
      }
    } else if (feed === 'bills') {
      const bills = (await q('SELECT id,name,amount::float amount,cycle,due_day,due_month FROM bgp_bills WHERE user_id=$1 AND active', [row.id]).catch(() => ({ rows: [] }))).rows;
      const cur = (await q('SELECT currency FROM bgp_settings WHERE user_id=$1', [row.id]).catch(() => ({ rows: [] }))).rows[0]?.currency || '';
      const [y, m] = today.split('-').map(Number);
      for (const b of bills) for (let k = 0; k < 13; k++) {
        const yy = y + Math.floor((m - 1 + k) / 12), mm = ((m - 1 + k) % 12) + 1;
        if (b.cycle === 'yearly' && mm !== (b.due_month || 1)) continue;
        const dim = new Date(Date.UTC(yy, mm, 0)).getUTCDate(); const day = `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(b.due_day || 1, dim)).padStart(2, '0')}`;
        if (day < add(today, -5)) continue;
        ev.push({ uid: `bill-${b.id}-${day}`, allDay: true, day, title: `${b.name} due · ${cur} ${b.amount}`.trim(), desc: 'From your Shukr budget.' });
      }
    } else if (feed === 'events') {
      const rows = (await q(`SELECT e.id,e.title,e.details,e.city,e.place,e.starts_at FROM umc_events e JOIN umc_rsvps r ON r.event_id=e.id WHERE r.user_id=$1 AND e.starts_at > now() - interval '2 days' ORDER BY e.starts_at LIMIT 100`, [row.id]).catch(() => ({ rows: [] }))).rows;
      ev = rows.map(e => ({ uid: `umc-${e.id}`, start: e.starts_at, mins: 120, busy: true, title: e.title, desc: (e.details || '') + '\nhttps://shukr-1467.roarai.app/#/ummah/connect', loc: [e.place, e.city].filter(Boolean).join(', '), alarm: 60 }));
    }
    return { ev, ttl };
  }
  // Public feed endpoint (secret token in the path; calendar apps can't send cookies).
  const hits = new Map();
  app.get('/cal/:token/:feed.ics', wrap(async (req, res) => {
    const ip = req.ip || ''; const now = Date.now(); const h = hits.get(ip) || []; const recent = h.filter(t => now - t < 60000); recent.push(now); hits.set(ip, recent);
    if (recent.length > 60) return res.status(429).send('Too many requests');
    const feed = req.params.feed; if ((!FEEDS[feed] && feed !== 'shukr') || !/^[\w-]{20,40}$/.test(req.params.token)) return res.status(404).send('Not found');
    await ensure();
    const row = (await q('SELECT u.id, u.settings, t.feeds FROM cn_tokens t JOIN users u ON u.id=t.user_id WHERE t.token=$1', [req.params.token])).rows[0];
    if (!row) return res.status(404).send('Not found');
    let ev, ttl, name, desc;
    if (feed === 'shukr') {
      const sel = (row.feeds || '').split(',').filter(k => FEEDS[k]); ev = []; ttl = 12;
      for (const k of sel) { const r = await eventsFor(k, row); ev.push(...r.ev); }
      if (sel.includes('jummah')) ev = ev.filter(e => !String(e.title).startsWith('Jumu‘ah / Dhuhr'));
      name = 'Shukr'; desc = 'Prayer times and Islamic dates from Shukr: ' + (sel.map(k => FEEDS[k].name.replace('Shukr · ', '')).join(', ') || 'nothing selected');
    } else { ({ ev, ttl } = await eventsFor(feed, row)); name = FEEDS[feed].name; desc = FEEDS[feed].desc; }
    res.set({ 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=1800', 'Content-Disposition': `inline; filename="shukr-${feed}.ics"` });
    res.send(vcal(name, desc, ev, ttl));
  }));
  // single-event "Add to calendar" links (Google template URL) for any item in the app
  ctx.calLink = ({ title, start, end, details = '', location = '' }) => 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) + '&dates=' + utc(start) + '/' + utc(end || new Date(new Date(start).getTime() + 3600e3)) + '&details=' + encodeURIComponent(details) + '&location=' + encodeURIComponent(location);
};
module.exports._test = { vcal, hijriOf, ISLAMIC };
