// Iris — build the gradient collections in packs/ from source folders of .ugr / .gradient / .map files,
// plus a baked copy of the built-ins (so the shared picker in other apps can offer them).
//
//   node tools/build-packs.mjs <source-folder> [more folders…]   (rebuilds every pack found in them)
//   node tools/build-packs.mjs                                    (re-bakes iris-builtins, dedupes, rebuilds the index)
//   (the openly licensed packs — scientific maps, uiGradients, WebGradients — come from tools/build-open-packs.py)
//
// Each pack is JSON: { slug, name, author, items: [[name, base64 RGB×256], …] }
// packs/index.json lists every pack in packs/, so packs built from different folders on different days coexist.
//
// Fidelity: a .map with 256 colours is stored byte-for-byte (other lengths are resampled linearly); UltraFractal
// gradients (.ugr / .gradient / extensionless) are rasterised straight from their index/colour pairs (index 0..399,
// linear in sRGB, BGR colour ints) with no simplification.
//
// Duplicates: inside a collection, near-duplicates (max ΔE_OK < 0.006 over 64 samples) are dropped and a .ugr
// gradient whose name matches a .map is skipped (the .map holds all 256 colours). After building, a second pass
// runs across every pack on disk (see sameGradient): a gradient that already lives in a higher-priority pack is
// removed from the lower one. Author packs outrank the Visions of Chaos aggregate, so artists keep their own.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { bake } from '../engine/gradient.js';
import { srgbToOklab } from '../engine/color.js';
import { builtins } from '../engine/presets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packs');
fs.mkdirSync(OUT, { recursive: true });

