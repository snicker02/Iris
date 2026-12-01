#!/usr/bin/env python3
"""Iris — build the openly licensed collections in packs/ from their published sources.

    python3 -m pip install cmap numpy        # the scientific colormaps (cmap bundles every set below)
    python3 tools/build-open-packs.py <uiGradients gradients.json> <webgradients.css>
    node tools/build-packs.mjs               # then: cross-pack duplicate pass + packs/index.json

Sources and licences (credited in README.md):
  * Scientific colour maps — Fabio Crameri, MIT                       → packs/sci-crameri.json
  * cmocean — Kristen M. Thyng, MIT                                    → packs/sci-cmocean.json
  * Colorcet / CET maps — Peter Kovesi, CC BY 4.0                       → packs/sci-colorcet.json
  * CMasher — Ellert van der Velden, BSD-3-Clause                       → packs/sci-cmasher.json
  * More scientific maps (Paul Tol, matplotlib, seaborn, BIDS, Turbo, gnuplot, Yorick, VisPy, ImageJ,
    ParaView, napari, Chris LUTs, cubehelix, cividis, cmap) — BSD / MIT / CC0 / Apache / gnuplot licence
                                                                         → packs/sci-more.json
  * uiGradients — github.com/ghosh/uiGradients, MIT                     → packs/uigradients.json
  * WebGradients — itmeo, github.com/itmeo/webgradients, MIT           → packs/webgradients.json

Left out: ColorBrewer (already in the Visions of Chaos design palettes), MATLAB and Tableau (licence unknown),
categorical sets (separate swatches, not gradients), discrete/stepped variants, and the ten WebGradients that
are built from blend modes or radial layers (they are not a single gradient).

Every gradient is stored as 256 sRGB colours, the same form as the other packs.
"""
import base64, json, re, sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'packs'

def b64(rgb):   # rgb: 256 × (r, g, b) ints
    return base64.b64encode(bytes(v for c in rgb for v in c)).decode()

def ramp(stops):   # stops: [(pos 0..1, (r, g, b) 0..255)], linear in sRGB like CSS
    stops = sorted(stops, key=lambda s: s[0])
    out = []
    for i in range(256):
        t = i / 255
        if t <= stops[0][0]: out.append(stops[0][1]); continue
        if t >= stops[-1][0]: out.append(stops[-1][1]); continue
        k = 1
        while stops[k][0] < t: k += 1
        (p0, a), (p1, b) = stops[k - 1], stops[k]
        f = 0 if p1 - p0 < 1e-9 else (t - p0) / (p1 - p0)
        out.append(tuple(round(a[j] + (b[j] - a[j]) * f) for j in range(3)))
    return out

def hexrgb(h):
    h = h.lstrip('#')
    if len(h) == 3: h = ''.join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def pack(slug, name, author, items):
    seen, out = set(), []
    for nm, rgb in items:
        n, k = nm, 2
        while n.lower() in seen: n, k = f'{nm} ({k})', k + 1
        seen.add(n.lower()); out.append([n, b64(rgb)])
    (OUT / f'{slug}.json').write_text(json.dumps({'slug': slug, 'name': name, 'author': author, 'items': out}, separators=(',', ':')))
    print(f'{slug}: {len(out)}')

