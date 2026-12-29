import json, re, collections
D = '/opt/data/cache/scratch/ar/'
W = json.load(open(D + 'words.json')); wbw = json.load(open(D + 'wbw.json'))
segs = collections.defaultdict(list)
for line in open(D + 'morph.txt', encoding='utf-8'):
    p = line.rstrip('\n').split('\t')
    if len(p) < 4: continue
    s, a, w, g = p[0].split(':'); segs[f'{s}:{a}:{w}'].append((p[1], p[2], p[3]))
bad_form = [w for w in W if re.match(r'^[\u064B-\u0652\u0670]', w['ar']) or w['ar'] != w['ar'].strip()]
# displayed word vs audio word mismatch
mism = [w for w in W[:300] if w['ex'] and w['au'] and wbw[w['ex'][0][0]][0] != w['ar']]
print('words starting with a bare diacritic (broken stem):', len(bad_form), [w['ar'] for w in bad_form[:12]])
print('top-300 where the audio/example word differs from the shown word:', len(mism), [(w['ar'], wbw[w['ex'][0][0]][0]) for w in mism[:8]])
# meanings vs Quran.com glosses
def toks(s): return {t[:4] for t in re.findall(r'[a-z]+', s.lower()) if t not in {'to','the','a','an','of','and','is','be','he','it','they','you','we','that','in','with','for','who','not','was'}}
L = json.load(open(D + 'lemmas.json'))['lemmas']
nomatch = []
for w, l in zip(W, L):
    g = set().union(*[toks(x) for x in l['gl']]) if l['gl'] else set()
    if g and not (toks(w['m']) & g): nomatch.append((w['id'], w['ar'], w['m'], l['gl'][:3]))
print('meanings not supported by Quran.com glosses:', len(nomatch)); [print(' ', x) for x in nomatch[:25]]
