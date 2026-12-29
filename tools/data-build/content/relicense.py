# Replace publisher-copyrighted English with public-domain Pickthall (Quran) and original Shukr translations (hadith/duas).
import json, re, urllib.request, concurrent.futures as cf, os, sys, time
P = '/opt/data/projects/shukr/public/data/'
env = {}
for l in open('/opt/data/projects/shukr/.env.local'):
    if '=' in l and not l.startswith('#'): k, v = l.strip().split('=', 1); env[k] = v.strip('"\'')
BASE, KEY = env['ROAR_BASE_URL'].rstrip('/'), env['ROAR_API_KEY']

# 1) Pickthall (1930, public domain) — bundle full text
pk_path = P + 'quran-en-pickthall.json'
if not os.path.exists(pk_path):
    j = json.loads(urllib.request.urlopen('https://api.alquran.cloud/v1/quran/en.pickthall', timeout=120).read())
    json.dump([[a['text'] for a in s['ayahs']] for s in j['data']['surahs']], open(pk_path, 'w'), ensure_ascii=False)
PK = json.load(open(pk_path)); assert len(PK) == 114
def pick(ref):
    m = re.search(r'(\d+):(\d+)(?:\s*[-–]\s*(\d+))?', ref)
    if not m: return None
    s, a, b = int(m[1]), int(m[2]), int(m[3] or m[2])
    return ' '.join(PK[s - 1][x - 1] for x in range(a, b + 1))

SYS = ("You translate classical Arabic Islamic texts (hadith, duas, adhkar) into clear, modern English. "
       "Write an ORIGINAL, faithful, scholarly-accurate translation. Do NOT copy wording from any published translation "
       "(Sahih International, Muhsin Khan, Darussalam, Hisnul Muslim editions, Ibrahim & Johnson-Davies, etc.). "
       "Keep honorifics as (ﷺ) after the Prophet's name. Quran verses inside the text: translate them faithfully too. "
       "Do not add commentary. Reply ONLY with JSON.")
def llm(prompt, tries=4):
    body = json.dumps({'model': 'claude-haiku-5-5', 'max_tokens': 2500, 'temperature': 0.2,
        'messages': [{'role': 'system', 'content': SYS}, {'role': 'user', 'content': prompt}]}).encode()
    for t in range(tries):
        try:
            r = urllib.request.Request(BASE + '/chat/completions', data=body, headers={'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json'})
            txt = json.loads(urllib.request.urlopen(r, timeout=180).read())['choices'][0]['message']['content']
            txt = txt[txt.find('{'): txt.rfind('}') + 1]
            return json.loads(txt)
        except Exception as e:
            print('retry', t, str(e)[:100], flush=True); time.sleep(3 + 5 * t)
    raise RuntimeError('llm failed')

def tr_item(ar, want_tl, ctx=''):
    q = f"{ctx}\nArabic:\n{ar}\n\nReturn JSON {{\"en\": \"English translation\"" + (', "tl": "simple English-letter transliteration of the Arabic"' if want_tl else '') + "}"
    return llm(q)

def run(items, fn, label):
    with cf.ThreadPoolExecutor(6) as ex:
        futs = {ex.submit(fn, it): it for it in items}
        done = 0
        for f in cf.as_completed(futs):
            f.result(); done += 1
            if done % 20 == 0: print(label, done, '/', len(items), flush=True)

# ayat.json (Quran) -> Pickthall
ay = json.load(open(P + 'ayat.json'))
for x in ay:
    t = pick(x['ref']); assert t, x['ref']; x['en'] = t
json.dump(ay, open(P + 'ayat.json', 'w'), ensure_ascii=False, indent=0)
print('ayat ok', flush=True)

# akhirah.json: quran -> Pickthall, hadith -> original translation
ak = json.load(open(P + 'akhirah.json'))
def ak_fn(x):
    if x['type'] == 'quran':
        t = pick(x['ref']); assert t, x['ref']; x['en'] = t
    else:
        x['en'] = tr_item(x['ar'], False, f"Hadith reference: {x['ref']}")['en']
run(ak['items'], ak_fn, 'akhirah'); json.dump(ak, open(P + 'akhirah.json', 'w'), ensure_ascii=False)
print('akhirah ok', flush=True)

# hadith40.json: Nawawi + Qudsi -> original translation
h = json.load(open(P + 'hadith40.json'))
def h_fn(x): x['en'] = tr_item(x['ar'], False, 'Hadith from an-Nawawi\'s Forty / Hadith Qudsi collection. Keep the narrator chain short as in the Arabic, and keep the source reference at the end if the Arabic has one.')['en']
run(h['nawawi'] + h['qudsi'], h_fn, 'hadith40'); json.dump(h, open(P + 'hadith40.json', 'w'), ensure_ascii=False)
print('hadith40 ok', flush=True)

# adhkar.json + duas.json -> original en + tl; drop third-party audio links
ad = json.load(open(P + 'adhkar.json'))
def d_fn(x):
    r = tr_item(x['ar'], True, 'This is a dua/dhikr.'); x['en'] = r['en']; x['tl'] = r.get('tl', x.get('tl', '')); x.pop('audio', None)
run([i for c in ad['categories'] for i in c['items']], d_fn, 'adhkar')
ad['source'] = 'Arabic texts compiled from the Sunnah (Hisn al-Muslim selection). English & transliteration: Shukr.'
json.dump(ad, open(P + 'adhkar.json', 'w'), ensure_ascii=False)
print('adhkar ok', flush=True)
du = json.load(open(P + 'duas.json'))
run([d for g in du for c in g['chapters'] for d in c['duas']], d_fn, 'duas')
json.dump(du, open(P + 'duas.json', 'w'), ensure_ascii=False)
print('ALL DONE', flush=True)