# ── scientific colormaps (via cmap) ──
def scientific():
    import cmap
    from cmap import Colormap
    cat = cmap.Catalog()
    skip_ns = {'colorbrewer', 'matlab', 'tableau', 'glasbey', 'ibm', 'observable', 'okabeito', 'petroff'}
    groups = {k: [] for k in ('crameri', 'cmocean', 'colorcet', 'cmasher', 'more')}
    for key in sorted(cat.unique_keys(normalized_names=False, prefer_short_names=False), key=str.lower):
        it = cat[key]
        if it.namespace in skip_ns or it.category == 'qualitative' or str(it.interpolation) == 'False': continue
        if 'discrete' in it.name.lower(): continue
        import numpy as np
        lut = np.asarray(Colormap(key)(np.linspace(0, 1, 256)))   # exactly 256 samples (lut(256) can return 257)
        assert lut.shape[0] == 256, key
        rgb = [tuple(int(round(max(0, min(1, float(c))) * 255)) for c in px[:3]) for px in lut]
        if it.namespace == 'colorcet':
            # CET code plus its friendly alias when it has one ("fire (CET-L3)")
            code = it.name.upper().replace('CET_', 'CET-')
            nice = [a.split(':')[-1] for a in (it.aliases or []) if re.fullmatch(r'(colorcet:)?[a-z]+[0-9]?', a) and not re.fullmatch(r'(colorcet:)?[clrdi]\d*', a)]
            nm = f'{nice[0]} ({code})' if nice else code
        else:
            nm = it.name
        g = it.namespace if it.namespace in groups else 'more'
        groups[g].append((nm if g != 'more' else f'{it.namespace} · {nm}', rgb))
    pack('sci-crameri', 'Scientific Colour Maps', 'Fabio Crameri', groups['crameri'])
    pack('sci-cmocean', 'cmocean', 'Kristen M. Thyng', groups['cmocean'])
    pack('sci-colorcet', 'Colorcet (CET)', 'Peter Kovesi', groups['colorcet'])
    pack('sci-cmasher', 'CMasher', 'Ellert van der Velden', groups['cmasher'])
    pack('sci-more', 'More scientific maps', 'Open-source plotting', groups['more'])

# ── uiGradients: evenly spaced colours ──
def uigradients(path):
    d = json.loads(Path(path).read_text())
    items = []
    for g in d:
        cols = [hexrgb(c) for c in g['colors']]
        if len(cols) < 2: continue
        items.append((g['name'].strip(), ramp([(i / (len(cols) - 1), c) for i, c in enumerate(cols)])))
    pack('uigradients', 'uiGradients', 'uiGradients community', items)

# ── WebGradients: single linear-gradient rules only ──
def webgradients(path):
    css = Path(path).read_text()
    items, skipped = [], []
    for m in re.finditer(r'/\*\s*\d+\s+(.+?)\s*\*/\s*\.[\w-]+\s*\{(.*?)\}', css, re.S):
        title, body = m.group(1), m.group(2)
        if 'blend-mode' in body or 'radial-gradient' in body or body.count('linear-gradient') != 1:
            skipped.append(title); continue
        inner = re.search(r'linear-gradient\((.*)\)', body, re.S).group(1)
        parts = [p.strip() for p in re.split(r',(?![^(]*\))', inner)]
        if re.match(r'^(to |-?[\d.]+deg)', parts[0]): parts = parts[1:]
        stops = []
        for p in parts:
            cm = re.match(r'(#[0-9a-fA-F]{3,6}|rgba?\([^)]*\))\s*([\d.]+%)?', p)
            if not cm: continue
            c = cm.group(1)
            rgb = hexrgb(c) if c.startswith('#') else tuple(int(float(v)) for v in re.findall(r'[\d.]+', c)[:3])
            stops.append([None if not cm.group(2) else float(cm.group(2)[:-1]) / 100, rgb])
        if len(stops) < 2: skipped.append(title); continue
        if stops[0][0] is None: stops[0][0] = 0
        if stops[-1][0] is None: stops[-1][0] = 1
        for i, s in enumerate(stops):   # CSS: unpositioned stops share the gap evenly
            if s[0] is None:
                j = i
                while stops[j][0] is None: j += 1
                s[0] = stops[i - 1][0] + (stops[j][0] - stops[i - 1][0]) / (j - i + 1)
        items.append((title, ramp([tuple(s) for s in stops])))
    pack('webgradients', 'WebGradients', 'itmeo', items)
    print('  skipped (layered / blend modes):', ', '.join(skipped))

if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    scientific(); uigradients(sys.argv[1]); webgradients(sys.argv[2])
