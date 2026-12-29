import json
R='/opt/data/projects/shukr/public/data/'
en=json.load(open(R+'quran-en-pickthall.json')); meta=json.load(open(R+'quran-meta.json'))['surahs']
F=[
 ('anxious','Anxious',[[13,28],[2,286],[65,3],[3,173],[9,40],[20,46],[2,153],[8,10],[33,3],[94,5],[94,6],[39,36]],
  'Anxiety shrinks when the heart remembers Who is in control. Say “Hasbunallahu wa ni‘mal wakeel” and hand it over.'),
 ('sad','Sad',[[12,86],[93,3],[93,4],[93,5],[94,5],[3,139],[2,155],[2,156],[2,157],[16,127],[15,97],[9,40]],
  'Even the Prophets felt grief. Allah does not ask you not to feel it — He asks you to bring it to Him.'),
 ('lonely','Lonely',[[2,186],[50,16],[57,4],[20,46],[58,7],[26,62],[19,4],[40,60],[29,69]],
  'You are never unseen. Allah is nearer than your own heartbeat and answers the one who calls.'),
 ('angry','Angry',[[3,134],[42,37],[41,34],[7,199],[7,200],[16,126],[24,22],[42,40],[25,63]],
  'Holding back anger is described as a quality Allah loves. Pause, seek refuge in Allah, and answer with something better.'),
 ('grateful','Grateful',[[14,7],[2,152],[55,13],[16,18],[31,12],[39,66],[93,11],[16,53]],
  'Gratitude is a promise with a return: thank Him and He increases you. Write one blessing down today.'),
 ('lost','Lost',[[1,6],[93,7],[6,125],[2,2],[5,16],[29,69],[42,52],[64,11],[2,257],[24,35]],
  'Feeling lost is where guidance begins. Ask for it 17 times a day in al-Fatiha — and mean it once today.'),
 ('tempted','Tempted',[[12,53],[29,45],[7,201],[24,21],[3,135],[79,40],[79,41],[17,32],[23,1],[23,2],[23,5]],
  'Temptation passes faster when you remember Allah in the moment. Step away, make wudu, pray two rak‘ahs.'),
 ('hopeless','Hopeless',[[39,53],[12,87],[15,56],[94,5],[94,6],[2,214],[65,7],[3,139],[40,60],[2,186]],
  'Despair is never the end of the story with Allah. His mercy is wider than anything you have done or been through.'),
 ('money','Money worries',[[65,3],[11,6],[2,268],[71,10],[71,11],[71,12],[51,22],[34,39],[2,261],[29,60]],
  'Provision is written, effort is yours. Do your part, make istighfar, and trust the One who feeds every creature.'),
 ('grieving','Grieving',[[2,155],[2,156],[2,157],[3,185],[29,57],[21,35],[89,27],[89,28],[89,29],[89,30],[57,23]],
  '“Inna lillahi wa inna ilayhi raji‘un” — we belong to Allah and to Him we return. Every loss is held by Him.'),
 ('guilty','Guilty',[[39,53],[4,110],[3,135],[25,70],[11,114],[66,8],[4,17],[6,54],[20,82]],
  'Guilt that turns you back to Allah is a gift. Sincere tawbah wipes the slate — and can even turn sins into good deeds.'),
]
POP=[[1,1],[1,2],[1,3],[1,4],[1,5],[2,255],[2,285],[2,286],[3,190],[3,191],[3,200],[17,23],[17,24],[18,10],[18,46],[20,114],[21,87],[24,35],[25,74],[31,17],[31,18],[31,19],[33,41],[33,56],[35,15],[40,60],[49,10],[49,11],[49,12],[49,13],[55,26],[55,27],[59,22],[59,23],[59,24],[67,1],[67,2],[73,20],[87,14],[87,15],[87,16],[87,17],[103,1],[103,2],[103,3],[112,1],[112,2],[112,3],[112,4]]
# Extra passages for the endless part of the feed (whole short surahs and famous passages, read in order).
PASS=[[2,255,257],[2,284,286],[3,189,200],[17,23,39],[18,1,10],[18,45,46],[19,1,11],[23,1,11],[25,63,77],[31,12,19],[36,1,12],[49,1,18],[55,1,30],[56,1,26],[59,18,24],[67,1,15],[73,1,20],[78,1,40],[89,1,30],[93,1,11],[94,1,8],[95,1,8],[96,1,19],[97,1,5],[99,1,8],[100,1,11],[101,1,11],[102,1,8],[103,1,3],[104,1,9],[105,1,5],[106,1,4],[107,1,7],[108,1,3],[109,1,6],[110,1,3],[111,1,5],[112,1,4],[113,1,5],[114,1,6]]
def ok(s,a): return 1<=s<=114 and 1<=a<=len(en[s-1])
bad=[(s,a) for _,_,v,_ in F for s,a in v if not ok(s,a)]+[(s,a) for s,a in POP if not ok(s,a)]+[(s,b) for s,a,b in PASS if not (ok(s,a) and ok(s,b))]
assert not bad, bad
out={'v':1,'feelings':[{'k':k,'label':l,'ayat':v,'why':w} for k,l,v,w in F],'popular':POP,'passages':PASS,
     'tafsir':{'id':169,'name':'Tafsir Ibn Kathir (abridged)','via':'Quran.com'}}
json.dump(out,open(R+'ayah-scroll.json','w'),ensure_ascii=False,separators=(',',':'))
print('ok', sum(len(v) for _,_,v,_ in F), 'feeling ayat', len(POP), 'popular', sum(b-a+1 for s,a,b in PASS), 'passage ayat')