const VOC = 'Visions of Chaos';
// Visions of Chaos palette library (one flat folder of .map files): split by family, by file name
const VOC_RULES = [
  [/^Flame \d/i, 'voc-flam3', 'Flam3 palettes'],
  [/^carr/i, 'voc-carr', 'Carr'],
  [/^Mineral/i, 'voc-minerals', 'Minerals'],
  [/^JACCO/i, 'voc-jacco', 'Jacco'],
  [/^(Perlin|Simplex)/i, 'voc-noise', 'Perlin & Simplex'],
  [/^MadFractalist/i, 'voc-madfractalist', 'MadFractalist'],
  [/^sgg/i, 'voc-sgg', 'SGG'],
  [/^jack's/i, 'voc-jacks', "Jack's"],
  [/^(design-seeds|colorschemer|colorbrewer|coolors|kuler)/i, 'voc-design', 'Design palettes'],
  [/^(sinpal|multiplesinpal)/i, 'voc-sine', 'Sine palettes'],
  [/^[0-9a-l]/i, 'voc-misc-a-l', 'Miscellany A–L'],
  [/./, 'voc-misc-m-z', 'Miscellany M–Z'],
];
const packNo = file => { const m = /pack\s*_?\s*(\d+)/i.exec(file); return m ? String(+m[1]) : null; };
// [test on the relative path, slug, display name, author, optional (file name, title) → display name]
// Folder-specific rules come first: generic words in file names ("crystal", "reds", "2014"…) must not pull a
// gradient from another artist's folder into one of Lea's packs.
const RULES = [
  [/cadmonia/i, 'cadmonia', "Cadmonia's Gradient Pack", 'Cadmonia'],
  [/giger|phraktalous/i, 'phraktalous-giger', 'H.R. Giger', 'Phraktalous'],
  [/andreas/i, 'andreas', 'Andreas', 'Andreas'],
  [/c[_-]?91/i, f => 'c91-pack-' + packNo(f), f => 'Gradient Pack ' + packNo(f), 'C-91', (f, t) => t],
  [/tatasz/i, f => 'tatasz-pack-' + packNo(f), f => 'Pack ' + packNo(f), 'Tatasz', (f, t) => `Pack ${packNo(f)} · ${t}`],
  [/alien crypt/i, 'rk-alien-crypt', 'Alien Crypt', 'RK'],
  [/gemstone/i, 'rk-gemstone', 'Gemstone', 'RK'],
  [/neon (brite|blends|glow|cloud)/i, 'rk-neon-brite', 'Neon Brite', 'RK'],
  [/janes/i, 'jane-jux', "Jane's Jux", 'Jane'],
  [/holographics/i, 'lea-holographics', 'Holographics', 'Lea Wiggins'],
  [/1 of a kind/i, 'lea-1-of-a-kind', '1 of a Kind', 'Lea Wiggins'],
  [/crystal/i, 'lea-crystal', 'Crystal', 'Lea Wiggins'],
  [/2014/, 'lea-2014', '2014', 'Lea Wiggins'],
  [/eyecandy/i, 'lea-eyecandy', 'Eyecandy', 'Lea Wiggins'],
  [/fave/i, 'lea-fave', 'Fave Gradients', 'Lea Wiggins'],
  [/glass/i, 'lea-glass', 'Glass', 'Lea Wiggins'],
  [/glitterato/i, 'lea-glitterato', 'Glitterato', 'Lea Wiggins'],
  [/kpt/i, 'lea-kpt', 'KPT', 'Lea Wiggins'],
  [/madiera|madeira/i, 'lea-madeira', 'Madeira', 'Lea Wiggins'],
  [/material/i, 'lea-material-girl', 'Material Girl', 'Lea Wiggins'],
  [/opals/i, 'lea-opals', 'Opals', 'Lea Wiggins'],
  [/pigments/i, 'lea-pigments', 'Pigments of Imagination', 'Lea Wiggins'],
  [/prizm/i, 'lea-prizm', 'Prizm', 'Lea Wiggins'],
  [/reds/i, 'lea-reds', 'Reds', 'Lea Wiggins'],
  [/saturated/i, 'lea-saturated', 'Saturated Multicolors', 'Lea Wiggins'],
  [/visual assault/i, 'lea-visual-assault', 'Visual Assault', 'Lea Wiggins'],
];
// original sources outrank collections that re-host them (the open scientific sets come before Visions of Chaos)
const AUTHOR_ORDER = ['Iris', 'Lea Wiggins', 'RK', 'Jane', 'Andreas', 'C-91', 'Cadmonia', 'Phraktalous', 'Tatasz',
  'Fabio Crameri', 'Kristen M. Thyng', 'Peter Kovesi', 'Ellert van der Velden', 'Open-source plotting', 'CARTO', 'itmeo', 'uiGradients community', 'Webkul', VOC, 'cpt-city'];   // cpt-city (an archive of everything) last
const rank = a => { const i = AUTHOR_ORDER.indexOf(a); return i < 0 ? 90 : i; };

function classify(rel) {
  const parts = rel.split(/[\\/]/), file = parts[parts.length - 1];
  if (parts.length === 2 && /^voc$/i.test(parts[0])) {
    const r = VOC_RULES.find(x => x[0].test(file));
    return { slug: r[1], name: r[2], author: VOC, title: (f, t) => t };
  }
  // a folder mixing two collections is decided by file name alone
  const key = rel.replace(/^[^\\/]*UGR files[^\\/]*[\\/]/i, '');
  const r = RULES.find(x => x[0].test(key));
  if (!r) return null;
  const val = v => (typeof v === 'function' ? v(file) : v);
  return { slug: val(r[1]), name: val(r[2]), author: r[3], title: r[4] || ((f, t) => t) };
}

// ── sources → 256 RGB bytes ──
function rgbFromMap(text) {
  const cols = [];
  text.split(/\r?\n/).forEach(l => { const m = l.match(/^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/); if (m) cols.push([+m[1], +m[2], +m[3]].map(x => Math.min(255, x))); });
  if (cols.length < 2) return null;
  const rgb = Buffer.alloc(768);
  for (let i = 0; i < 256; i++) {
    const x = cols.length === 256 ? i : i * (cols.length - 1) / 255, a = Math.floor(x), f = x - a, b = Math.min(cols.length - 1, a + 1);
    for (let k = 0; k < 3; k++) rgb[i * 3 + k] = Math.round(cols[a][k] + (cols[b][k] - cols[a][k]) * f);
  }
  return rgb;
}
// UltraFractal gradient file: one or more `name { gradient: title="…" index=i color=BGR … }` blocks
function gradientsFromUgr(text) {
  const out = [];
  const re = /([^{}]*?)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(text))) {
    const body = m[2];
    if (!/gradient:/i.test(body)) continue;
    const head = body.split(/opacity:/i)[0];
    const title = ((head.match(/title\s*=\s*"([^"]*)"/i) || [])[1] || m[1].trim().split(/\r?\n/).pop() || 'Untitled').trim();
    const pts = [];
    head.replace(/index\s*=\s*(-?\d+)\s+color\s*=\s*(\d+)/gi, (_, i, c) => { pts.push([+i, +c]); return ''; });
    if (!pts.length) continue;
    pts.sort((a, b) => a[0] - b[0]);
    const cols = pts.map(([i, c]) => [i / 399, c & 255, (c >> 8) & 255, (c >> 16) & 255]);
    const rgb = Buffer.alloc(768);
    let j = 0;
    for (let k = 0; k < 256; k++) {
      const t = k / 255;
      while (j < cols.length - 2 && t > cols[j + 1][0]) j++;
      const a = cols[j], b = cols[Math.min(cols.length - 1, j + 1)];
      const u = t <= a[0] ? 0 : t >= b[0] ? 1 : (t - a[0]) / Math.max(1e-9, b[0] - a[0]);
      for (let c = 0; c < 3; c++) rgb[k * 3 + c] = Math.round(a[c + 1] + (b[c + 1] - a[c + 1]) * u);
    }
    out.push([title, rgb]);
  }
  return out;
}
const rgbFromGradient = g => {
  const b = bake(g, 256), rgb = Buffer.alloc(768);
  for (let i = 0; i < 256; i++) { rgb[i * 3] = b[i * 4]; rgb[i * 3 + 1] = b[i * 4 + 1]; rgb[i * 3 + 2] = b[i * 4 + 2]; }
  return rgb;
};
const labs = rgb => {
  const out = [];
  for (let i = 0; i < 64; i++) { const k = Math.round(i * 255 / 63) * 3; out.push(srgbToOklab([rgb[k] / 255, rgb[k + 1] / 255, rgb[k + 2] / 255])); }
  return out;
};
const maxDiff = (a, b) => { let m = 0; for (let i = 0; i < 64 && m < 0.006; i++) m = Math.max(m, Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1], a[i][2] - b[i][2])); return m; };
// Cross-pack test is looser than the in-pack one: the same gradient converted by another tool (e.g. a .ugr re-saved
// as a .map by Visions of Chaos) lands sharp band edges a sample apart, so its peak ΔE can reach ~0.055 while the
// average stays below 0.01. Measured on this library: true copies average ≤ 0.0096, the closest *different*
// gradients average ≥ 0.16, and no two different artists' gradients come within 0.06 peak.
function sameGradient(A, B) {
  let mx = 0, sum = 0;
  for (let i = 0; i < 64; i++) {
    const e = Math.hypot(A[i][0] - B[i][0], A[i][1] - B[i][1], A[i][2] - B[i][2]);
    if (e > 0.08) return false;
    mx = Math.max(mx, e); sum += e;
  }
  return sum / 64 < 0.012;
}
// bucket by mean lightness (copies differ by < 0.012 on average, so neighbouring buckets cover every match)
const meanL = L => L.reduce((a, x) => a + x[0], 0) / L.length;
const bucketOf = L => Math.floor(meanL(L) / 0.02);
const cleanName = s => String(s).replace(/\.(map|ugr|gradient)$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const isGradientFile = (name, full) => /\.(map|ugr|gradient)$/i.test(name) || (!/\.[a-z0-9]{1,5}$/i.test(name) && /gradient:\s*[\s\S]*index\s*=/.test(fs.readFileSync(full, 'latin1').slice(0, 4000)));

function writePack(p) { fs.writeFileSync(path.join(OUT, p.slug + '.json'), JSON.stringify({ slug: p.slug, name: p.name, author: p.author, items: p.items })); }

// ── build from sources ──
for (const src of process.argv.slice(2)) {
  const files = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }))
    .forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (isGradientFile(e.name, p)) files.push(p); });
  walk(src);
  // .map files first so their full-resolution colours and clean names win over the same gradient inside a .ugr
  files.sort((a, b) => (/\.map$/i.test(b) ? 1 : 0) - (/\.map$/i.test(a) ? 1 : 0));
  const packs = new Map();
  let total = 0, dropped = 0;
  for (const f of files) {
    const rel = path.relative(src, f);
    const cls = classify(rel);
    if (!cls) { console.warn('no collection for', rel); continue; }
    if (!packs.has(cls.slug)) packs.set(cls.slug, { slug: cls.slug, name: cls.name, author: cls.author, items: [], labs: [], names: new Set(), mapNames: new Set() });
    const p = packs.get(cls.slug);
    const text = fs.readFileSync(f, 'latin1');
    const isMap = /\.map$/i.test(f);
    let entries;
    if (isMap) {
      const rgb = rgbFromMap(text);
      entries = rgb ? [[path.basename(f), rgb]] : [];
    } else entries = gradientsFromUgr(text);
    if (!entries.length) { console.warn('skip', rel, '(no gradients)'); continue; }
    for (const [raw, rgb] of entries) {
      total++;
      const nm = cleanName(cls.title(path.basename(f), cleanName(raw)));
      const L = labs(rgb);
      if ((!isMap && p.mapNames.has(nm.toLowerCase())) || p.labs.some(x => maxDiff(x, L) < 0.006)) { dropped++; continue; }
      let n = nm, k = 2;
      while (p.names.has(n.toLowerCase())) n = `${nm} (${k++})`;
      p.names.add(n.toLowerCase());
      if (isMap) p.mapNames.add(nm.toLowerCase());
      p.items.push([n, rgb.toString('base64')]); p.labs.push(L);
    }
  }
  for (const p of packs.values()) writePack(p);
  console.log(`${src}: ${total} gradients read, ${dropped} duplicates inside their collection dropped, ${total - dropped} kept in ${packs.size} packs`);
}

