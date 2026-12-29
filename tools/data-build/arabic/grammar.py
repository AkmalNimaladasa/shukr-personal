import json, re, unicodedata
N = lambda t: unicodedata.normalize('NFC', t)
D = '/opt/data/cache/scratch/ar/'
wbw = json.load(open(D + 'wbw.json'))
WAQF = re.compile(r'[\u06D6-\u06DC\u06DE\u06E9\u06DD]')
forms = {}
for k, v in wbw.items():
    f = WAQF.sub('', v[0]).strip(); forms.setdefault(N(f), (k, v[1], f)); forms.setdefault(N(f.replace('\u06ed','')), (k, v[1], f))
# Grammar keys: every Arabic example is an exact Uthmani word from the Qur'an (verified below); the gloss is Quran.com's.
G = [
 ('g-al', 1, 'ٱلْ — “the”', 'ٱلْ', 'Al- at the start of a noun means “the”. Before the 14 sun letters (ت ث د ذ ر ز س ش ص ض ط ظ ل ن) the ل is silent and the next letter is doubled: ٱلرَّحْمَٰنِ = ar-Raḥmān. Before moon letters it is pronounced: ٱلْكِتَٰبُ = al-kitāb.',
   [('ٱلْكِتَـٰبَ', 'the Book', ['a book', 'the Book', 'his book']), ('ٱلْأَرْضِ', 'the earth', ['an earth', 'the earth', 'their land'])]),
 ('g-wa', 2, 'وَ — “and” · فَ — “so / then”', 'وَ  فَ', 'Wa- joined to a word means “and”: وَٱلْأَرْضِ = and the earth. Fa- means “so / then”: فَٱعْبُدُوهُ = so worship Him. Both are written attached to the next word.',
   [('وَٱلْأَرْضِ', 'and the earth', ['in the earth', 'and the earth', 'so the earth']), ('فَٱعْبُدُوهُ', 'so worship Him', ['and they worshipped', 'so worship Him', 'we worship'])]),
 ('g-bi', 3, 'بِ “with / in / by” · لِ “for / to” · كَ “like”', 'بِ  لِ  كَ', 'Bi- = with, in, by (بِسْمِ = in the name). Li- = for, to, belongs to (لِلَّهِ = for Allah). Ka- = like, as (كَمَثَلِ = like the example).',
   [('لِلَّهِ', 'for Allah', ['from Allah', 'for Allah', 'with Allah']), ('بِٱللَّهِ', 'in Allah', ['in Allah', 'like Allah', 'for Allah'])]),
 ('g-pron', 4, 'Endings: my, your, his, their, our', 'ـِى  ـكَ  ـهُۥ  ـهُمْ  ـكُمْ  ـنَا', 'Pronoun endings attach to the end of a word: رَبِّى my Lord · رَبُّكَ your Lord · رَبُّهُۥ his Lord · رَبُّهُمْ their Lord · رَبُّكُمْ your (pl.) Lord · رَبَّنَا our Lord.',
   [('رَبَّنَا', 'our Lord', ['my Lord', 'our Lord', 'their Lord']), ('رَبِّهِمْ', 'their Lord', ['his Lord', 'your Lord', 'their Lord']), ('قُلُوبِهِمْ', 'their hearts', ['their hearts', 'our hearts', 'my heart'])]),
 ('g-past', 6, 'Past tense', 'فَعَلَ', 'Most verbs come from 3 root letters. Past tense endings show who did it: قَالَ he said · قَالُوا۟ they said · قَالَتْ she said · قُلْنَا we said. Look for ـُوا۟ (they) and ـنَا (we).',
   [('قَالُوٓا۟', 'they said', ['he said', 'they said', 'we said']), ('ءَامَنُوا۟', 'believed (they)', ['believed (they)', 'he believed', 'I believed'])]),
 ('g-pres', 8, 'Present tense: يـ / تـ / نـ / أ', 'يَفْعَلُ', 'Present / future verbs start with a letter that shows who: يَعْلَمُ he knows · تَعْلَمُ you know · نَعْلَمُ we know · أَعْلَمُ I know · يَعْلَمُونَ they know (ending ـونَ).',
   [('يَعْلَمُونَ', 'they know', ['he knows', 'they know', 'we know']), ('نَعْبُدُ', 'we worship', ['we worship', 'they worship', 'I worship'])]),
 ('g-root', 10, 'Roots: one root, many words', 'ع ل م', 'Arabic words grow from 3-letter roots. ع-ل-م (knowing): عَلِمَ he knew · عِلْمٌ knowledge · عَلِيمٌ All-Knowing · يَعْلَمُونَ they know · ٱلْعَٰلَمِينَ the worlds. Learn the root and you can guess many related words.',
   [('عَلِيمٌ', 'All-Knowing', ['knowledge', 'All-Knowing', 'the worlds']), ('رَّحِيمٌۭ', 'Most Merciful', ['mercy', 'Most Merciful', 'womb'])]),
 ('g-neg', 13, 'Saying “not”', 'لَا  مَا  لَمْ  لَن  لَيْسَ', 'لَا no / not (لَا رَيْبَ no doubt) · مَا not · لَمْ did not (لَمْ يَلِدْ He did not beget) · لَن will never · لَيْسَ is not.',
   [('يَلِدْ', 'He begets (after لَمْ: did not beget)', ['He begets (after لَمْ: did not beget)', 'He was born', 'they beget']), ('رَيْبَ', 'doubt', ['doubt', 'guidance', 'book'])]),
 ('g-plural', 16, 'Plurals: ـُونَ / ـِينَ / ـَٰت', 'مُؤْمِنُونَ  مُؤْمِنَٰت', 'Sound plurals add ـُونَ / ـِينَ (masculine) or ـَٰت (feminine): مُؤْمِنٌ believer → ٱلْمُؤْمِنُونَ / ٱلْمُؤْمِنِينَ the believers · ٱلْمُؤْمِنَٰتِ believing women. Many plurals are “broken” and change shape: رَسُولٌ → رُسُلٌ.',
   [('ٱلْمُؤْمِنِينَ', 'the believers', ['the believer', 'the believers', 'faith']), ('ٱلصَّـٰلِحَـٰتِ', 'righteous deeds', ['a righteous deed', 'righteous deeds', 'the righteous man'])]),
 ('g-cmd', 20, 'Commands', 'ٱفْعَلْ', 'Commands often start with ٱ / أ or drop the present-tense prefix: قُلْ say! · ٱعْبُدُوا۟ worship! (plural) · ٱتَّقُوا۟ fear (Allah)! · ٱهْدِنَا guide us!',
   [('قُلْ', 'say', ['he said', 'say', 'they say']), ('ٱهْدِنَا', 'guide us', ['guide us', 'He guided us', 'our guidance'])]),
 ('g-who', 25, 'Who / which: ٱلَّذِى · ٱلَّتِى · ٱلَّذِينَ', 'ٱلَّذِى  ٱلَّتِى  ٱلَّذِينَ', 'ٱلَّذِى the one who (m.) · ٱلَّتِى the one who (f.) · ٱلَّذِينَ those who. ٱلَّذِينَ ءَامَنُوا۟ = those who believed.',
   [('ٱلَّذِينَ', 'those who', ['those who', 'the one who', 'which'])]),
 ('g-idafa', 30, 'Possession: “X of Y”', 'سَبِيلِ ٱللَّهِ', 'Two nouns side by side mean “X of Y”: سَبِيلِ ٱللَّهِ the way of Allah · يَوْمِ ٱلدِّينِ the Day of Judgement. The first noun never takes ٱلْ.',
   [('سَبِيلِ', 'the way (of)', ['the way (of)', 'a road', 'ways']), ('يَوْمِ', 'the Day (of)', ['the Day (of)', 'today', 'days'])]),
]
miss = []
for g in G:
    for ar, _, _ in g[5]:
        if N(ar) not in forms: miss.append((g[0], ar))
print('quiz words not found verbatim in the Qur’an:', miss)
for g in G:
    for ar, _, _ in g[5]:
        if N(ar) in forms: print(g[0], ar, '→', forms[N(ar)][:2])
json.dump([{'id': a, 'after': b, 'title': c, 'ar': d, 'text': e, 'q': [[forms[N(x)][2] if N(x) in forms else x, y, z] for x, y, z in q]} for a, b, c, d, e, q in G], open(D + 'grammar.json', 'w'), ensure_ascii=False)
