import subprocess, re
R = '/opt/data/projects/shukr/'
c = R + 'public/js/features/learn-arabic.js'; t = open(c).read()
rep = [
 # distractors: never share the right answer's meaning (or Arabic), so only one option is correct
 ("const distract = (w, k = 3, f = x => x.m) => shuffle(pool.filter(x => x.id !== w.id && f(x) !== f(w) && x.pos === w.pos)).slice(0, k).concat(shuffle(pool.filter(x => x.id !== w.id && f(x) !== f(w))).slice(0, k)).slice(0, k);",
  "const norm = s => String(s).toLowerCase().replace(/^to /, '').replace(/[^a-z\\u0600-\\u06ff ]/g, '').trim();\n  const clash = (a, b) => { const A = norm(a.m), B = norm(b.m); return A === B || A.split(' / ').some(x => B.split(' / ').includes(x)); };\n  const distract = (w, k = 3, f = x => x.m) => { const seen = new Set([norm(f(w))]); const out = []; for (const x of shuffle(pool.filter(x => x.id !== w.id && x.pos === w.pos)).concat(shuffle(pool.filter(x => x.id !== w.id)))) { const key = norm(f(x)); if (seen.has(key) || clash(x, w) || out.some(o => clash(o, x))) continue; seen.add(key); out.push(x); if (out.length >= k) break; } return out; };"),
 # intro card example: real ayah snippet, target word highlighted, real reference
 ("${w.ex[0] ? `<div class=\"ar-ex\"><span class=\"ar\">${esc(w.ex[0][1])}</span> “${esc(w.ex[0][2])}” <small>${w.ex[0][0].split(':').slice(0, 2).join(':')}</small></div>` : ''}</div>",
  "${w.ex[0] ? `<div class=\"ar-ex\">${ayahHTML(w.ex[0])}<div>“${esc(w.ex[0].g)}” <small>Qur’an ${w.ex[0].k}</small></div></div>` : ''}</div>"),
 # ayah exercise: highlight the word inside its real ayah context; options are glosses of OTHER words that differ
 ("else if (x.t === 'ayah') { const ex = w.ex[Math.floor(Math.random() * Math.min(3, w.ex.length))]; const opts = shuffle([ex[2], ...shuffle(D.words.filter(y => y.id !== w.id && y.ex?.[0]).slice(0, 300)).slice(0, 3).map(y => y.ex[0][2])]);\n      body = `<div class=\"ar-qt\">Read it in the Qur’an</div><div class=\"ar-prompt\"><div class=\"ar ar-w\">${esc(ex[1])}</div><small class=\"faint\">Qur’an ${ex[0].split(':').slice(0, 2).join(':')} · word ${ex[0].split(':')[2]}</small></div><div class=\"ar-opts\">${opts.map(o => `<button data-tx=\"${escAttr(o)}\">${esc(o)}</button>`).join('')}</div>`; x.ans = ex[2]; }",
  "else if (x.t === 'ayah') { const ex = w.ex[Math.floor(Math.random() * w.ex.length)]; const others = distract(w, 3).map(y => y.ex?.[0]?.g || y.m); const opts = shuffle([ex.g, ...others.filter(o => norm(o) !== norm(ex.g))].slice(0, 4));\n      body = `<div class=\"ar-qt\">What does the highlighted word mean here?</div><div class=\"ar-prompt ar-ayah\">${ayahHTML(ex)}<small class=\"faint\">Qur’an ${ex.k}</small></div><div class=\"ar-opts\">${opts.map(o => `<button data-tx=\"${escAttr(o)}\">${esc(o)}</button>`).join('')}</div>`; x.ans = ex.g; }"),
 ("shuffle(words.filter(w => w.ex?.length))", "shuffle(words.filter(w => w.ex?.length && w.ex[0].g))"),
 ("<span class=\"grow\"><b>${esc(w.m)}</b><small>${esc(w.t)} · ${POS[w.pos] || ''} · ×${w.n}</small></span>", "<span class=\"grow\"><b>${esc(w.m)}</b><small>${esc(w.t)} · ${POS[w.pos] || ''} · ${w.n}× in the Qur’an</small></span>"),
 ("const POS = { N: 'noun', V: 'verb', P: 'particle', PN: 'name', PRON: 'pronoun' };", "const POS = { N: 'noun', V: 'verb', P: 'particle', PN: 'proper name', PRON: 'pronoun', ADJ: 'adjective' };\nconst ayahHTML = e => `<div class=\"ar ar-ay\" dir=\"rtl\">${e.pre ? '… ' : ''}${e.ay.split(' ').map((t, i) => i + 1 === e.w ? `<mark>${esc(t)}</mark>` : esc(t)).join(' ')}${e.post ? ' …' : ''}</div>`;"),
 ("<div class=\"ar-meta\"><span>${POS[w.pos] || ''}</span>${w.root ? `<span>root <b class=\"ar\">${esc(w.root.split('').join(' '))}</b></span>` : ''}",
  "<div class=\"ar-meta\"><span>${POS[w.pos] || ''}</span>${w.root ? `<span>root <b class=\"ar\">${esc([...w.root].join(' '))}</b></span>` : ''}"),
]
n = 0
for a, b in rep:
    if a in t: t = t.replace(a, b, 1); n += 1
    else: print('MISSING:', a[:70])
open(c, 'w').write(t)
css = R + 'public/styles.css'
open(css, 'a').write("""
/* learn-arabic v2: Mushaf font (Amiri Quran), highlighted word in real ayah */
.ar-page .ar{font-family:'Amiri Quran','Amiri',serif;line-height:2}
.ar-ay{font-size:26px;line-height:2.2;text-align:center;padding:4px 6px}.ar-ay mark{background:#FDE68A;color:inherit;border-radius:6px;padding:0 4px}
[data-theme="dark"] .ar-ay mark{background:#92400E;color:#fff}
.ar-ex .ar-ay{font-size:22px}.ar-w{line-height:1.8}
""")
print('client fixes', n, '/', len(rep))
print(subprocess.run(['bash', '-c', f'cd {R} && node --check public/js/features/learn-arabic.js && bash build.sh | head -1'], capture_output=True, text=True))
