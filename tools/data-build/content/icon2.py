"""Shukr app icon v2 — bold, saturated gradient (Instagram/TikTok energy), white glyph, glow + depth. Renders all icon sizes."""
from PIL import Image, ImageDraw, ImageFilter, ImageChops
import math
R = '/opt/data/projects/shukr/public/icons/'
S = 2048  # supersample

def grad(size):
    # diagonal Instagram-style sweep: deep violet → magenta → hot coral → amber (bottom-left), with a radial bloom
    w = h = size; img = Image.new('RGB', (w, h))
    stops = [(0.0, (67, 20, 160)), (0.42, (99, 70, 255)), (0.75, (16, 185, 160)), (1.0, (110, 255, 200))]
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = 1 - min(1, math.hypot(x - w * 0.5, y - h * 1.05) / (w * 1.12))  # radial burst from bottom centre
            t = max(0, min(1, t))
            for i in range(len(stops) - 1):
                a, b = stops[i], stops[i + 1]
                if a[0] <= t <= b[0]:
                    k = (t - a[0]) / (b[0] - a[0]); k = k * k * (3 - 2 * k)
                    px[x, y] = tuple(int(a[1][j] + (b[1][j] - a[1][j]) * k) for j in range(3)); break
    return img

def glyph(size):
    # crescent + 4-point sparkle, white
    m = Image.new('L', (size, size), 0); d = ImageDraw.Draw(m)
    cx, cy, r = size * 0.47, size * 0.5, size * 0.32
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
    off = r * 0.42; r2 = r * 0.86
    d.ellipse([cx - r2 + off, cy - r2 - r * 0.10, cx + r2 + off, cy + r2 - r * 0.10], fill=0)
    # sparkle (concave 4-point star)
    sx, sy, L, Wd = size * 0.685, size * 0.44, size * 0.165, size * 0.056
    pts = []
    for i in range(8):
        ang = math.pi / 2 * (i // 2) + (0 if i % 2 == 0 else math.pi / 4)
        rad = L if i % 2 == 0 else Wd
        pts.append((sx + rad * math.cos(ang - math.pi / 2), sy + rad * math.sin(ang - math.pi / 2)))
    d.polygon(pts, fill=255)
    sx2, sy2, L2 = size * 0.74, size * 0.625, size * 0.075
    pts2 = []
    for i in range(8):
        ang = math.pi / 2 * (i // 2) + (0 if i % 2 == 0 else math.pi / 4)
        rad = L2 if i % 2 == 0 else L2 * 0.26
        pts2.append((sx2 + rad * math.cos(ang - math.pi / 2), sy2 + rad * math.sin(ang - math.pi / 2)))
    pass  # small star removed: vanishes at small sizes
    return m

def render(size, pad=0.0, rounded=True):
    base = grad(256).resize((S, S), Image.BICUBIC)
    # radial highlight top-left (glossy bloom)
    hl = Image.new('L', (S, S), 0); hd = ImageDraw.Draw(hl); hd.ellipse([-S * 0.35, -S * 0.45, S * 0.75, S * 0.55], fill=40)
    hl = hl.filter(ImageFilter.GaussianBlur(S * 0.12))
    base = Image.composite(Image.new('RGB', (S, S), (255, 255, 255)), base, hl.point(lambda v: v * 0.55))
    g = glyph(int(S * (1 - pad * 2))); gl = Image.new('L', (S, S), 0); gl.paste(g, (int(S * pad), int(S * pad)))
    # soft glow behind glyph + subtle drop shadow for depth
    glow = gl.filter(ImageFilter.GaussianBlur(S * 0.03))
    base = Image.composite(Image.new('RGB', (S, S), (255, 240, 210)), base, glow.point(lambda v: v * 0.30))
    sh = Image.new('L', (S, S), 0); sh.paste(gl.filter(ImageFilter.GaussianBlur(S * 0.012)), (0, int(S * 0.012)))
    base = Image.composite(Image.new('RGB', (S, S), (60, 10, 80)), base, sh.point(lambda v: v * 0.0))
    base = Image.composite(Image.new('RGB', (S, S), (255, 255, 255)), base, gl)
    out = base.resize((size, size), Image.LANCZOS).convert('RGBA')
    if rounded:
        mk = Image.new('L', (size * 4, size * 4), 0); ImageDraw.Draw(mk).rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], radius=int(size * 4 * 0.225), fill=255)
        out.putalpha(mk.resize((size, size), Image.LANCZOS))
    return out

render(512).save(R + 'icon-512.png'); render(192).save(R + 'icon-192.png')
render(512, pad=0.10, rounded=False).save(R + 'maskable-512.png')      # Android adaptive (safe zone)
render(180, rounded=False).save(R + 'apple-touch-icon.png')             # iOS rounds it itself
# monochrome badge for notifications (white glyph on transparent)
b = glyph(96 * 4).resize((96, 96), Image.LANCZOS); bi = Image.new('RGBA', (96, 96), (255, 255, 255, 0)); bi.putalpha(b); bi.save(R + 'badge-96.png')
render(64).save('/opt/data/projects/shukr/public/favicon.png')
print('ok')
