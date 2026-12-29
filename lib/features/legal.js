// Public legal & store pages (no login): /privacy, /terms, /support, /delete-account, plus
// /.well-known/assetlinks.json for the Google Play TWA. The operator name/email come from env so the
// pages follow the app when it moves from Terminus to the owner's own business:
//   LEGAL_ENTITY (default "Terminus (Pvt) Ltd"), LEGAL_COUNTRY ("Sri Lanka"), SUPPORT_EMAIL, LEGAL_UPDATED
//   TWA_PACKAGE (default "app.shukr"), TWA_SHA256 (comma-separated signing-cert fingerprints from Play Console)
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = function legal(ctx) {
  const { app } = ctx;
  const ENTITY = process.env.LEGAL_ENTITY || 'Terminus (Pvt) Ltd';
  const COUNTRY = process.env.LEGAL_COUNTRY || 'Sri Lanka';
  const EMAIL = process.env.SUPPORT_EMAIL || 'akmal@terminusapp.ai';
  const UPDATED = process.env.LEGAL_UPDATED || '25 November 2026';
  const mail = `<a href="mailto:${esc(EMAIL)}">${esc(EMAIL)}</a>`;

  const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Shukr</title><meta name="robots" content="index,follow"><link rel="icon" href="/favicon.png">
<style>:root{color-scheme:light dark}body{font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:760px;margin:0 auto;padding:28px 20px 60px;color:#17121F;background:#FFF7F1}
@media(prefers-color-scheme:dark){body{color:#F2EDF5;background:#141018}a{color:#FF8FA8}}h1{font-size:28px;margin:0 0 4px}h2{font-size:19px;margin:28px 0 6px}
.m{opacity:.7;font-size:14px}a{color:#B3123F}nav{display:flex;gap:14px;flex-wrap:wrap;margin:0 0 22px;font-size:14px}li{margin:4px 0}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #8884;padding:6px 8px;text-align:left;vertical-align:top}</style></head>
<body><nav><a href="/">Open Shukr</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a><a href="/delete-account">Delete account</a></nav>
<h1>${esc(title)}</h1><p class="m">Last updated ${esc(UPDATED)} · Operated by ${esc(ENTITY)}, ${esc(COUNTRY)}</p>${body}</body></html>`;
  const send = (res, html) => { res.set('Cache-Control', 'public, max-age=600'); res.type('html').send(html); };

  const PRIVACY = `
<p>Shukr ("the app") is operated by ${esc(ENTITY)} ("we", "us"). This policy explains what we collect, why, who we share it with and the choices you have. Contact: ${mail}.</p>
<h2>What we collect</h2>
<table><tr><th>Data</th><th>Why</th></tr>
<tr><td>Account: name, email, password (stored only as a salted hash)</td><td>To sign you in and recover your account</td></tr>
<tr><td>Location you choose or allow (city, latitude/longitude, time zone)</td><td>Prayer times, qibla, nearby mosques and halal places. Prayer times are calculated on your device; we store the location in your settings so they stay correct across devices.</td></tr>
<tr><td>Worship and wellbeing entries: prayer, dhikr, Quran and hifz progress, journal, gratitude, habits, budget and goals</td><td>To show your progress, streaks, insights and reminders</td></tr>
<tr><td>Messages to Alim (our AI guide), including voice notes and files you attach</td><td>To answer you; with a memory plan, to remember what you asked it to</td></tr>
<tr><td>Voice recordings for tajweed practice</td><td>To give feedback on your recitation</td></tr>
<tr><td>Content you post: profile, photos, videos, comments, direct messages, listings, courses, reviews</td><td>To provide the social, marketplace, freelance and course features</td></tr>
<tr><td>Purchases: order id, item, amount, status</td><td>To give you what you paid for and keep financial records. Card details are entered on the payment provider's page; we never see or store them.</td></tr>
<tr><td>Notification subscription</td><td>To send the prayer and reminder notifications you turn on</td></tr>
<tr><td>Technical data: IP address, browser/device type, error reports, security events</td><td>To keep the service secure, stop abuse and fix bugs</td></tr></table>
<p>We do not sell your data. We do not use third-party advertising or analytics trackers. Sponsored posts in the feed are served by Shukr itself and are not targeted using data from other apps or websites.</p>
<h2>AI features</h2>
<p>When you use Alim, voice transcription, read-aloud or tajweed feedback, the text or audio you send is processed by third-party AI model providers through our AI gateway (Roar AI) to generate the reply. They process it only to provide the response. Do not share information you would not want processed this way. AI answers can be wrong; Alim is not a scholar, doctor or counsellor, and urgent safety messages are answered with local help lines.</p>
<h2>Service providers we share data with</h2>
<ul><li>Hosting, database and file storage: Roar AI (cloud hosting of the app, its database and uploaded files)</li>
<li>AI processing: Roar AI and the model providers it routes to (see above)</li>
<li>Payments: our licensed payment gateway (processes card payments) and, inside store apps, Apple or Google</li>
<li>Email: our mail provider, for password-reset codes and replies to you</li>
<li>Maps and places: OpenStreetMap services and OpenFreeMap tiles (receive the map area you view); "Open in Google Maps" links open Google only when you tap them</li>
<li>Content delivery: Google Fonts, Quran text/audio sources and YouTube (embedded nasheed videos) receive your IP address when their content loads</li>
<li>Voice/video calls connect directly between the two devices; our server only helps them find each other</li></ul>
<p>We may disclose data if the law requires it, or to protect users from harm.</p>
<h2>Our Instagram account and comment replies</h2>
<p>Shukr runs its own Instagram account (@theshukrapp). We use Meta's Instagram API only for that account: to publish our own posts, to read comments left on our posts, and to reply. If you comment a keyword such as "SHUKR" on one of our posts, we send you one direct message with the link to Shukr and may post a short public reply to your comment. To do this we process your Instagram username, the comment text and its ID. We keep a record of the comment ID and username for up to 90 days so we only message you once, then delete it. We never sell this data, use it for advertising, or add you to any list. To have it deleted sooner, message @theshukrapp or email us using the contact details on this page.</p>
<h2>Sharing to TikTok</h2>
<p>If you choose to connect your TikTok account, we use TikTok's Login Kit and Content Posting API so you can post your own Shukr videos to TikTok. We receive your TikTok account ID, display name, avatar and posting settings, and we store an access token for your account. We only send a video to TikTok after you choose the title, who can view it and the other settings, and tap Post. We don't read your TikTok videos, followers or messages. You can disconnect at any time from the Share to TikTok page, which deletes the stored token; deleting your Shukr account also deletes it. Shukr also runs its own TikTok account (@theshukrapp) for our own posts.</p>
<h2>Who can see your content</h2>
<p>Your journal, prayer and worship logs, Alim chats and budget are private to you. Posts, comments and profile details are visible according to your privacy settings. Direct messages are visible to the people in the conversation, and to our moderators only when a message is reported.</p>
<h2>How long we keep data</h2>
<p>We keep your data while your account exists. When you delete your account, your data is removed from the live service immediately. Encrypted backups are kept for up to 30 days and then overwritten. Payment records may be kept longer where tax or accounting law requires.</p>
<h2>Your choices and rights</h2>
<ul><li>Download a copy of your data: Settings → Export data</li>
<li>Correct your details: Settings and Edit profile</li>
<li>Delete your account and data: Settings → Delete account, or see <a href="/delete-account">/delete-account</a></li>
<li>Turn notifications, reminders and location off at any time in Settings or your device settings</li>
<li>Ask us anything about your data, or object to its use: ${mail}. We reply within 30 days.</li></ul>
<p>Depending on where you live (for example under Sri Lanka's Personal Data Protection Act, the EU/UK GDPR or US state laws) you may have further rights, including to complain to your data protection authority.</p>
<h2>Children</h2>
<p>Shukr is not for children under 13, and we do not knowingly collect their data. If you believe a child under 13 has an account, contact us and we will delete it.</p>
<h2>Security</h2>
<p>Connections are encrypted (HTTPS), passwords are hashed, and access to data is limited. No system is perfectly secure, so please use a strong, unique password.</p>
<h2>International transfers</h2>
<p>Our providers may process data outside your country. We use providers that protect it to the standard this policy describes.</p>
<h2>Changes</h2>
<p>We will post changes here and, for important changes, tell you in the app.</p>`;

  const TERMS = `
<p>These terms are an agreement between you and ${esc(ENTITY)} for using Shukr. By creating an account you agree to them and to our <a href="/privacy">Privacy Policy</a>.</p>
<h2>Who can use Shukr</h2><p>You must be at least 13 years old (or older where your country requires it). If you are under 18, use Shukr with a parent or guardian's permission. Some features, such as selling, freelancing and payouts, require you to be 18 or over.</p>
<h2>Your account</h2><p>Keep your password safe and tell us about any unauthorised use. You are responsible for activity on your account.</p>
<h2>Your content</h2><p>You own what you post. You give us a worldwide, non-exclusive, royalty-free licence to host, display and distribute it within Shukr so the features work. Only post content you have the right to share.</p>
<h2>Community rules</h2><p>No harassment, hate, threats, sexual content, scams, impersonation, illegal goods or services, spam, or content that infringes someone else's rights. Report anything that breaks these rules using the report button; we review reports and may remove content or suspend accounts. Copyright owners can send takedown notices to ${mail}.</p>
<h2>Religious content and Alim</h2><p>We work to keep Quran, hadith and other religious content accurate and cite our sources, but mistakes can happen; please tell us. Alim is an AI guide, not a scholar, mufti, doctor, therapist or financial adviser. For rulings and personal decisions, consult a qualified person.</p>
<h2>Purchases</h2><p>Paid plans and items show their price before you pay. Subscriptions renew until cancelled; you can cancel any time and keep access until the end of the paid period. Purchases made through the App Store or Google Play follow their billing and refund rules. Marketplace, freelance and course purchases are agreements between buyer and seller; Shukr provides the platform and may help resolve disputes.</p>
<h2>Creators, sellers and teachers</h2><p>If you earn on Shukr, you must give accurate payout details and follow tax law where you live. We may hold payouts while we investigate fraud or reports.</p>
<h2>Availability</h2><p>We provide Shukr "as is" and may change or stop features. To the extent the law allows, we are not liable for indirect losses, and our total liability is limited to the amount you paid us in the 12 months before the claim.</p>
<h2>Ending</h2><p>You can delete your account at any time. We may suspend or end accounts that break these terms.</p>
<h2>Law</h2><p>These terms are governed by the laws of ${esc(COUNTRY)}, without removing any consumer rights you have where you live.</p>
<h2>Contact</h2><p>${mail}</p>`;

  const SUPPORT = `
<p>Need help with Shukr? Email ${mail}, or in the app open the menu → <b>Send feedback</b> or <b>Report a problem</b>. We usually reply within 2 working days.</p>
<h2>Common questions</h2>
<p><b>Prayer times look wrong.</b> Open Settings, check your location, calculation method and Asr method (madhab). You can also adjust each prayer by a few minutes.</p>
<p><b>I'm not getting notifications.</b> Turn on notifications in Settings, then allow them for Shukr in your phone's settings. Battery-saving modes can delay them.</p>
<p><b>Cancel a subscription.</b> Open Premium in the app and tap Cancel. If you subscribed through the App Store or Google Play, cancel in that store's subscription settings.</p>
<p><b>Report a post, message or account.</b> Tap the ⋯ or flag button on it and choose Report.</p>
<p><b>Delete your account.</b> See <a href="/delete-account">how to delete your account</a>.</p>`;

  const DELETE = `
<p>You can delete your Shukr account and its data at any time.</p>
<h2>In the app</h2><ol><li>Open Shukr and sign in.</li><li>Open the menu → <b>Settings</b> (or your profile → Edit profile).</li><li>Tap <b>Delete account</b>, enter your password and confirm.</li></ol>
<h2>Can't open the app?</h2><p>Email ${mail} from the address you signed up with and ask us to delete your account. We'll confirm it's you and delete it within 30 days.</p>
<h2>What is deleted</h2><p>Your profile, posts, videos, comments, messages you sent, journal, prayer and worship logs, Alim chats and memories, habits, budget, notification subscriptions and settings are deleted from the live service straight away. Backups are overwritten within 30 days. Records of payments may be kept as long as tax and accounting law requires. Active App Store or Google Play subscriptions must be cancelled in that store.</p>`;

  app.get('/privacy', (req, res) => send(res, page('Privacy Policy', PRIVACY)));
  app.get('/terms', (req, res) => send(res, page('Terms of Use', TERMS)));
  app.get('/support', (req, res) => send(res, page('Support', SUPPORT)));
  app.get(['/delete-account', '/account/delete'], (req, res) => send(res, page('Delete your Shukr account', DELETE)));
  app.get('/api/legal', (req, res) => res.json({ entity: ENTITY, country: COUNTRY, email: EMAIL, updated: UPDATED }));

  // Digital Asset Links: lets the Play Store build (TWA) open shukr full-screen with no browser bar.
  app.get('/.well-known/assetlinks.json', (req, res) => {
    const fps = String(process.env.TWA_SHA256 || '').split(',').map(s => s.trim().toUpperCase()).filter(s => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
    res.set('Cache-Control', 'public, max-age=3600');
    res.json(fps.length ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: process.env.TWA_PACKAGE || 'app.shukr', sha256_cert_fingerprints: fps } }] : []);
  });
};
