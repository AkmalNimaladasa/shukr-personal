#!/usr/bin/env python3
"""Build public/data/quran-translations.json — a CATALOG only (no texts).
Source: fawazahmed0/quran-api editions.json. Texts are streamed at runtime from jsDelivr and credited.
Rules: skip Arabic-script Quran/tafsir editions; include ONE Latin transliteration (labelled Transliteration);
skip romanised duplicates (_la/_lad) when the native-script edition exists; verify surah 1 responds."""
import json, sys, urllib.request, concurrent.futures as cf, collections, os

BASE = 'https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1'
OUT = os.path.join(os.path.dirname(__file__), '../../public/data/quran-translations.json')
TRANSLIT = 'ara-quran-la'

LANG = {  # fawaz language -> (English name, native name)
 'Achinese': ('Acehnese', 'Bahsa Acèh'), 'Afar': ('Afar', 'Qafaraf'), 'Afrikaans': ('Afrikaans', 'Afrikaans'),
 'Albanian': ('Albanian', 'Shqip'), 'Amharic': ('Amharic', 'አማርኛ'), 'Assamese': ('Assamese', 'অসমীয়া'),
 'Azerbaijani': ('Azerbaijani', 'Azərbaycanca'), 'Bambara': ('Bambara', 'Bamanankan'), 'Bengali': ('Bengali', 'বাংলা'),
 'Berber': ('Berber (Amazigh)', 'Tamaziɣt'), 'Bosnian': ('Bosnian', 'Bosanski'), 'Bulgarian': ('Bulgarian', 'Български'),
 'Burmese': ('Burmese', 'မြန်မာ'), 'Catalan': ('Catalan', 'Català'), 'Chichewa': ('Chichewa', 'Chicheŵa'),
 'Chinese(simplified)': ('Chinese (Simplified)', '简体中文'), 'Chinese(traditional)': ('Chinese (Traditional)', '繁體中文'),
 'Croatian': ('Croatian', 'Hrvatski'), 'Czech': ('Czech', 'Čeština'), 'Dagbani': ('Dagbani', 'Dagbanli'),
 'Danish': ('Danish', 'Dansk'), 'Dari': ('Dari', 'دری'), 'Divehi': ('Dhivehi', 'ދިވެހި'), 'Dutch': ('Dutch', 'Nederlands'),
 'English': ('English', 'English'), 'Esperanto': ('Esperanto', 'Esperanto'), 'Filipino': ('Filipino', 'Filipino'),
 'Finnish': ('Finnish', 'Suomi'), 'French': ('French', 'Français'), 'Fulah': ('Fula', 'Fulfulde'), 'Ganda': ('Luganda', 'Luganda'),
 'German': ('German', 'Deutsch'), 'Gujarati': ('Gujarati', 'ગુજરાતી'), 'Hausa': ('Hausa', 'Hausa'), 'Hebrew': ('Hebrew', 'עברית'),
 'Hindi': ('Hindi', 'हिन्दी'), 'Hungarian': ('Hungarian', 'Magyar'), 'Indonesian': ('Indonesian', 'Bahasa Indonesia'),
 'Iranun': ('Iranun', 'Iranun'), 'Italian': ('Italian', 'Italiano'), 'Japanese': ('Japanese', '日本語'), 'Javanese': ('Javanese', 'Basa Jawa'),
 'Kannada': ('Kannada', 'ಕನ್ನಡ'), 'Kazakh': ('Kazakh', 'Қазақша'), 'Kendayan': ('Kendayan', 'Kendayan'), 'Khmer': ('Khmer', 'ខ្មែរ'),
 'Kinyarwanda': ('Kinyarwanda', 'Ikinyarwanda'), 'Kirghiz': ('Kyrgyz', 'Кыргызча'), 'Korean': ('Korean', '한국어'),
 'Kurdish': ('Kurdish (Sorani)', 'کوردی'), 'Kurmanji': ('Kurdish (Kurmanji)', 'Kurmancî'), 'Latin': ('Latin', 'Latina'),
 'Lingala': ('Lingala', 'Lingála'), 'Luyia': ('Luhya', 'Luluhya'), 'Macedonian': ('Macedonian', 'Македонски'), 'Malay': ('Malay', 'Bahasa Melayu'),
 'Malayalam': ('Malayalam', 'മലയാളം'), 'Maltese': ('Maltese', 'Malti'), 'Maranao': ('Maranao', 'Mëranaw'), 'Marathi': ('Marathi', 'मराठी'),
 'Nepali': ('Nepali', 'नेपाली'), 'Norwegian': ('Norwegian', 'Norsk'), 'Oromo': ('Oromo', 'Afaan Oromoo'), 'Panjabi': ('Punjabi', 'ਪੰਜਾਬੀ'),
 'Persian': ('Persian', 'فارسی'), 'Polish': ('Polish', 'Polski'), 'Portuguese': ('Portuguese', 'Português'), 'Pushto': ('Pashto', 'پښتو'),
 'Romanian': ('Romanian', 'Română'), 'Rundi': ('Kirundi', 'Ikirundi'), 'Russian': ('Russian', 'Русский'), 'Serbian': ('Serbian', 'Српски'),
 'Shona': ('Shona', 'chiShona'), 'Sindhi': ('Sindhi', 'سنڌي'), 'Sinhala': ('Sinhala', 'සිංහල'), 'Slovak': ('Slovak', 'Slovenčina'),
 'Somali': ('Somali', 'Soomaali'), 'Sotho': ('Sotho', 'Sesotho'), 'Spanish': ('Spanish', 'Español'), 'Swahili': ('Swahili', 'Kiswahili'),
 'Swedish': ('Swedish', 'Svenska'), 'Tajik': ('Tajik', 'Тоҷикӣ'), 'Tamil': ('Tamil', 'தமிழ்'), 'Tatar': ('Tatar', 'Татарча'),
 'Telugu': ('Telugu', 'తెలుగు'), 'Thai': ('Thai', 'ไทย'), 'Turkish': ('Turkish', 'Türkçe'), 'Twi': ('Twi', 'Twi'),
 'Uighur': ('Uyghur', 'ئۇيغۇرچە'), 'Ukrainian': ('Ukrainian', 'Українська'), 'Urdu': ('Urdu', 'اردو'), 'Uzbek': ('Uzbek', 'Oʻzbekcha'),
 'Vietnamese': ('Vietnamese', 'Tiếng Việt'), 'Xhosa': ('Xhosa', 'isiXhosa'), 'Yau': ('Yao', 'Chiyao'), 'Yoruba': ('Yoruba', 'Yorùbá'), 'Zulu': ('Zulu', 'isiZulu'),
}