// ── built-ins, baked (kept in sync by tests/test.mjs) ──
const bi = builtins();
writePack({ slug: 'iris-builtins', name: 'Iris built-ins', author: 'Iris', items: bi.map(g => [g.name, rgbFromGradient(g).toString('base64'), g.category]) });

// ── cross-pack duplicate pass over everything on disk ──
const all = fs.readdirSync(OUT).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')))
  .filter(p => p.slug !== 'iris-builtins')
  .sort((a, b) => rank(a.author) - rank(b.author) || a.slug.localeCompare(b.slug));
const seen = new Map();   // bucket → [{ L, where }]
const removed = {};
for (const p of all) {
  const keep = [];
  for (const it of p.items) {
    const L = labs(Buffer.from(it[1], 'base64')), key = bucketOf(L);
    let hit = null;
    for (let b = key - 1; b <= key + 1 && !hit; b++) hit = (seen.get(b) || []).find(x => x.slug !== p.slug && sameGradient(x.L, L));
    if (hit) { removed[p.slug] = (removed[p.slug] || 0) + 1; (removed[p.slug + ':by'] = removed[p.slug + ':by'] || new Set()).add(hit.where); continue; }
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key).push({ L, slug: p.slug, where: `${p.author} · ${p.name}` });
    keep.push(it);
  }
  if (keep.length !== p.items.length) { p.items = keep; writePack(p); }
}
Object.keys(removed).filter(k => !k.endsWith(':by')).forEach(k => console.log(`cross-pack duplicates removed from ${k}: ${removed[k]} (already in ${[...removed[k + ':by']].join(', ')})`));
all.filter(p => !p.items.length).forEach(p => { fs.unlinkSync(path.join(OUT, p.slug + '.json')); console.log('empty pack removed:', p.slug); });

// ── index: every pack in packs/ ──
const index = fs.readdirSync(OUT).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => {
  const p = JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8'));
  return { slug: p.slug, name: p.name, author: p.author, count: p.items.length, bytes: fs.statSync(path.join(OUT, f)).size };
}).sort((a, b) => rank(a.author) - rank(b.author) || a.author.localeCompare(b.author) || a.name.localeCompare(b.name, 'en', { numeric: true }));
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ v: 1, packs: index }, null, 1));
console.log(index.map(p => `${p.author} · ${p.name}: ${p.count} (${(p.bytes / 1024).toFixed(0)} KB)`).join('\n'));
console.log('total', index.reduce((a, p) => a + p.count, 0), 'gradients,', (index.reduce((a, p) => a + p.bytes, 0) / 1048576).toFixed(2), 'MB');
