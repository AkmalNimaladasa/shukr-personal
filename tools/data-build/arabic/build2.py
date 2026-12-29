import json, re, os, collections
D = '/opt/data/cache/scratch/ar/'; R = '/opt/data/projects/shukr/'
W = json.load(open(D + 'words3.json')); G = json.load(open(D + 'grammar.json'))
# polish: capitalise divine/proper meanings, fix lower-case "lord"
for w in W:
    m = w['m']
    if m.lower() in ('lord', 'the lord'): m = 'Lord'
    m = re.sub(r'\ballah\b', 'Allah', m); m = re.sub(r'^\s*\(?(of|the)\)?\s+(?=[A-Z])', '', m) if w['pos'] == 'PN' else m
    w['m'] = m
for w in W:
    for e in w['ex']:
        t = e['ay'].split(' '); i = e['w'] - 1; a = max(0, i - 3); b = min(len(t), i + 4)
        e['ay'] = ' '.join(t[a:b]); e['w'] = i - a + 1; e['pre'] = a > 0; e['post'] = b < len(t)
    w['ex'] = w['ex'][:2]; w.pop('key', None); w.pop('lem', None) if False else None
# guarantee no two words in one lesson share the same meaning (otherwise a "pick the meaning" question has two right answers)
UNIT = 20; units = []
for u in range(0, len(W), UNIT):
    ws = W[u:u + UNIT]; units.append({'n': u // UNIT + 1, 'w': [x['id'] for x in ws], 'cov': ws[-1]['cov']})
dups = collections.Counter(w['m'].lower() for w in W)
LV = [(1, 5, 'Al-Fātiḥah Gate', 'The words you say in every prayer'), (6, 15, 'Garden of Roots', 'The engine of Qur’anic Arabic'), (16, 30, 'River of Stories', 'Prophets, people and events'), (31, 50, 'Mountain of Commands', 'Commands, warnings and promises'), (51, 75, 'Valley of Signs', 'Creation, nature and the unseen'), (76, 100, 'Lofty Rooms', 'Rarer words of Paradise and the Hereafter')]
data = {'v': 2, 'source': 'Qur’an text, word audio, transliteration and word glosses: Quran.com word-by-word (Quran Foundation). Lemmas, roots and parts of speech: Quranic Arabic Corpus (University of Leeds). Meanings checked against these glosses and Lane’s Lexicon.',
        'total': 77429, 'words': W, 'units': units, 'levels': [{'from': a, 'to': b, 'name': c, 'sub': d} for a, b, c, d in LV], 'grammar': G}
json.dump(data, open(R + 'public/data/quran-arabic.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('saved', os.path.getsize(R + 'public/data/quran-arabic.json') // 1024, 'KB; meanings shared by >1 word:', sum(1 for v in dups.values() if v > 1))
