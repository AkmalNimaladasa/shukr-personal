import subprocess, re
R = '/opt/data/projects/shukr/'
ix = R + 'public/js/features/index.js'; t = open(ix).read()
if 'learn-arabic' not in t:
    t = t.replace("import * as study from './study.js';", "import * as study from './study.js';\nimport * as learnArabic from './learn-arabic.js';", 1)
    t = t.replace("engage, nasheeds, study];", "engage, nasheeds, study, learnArabic];", 1)
    open(ix, 'w').write(t)
c = R + 'public/js/core.js'; v = open(c).read()
if "'/arabic'" not in v:
    v = v.replace("  { group: 'Study', items: [['/study', 'Study hub', 'cap', 'study'],", "  { group: 'Learn Arabic', items: [['/arabic', 'Learn Qur’anic Arabic', 'quran', 'arabic'], ['/arabic/review', 'Arabic word review', 'retry', 'arabic']] },\n  { group: 'Study', items: [['/study', 'Study hub', 'cap', 'study'],", 1)
    open(c, 'w').write(v)
for ic in ['key', 'lock', 'speaker', 'mute', 'retry', 'sliders', 'quran']:
    print(ic, bool(re.search(r'\n  ' + ic + r':', v)))
css = R + 'public/styles.css'; s = open(css).read()
if 'feature: learn-arabic' not in s:
    open(css, 'a').write(r"""
/* ===== feature: learn-arabic ===== */
.ar-page .ar{font-family:var(--arabic,'Amiri','Scheherazade New',serif);direction:rtl}
.ar-hero{border-radius:26px;padding:16px;color:#fff;background:linear-gradient(145deg,#064E3B,#0F766E 45%,#7C3AED);box-shadow:0 14px 34px -12px rgba(15,118,110,.55);margin-bottom:14px}
.ar-top{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.ar-chip{display:flex;align-items:center;gap:4px;background:rgba(255,255,255,.16);border-radius:99px;padding:5px 10px;font-weight:800;font-size:13px}.ar-chip svg{width:14px;height:14px;color:#FDE68A}
.ar-hearts{margin-left:auto;display:flex;gap:2px}.ar-hearts i{color:rgba(255,255,255,.3)}.ar-hearts i.on{color:#FB7185}.ar-hearts svg{width:17px;height:17px;fill:currentColor}
.ar-cov{display:flex;gap:14px;align-items:center;margin-top:12px}.ar-k{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;opacity:.8}.ar-big{font:800 24px var(--display,inherit)}.ar-sub{font-size:13px;opacity:.9;line-height:1.4}
.ar-ring{--p:0deg;width:100px;height:100px;border-radius:50%;flex:none;display:grid;place-items:center;background:conic-gradient(#FDE68A var(--p),rgba(255,255,255,.18) 0)}.ar-ring>div{width:82px;height:82px;border-radius:50%;background:#0B3B36;display:grid;place-content:center;text-align:center}.ar-ring b{font:800 20px var(--display,inherit)}.ar-ring small{font-size:10px;opacity:.8}
.ar-goal{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:12.5px;font-weight:700}.ar-gbar{flex:1;height:8px;border-radius:99px;background:rgba(255,255,255,.2);overflow:hidden}.ar-gbar i{display:block;height:100%;background:#FDE68A;border-radius:99px}
.ar-go{background:#fff;color:#065F46;font-weight:800;border:0}.ar-rev{background:rgba(255,255,255,.18);color:#fff;border:1px solid rgba(255,255,255,.3)}
.ar-map{display:grid;gap:8px}.ar-level{background:var(--surface);border:1px solid var(--border);border-radius:22px;padding:12px 10px 16px}
.ar-lh b{display:block;font-size:16px}.ar-lh small{color:var(--text-3)}.ar-path{display:flex;flex-direction:column;align-items:center;gap:14px;margin-top:12px}
.ar-node{position:relative;transform:translateX(var(--x));width:66px;height:62px;border-radius:50%;border:0;background:linear-gradient(#5EEAD4,#0D9488);color:#fff;font:800 20px var(--display,inherit);box-shadow:0 6px 0 #0F766E;display:grid;place-items:center}
.ar-node span{display:grid;place-items:center}.ar-node span svg{width:24px;height:24px}.ar-node.done{background:linear-gradient(#FDE68A,#F59E0B);box-shadow:0 6px 0 #B45309}.ar-node.lock{background:var(--surface-2);color:var(--text-3);box-shadow:0 6px 0 var(--border)}.ar-node.lock svg{width:18px}
.ar-node em{position:absolute;bottom:-17px;left:50%;transform:translateX(-50%);font-style:normal;font-size:11px;color:#F59E0B;letter-spacing:-1px;white-space:nowrap}.ar-node small{position:absolute;right:-44px;top:50%;transform:translateY(-50%);font:700 10.5px var(--font,inherit);color:var(--text-3)}
.ar-node.cur{animation:arb 1.6s infinite}.ar-start{position:absolute;top:-26px;left:50%;transform:translateX(-50%);background:var(--surface);color:#0D9488;border:2px solid #5EEAD4;border-radius:10px;padding:2px 8px;font:800 11px var(--font,inherit);font-style:normal;white-space:nowrap}
@keyframes arb{50%{transform:translateX(var(--x)) translateY(-4px)}}
.ar-gnode{transform:translateX(var(--x));display:flex;align-items:center;gap:6px;border:2px dashed #A78BFA;background:#F5F3FF;color:#6D28D9;border-radius:99px;padding:6px 12px;font-weight:800;font-size:12px}.ar-gnode svg{width:15px;height:15px}.ar-gnode.done{border-style:solid;background:#EDE9FE}.ar-gnode.lock{opacity:.45}
[data-theme="dark"] .ar-gnode{background:#2E1065;color:#DDD6FE}
.ar-lb{display:flex;gap:10px;padding:7px 4px;border-bottom:1px solid var(--border);font-size:14px}.ar-lb.me{color:var(--accent);font-weight:800}.ar-lb span:first-child{width:20px;color:var(--text-3)}
.ar-goals{display:grid;gap:6px}.ar-goals button{display:flex;justify-content:space-between;padding:12px 14px;border-radius:14px;border:1.5px solid var(--border);background:var(--surface)}.ar-goals button.on{border-color:#0D9488;background:#F0FDFA}
.ar-bigheart{color:#FB7185;margin:0 auto 6px;width:56px}.ar-bigheart svg{width:56px;height:56px;fill:currentColor}
.ar-gram .ar-gk{display:inline-flex;gap:5px;align-items:center;font-size:12px;font-weight:800;color:#7C3AED;background:#F5F3FF;border-radius:99px;padding:4px 10px}.ar-gram .ar-gk svg{width:14px}.ar-gar{font-size:30px;text-align:center;margin:6px 0;color:#0F766E}
.ar-qq{font-size:12px;font-weight:800;color:var(--text-3);text-transform:uppercase;margin-top:6px}.ar-qar{font-size:30px;text-align:center;margin:6px 0 10px}.ar-gdone{text-align:center;font-weight:800;color:#059669;margin:10px 0}
.ar-wl{max-height:60vh;overflow:auto;margin-top:8px}.ar-wr{display:flex;align-items:center;gap:10px;width:100%;border:0;background:none;padding:8px 2px;border-bottom:1px solid var(--border);text-align:left}.ar-wa{font-size:22px;min-width:70px;text-align:center}.ar-wr b{display:block}.ar-wr small{color:var(--text-3)}
.ar-box{font-style:normal;width:24px;height:24px;border-radius:7px;display:grid;place-items:center;font-size:12px;font-weight:800;background:var(--surface-2)}.ar-box.b4,.ar-box.b5,.ar-box.b6{background:#D1FAE5;color:#047857}
.ar-lh2{display:flex;align-items:center;gap:10px;margin-bottom:8px}.ar-pb{flex:1;height:14px;border-radius:99px;background:var(--surface-2);overflow:hidden}.ar-pb i{display:block;height:100%;background:linear-gradient(90deg,#34D399,#0D9488);border-radius:99px;transition:width .35s}
.ar-hp{display:flex;align-items:center;gap:3px;color:#FB7185;font-weight:800}.ar-hp svg{width:20px;height:20px;fill:currentColor}
.ar-combo{text-align:center;font-weight:800;color:#F59E0B;font-size:13px;animation:arpop .4s}.ar-combo svg{width:14px;vertical-align:-2px}@keyframes arpop{from{transform:scale(.6);opacity:0}}
.ar-ex-wrap{padding:6px 0 140px}.ar-qt{font:800 20px var(--display,inherit);margin:8px 0 14px}
.ar-card{border-radius:24px;padding:18px 16px;text-align:center;background:var(--surface);border:1px solid var(--border);box-shadow:0 10px 26px -14px rgba(0,0,0,.2);position:relative}
.ar-w{font-size:52px;line-height:1.5;color:var(--text)}.ar-tr{color:var(--text-3);font-style:italic}.ar-m{font:800 24px var(--display,inherit);color:#0D9488;margin:4px 0 10px}
.ar-meta{display:flex;flex-wrap:wrap;gap:6px;justify-content:center}.ar-meta span{font-size:12px;background:var(--surface-2);border-radius:99px;padding:4px 10px}.ar-meta .ar{font-size:15px}
.ar-forms{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:10px}.ar-forms span{font-size:20px;background:#F0FDFA;color:#0F766E;border-radius:10px;padding:2px 10px}[data-theme="dark"] .ar-forms span{background:#134E4A;color:#99F6E4}
.ar-ex{margin-top:12px;font-size:14px;color:var(--text-2)}.ar-ex .ar{font-size:22px;display:block}.ar-ex small{color:var(--text-3)}
.ar-say{position:absolute;top:12px;right:12px;width:40px;height:40px;border-radius:50%;border:0;background:#CCFBF1;color:#0F766E;display:grid;place-items:center}.ar-say svg{width:20px}.ar-say.sm{position:static;margin:0 auto}
.ar-prompt{text-align:center;margin-bottom:16px;display:flex;flex-direction:column;align-items:center;gap:6px}.ar-bigsay{width:96px;height:96px;border-radius:28px;border:0;background:linear-gradient(140deg,#14B8A6,#0D9488);color:#fff;box-shadow:0 8px 0 #0F766E}.ar-bigsay svg{width:44px;height:44px}
.ar-mq{font:800 26px var(--display,inherit);color:#0D9488}
.ar-opts{display:grid;gap:10px}.ar-opts button{padding:15px 14px;border-radius:16px;border:2px solid var(--border);border-bottom-width:4px;background:var(--surface);font-weight:700;font-size:16px;color:var(--text);text-align:left}
.ar-opts-ar{grid-template-columns:1fr 1fr}.ar-opts-ar button{text-align:center;font-size:28px;padding:10px}
.ar-opts button.good,.ar-match button.good{border-color:#10B981;background:#ECFDF5;color:#047857}.ar-opts button.bad,.ar-match button.bad{border-color:#EF4444;background:#FEF2F2;color:#B91C1C;animation:arsh .3s}
@keyframes arsh{25%{transform:translateX(-5px)}75%{transform:translateX(5px)}}
.ar-match{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ar-match>div{display:grid;gap:10px}.ar-match button{padding:12px 8px;border-radius:14px;border:2px solid var(--border);border-bottom-width:4px;background:var(--surface);font-weight:700;min-height:58px}.ar-match button.ar{font-size:24px}.ar-match button.sel{border-color:#14B8A6;background:#F0FDFA}.ar-match button.good{opacity:.55}
.ar-cont{margin-top:16px}
.ar-fb{position:fixed;left:0;right:0;bottom:0;z-index:9500;display:flex;align-items:center;gap:12px;padding:16px 16px calc(16px + env(safe-area-inset-bottom));animation:arup .25s}.ar-fb.ok{background:#D1FAE5;color:#065F46}.ar-fb.no{background:#FEE2E2;color:#991B1B}.ar-fb .ar{font-size:20px}.ar-fb b{font-size:18px}
@keyframes arup{from{transform:translateY(100%)}}
.ar-end{text-align:center;padding:24px 4px}.ar-endic{width:84px;height:84px;margin:0 auto 10px;border-radius:50%;display:grid;place-items:center;background:#D1FAE5;color:#059669}.ar-end.lose .ar-endic{background:#FFE4E6;color:#E11D48}.ar-endic svg{width:42px;height:42px}
.ar-stars{font-size:38px;color:#F59E0B;letter-spacing:4px}.ar-stars span{color:var(--border)}
.ar-endk{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0}.ar-endk>div{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:10px 4px}.ar-endk b{display:block;font:800 22px var(--display,inherit)}.ar-endk small{color:var(--text-3);font-size:11.5px}.ar-endk em{color:#059669;font-style:normal;font-weight:800}
html:has(.ar-lesson-page) .tabbar{display:none}
""")
print(subprocess.run(['bash', '-c', f"cd {R} && node --check public/js/features/learn-arabic.js && node --check lib/features/learn-arabic.js && node --check public/js/core.js && bash build.sh | head -1"], capture_output=True, text=True))
