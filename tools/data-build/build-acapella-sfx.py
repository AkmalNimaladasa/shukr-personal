#!/usr/bin/env python3
"""Acapella (voice-only) game sound effects for Shukr.
Each effect = a short spoken/sung syllable from Roar tts-1 (Shukr-original, no licence needed),
then ffmpeg vocal production only: pitch-shifted copies of the SAME voice as a choir chord, short room.
No synthesised tones, no instruments. Output: public/sfx/<name>.mp3 (mono, 96k, < 1.2 s).
Usage: ROAR_API_KEY=... ROAR_BASE_URL=... python3 tools/data-build/build-acapella-sfx.py
"""
import json, os, subprocess, sys, urllib.request, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'public' / 'sfx'; OUT.mkdir(parents=True, exist_ok=True)
CACHE = pathlib.Path(os.environ.get('TMPDIR', '/tmp')) / 'shukr-sfx-raw'; CACHE.mkdir(parents=True, exist_ok=True)
FF = os.environ.get('FFMPEG', '/usr/local/bin/ffmpeg')
BASE = os.environ['ROAR_BASE_URL'].rstrip('/'); KEY = os.environ['ROAR_API_KEY']
# name: (text, voice, speed, pitch semitones for lead, harmony offsets, max seconds)
SFX = {
  'tap':      ('Pop!',          'nova',    1.25, 7,  [],          0.22),
  'nav':      ('Boop!',         'nova',    1.2,  5,  [],          0.25),
  'ding':     ('Ding!',         'shimmer', 1.1,  5,  [4, 7],      0.6),
  'step':     ('Yay!',          'nova',    1.1,  4,  [4, 7, 12],  0.7),
  'gem':      ('Bling!',        'shimmer', 1.15, 9,  [7],         0.55),
  'combo':    ('Ooh yeah!',     'nova',    1.15, 3,  [4],         0.8),
  'level':    ('Level up!',     'nova',    1.0,  2,  [-5, 4, 7],  1.1),
  'streak':   ('Woo-hoo!',      'shimmer', 1.05, 3,  [4, 7],      1.0),
  'chest':    ('Ta-daaa!',      'nova',    0.95, 2,  [-12, 4, 7, 12], 1.2),
  'perfect':  ('MashaAllah!',   'shimmer', 1.0,  1,  [-5, 4, 7],  1.2),
  'sad':      ('Aww.',          'echo',    0.95, -2, [-5],        0.8),
}
def tts(text, voice, speed, path):
  if path.exists() and path.stat().st_size > 1000: return
  req = urllib.request.Request(BASE + '/audio/speech', method='POST', headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + KEY},
    data=json.dumps({'model': 'tts-1', 'voice': voice, 'input': text, 'speed': speed, 'response_format': 'mp3'}).encode())
  with urllib.request.urlopen(req, timeout=60) as r: path.write_bytes(r.read())
def ratio(st): return 2 ** (st / 12)
for name, (text, voice, speed, lead, harm, maxs) in SFX.items():
  raw = CACHE / f'{name}-{voice}.mp3'; tts(text, voice, speed, raw)
  shifts = [lead] + [lead + h for h in harm]; n = len(shifts)
  parts = [f'[0:a]silenceremove=start_periods=1:start_threshold=-40dB,asplit={n}' + ''.join(f'[s{i}]' for i in range(n))]
  for i, st in enumerate(shifts):
    vol = 1.0 if i == 0 else 0.45
    parts.append(f'[s{i}]rubberband=pitch={ratio(st):.4f}:formant=preserved,volume={vol}[v{i}]')
  mix = ''.join(f'[v{i}]' for i in range(n))
  parts.append(f'{mix}amix=inputs={n}:normalize=0,aecho=0.8:0.6:35|70:0.25|0.15,highpass=f=120,atrim=0:{maxs},afade=t=out:st={max(0.05, maxs-0.12):.2f}:d=0.12,loudnorm=I=-16:TP=-1.5,alimiter=limit=0.9[out]')
  out = OUT / f'{name}.mp3'
  subprocess.run([FF, '-hide_banner', '-loglevel', 'error', '-y', '-i', str(raw), '-filter_complex', ';'.join(parts), '-map', '[out]', '-ac', '1', '-ar', '44100', '-b:a', '96k', str(out)], check=True)
  print(name, out.stat().st_size)
print('ok', len(SFX))