def get(url, t=25):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'shukr-catalog'}), timeout=t) as r:
        return r.read()

eds = json.loads(get(BASE + '/editions.json'))
names = {v['name'] for v in eds.values()}
cand, skipped = [], collections.Counter()
for v in eds.values():
    ed, lang = v['name'], v['language']
    if ed == TRANSLIT:
        cand.append(dict(edition=ed, lang='Transliteration', native='Transliteration', name='Latin transliteration (Tanzil)', dir='ltr')); continue
    if lang == 'Arabic': skipped['arabic'] += 1; continue
    base = ed[:-4] if ed.endswith('-lad') else ed[:-3] if ed.endswith('-la') else None
    if base and base in names: skipped['romanised-dup'] += 1; continue
    if lang not in LANG: skipped['unmapped:' + lang] += 1; continue
    en, nat = LANG[lang]
    author = (v.get('author') or '').strip() or 'Unknown translator'
    if author.lower() == 'unknown': author = 'Unknown translator'
    cand.append(dict(edition=ed, lang=en, native=nat, name=author, dir='rtl' if v.get('direction') == 'rtl' else 'ltr'))

def ok(c):
    for _ in range(2):
        try:
            j = json.loads(get(f"{BASE}/editions/{c['edition']}/1.min.json"))
            ch = j.get('chapter') or []
            if len(ch) == 7 and all(isinstance(x.get('text'), str) and x['text'].strip() for x in ch): return True
            return False
        except Exception:
            pass
    return False

with cf.ThreadPoolExecutor(16) as ex:
    res = list(ex.map(ok, cand))
good = [c for c, r in zip(cand, res) if r]
fail = len(cand) - len(good)

# Disambiguate identical translator names within one language (e.g. two editions of the same author)
seen = collections.Counter((c['lang'], c['name']) for c in good)
idx = collections.Counter()
for c in good:
    if seen[(c['lang'], c['name'])] > 1:
        idx[(c['lang'], c['name'])] += 1
        if idx[(c['lang'], c['name'])] > 1: c['name'] += f" (edition {idx[(c['lang'], c['name'])]})"

out = [{'id': 'en.pickthall', 'lang': 'English', 'native': 'English', 'name': 'Marmaduke Pickthall (public domain)',
        'credit': 'Marmaduke Pickthall (1930, public domain)', 'dir': 'ltr'}]
good.sort(key=lambda c: (c['lang'] == 'Transliteration', c['lang'], c['name']))
for c in good:
    out.append({'id': 'fawaz:' + c['edition'], 'lang': c['lang'], 'native': c['native'], 'name': c['name'], 'source': 'fawaz',
                'edition': c['edition'], 'credit': c['name'] + ' · via fawazahmed0/quran-api', 'dir': c['dir']})
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
langs = {e['lang'] for e in out if e['lang'] != 'Transliteration'}
print('editions', len(eds), 'candidates', len(cand), 'verified', len(good), 'failed', fail, 'entries', len(out), 'languages', len(langs))
print('skipped', dict(skipped))
