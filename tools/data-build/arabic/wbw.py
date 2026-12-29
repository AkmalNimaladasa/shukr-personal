import json, urllib.request, concurrent.futures as cf, time, os
OUT = '/opt/data/cache/scratch/ar/wbw.json'
H = {'User-Agent': 'ShukrApp/1.0'}
def chap(n):
    words = {}; page = 1
    while True:
        url = f'https://api.quran.com/api/v4/verses/by_chapter/{n}?words=true&word_fields=text_uthmani&per_page=50&page={page}'
        for t in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=H), timeout=40) as r: d = json.load(r); break
            except Exception: time.sleep(2 + t * 2)
        else: raise SystemExit(f'fail {n} {page}')
        for v in d['verses']:
            s, a = v['verse_key'].split(':')
            for w in v['words']:
                if w.get('char_type_name') != 'word': continue
                words[f"{s}:{a}:{w['position']}"] = [w.get('text_uthmani') or w.get('text'), (w.get('translation') or {}).get('text') or '', (w.get('transliteration') or {}).get('text') or '', w.get('audio_url') or '']
        if not d.get('pagination', {}).get('next_page'): break
        page += 1
    return words
allw = {}
with cf.ThreadPoolExecutor(6) as ex:
    for i, w in enumerate(ex.map(chap, range(1, 115))): allw.update(w)
json.dump(allw, open(OUT, 'w'), ensure_ascii=False)
print('words', len(allw))
