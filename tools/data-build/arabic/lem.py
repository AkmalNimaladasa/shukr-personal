import json, re, collections
D = '/opt/data/cache/scratch/ar/'
wbw = json.load(open(D + 'wbw.json'))
# morphology: location s:a:w:seg  form  pos  features
lem_of_word = {}; root_of_word = {}; pos_of_word = {}
for line in open(D + 'morph.txt', encoding='utf-8'):
    p = line.rstrip('\n').split('\t')
    if len(p) < 4: continue
    s, a, w, seg = p[0].split(':'); key = f'{s}:{a}:{w}'
    f = p[3]; m = re.search(r'LEM:([^|]+)', f); r = re.search(r'ROOT:([^|]+)', f)
    tags = f.split('|')
    if 'PREF' in tags or 'SUFF' in tags:  # prefixes/suffixes (wa, bi, al, hu...) counted separately as particles
        continue
    if m and key not in lem_of_word:
        lem_of_word[key] = m.group(1); root_of_word[key] = r.group(1) if r else None
        pos_of_word[key] = 'N' if p[2] == 'N' else 'V' if p[2] == 'V' else 'P'
        if 'PN' in tags: pos_of_word[key] = 'PN'
        if 'PRON' in tags: pos_of_word[key] = 'PRON'
total = len(wbw)
cnt = collections.Counter(lem_of_word.values())
# gloss: most common short english translation among occurrences of each lemma
gl = collections.defaultdict(collections.Counter); ex = {}; tr = collections.defaultdict(collections.Counter); arf = collections.defaultdict(collections.Counter)
for k, lem in lem_of_word.items():
    w = wbw.get(k)
    if not w: continue
    t = re.sub(r'\(.*?\)', '', w[1]).strip(' .,;')
    t = re.sub(r'\s+', ' ', t)
    if t: gl[lem][t.lower()] += 1
    arf[lem][w[0]] += 1; tr[lem][w[2]] += 1
    if lem not in ex: ex[lem] = k
roots = collections.Counter(r for r in root_of_word.values() if r)
lems = []
for lem, n in cnt.most_common():
    key = ex.get(lem)
    k0 = [k for k, l in lem_of_word.items() if l == lem][:1]
    ks = [k for k in lem_of_word if lem_of_word[k] == lem]
    pos = collections.Counter(pos_of_word[k] for k in ks).most_common(1)[0][0]
    root = collections.Counter(root_of_word[k] for k in ks).most_common(1)[0][0]
    form, fn = arf[lem].most_common(1)[0]
    lems.append({'l': lem, 'n': n, 'pos': pos, 'root': root, 'form': form, 'gl': [g for g, _ in gl[lem].most_common(4)], 'tr': tr[lem].most_common(1)[0][0], 'ex': ks[:6]})
cum = 0; marks = {}
for i, x in enumerate(lems):
    cum += x['n']
    for t in (100, 200, 300, 500, 1000, 1500, 2000):
        if i + 1 == t: marks[t] = round(cum / total * 100, 1)
print('content words', len(lem_of_word), 'of', total, 'lemmas', len(lems), 'roots', len(roots))
print('coverage by top N lemmas (of all word-tokens):', marks)
json.dump({'total': total, 'lemmas': lems[:2200], 'roots': roots.most_common(600)}, open(D + 'lemmas.json', 'w'), ensure_ascii=False)
for x in lems[:25]: print(x['n'], x['form'], x['l'], x['pos'], x['root'], x['gl'][:2])
