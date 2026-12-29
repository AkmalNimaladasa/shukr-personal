import json, urllib.request, re, concurrent.futures as cf
def ed(b):
    with urllib.request.urlopen(f'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-{b}.min.json', timeout=150) as r: return b, json.load(r)['hadiths']
B = dict(cf.ThreadPoolExecutor(3).map(ed, ['bukhari', 'muslim', 'tirmidhi']))
def f(b, pat, k=2):
    return [(h['hadithnumber'], h['text'][:300].replace('\n', ' '), '; '.join(f"{g.get('name')}:{g.get('grade')}" for g in h.get('grades', [])[:2])) for h in B[b] if re.search(pat, h['text'], re.I)][:k]
Q = [('bukhari', r'Ta.if.{0,200}(Qarn|angel of the mountains)', 'Taif / worst day'),
     ('bukhari', r'intestines of (a|the) (she-)?camel|camel.{0,40}placed (it )?on (his|the Prophet)', 'camel entrails in prayer'),
     ('bukhari', r'tears.{0,60}Ibrahim|eyes are shedding tears.{0,80}(heart|grieve)', 'death of Ibrahim'),
     ('bukhari', r'two (new )?moons? .{0,80}(no fire|fire was not lit)|three crescents', 'no fire for months'),
     ('bukhari', r'(armou?r|coat of mail).{0,60}(mortgaged|pledged).{0,60}Jew', 'armour pawned at death'),
     ('bukhari', r'mat.{0,60}(marks?|impression).{0,40}(side|body)', 'sleeping on a mat'),
     ('bukhari', r'(stone|stones).{0,40}(tied|bound) (on|to|over) (his|the) (stomach|belly)', 'stone on belly from hunger'),
     ('bukhari', r'tooth.{0,40}(broken|injured).{0,80}(Uhud|face)|face (was )?(wounded|injured).{0,60}Uhud', 'Uhud injury'),
     ('bukhari', r'(most severely|severest).{0,40}(tested|trial).{0,20}prophets|prophets .{0,30}most (severely )?tested', 'prophets most tested'),
     ('tirmidhi', r'(most severely tested|severest trial).{0,30}(Prophets|people)', 'prophets most tested (Tirmidhi)'),
     ('bukhari', r'(fever|ill).{0,80}(twice|double) (as much|that of)|suffer(ing)? (twice|double)', 'double fever'),
     ('bukhari', r'(intercession|intercede).{0,60}(saved|kept|reserved).{0,40}(Day of Resurrection|my followers|my Ummah)', 'saved his dua for us'),
     ('muslim', r'(raised|lifted) (his|both) hands.{0,80}(my Ummah|my people).{0,40}(wept|weeping)|O Allah, my Ummah', 'wept for my Ummah'),
     ('bukhari', r'(sorcery|magic|bewitched|Labid)', 'magic done on him'),
     ('bukhari', r'(poison|poisoned).{0,80}(sheep|mutton|Khaibar)', 'poisoned at Khaybar'),
     ('bukhari', r'(slander|Ifk|accused).{0,80}A.isha', 'slander of Aisha'),
     ('bukhari', r'(Abu Talib).{0,120}(death|dying|La ilaha)', 'death of Abu Talib'),
     ('bukhari', r'never (struck|hit|beat).{0,40}(servant|woman|anyone) with his hand|never (hit|beat) anyone', 'never struck anyone'),
     ('bukhari', r'(never|not once).{0,30}said .?uff', 'never said uff (Anas)'),
     ('muslim', r'go,? (for )?you are free|free ones|Tulaqa', 'conquest pardon'),
     ('bukhari', r'(feet|legs|foot) (became )?(swollen|cracked).{0,80}(prayer|pray)', 'feet swelling from night prayer'),
     ('bukhari', r'(Hamza).{0,120}(killed|martyred|Wahshi)', 'death of Hamza'),
     ('bukhari', r'(sons?|children).{0,40}(died|death).{0,40}(Qasim|Ibrahim|Zainab|Ruqaiya|Umm Kulthum)', 'children'),
]
for b, pat, label in Q:
    print(f'\n## {label} [{b}]')
    for n, t, g in f(b, pat): print(f'  #{n} {g} :: {t}')
