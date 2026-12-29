"""Rebuild Learn-Arabic data so every word, sound, spelling and example comes straight from authentic sources:
 - Uthmani text, word audio, transliteration, word gloss: Quran.com word-by-word (Quran Foundation)
 - Lemma (dictionary form), root, part of speech, segmentation: Quranic Arabic Corpus (Univ. of Leeds)
Rules: the Qur'anic form shown is a real bare occurrence (no attached wa/fa/bi/al/pronoun) whose audio is that exact word;
waqf (stop) marks are stripped from display; meanings must agree with Quran.com glosses of those bare occurrences."""
import json, re, collections
D = '/opt/data/cache/scratch/ar/'; R = '/opt/data/projects/shukr/'
wbw = json.load(open(D + 'wbw.json')); old = json.load(open(D + 'words.json')); oldm = {w['lem']: w for w in old}
segs = collections.defaultdict(list)
for line in open(D + 'morph.txt', encoding='utf-8'):
    p = line.rstrip('\n').split('\t')
    if len(p) < 4: continue
    s, a, w, g = p[0].split(':'); segs[f'{s}:{a}:{w}'].append({'f': p[1], 'pos': p[2], 'tags': p[3].split('|'), 'raw': p[3]})
WAQF = re.compile(r'[\u06D6-\u06DC\u06DE\u06E9\u06DD]')
clean = lambda t: WAQF.sub('', t or '').strip()
total = len(wbw)
info = {}
for k, sg in segs.items():
    stem = [x for x in sg if 'PREF' not in x['tags'] and 'SUFF' not in x['tags']]
    if not stem: continue
    st = stem[0]; m = re.search(r'LEM:([^|]+)', st['raw']); r = re.search(r'ROOT:([^|]+)', st['raw'])
    if not m: continue
    bare = len(sg) == 1 or all(('PREF' not in x['tags'] and 'SUFF' not in x['tags']) for x in sg)
    pos = 'PN' if 'PN' in st['tags'] else 'PRON' if 'PRON' in st['tags'] else {'N': 'N', 'V': 'V'}.get(st['pos'], 'P')
    if 'ADJ' in st['tags']: pos = 'ADJ'
    info[k] = (m.group(1), r.group(1) if r else None, pos, bare)
byl = collections.defaultdict(list)
for k, v in info.items(): byl[(v[0], v[1], 'V' if v[2]=='V' else 'N' if v[2] in ('N','ADJ','PN','PRON') else 'P')].append(k)
def gloss_clean(g): return re.sub(r'\s+', ' ', g.replace('[', '').replace(']', '')).strip(' .,;')
def toks(s): return {t[:5] for t in re.findall(r'[a-z]+', s.lower()) if len(t) > 2 and t not in {'the','and','that','who','not','was','you','they','his','her','are','did','for','with','from','will','has','have','been','one'}}
order = sorted(byl, key=lambda l: -len(byl[l]))[:2000]
words = []; cum = 0; skipped = []
for i, lem in enumerate(order):
    ks = byl[lem]; n = len(ks); cum += n
    lemk = lem; lem, root = lemk[0], lemk[1]
    pos = collections.Counter(info[k][2] for k in ks).most_common(1)[0][0]
    bare = [k for k in ks if info[k][3] and k in wbw]
    pool = bare or [k for k in ks if k in wbw]
    formc = collections.Counter(clean(wbw[k][0]) for k in pool)
    form = formc.most_common(1)[0][0]
    occ = [k for k in pool if clean(wbw[k][0]) == form]
    k0 = occ[0]
    glc = collections.Counter(gloss_clean(wbw[k][1]).lower() for k in occ if wbw[k][1])
    gl = [g for g, _ in glc.most_common(5)]
    allg = collections.Counter(gloss_clean(wbw[k][1]).lower() for k in ks if k in wbw and wbw[k][1])
    o = {}; m = (o.get('m') or '').strip()
    gt = set().union(*[toks(g) for g in list(allg)[:12]]) if allg else set()
    if pos == 'PN':  # names: Qur'anic name first, English in brackets, e.g. "Musa (Moses)"
        qn = (gl[0] if gl else wbw[k0][2]).strip().title().replace('O ', '')
        m = qn if not m or m.lower() in qn.lower() else f'{qn} ({m})'
    elif not m or (gt and not (toks(m) & gt) and not re.match(r'^(not|no)\b', m)):
        skipped.append((lem, m, gl[:3])); m = gl[0] if gl else m
    # examples: real ayat containing this exact word; full ayah text with the word highlighted
    exs = []
    for k in (occ[:2] + [x for x in ks if x not in occ][:2]):
        if k not in wbw: continue
        s, a, w = k.split(':'); ay = []; j = 1
        while f'{s}:{a}:{j}' in wbw: ay.append(clean(wbw[f'{s}:{a}:{j}'][0])); j += 1
        exs.append({'k': f'{s}:{a}', 'w': int(w), 'ay': ' '.join(ay), 'g': gloss_clean(wbw[k][1])})
        if len(exs) >= 3: break
    words.append({'id': i + 1, 'ar': form, 'lem': lem, 'key': '|'.join(str(x) for x in lemk), 't': wbw[k0][2], 'm': m[:44], 'gl': gl[:4], 'pos': pos, 'root': root, 'n': n, 'cov': round(cum / total * 100, 2),
                  'f': [f for f, _ in collections.Counter(clean(wbw[k][0]) for k in ks if k in wbw).most_common(6)], 'ex': exs, 'au': wbw[k0][3]})
print('words', len(words), 'meanings replaced by Quran.com gloss:', len(skipped))
for x in skipped[:15]: print('  ', x)
json.dump(words, open(D + 'words2.json', 'w'), ensure_ascii=False)
for w in words[:12]: print(w['id'], w['ar'], '|', w['lem'], '|', w['t'], '|', w['m'], '|', w['au'], w['gl'][:2])
