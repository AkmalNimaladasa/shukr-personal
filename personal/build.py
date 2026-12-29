from pathlib import Path
import shutil,re,json,subprocess,sys
root=Path(__file__).resolve().parents[1]
out=Path(sys.argv[1] if len(sys.argv)>1 else root/'personal-dist').resolve()
if out.exists():shutil.rmtree(out)
shutil.copytree(root/'public',out,ignore=shutil.ignore_patterns('app.bundle.*','sw.js','manifest.webmanifest'))
(out/'js/local-api.js').write_text((root/'personal/local-api.js').read_text())
(out/'js/defaults.js').write_text((root/'personal/defaults.js').read_text())
(out/'js/personal-entry.js').write_text((root/'personal/entry.js').read_text())
# Restrict the old UI to features that have local implementations.
core=out/'js/core.js';s=core.read_text()
start=s.index('export async function api(');end=s.index('export const loadJSON',start)
s=s[:start]+"import {localApi} from './local-api.js';\nexport async function api(path,opts={}){return localApi(path,opts)}\n"+s[end:]
allowed=['/today','/prayer','/qibla','/calendar','/fasting','/dhikr','/adhkar','/habits','/journal','/blessings','/quran','/hadith','/hifz','/tajweed','/names','/akhirah','/seerah','/seerah/trials','/hajj','/timetable','/settings']
s=s.replace("const PENDING = new Set([]);","const allowedPersonal = new Set("+json.dumps(allowed)+");\nconst PENDING = new Set([]);").replace('!PENDING.has(it[0]) &&','allowedPersonal.has(it[0]) && !PENDING.has(it[0]) &&')
s=re.sub(r'export const premiumBtn = \(\) => .*?;\n',"export const premiumBtn = () => '';\n",s,count=1)
s=s.replace("['/fyp', 'Social', 'users']", "['/habits', 'Habits', 'check']")
s=s.replace("data-go=\"/achievements\"","data-go=\"/habits\"").replace("data-go=\"/game?tab=shop\"","data-go=\"/settings\"")
# Prevent unsupported upsells and misleading drawer category descriptions.
s=s.replace('Ask a scholar','').replace('ask a scholar','').replace("  { k: 'rewards',", "  { k: 'rewards',") 
s=s.replace("fetch('/api/halal-pro/warm', { method: 'POST', credentials: 'same-origin' }).catch(() => {});","")
s=s.replace('Prayer times, dhikr, duas, qibla, fasting, Tahajjud','Prayer times, dhikr, duas, qibla, fasting').replace('Quran, tafsir, hadith, hifz, Arabic, ','Quran, Hadith, Hifz, Tajweed and Seerah').replace('Today plan, habits, journal, insights','Today plan, habits and journal').replace('Settings, calendar sync, feedback, new to Islam','Local profile, backup and install')
core.write_text(s)
daily=out/'js/views-daily.js';s=daily.read_text().replace("['/game', 'Rewards', 'gem', 'game',", "['/habits', 'Habits', 'check', 'habits',").replace("['/fyp', 'Social', 'users', '',", "['/fasting', 'Fasting', 'fast', 'fasting',").replace("Alim gathers each blessing into your Blessings jar and offers a reflection.","Your entry is stored privately on this device. Add individual blessings separately.").replace("Reflecting…","Saving locally…").replace('Talk to Alim</button>','Back to journal</button>')
s=s.replace("$('#talk').onclick = () => askAlim(`I just wrote this gratitude entry:\\n\\n${text}\\n\\nWhat do you notice?`, 'coach');", "$('#talk').onclick = () => go('/journal');")
daily.write_text(s)
worship=out/'js/views-worship.js';s=worship.read_text().replace('Your exact position comes from GPS, and the compass is corrected from magnetic north to true north for where you are.','Your position comes from GPS. This offline version does not calculate magnetic declination; treat the phone compass as approximate.').replace('Search any city','Search Colombo, Kandy or Galle').replace('add the magnetic correction shown','allow for local magnetic declination')
worship.write_text(s)
# Existing assets remain relative to the deployed project URL, not the GitHub account root.
for file in (out/'js').rglob('*.js'):
 s=file.read_text()
 if file.name!='local-api.js':
  s=s.replace('shukr.','shukr-personal.').replace('shukrRef','shukr-personal.ref')
 s=re.sub(r'(["\x27`])/(data|icons|audio|adhan|sounds|sfx|fonts|vendor|media|stickers)/',r'\1./\2/',s)
 # HTML inside template strings uses quoted URLs too; root links to app hash are relative.
 s=s.replace('href="/#/','href="./#/').replace("'/sw.js'","'./sw.js'")
 file.write_text(s)
