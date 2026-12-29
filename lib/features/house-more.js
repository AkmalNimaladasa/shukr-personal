// More Shukr house accounts: 8 openly Shukr-branded, verified, locked accounts (no login possible), EXACTLY ONE post each.
// Content lives in lib/data/house-more.json (Qur'an = Pickthall, hadith numbers verified against the hadith-api Bukhari edition).
// Reuses existing static images only (no new media rendering). Idempotent: creates an account/post only if missing; never a second post.
// Never touches @thejannahlife (stopped by the owner).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const POSTS = require('../data/house-more.json');
const BIO = 'Official Shukr account';

let AVATAR = null;
try { AVATAR = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'favicon.png')).toString('base64'); } catch {}

module.exports = function (ctx) {
  const { q } = ctx;
  let running = null;
  async function seed() {
    for (const a of POSTS) {
      if (!/^[a-z0-9_]{3,20}$/.test(a.username) || a.username === 'thejannahlife') continue;
      let u = (await q('SELECT u.id FROM users u JOIN profiles p ON p.user_id=u.id WHERE p.username=$1', [a.username])).rows[0];
      if (!u) {
        const email = `${a.username}@team.shukr.app`;
        // Unusable password (not a valid scrypt hash) → nobody can log in to these accounts.
        u = (await q('INSERT INTO users(email,name,pass) VALUES($1,$2,$3) ON CONFLICT(email) DO UPDATE SET name=EXCLUDED.name RETURNING id', [email, a.name, 'locked:' + crypto.randomBytes(24).toString('hex')])).rows[0];
        await q('INSERT INTO profiles(user_id,username,display_name,bio,avatar) VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id) DO NOTHING', [u.id, a.username, a.name, BIO, AVATAR]);
      }
      const id = 'post-house-more-' + a.slug;
      // One post per account, ever: skip if this post OR any post by the account exists.
      const has = (await q('SELECT 1 FROM fyp_publications WHERE id=$1 OR user_id=$2 LIMIT 1', [id, u.id])).rows[0];
      if (has) continue;
      const media = a.format === 'carousel'
        ? { slides: a.slides.map((src, i) => ({ src, alt: `${a.title} (${i + 1}/${a.slides.length})` })) }
        : { src: a.src, alt: a.title, ...(a.width ? { width: a.width, height: a.height } : {}) };
      const content = { id, ugc: true, format: a.format, topic: a.topic, title: a.title, hook: a.body, body: a.body, takeaway: a.takeaway || '', sources: a.sources || [], quiz: null, media,
        author: { userId: u.id, username: a.username, name: a.name, handle: a.username, verified: true }, authorId: u.id, house: true,
        publishedAt: new Date(Date.now() - POSTS.indexOf(a) * 3 * 3600e3).toISOString(), durationSeconds: 20 };
      await q('INSERT INTO fyp_publications(id,user_id,content,published_at) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING', [id, u.id, JSON.stringify(content), content.publishedAt]);
    }
  }
  const run = () => running ||= seed().catch(e => console.log('house-more', e.message)).finally(() => { running = null; });
  ctx.seedHouseMore = run;
  const ready = () => (typeof ctx.dbReady === 'function' ? ctx.dbReady() : true);
  // Run once DB is ready, then once more (proves idempotency; cheap: 8 lookups).
  const t = setInterval(() => { if (!ready()) return; clearInterval(t); setTimeout(() => run().then(() => setTimeout(run, 4000)), 4000); }, 1500);
  t.unref?.();
};
