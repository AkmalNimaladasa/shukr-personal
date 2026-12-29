import subprocess
R = '/opt/data/projects/shukr/'
c = R + 'public/js/features/learn-arabic.js'; t = open(c).read()
# overlapping meanings ("not / no" vs "never / will not"; "from / of" vs "from / about") → compare every slash-part, also first word
old = "const clash = (a, b) => { const A = norm(a.m), B = norm(b.m); return A === B || A.split(' / ').some(x => B.split(' / ').includes(x)); };"
assert old in t
new = "const parts = m => norm(m).split('/').map(x => x.trim()).filter(Boolean); const NEG = /^(not|no|never|will not|did not|is not|nor)\\b/;\n  const clash = (a, b) => { const A = parts(a.m), B = parts(b.m); return A.some(x => B.includes(x)) || (A.some(x => NEG.test(x)) && B.some(x => NEG.test(x))) || A[0].split(' ')[0] === B[0].split(' ')[0]; };"
t = t.replace(old, new, 1)
# Allah question: distractors are nouns of the same kind, never names of people or devils
t = t.replace("const distract = (w, k = 3, f = x => x.m) => { if (isSacred(w)) pool = pool.filter(x => x.pos !== 'PN'); return _distract(w, k, f); };",
              "const distract = (w, k = 3, f = x => x.m) => { if (isSacred(w)) pool = pool.filter(x => x.pos !== 'PN' && !/(shaytan|satan|devil|iblis|firaun|pharaoh|idol|taghut)/i.test(x.m)); return _distract(w, k, f); };", 1)
open(c, 'w').write(t)
print(subprocess.run(['bash', '-c', f'cd {R} && node --check public/js/features/learn-arabic.js && bash build.sh | head -1'], capture_output=True, text=True).stdout)
