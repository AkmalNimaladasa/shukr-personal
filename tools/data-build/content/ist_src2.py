import json, urllib.request, concurrent.futures as cf, re
Q = [('bukhari', 6307, 'seventy'), ('muslim', None, 'a hundred times'), ('muslim', None, 'last third'), ('muslim', None, 'best prayer after the obligatory'), ('bukhari', None, 'Sayyid'), ('muslim', None, 'cover my heart'), ('abudawud', 1297, ''), ('ibnmajah', 3815, '')]
def ed(b):
    u = f'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-{b}.min.json'
    with urllib.request.urlopen(u, timeout=120) as r: return b, json.load(r)['hadiths']
books = dict(cf.ThreadPoolExecutor(4).map(ed, ['bukhari', 'muslim']))
def find(b, pat, k=4):
    out = []
    for h in books[b]:
        if re.search(pat, h['text'], re.I): out.append((h['hadithnumber'], h.get('reference', {}), h['text'][:260].replace('\n', ' ')))
        if len(out) >= k: break
    return out
for b, pat in [('bukhari', r'more than seventy times'), ('muslim', r'seek forgiveness .{0,40}hundred times'), ('muslim', r'clouded|veil .{0,10}heart|cover.{0,20}heart'),
               ('muslim', r'last third of the night'), ('muslim', r'(most excellent|best) prayer after the (obligatory|prescribed)'), ('bukhari', r'Sayyid al-Istighfar|superior way of asking for forgiveness'),
               ('muslim', r'turn in repentance to Allah .{0,30}hundred'), ('bukhari', r'night prayer|Tahajjud.{0,40}(Allahumma|O Allah! All the Praises)')]:
    print(f'\n## {b}: {pat}')
    for n, ref, t in find(b, pat, 3): print(f'  #{n} {ref} :: {t}')
