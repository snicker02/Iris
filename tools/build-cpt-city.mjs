// Iris — build packs from the cpt-city archive (J.J. Green, https://phillips.shef.ac.uk/pub/cpt-city/).
//
//   node tools/build-cpt-city.mjs <unzipped cpt-city-ggr-x.y.z folder>
//   node tools/build-packs.mjs            # then: cross-pack duplicate pass + packs/index.json
//
// cpt-city gradients belong to their authors; every folder carries a COPYING.yaml with the licence. Only folders
// whose licence allows redistribution are used (free to use, public domain, CC0, CC BY, CC BY-SA, MIT, BSD,
// Apache, GPL / LGPL, open government licences, attribution / credit requested). Left out:
//   - Creative Commons NonCommercial folders (incompatible with Iris's MIT licence)
//   - ESRI's set (patent prohibition and US export restrictions)
//   - the Fractint maps (their terms bar use in commercial fractal programs)
// Collections with 40 or more gradients get their own pack, named after the author; everything else (mostly
// scientific and cartographic schemes) goes into one pack with the author in each gradient's name.
// CREDITS-cpt-city.md lists every folder used, with its authors, licence and source.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { importText } from '../engine/formats.js';
import { bake } from '../engine/gradient.js';
import { srgbToOklab } from '../engine/color.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packs');
const SRC = process.argv[2];
if (!SRC) { console.error('usage: node tools/build-cpt-city.mjs <cpt-city-ggr folder>'); process.exit(1); }

const EXCLUDE = /noncommercial|disclaimer, patent|exclusions for fractal/i;
const OWN_PACK = 40;
// scientific / cartographic folders share one pack, whatever their size
const SCIENCE = new Set(('arendal bgs cb cividis cl cmocean dca dg ds9 erj esdb fc fg fme gist gmt grass h5 heine ibcao ibcso idv ' +
  'imagej jmn km kst mby mjf mpl ncdc ncl ngdc njgs nsa oc os pk pm saga ssz td tp ukmo vh wesson wkp').split(' '));

// minimal reader for the COPYING.yaml layout cpt-city uses (author list, licence.informal, licence.text.href)
function readCopying(file) {
  const t = fs.readFileSync(file, 'utf8');
  const authors = [...t.matchAll(/^\s*-?\s*name:\s*(.+)$/gm)].map(m => m[1].trim().replace(/^['"]|['"]$/g, ''));
  const informal = ((t.match(/^\s*informal:\s*(.+)$/m) || [])[1] || '?').trim().replace(/^['"]|['"]$/g, '');
  const lic = t.slice(t.indexOf('licence:'));
  const href = ((lic.match(/href:\s*(\S+)/) || [])[1] || '');
  return { authors, informal, href };
}

const folders = new Map();   // folder rel path → copying
const walk = d => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === 'COPYING.yaml') folders.set(path.relative(SRC, d), readCopying(p));
  }
};
walk(SRC);
const copyingFor = rel => { let d = path.dirname(rel); while (d && d !== '.') { if (folders.has(d)) return [d, folders.get(d)]; d = path.dirname(d); } return [null, null]; };

const ggrs = [];
const walk2 = d => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
  .forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk2(p); else if (e.name.endsWith('.ggr')) ggrs.push(path.relative(SRC, p)); });
walk2(SRC);

const labs = rgb => { const o = []; for (let i = 0; i < 64; i++) { const k = Math.round(i * 255 / 63) * 3; o.push(srgbToOklab([rgb[k] / 255, rgb[k + 1] / 255, rgb[k + 2] / 255])); } return o; };
const maxDiff = (a, b) => { let m = 0; for (let i = 0; i < 64 && m < 0.006; i++) m = Math.max(m, Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1], a[i][2] - b[i][2])); return m; };

// group usable gradients by top-level folder
const tops = new Map();
let excluded = 0, unreadable = 0;
for (const rel of ggrs) {
  const [cdir, cp] = copyingFor(rel);
  if (!cp || EXCLUDE.test(cp.informal)) { excluded++; continue; }
  const top = rel.split(path.sep)[0];
  if (!tops.has(top)) tops.set(top, { files: [], used: new Map() });
  const t = tops.get(top);
  t.files.push({ rel, cp });
  t.used.set(cdir, cp);
}

