#!/usr/bin/env python3
"""Builds web/og-beta.png, the link preview for getmcfarthest.com/beta (the Invite a friend link).

Field Notes look (Decision #27), centered: the 119.8 MI stat, the splash page header's
You --- dashed line --- burger diagram, and the "compete" line. Renders with headless Chrome.
Run: python3 scripts/make-og-beta.py
"""
import csv, os, subprocess, tempfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

with open(os.path.join(ROOT, 'points/public/top100_r50.csv')) as f:
    miles = next(csv.DictReader(f))['miles']

BURGER = ('<path fill="#1A1A14" d="M55 223a257 200 0 0 1 515 0z"/><rect x="26" y="266" width="572" height="85" rx="42.5" fill="#1A1A14"/>'
          '<path fill="#1A1A14" d="M55 395h515v30a55 55 0 0 1-55 55H110a55 55 0 0 1-55-55z"/>')

html = f'''<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;width:1200px;height:630px;background:#EED202;color:#1A1A14;overflow:hidden}}
.cond{{font-family:"DIN Condensed",sans-serif;font-weight:700;text-transform:uppercase;letter-spacing:.04em}}
.page{{position:absolute;inset:36px;border:2px solid #1A1A14;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}}
.stat{{font-size:190px;line-height:.85;margin:0;letter-spacing:-.01em;padding-top:18px}}
.stat small{{font-size:70px;letter-spacing:.04em}}
svg{{display:block;margin:26px 0 30px}}
h1{{font-size:58px;line-height:1.02;margin:0;max-width:920px;text-wrap:balance}}
</style></head><body><div class="page">
<p class="stat cond">{miles} <small>mi</small></p>
<svg width="820" height="106" viewBox="-20 0 640 82">
  <line x1="40" y1="34" x2="540" y2="34" stroke="#1A1A14" stroke-width="2" stroke-dasharray="8 8"/>
  <circle cx="32" cy="34" r="12" fill="#1A1A14"/>
  <text x="32" y="76" text-anchor="middle" class="cond" font-size="20" fill="#1A1A14">You</text>
  <g transform="translate(546 12) scale(.07)">{BURGER}</g>
  <text x="568" y="76" text-anchor="middle" class="cond" font-size="20" fill="#1A1A14">McDonald’s</text>
</svg>
<h1 class="cond">Compete for who spends the most time furthest from McDonald’s</h1>
</div></body></html>'''

with tempfile.TemporaryDirectory() as d:
    page = os.path.join(d, 'og.html')
    open(page, 'w').write(html)
    out = os.path.abspath(os.path.join(ROOT, 'web/og-beta.png'))
    subprocess.run([CHROME, '--headless=new', '--hide-scrollbars', '--force-device-scale-factor=1',
                    '--window-size=1200,630', f'--screenshot={out}', 'file://' + page],
                   check=True, capture_output=True)
print('wrote web/og-beta.png')