for file in (out).glob('*.css'):
 s=file.read_text();s=re.sub(r'url\((["\x27]?)/(fonts|icons|media|data|vendor)/',r'url(\1./\2/',s);file.write_text(s)
# Completely separate entry point. CSP denies remote requests and form submission,
# including any accidental legacy backend call outside the project.
index='''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#FFF7F1"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Shukr Personal"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'"><title>Shukr Personal</title><link rel="manifest" href="./manifest.webmanifest"><link rel="icon" href="./icons/icon-192.png"><link rel="apple-touch-icon" href="./icons/apple-touch-icon.png"><link rel="stylesheet" href="./app.bundle.css"></head><body><div id="boot" style="padding:32px;text-align:center">Loading Shukr Personal…</div><div id="app"></div><div class="toast" id="toast"></div><script src="./guard.js"></script><script src="./vendor/adhan.js" defer></script><script src="./personal.bundle.js" defer></script></body></html>'''
(out/'index.html').write_text(index)
(out/'guard.js').write_text("""(()=>{const real=window.fetch.bind(window),base=new URL('./',location.href);window.fetch=(input,init)=>{const raw=typeof input==='string'?input:input?.url||String(input);const u=new URL(raw,base);if(u.pathname.startsWith('/api/')||u.pathname.includes('/api/')||u.origin!==base.origin||!u.pathname.startsWith(base.pathname))return Promise.reject(new Error('Online services are disabled in Shukr Personal'));return real(input,init)};window.shukrBeacon=()=>{};})();""")
manifest={"name":"Shukr Personal","short_name":"Shukr","id":"./","start_url":"./","scope":"./","display":"standalone","orientation":"portrait","background_color":"#FFF7F1","theme_color":"#FFF7F1","icons":[{"src":"./icons/icon-192.png","sizes":"192x192","type":"image/png"},{"src":"./icons/icon-512.png","sizes":"512x512","type":"image/png"},{"src":"./icons/maskable-512.png","sizes":"512x512","type":"image/png","purpose":"maskable"}]}
(out/'manifest.webmanifest').write_text(json.dumps(manifest,indent=2))
# Cache shell and all bundled text/data for offline use; media cached on demand.
assets=['./','./index.html','./guard.js','./personal.bundle.js','./app.bundle.css','./manifest.webmanifest','./vendor/adhan.js','./icons/icon-192.png','./icons/icon-512.png','./icons/maskable-512.png']+['./'+str(p.relative_to(out)) for p in (out/'data').glob('*.json')]+['./'+str(p.relative_to(out)) for p in (out/'fonts').glob('*') if p.is_file()]
import hashlib
v=hashlib.sha256(b''.join(p.read_bytes() for p in sorted((root/'personal').glob('*')) if p.is_file())).hexdigest()[:12]
(out/'sw.js').write_text("const CACHE='shukr-personal-"+v+"';const ASSETS="+json.dumps(assets)+""";self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('shukr-personal-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));self.addEventListener('fetch',e=>{let u=new URL(e.request.url),base=new URL(self.registration.scope);if(e.request.method!=='GET'||u.origin!==base.origin||!u.pathname.startsWith(base.pathname)||u.pathname.includes('/api/')||e.request.headers.has('range'))return;e.respondWith(fetch(e.request).then(r=>{if(r.ok){let cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp))}return r}).catch(async()=>await caches.match(e.request)|| (e.request.mode==='navigate'?await caches.match('./'):Response.error())))});""")
(out/'.nojekyll').touch()
for source,target,flags in [('js/personal-entry.js','personal.bundle.js',['--bundle','--format=iife','--target=es2020']),('styles.css','app.bundle.css',['--minify'])]:
 subprocess.run(['npx','--yes','esbuild@0.25.0',source,*flags,'--outfile='+target,'--log-level=warning'],cwd=out,check=True)
# Keep generated source files out of the published artifact; original Git repo remains available.
shutil.rmtree(out/'js')
print('Built',out)