const packs = [];
const misc = { slug: 'cpt-misc', name: 'Miscellany', items: [], L: [], names: new Set() };
const science = { slug: 'cpt-science', name: 'Science & maps', items: [], L: [], names: new Set() };
const packOf = (top, n) => SCIENCE.has(top) ? 'science' : n >= OWN_PACK ? 'own' : 'misc';
for (const [top, t] of [...tops].sort((a, b) => b[1].files.length - a[1].files.length || a[0].localeCompare(b[0]))) {
  const first = { ggr: 'GIMP gradients' }[top] || t.files[0].cp.authors[0] || top;
  const kind = packOf(top, t.files.length), own = kind === 'own';
  const p = own ? { slug: 'cpt-' + top.toLowerCase(), name: first, items: [], L: [], names: new Set() } : kind === 'science' ? science : misc;
  for (const { rel } of t.files) {
    let g;
    try { g = importText(fs.readFileSync(path.join(SRC, rel), 'utf8'), path.basename(rel))[0]; } catch (e) { unreadable++; continue; }
    const b = bake(g, 256), rgb = new Uint8Array(768);
    for (let i = 0; i < 256; i++) { rgb[i * 3] = b[i * 4]; rgb[i * 3 + 1] = b[i * 4 + 1]; rgb[i * 3 + 2] = b[i * 4 + 2]; }
    const L = labs(rgb);
    if (p.L.some(x => maxDiff(x, L) < 0.006)) continue;   // same gradient twice in the archive
    // name: the gradient's own name, plus the sub-folder when it adds context; misc pack also names the author
    const sub = path.dirname(rel).split(path.sep).slice(1).join(' / ');
    let nm = (g.name || path.basename(rel, '.ggr')).replace(/_/g, ' ').trim();
    if (sub && !nm.toLowerCase().includes(sub.toLowerCase())) nm = `${sub} · ${nm}`;
    if (!own) nm = `${first} · ${nm}`;
    let n = nm, k = 2;
    while (p.names.has(n.toLowerCase())) n = `${nm} (${k++})`;
    p.names.add(n.toLowerCase());
    p.items.push([n, Buffer.from(rgb).toString('base64')]); p.L.push(L);
  }
  if (own) packs.push(p);
}
packs.push(science, misc);

for (const p of packs) fs.writeFileSync(path.join(OUT, p.slug + '.json'), JSON.stringify({ slug: p.slug, name: p.name, author: 'cpt-city', items: p.items }));
console.log(packs.map(p => `${p.slug}: ${p.items.length}`).join('\n'));
console.log(`${ggrs.length} gradients in the archive; ${excluded} left out for licence; ${unreadable} unreadable`);

// credits
const lines = ['# cpt-city collections in Iris', '',
  'These packs come from **cpt-city**, the colour-gradient archive maintained by J.J. Green',
  '(<https://phillips.shef.ac.uk/pub/cpt-city/>), version ' + (path.basename(SRC).match(/\d+\.\d+\.\d+/) || ['?'])[0] + '.',
  'Every gradient remains the work of its author and keeps its licence, listed below per folder.',
  'Folders under Creative Commons NonCommercial licences, ESRI\'s set (patent / export terms) and the Fractint maps',
  '(no use in commercial fractal programs) are not included.', '',
  '| Iris pack | cpt-city folder | Authors | Licence |', '|---|---|---|---|'];
for (const [top, t] of [...tops].sort((a, b) => a[0].localeCompare(b[0]))) {
  const kind = packOf(top, t.files.length), pk = kind === 'own' ? ({ ggr: 'GIMP gradients' }[top] || t.files[0].cp.authors[0] || top) : kind === 'science' ? science.name : misc.name;
  for (const [dir, cp] of [...t.used].sort((a, b) => a[0].localeCompare(b[0]))) {
    const lic = cp.href ? `[${cp.informal}](${cp.href})` : cp.informal;
    lines.push(`| ${pk} | [${dir}](https://phillips.shef.ac.uk/pub/cpt-city/${dir.split(path.sep).join('/')}/) | ${cp.authors.join(', ').replace(/\|/g, '/')} | ${lic.replace(/\|/g, '/')} |`);
  }
}
fs.writeFileSync(path.join(ROOT, 'CREDITS-cpt-city.md'), lines.join('\n') + '\n');
console.log('wrote CREDITS-cpt-city.md');
