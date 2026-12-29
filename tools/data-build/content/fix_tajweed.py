import subprocess
R = '/opt/data/projects/shukr/'
k = R + 'public/js/views-knowledge.js'; s = open(k).read()
rep = [
 ("['Idgham', 'Merge noon into the next letter if it is one of ي ر م ل و ن (with ghunnah for ي ن م و).', 'مَن يَقُولُ']",
  "['Idgham', 'Merge noon into the next word’s first letter if it is one of ي ر م ل و ن (يَرْمَلُون): with ghunnah for ي ن م و, without ghunnah for ل ر. Only across two words — inside one word (دُنْيَا، صِنْوَانٌ، قِنْوَانٌ، بُنْيَٰنٌ) the noon is read clearly.', 'مَن يَقُولُ · مِن رَّبِّهِمْ']"),
 ("['Izhar shafawi', 'Pronounce meem clearly before all other letters.', 'لَهُمْ فِيهَا']",
  "['Izhar shafawi', 'Pronounce meem clearly before all other letters — take extra care before و and ف.', 'لَهُمْ فِيهَا · عَلَيْهِمْ وَلَا']"),
 ("['Qalqalah', 'An echoing bounce on ق ط ب ج د when they carry sukoon; stronger at the end of an ayah.', 'أَحَدٌ ۝ ٱلصَّمَدُ']",
  "['Qalqalah sughra', 'An echoing bounce on ق ط ب ج د (قُطْبُ جَدٍّ) when they carry sukoon in the middle of a word.', 'يَقْطَعُونَ · يَجْعَلُونَ'], ['Qalqalah kubra', 'Stronger bounce when you stop on one of these letters at the end of a word or ayah.', 'أَحَدٌ → stopping: أَحَدْ · ٱلْفَلَقِ → ٱلْفَلَقْ']"),
 ("['Madd munfasil', 'Madd letter at word end, hamzah at the next word: 2–5 counts.', 'إِنَّآ أَنزَلْنَٰهُ']",
  "['Madd munfasil', 'Madd letter at the end of a word and hamzah at the start of the next: 4 or 5 counts (Ḥafṣ via ash-Shāṭibiyyah).', 'إِنَّآ أَنزَلْنَٰهُ']"),
 ("['Madd ‘arid', 'Stopping on a word after a madd letter: 2, 4 or 6 counts.', 'ٱلْعَٰلَمِينَ']",
  "['Madd ‘arid lis-sukun', 'Stopping on the last letter after a madd letter: 2, 4 or 6 counts.', 'ٱلْعَٰلَمِينَ → ٱلْعَٰلَمِينْ'], ['Madd badal', 'Hamzah before a madd letter: 2 counts.', 'ءَامَنُوا۟ · إِيمَٰنًا'], ['Madd leen', 'و or ي with sukoon after a fatha, when stopping: 2, 4 or 6 counts.', 'قُرَيْشٍ → قُرَيْشْ · خَوْفٍ → خَوْفْ']"),
 ("['Ra heavy/light', 'Ra is heavy with fatha/damma, light with kasra.', 'رَبِّ / رِزْقًا']",
  "['Ra heavy/light', 'Ra is heavy (tafkhim) with fatha or damma and light (tarqiq) with kasra. A sakin ra after a kasra is light: فِرْعَوْنَ.', 'رَبِّ · رُسُلُ / رِزْقًا · فِرْعَوْنَ'], ['Lam shamsiyyah / qamariyyah', 'The ل of ٱلْ is silent before the 14 sun letters (the next letter gets shaddah) and pronounced before the 14 moon letters (ابغ حجك وخف عقيمه).', 'ٱلشَّمْسُ (ash-shams) / ٱلْقَمَرُ (al-qamar)']"),
]
n = 0
for a, b in rep:
    if a in s: s = s.replace(a, b, 1); n += 1
open(k, 'w').write(s)
f = R + 'lib/features.js'; t = open(f).read()
old = "const s = +req.body.surah, from = +req.body.from || 1, to = Math.min(+req.body.to || META.surahs[s - 1]?.ayahs || 1, META.surahs[s - 1]?.ayahs || 1);\n    if (!META.surahs[s - 1]) return res.status(400).json({ error: 'Invalid surah' });"
new = "const s = +req.body.surah; if (!Number.isInteger(s) || !META.surahs[s - 1]) return res.status(400).json({ error: 'Invalid surah' });\n    const max = META.surahs[s - 1].ayahs, from = Math.max(1, Math.min(max, Math.floor(+req.body.from) || 1)), to = Math.max(from, Math.min(max, Math.floor(+req.body.to) || max));"
m = 0
if old in t: t = t.replace(old, new, 1); m = 1
open(f, 'w').write(t)
print('tajweed fixes', n, '/', len(rep), 'hifz validation', m)
print(subprocess.run(['bash', '-c', f'cd {R} && node --check public/js/views-knowledge.js && node --check lib/features.js && echo OK'], capture_output=True, text=True).stdout)
