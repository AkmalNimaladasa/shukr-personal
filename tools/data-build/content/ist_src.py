import json, urllib.request, concurrent.futures as cf
R = '/opt/data/projects/shukr/public/data/'
AR = json.load(open(R + 'quran-ar.json')); EN = json.load(open(R + 'quran-en-clearquran.json'))
ay = lambda s, a: (AR[s-1][a-1], EN[s-1][a-1])
for s, a in [(71,10),(71,11),(71,12),(11,3),(11,52),(3,135),(3,17),(51,17),(51,18),(8,33),(4,110),(110,3),(65,2),(65,3),(14,7),(39,53),(73,20),(17,79),(32,16),(25,64)]:
    x = ay(s, a); print(f'{s}:{a}', x[1][:170])
# hadith: fawazahmed0 hadith-api (sunnah.com numbering) via jsDelivr
H = [('abudawud',1518),('ibnmajah',3819),('bukhari',6306),('bukhari',6307),('muslim',2702),('abudawud',1516),('tirmidhi',3434),('abudawud',1517),('tirmidhi',3577),('bukhari',1145),('muslim',758),('muslim',1163),('tirmidhi',3549),('bukhari',6308),('ibnmajah',3818),('tirmidhi',3540)]
def get(b, n):
    for ed in (f'eng-{b}',):
        u = f'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/{ed}/{n}.json'
        try:
            with urllib.request.urlopen(u, timeout=40) as r: d = json.load(r)
            h = d['hadiths'][0]; g = '; '.join(f"{x.get('name')}: {x.get('grade')}" for x in h.get('grades', [])[:3])
            return (b, n, h['text'][:330].replace('\n', ' '), g)
        except Exception as e: return (b, n, 'ERR ' + str(e)[:60], '')
with cf.ThreadPoolExecutor(8) as ex:
    for b, n, t, g in ex.map(lambda x: get(*x), H): print(f'\n[{b} {n}] {g}\n  {t}')
