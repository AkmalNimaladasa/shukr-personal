import json, re, collections, urllib.request, concurrent.futures as cf
D = '/opt/data/cache/scratch/ar/'; R = '/opt/data/projects/shukr/'
env = {}
for line in open(R + '.env.local'):
    if '=' in line and not line.startswith('#'): k, v = line.strip().split('=', 1); env[k] = v.strip().strip('"')
B = env['ROAR_BASE_URL'].rstrip('/'); K = env['ROAR_API_KEY']
W = json.load(open(D + 'words2.json')); wbw = json.load(open(D + 'wbw.json'))
segs_l = collections.defaultdict(collections.Counter)
for line in open(D + 'morph.txt', encoding='utf-8'):
    p = line.rstrip('\n').split('\t')
    if len(p) < 4: continue
    m = re.search(r'LEM:([^|]+)', p[3]); r = re.search(r'ROOT:([^|]+)', p[3])
    if m and 'PREF' not in p[3] and 'SUFF' not in p[3]:
        k = ':'.join(p[0].split(':')[:3]); ps = 'V' if p[2] == 'V' else 'N' if p[2] == 'N' else 'P'
        if k in wbw and wbw[k][1]: segs_l['|'.join([m.group(1), str(r.group(1) if r else None), ps])][re.sub(r'\s+', ' ', wbw[k][1]).strip().lower()] += 1
def ask(batch):
    items = [{'i': w['id'], 'form': w['ar'], 'lemma': w['lem'], 'root': w['root'], 'pos': w['pos'], 'current': w['m'], 'translit': w['t'], 'quran_com_glosses': [g for g, _ in segs_l[w['key']].most_common(10)]} for w in batch]
    prompt = """You are a careful Qur'anic Arabic lexicographer checking a learner vocabulary list. Ground truth = the Quran.com word-by-word glosses given for each lemma (from all its occurrences), plus Lane's Lexicon / Hans Wehr.
For each item return:
 m: the best short learner meaning (1-4 words). Verbs as "to ..." (e.g. "to say"). Particles by function (e.g. "indeed / truly", "not / no"). Names as Qur'anic name + English, e.g. "Musa (Moses)", "Shaytan (Satan)". Must agree with the Quran.com glosses; never invent.
 t: standalone transliteration of `form` as pronounced alone (e.g. ٱللَّهِ → "allāhi", ٱلَّذِينَ → "alladhīna", قَالَ → "qāla"), using ā ī ū ḥ ʿ ʾ ṣ ḍ ṭ ẓ dh th sh kh gh.
 ok: true if `current` was already correct, false if it was wrong or misleading.
 note: only if ok=false, a few words why.
Return JSON {"r":[{"i":..,"m":"..","t":"..","ok":true}]} for every item. Items: """ + json.dumps(items, ensure_ascii=False)
    body = {'model': 'claude-haiku-5-5', 'max_tokens': 9000, 'messages': [{'role': 'user', 'content': prompt}], 'response_format': {'type': 'json_object'}}
    for t in range(3):
        try:
            req = urllib.request.Request(B + '/chat/completions', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + K})
            with urllib.request.urlopen(req, timeout=290) as r: c = json.load(r)['choices'][0]['message']['content']
            return json.loads(c[c.find('{'):c.rfind('}') + 1])['r']
        except Exception as e: err = e
    print('fail', batch[0]['id'], err); return []
with cf.ThreadPoolExecutor(10) as ex: res = [r for b in ex.map(ask, [W[i:i + 80] for i in range(0, len(W), 80)]) for r in b]
M = {r['i']: r for r in res}
bad = [(w['id'], w['ar'], w['m'], M[w['id']]['m'], M[w['id']].get('note', '')) for w in W if w['id'] in M and not M[w['id']].get('ok', True)]
print('verified', len(M), '/ 2000; corrected', len(bad))
for b in bad[:30]: print('  ', b)
for w in W:
    r = M.get(w['id'])
    if r: w['m'] = r['m'].strip()[:44]; w['t'] = r['t'].strip()[:40] or w['t']
json.dump(W, open(D + 'words3.json', 'w'), ensure_ascii=False)
json.dump(bad, open(D + 'corrections.json', 'w'), ensure_ascii=False, indent=0)
