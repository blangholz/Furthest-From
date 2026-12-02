#!/usr/bin/env python3
"""Builds web/og-beta.png, the link preview for getmcfarthest.com/beta (the Invite a friend link).

Field Notes look (Decision #27) plus a vicinity map drawn like the app's MiniMap: ruled grid,
fries per McDonald's, crosshair at the furthest point in the lower 48, dashed line to the nearest.
Renders an HTML page with headless Chrome. Run: python3 scripts/make-og-beta.py
"""
import csv, math, os, subprocess, tempfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

with open(os.path.join(ROOT, 'points/public/top100_r50.csv')) as f:
    top = next(csv.DictReader(f))
me = (float(top['lat']), float(top['lon']))
miles = top['miles']

stores = []
with open(os.path.join(ROOT, 'data/atp/mcdonalds_us_ca_mx.csv')) as f:
    for r in csv.DictReader(f):
        stores.append((float(r['lat']), float(r['lon'])))

W = H = 470            # map box, px
SPAN = 300.0           # miles across (the app's widest zoom)
k = W / SPAN
c = math.cos(math.radians(me[0]))
def proj(p):
    return (W / 2 + (p[1] - me[1]) * 69 * c * k, H / 2 - (p[0] - me[0]) * 69 * k)
def dist(p):
    return math.hypot((p[1] - me[1]) * 69 * c, (p[0] - me[0]) * 69)

near = min(stores, key=dist)
pts = [proj(s) for s in stores if dist(s) < SPAN]
pts = [p for p in pts if -10 < p[0] < W + 10 and -10 < p[1] < H + 10]
# One mark per ~22px so clustered towns read as a single fries mark.
seen, marks = set(), []
for x, y in pts:
    key = (int(x // 22), int(y // 22))
    if key not in seen:
        seen.add(key); marks.append((x, y))

step = 50 * k  # 50 mi grid
grid = ''
v = W / 2 % step
while v <= W:
    grid += f'<line x1="{v:.1f}" y1="0" x2="{v:.1f}" y2="{H}"/>'; v += step
v = H / 2 % step
while v <= H:
    grid += f'<line x1="0" y1="{v:.1f}" x2="{W}" y2="{v:.1f}"/>'; v += step

nx, ny = proj(near)
mx, my = W / 2, H / 2
R = 22
L = math.hypot(nx - mx, ny - my)
ex, ey = nx - (nx - mx) / L * R, ny - (ny - my) / L * R
fries = ''.join(f'<text x="{x:.1f}" y="{y + 7:.1f}">🍟</text>' for x, y in marks)

html = f'''<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;width:1200px;height:630px;background:#EED202;color:#1A1A14;overflow:hidden}}
body{{font-family:"DIN Alternate",-apple-system,sans-serif;font-weight:700;letter-spacing:.02em}}
.cond{{font-family:"DIN Condensed",sans-serif;text-transform:uppercase;letter-spacing:.06em}}
.page{{position:absolute;inset:40px;border:2px solid #1A1A14}}
.left{{position:absolute;left:48px;top:44px;width:540px}}
.brand{{display:flex;align-items:center;gap:14px;font-size:44px}}
.brand span{{padding-top:6px}}
.label{{font-size:20px;letter-spacing:.14em;margin:44px 0 0}}
.stat{{font-size:178px;line-height:.9;margin:14px 0 0;letter-spacing:-.01em}}
.stat small{{font-size:64px;letter-spacing:.04em}}
.sub{{font-size:27px;line-height:1.25;margin:20px 0 0;max-width:500px}}
.map{{position:absolute;right:48px;top:30px;width:{W}px;height:{H}px;border:2px solid #1A1A14;overflow:hidden}}
.map svg{{display:block}}
.grid line{{stroke:#4A4410;stroke-opacity:.45;stroke-width:1}}
.fries text{{font-size:22px;text-anchor:middle;font-family:"Apple Color Emoji"}}
.tag{{position:absolute;left:12px;top:10px;font-size:18px}}
.scale{{position:absolute;left:12px;bottom:10px;font-size:14px;letter-spacing:.1em}}
.scale div{{width:{step:.1f}px;height:6px;border:1.5px solid #1A1A14;border-top:0;margin-bottom:4px}}
</style></head><body><div class="page">
<div class="left">
  <div class="brand"><svg width="46" height="46" viewBox="200 260 624 504"><path fill="#1A1A14" d="M255 483a257 200 0 0 1 515 0z"/><rect x="226" y="526" width="572" height="85" rx="42.5" fill="#1A1A14"/><path fill="#1A1A14" d="M255 655h515v30a55 55 0 0 1-55 55H310a55 55 0 0 1-55-55z"/></svg><span class="cond">M<span style="text-transform:none">c</span>Farthest</span></div>
  <p class="label cond">Furthest from fries in the lower 48</p>
  <p class="stat cond">{miles}<small> MI</small></p>
  <p class="sub">Compete for who spends the most time furthest from McDonald’s.</p>
</div>
<div class="map"><svg width="{W}" height="{H}">
  <g class="grid">{grid}</g>
  <g class="fries">{fries}</g>
  <line x1="{mx}" y1="{my}" x2="{ex:.1f}" y2="{ey:.1f}" stroke="#1A1A14" stroke-width="2" stroke-dasharray="9 7"/>
  <circle cx="{nx:.1f}" cy="{ny:.1f}" r="{R}" fill="none" stroke="#1A1A14" stroke-width="2"/>
  <line x1="{mx-18}" y1="{my}" x2="{mx+18}" y2="{my}" stroke="#1A1A14" stroke-width="2"/>
  <line x1="{mx}" y1="{my-18}" x2="{mx}" y2="{my+18}" stroke="#1A1A14" stroke-width="2"/>
  <rect x="{mx-6}" y="{my-6}" width="12" height="12" fill="#EED202" stroke="#1A1A14" stroke-width="2"/>
</svg><div class="tag cond">N</div><div class="scale cond"><div></div>50 mi</div></div>
</div></body></html>'''

with tempfile.TemporaryDirectory() as d:
    page = os.path.join(d, 'og.html')
    open(page, 'w').write(html)
    out = os.path.abspath(os.path.join(ROOT, 'web/og-beta.png'))
    subprocess.run([CHROME, '--headless=new', '--hide-scrollbars', '--force-device-scale-factor=1',
                    '--window-size=1200,630', f'--screenshot={out}', 'file://' + page],
                   check=True, capture_output=True)
print('wrote web/og-beta.png;', len(marks), 'marks; nearest', round(dist(near), 1), 'mi')
