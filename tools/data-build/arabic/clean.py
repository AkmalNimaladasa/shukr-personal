import json, re, os, urllib.request, concurrent.futures as cf, unicodedata
D = '/opt/data/cache/scratch/ar/'; R = '/opt/data/projects/shukr/'
env = {}
for line in open(R + '.env.local'):
    if '=' in line and not line.startswith('#'): k, v = line.strip().split('=', 1); env[k] = v.strip().strip('"')
B = env['ROAR_BASE_URL'].rstrip('/'); K = env['ROAR_API_KEY']
L = json.load(open(D + 'lemmas.json')); wbw = json.load(open(D + 'wbw.json'))
lems = L['lemmas'][:2000]
items = [{'i': i, 'ar': x['form'], 'lemma': x['l'], 'pos': x['pos'], 'root': x['root'], 'wbw_glosses': x['gl']} for i, x in enumerate(lems)]
def ask(batch):
    prompt = """You are helping build an accurate Qur'anic Arabic vocabulary course. For each lemma, give a SHORT clean English meaning (1-4 words, e.g. "Lord", "to say", "earth", "those who", "indeed"), based ONLY on the word-by-word glosses provided (they come from Quran.com) and standard Qur'anic Arabic dictionaries (Lane, Hans Wehr). Verbs as "to ...". No commentary. Also give a simple transliteration of the lemma (e.g. "rabb", "qāla", "alladhī").
Return JSON {"r":[{"i":..,"m":"meaning","t":"translit"}]} for every item.
Items: """ + json.dumps(batch, ensure_ascii=False)
    body = {'model': 'claude-haiku-5-5', 'max_tokens': 8000, 'messages': [{'role': 'user', 'content': prompt}], 'response_format': {'type': 'json_object'}}
    for t in range(3):
        try:
            req = urllib.request.Request(B + '/chat/completions', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + K})
            with urllib.request.urlopen(req, timeout=280) as r: c = json.load(r)['choices'][0]['message']['content']
            return json.loads(c[c.find('{'):c.rfind('}') + 1])['r']
        except Exception as e: err = e
    print('batch fail', batch[0]['i'], err); return []
batches = [items[i:i + 100] for i in range(0, len(items), 100)]
with cf.ThreadPoolExecutor(10) as ex: res = list(ex.map(ask, batches))
M = {r['i']: r for b in res for r in b}
print('cleaned', len(M), 'of', len(items))
strip = lambda s: re.sub(r'[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]', '', unicodedata.normalize('NFC', s or '')).replace('ٱ', 'ا').replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ى', 'ي').replace('ة', 'ه')
total = L['total']; cum = 0; words = []
for i, x in enumerate(lems):
    cum += x['n']; m = M.get(i, {})
    forms = sorted({strip(wbw[k][0]) for k in x['ex'] if k in wbw} | {strip(x['form'])})[:8]
    exs = []
    for k in x['ex'][:3]:
        w = wbw.get(k)
        if w: exs.append([k, w[0], re.sub(r'\s+', ' ', w[1]).strip()])
    audio = wbw.get(x['ex'][0], [None, None, None, ''])[3] if x['ex'] else ''
    words.append({'id': i + 1, 'ar': x['form'], 'lem': x['l'], 't': m.get('t') or x['tr'], 'm': (m.get('m') or (x['gl'][0] if x['gl'] else '')).strip()[:40], 'pos': x['pos'], 'root': x['root'], 'n': x['n'], 'cov': round(cum / total * 100, 2), 'f': forms, 'ex': exs, 'au': audio})
json.dump(words, open(D + 'words.json', 'w'), ensure_ascii=False)
print(words[0], words[11], words[999]['cov'], words[-1]['cov'])
