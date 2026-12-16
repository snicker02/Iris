// node tests/test.mjs — engine + format round-trip checks (no DOM)
import * as C from '../engine/color.js';
import * as G from '../engine/gradient.js';
import * as A from '../engine/analysis.js';
import * as F from '../engine/formats.js';
import * as B from '../engine/binformats.js';
import * as SIM from '../engine/similar.js';
import { Flame, FlameAccum } from '../ui/flame.js';
import { GENERATORS, defaults, fromImage } from '../engine/generators.js';
import { builtins } from '../engine/presets.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.error('FAIL:', msg); } };
const near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;
const nearC = (a, b, e = 2 / 255) => a.every((x, i) => Math.abs(x - b[i]) <= e);

// colour round trips
for (let i = 0; i < 500; i++) {
  const c = [Math.random(), Math.random(), Math.random()];
  ok(nearC(C.oklabToSrgb(C.srgbToOklab(c)), c, 1e-5), 'oklab round trip ' + c);
  ok(nearC(C.hslToRgb(C.rgbToHsl(c)), c, 1e-6), 'hsl round trip');
}
const w = C.srgbToOklab([1, 1, 1]);
ok(near(w[0], 1, 1e-4) && near(w[1], 0, 1e-4) && near(w[2], 0, 1e-4), 'white = L1 a0 b0');
ok(C.inGamut(C.oklchToSrgb([0.7, 0.4, 150])), 'gamut map lands in gamut');
ok(nearC(C.parseColor('oklch(62.8% 0.2577 29.23)').c, [1, 0, 0], 3 / 255), 'css oklch red');
ok(nearC(C.parseColor('rgb(255 0 128 / 50%)').c, [1, 0, 128 / 255]) && near(C.parseColor('rgb(255 0 128 / 50%)').a, 0.5), 'css rgb slash alpha');
ok(near(C.contrastRatio([0, 0, 0], [1, 1, 1]), 21, 1e-6), 'contrast 21:1');
const bb = C.blackbodyLinear(6504);
ok(Math.abs(bb[0] - bb[2]) < 0.08 && Math.abs(bb[1] - 1) < 0.05, 'D65-ish blackbody near white ' + bb.map(x => x.toFixed(3)));

// interpolation
const bw = G.makeGradient([G.stop(0, [0, 0, 0]), G.stop(1, [1, 1, 1])], { space: 'srgb' });
ok(nearC(G.sample(bw, 0.5).slice(0, 3), [0.5, 0.5, 0.5], 1e-9), 'srgb midpoint');
const bwl = G.makeGradient([G.stop(0, [0, 0, 0]), G.stop(1, [1, 1, 1])], { space: 'oklab' });
ok(near(C.srgbToOklab(G.sample(bwl, 0.5))[0], 0.5, 1e-4), 'oklab midpoint L = 0.5');
const mid = G.makeGradient([G.stop(0, [0, 0, 0], 1, 0.25), G.stop(1, [1, 1, 1])], { space: 'srgb' });
ok(near(G.sample(mid, 0.25)[0], 0.5, 1e-9), 'midpoint bias puts 50% at m');
const hard = G.makeGradient([G.stop(0, [1, 0, 0]), G.stop(0.5, [1, 0, 0]), G.stop(0.5, [0, 0, 1]), G.stop(1, [0, 0, 1])], { space: 'oklab', interp: 'spline' });
ok(nearC(G.sample(hard, 0.49).slice(0, 3), [1, 0, 0]) && nearC(G.sample(hard, 0.51).slice(0, 3), [0, 0, 1]), 'hard edge survives spline');
const rb = G.makeGradient([G.stop(0, [1, 0, 0]), G.stop(1, [1, 0, 0])], { space: 'oklch', hue: 'longer' });
const hMid = C.srgbToOklch(G.sample(rb, 0.5))[2];
ok(Math.abs(((hMid - C.srgbToOklch([1, 0, 0])[2]) % 360 + 360) % 360 - 180) < 20, 'longer hue on identical stops = full turn ' + hMid);
const sp = G.makeGradient([G.stop(0, [0, 0, 0]), G.stop(0.3, [1, 0, 0]), G.stop(0.6, [1, 1, 0]), G.stop(1, [1, 1, 1])], { interp: 'spline' });
let monoL = true, pL = -1;
for (let i = 0; i <= 200; i++) { const L = C.srgbToOklab(G.sample(sp, i / 200))[0]; if (L < pL - 1e-6) monoL = false; pL = L; }
ok(monoL, 'monotone spline does not overshoot lightness');
const fade = G.makeGradient([G.stop(0, [1, 0, 0], 1), G.stop(1, [1, 0, 0], 0)], { space: 'srgb' });
ok(nearC(G.sample(fade, 0.5).slice(0, 3), [1, 0, 0], 1e-6) && near(G.sample(fade, 0.5)[3], 0.5), 'premultiplied fade keeps colour');
const bands = Object.assign(G.clone(bw), { bands: 4 });
ok(near(G.sample(bands, 0.1)[0], G.sample(bw, 0.125)[0], 1e-9), 'posterize bands');
ok(G.bake(bw, 256).length === 1024, 'bake size');

// ops
const r = G.reverse(mid);
ok(near(G.sample(r, 0.75)[0], 0.5, 1e-9), 'reverse keeps midpoint mirrored');
ok(G.mirror(bw).stops.length === 3 && near(G.sample(G.mirror(bw), 0.5)[0], 1, 1e-9), 'mirror');
const ev = A.evenOutResample(G.makeGradient([G.stop(0, [0, 0, 0]), G.stop(0.9, [0.1, 0.1, 0.1]), G.stop(1, [1, 1, 1])]), 32);
ok(A.stats(ev).uniformity > 0.9, 'even out → uniform, got ' + A.stats(ev).uniformity.toFixed(3));
const viri = builtins().find(g => g.name === 'Viridis');
ok(A.stats(viri).monotonic === 'rising', 'viridis monotone');
const simp = A.simplify(G.resample(viri, 64), 0.01);
ok(simp.stops.length < 20, 'simplify reduces stops: ' + simp.stops.length);
let maxErr = 0;
for (let i = 0; i <= 100; i++) maxErr = Math.max(maxErr, C.deltaE(G.sample(simp, i / 100), G.sample(viri, i / 100)));
ok(maxErr < 0.02, 'simplify within tolerance ' + maxErr.toFixed(4));

// cosine fit recovers exact parameters
const cos = GENERATORS.find(g => g.id === 'cosine');
const P = defaults(cos);
const cg = cos.make(P);
const fit = A.fitCosine(cg);
ok(fit.rms < 0.01, 'cosine fit rms ' + fit.rms.toFixed(4));

// all generators produce valid gradients for defaults + randoms
GENERATORS.forEach(gen => {
  const rr = C.rng(7);
  [defaults(gen), gen.random(rr), gen.random(rr)].forEach(p => {
    const g = gen.make(Object.assign(defaults(gen), p), 42);
    const okStops = g.stops.length >= 2 && g.stops.every(s => s.c.every(x => x >= 0 && x <= 1 && isFinite(x)));
    ok(okStops, 'generator ' + gen.id);
  });
});

// ── extra generators (2.1.0) ──
{
  const gen = id => GENERATORS.find(g => g.id === id);
  const mk = (id, over, seed = 5, ctx) => gen(id).make(Object.assign(defaults(gen(id)), over || {}), seed, ctx);
  const at = (g, t) => G.sample(g, t);
  ['thinfilm', 'emission', 'sky', 'water', 'banded', 'metal', 'noise', 'material'].forEach(id => ok(!!gen(id) && !!gen(id).group, 'extra generator ' + id));
  // every select option of every extra generator makes a valid gradient
  ['thinfilm', 'emission', 'sky', 'water', 'banded', 'metal', 'material'].forEach(id => {
    gen(id).params.filter(p => p.type === 'select').forEach(p => p.options.forEach(o => {
      const g = mk(id, { [p.key]: o });
      ok(g.stops.length >= 2 && g.stops.every(s => s.c.every(x => x >= 0 && x <= 1 && isFinite(x))), `${id} ${p.key}=${o}`);
    }));
  });
  const soap = mk('thinfilm', { film: 'Soap bubble', d0: 0, d1: 900 });
  ok(Math.max(...at(soap, 0).slice(0, 3)) < 0.05, 'thin soap film is black at zero thickness');
  ok(C.deltaE(at(soap, 0.3), at(soap, 0.5)) > 0.1, 'thin film shows interference colours');
  const hyd = mk('emission', { el: 'Hydrogen', w0: 380, w1: 720, glow: 0, bg: 0 });
  let best = 0, bt = 0;
  for (let i = 0; i <= 680; i++) { const t = i / 680, c = at(hyd, t), y = C.luminance(c.slice(0, 3)); if (y > best) { best = y; bt = t; } }
  ok(Math.abs(380 + 340 * bt - 656.3) < 4 && at(hyd, bt)[0] > at(hyd, bt)[2], 'hydrogen brightest line is H-alpha red at ' + (380 + 340 * bt).toFixed(1));
  const sky = mk('sky', { view: 'Sky: horizon → zenith', sun: 45, az: 180 });
  ok(at(sky, 1)[2] > at(sky, 1)[0] + 0.1, 'zenith sky is blue');
  const sun = mk('sky', { view: 'Sun disc: noon → sunset' });
  ok(at(sun, 0.92)[0] > at(sun, 0.92)[2] + 0.1, 'low sun is reddened');
  const wat = mk('water', { type: 'Tropical clear', bottom: 'White sand', depth: 30, dark: false });
  ok(at(wat, 1)[2] > at(wat, 1)[0] + 0.2, 'deep clear water is blue');
  const base = G.makeGradient([G.stop(0, [1, 0, 0]), G.stop(1, [0, 0, 1])]);
  const steps = mk('banded', { src: 'Current gradient', pattern: 'steps', n: 8, shade: 0, soft: 0 }, 1, { base });
  const cols = new Set(); for (let i = 0; i < 8; i++) cols.add(C.hex(at(steps, (i + 0.5) / 8).slice(0, 3)));
  ok(cols.size === 8 && C.deltaE(at(steps, 0.01), at(steps, 0.12)) < 0.001, 'banded steps: 8 flat bands');
  const rep = mk('banded', { src: 'Current gradient', pattern: 'repeat', n: 4, shade: 0, soft: 0, loop: false }, 1, { base });
  ok(C.deltaE(at(rep, 0.001), [1, 0, 0]) < 0.02 && C.deltaE(at(rep, 0.2499), [0, 0, 1]) < 0.03 && C.deltaE(at(rep, 0.2501), [1, 0, 0]) < 0.03, 'banded repeat restarts the source each band');
  const ph = mk('banded', { src: 'Hue cycle', pattern: 'steps', n: 4, shade: 0, phase: 0.25 });
  const ph0 = mk('banded', { src: 'Hue cycle', pattern: 'steps', n: 4, shade: 0, phase: 0 });
  ok(C.deltaE(at(ph, 0.1), at(ph0, 0.35)) < 0.02, 'banded phase shifts the pattern');
  const gold = mk('metal', { metal: 'Gold', light: 'studio' });
  let warm = 0; for (let i = 0; i <= 20; i++) { const c = at(gold, i / 20); if (c[0] > c[2] + 0.1) warm++; }
  ok(warm > 10, 'gold is warm');
  ok(JSON.stringify(mk('metal', {}, 9).stops) === JSON.stringify(mk('metal', {}, 9).stops), 'metal is deterministic per seed');
  const fire = mk('material', { mat: 'Fire', vary: 0, detail: 0 });
  ok(C.hex(at(fire, 0).slice(0, 3)) === '#000000' && C.deltaE(at(fire, 1), C.parseHex('#fff1a8').c) < 0.01, 'fire with no variation keeps its anchors');
  ok(JSON.stringify(mk('material', { mat: 'Opal' }, 3).stops) !== JSON.stringify(mk('material', { mat: 'Opal' }, 4).stops), 'material re-roll changes it');
  ok(mk('material', { mat: 'Marble', vary: 0.3 }).stops.some(st => C.luminance(st.c) < 0.45), 'marble has dark veins');
  ok(mk('material', { mat: 'Opal', vary: 0.3 }).stops.some(st => C.srgbToOklch(st.c)[1] > 0.08), 'opal has colour flashes');
  const nz = mk('noise', { detail: 20 });
  ok(nz.stops.length <= 20 && nz.stops.length >= 4, 'noise detail caps stops');
  ok(GENERATORS.findIndex(g => g.group === 'Physics') > GENERATORS.findIndex(g => g.group === 'Classic'), 'generators grouped');
}
// image extraction
const W = 64, H = 32, px = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; px[k] = x * 4; px[k + 1] = 255 - x * 4; px[k + 2] = y * 8; px[k + 3] = 255; }
['kmeans', 'kmeans-hue', 'kmeans-path', 'kmeans-weighted', 'tones', 'row', 'column'].forEach(m => {
  const g = fromImage(px, W, H, m, 6, 3);
  ok(g.stops.length >= 2, 'fromImage ' + m);
});

// formats: round trips
const maxDiff = (a, b) => { let m = 0; for (let i = 0; i <= 64; i++) m = Math.max(m, C.deltaE(G.sample(a, i / 64), G.sample(b, i / 64))); return m; };
const test = builtins().find(g => g.name === 'Golden hour');
const rt = (fmt, tol, opt) => {
  const txt = F.exportText(fmt, test, opt || { n: 32 });
  const back = F.importText(txt, 'x.' + fmt)[0];
  const d = maxDiff(test, back);
  ok(d < tol, `${fmt} round trip ΔE ${d.toFixed(4)}`);
  return txt;
};
rt('json', 1e-6); rt('ugr', 0.012); rt('map', 0.012); rt('flame', 0.012); rt('ggr', 0.01); rt('godot', 0.01); rt('svg', 0.01); rt('css', 0.01); rt('hex', 0.01);
const modern = F.exportText('css', G.makeGradient([G.stop(0, [1, 0, 0]), G.stop(1, [0, 0, 1])], { space: 'oklch', hue: 'longer' }), { cssMode: 'modern' });
ok(/in oklch longer hue/.test(modern), 'modern css: ' + modern.trim());
const back = F.importText(modern, 'm.css')[0];
ok(back.space === 'oklch' && back.hue === 'longer', 'css hue mode parsed');
ok(F.importText('linear-gradient(to right, red, #00f 70%, white)', 'c')[0].stops[1].p === 0.7, 'css positions');
ok(F.importText('linear-gradient(red 0 50%, blue 50% 100%)', 'c')[0].stops.length === 4, 'css double positions');
// GLSL output shape
['oklab', 'baked', 'cosine'].forEach(m => { const s = F.exportText('glsl', test, { n: 12, glslMode: m }); ok(/vec3 iris_golden_hour\(float t\)/.test(s), 'glsl ' + m); });
const multi = F.toUGR([test, viri]);
ok(F.importText(multi, 'a.ugr').length === 2, 'multi-gradient ugr');
const flameMulti = `<flames><flame name="a"><palette count="2" format="RGB">FF0000 0000FF</palette></flame><flame name="b"><color index="0" rgb="0 0 0"/><color index="1" rgb="255 255 255"/></flame></flames>`;
ok(F.importText(flameMulti, 'f.flame').length === 2, 'flame xml multi');
// every builtin samples cleanly
ok(builtins().every(g => G.bake(g, 64).every(x => isFinite(x))), 'all builtins bake (' + builtins().length + ')');

// gradient collections (packs/)
import fs from 'fs';
{
  const idx = JSON.parse(fs.readFileSync(new URL('../packs/index.json', import.meta.url)));
  let n = 0, worst = 0;
  idx.packs.forEach(p => {
    const pk = JSON.parse(fs.readFileSync(new URL(`../packs/${p.slug}.json`, import.meta.url)));
    ok(pk.items.length === p.count, 'pack count ' + p.slug);
    pk.items.forEach(([name, b64], i) => {
      const bytes = F.b64ToBytes(b64);
      if (bytes.length !== 768) ok(false, 'pack item size ' + name);
      n++;
      if (i % 7 === 0) {   // round trip: editable stops bake back to the same 256 colours
        const g = F.fromLutBytes(bytes, name);
        const b = G.bake(g, 256);
        for (let k = 0; k < 256; k++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(b[k * 4 + c] - bytes[k * 3 + c]));
      }
    });
  });
  ok(n > 1500, 'pack gradients: ' + n);
  ok(worst <= 1, 'pack LUT → stops → LUT max error ' + worst + '/255');
  const bi = JSON.parse(fs.readFileSync(new URL('../packs/iris-builtins.json', import.meta.url)));
  const cur = builtins();
  ok(bi.items.length === cur.length && cur.every((g, i) => {
    const b = G.bake(g, 256), x = F.b64ToBytes(bi.items[i][1]);
    for (let k = 0; k < 256; k++) for (let c = 0; c < 3; c++) if (b[k * 4 + c] !== x[k * 3 + c]) return false;
    return bi.items[i][0] === g.name;
  }), 'packs/iris-builtins.json in sync with presets.js (run node tools/build-packs.mjs)');
}

// ───────── new formats (1.5.0): Photoshop .grd, zip, Krita .kpl, GIMP .gpl, packs, GLSL arrays ─────────
{
  const grd = B.writeGRD([
    { name: 'RGB two', colours: [{ loc: 0, rgb: [255, 0, 0] }, { loc: 4096, rgb: [0, 0, 255] }], opacity: [{ loc: 0, op: 100 }, { loc: 4096, op: 100 }] },
    { name: 'Fg to bg with fade', colours: [{ loc: 0, type: 'FrgC' }, { loc: 4096, type: 'BckC' }], opacity: [{ loc: 0, op: 100 }, { loc: 2048, op: 50 }, { loc: 4096, op: 0 }] },
    { name: 'HSB + Lab', colours: [{ loc: 0, hsb: [120, 100, 100] }, { loc: 4096, lab: [100, 0, 0] }], opacity: [{ loc: 0, op: 100 }] },
    { name: 'Midpoint 25', colours: [{ loc: 0, rgb: [0, 0, 0], mid: 25 }, { loc: 4096, rgb: [255, 255, 255] }], opacity: [{ loc: 0, op: 100 }] },
    { name: 'Noise', noise: true, colours: [], opacity: [] },
  ]);
  ok(B.sniffBinary(grd) === 'grd', 'grd sniffed');
  const L = B.importGRD(grd, 'test', { foreground: [0, 0, 0], background: [1, 1, 1] });
  ok(L.length === 4 && L.skippedNoise === 1, 'grd: 4 gradients, 1 noise skipped ' + L.length);
  ok(L[0].name === 'RGB two' && nearC(G.sample(L[0], 0).slice(0, 3), [1, 0, 0]) && nearC(G.sample(L[0], 1).slice(0, 3), [0, 0, 1]), 'grd RGB endpoints');
  ok(nearC(G.sample(L[0], 0.5).slice(0, 3), [0.5, 0, 0.5], 2 / 255), 'grd RGB mixes in sRGB');
  const f1 = G.sample(L[1], 0.5);
  ok(nearC(f1.slice(0, 3), [0.5, 0.5, 0.5], 2 / 255) && near(f1[3], 0.5, 0.01) && near(G.sample(L[1], 1)[3], 0, 0.01), 'grd fg/bg + opacity stops');
  ok(nearC(G.sample(L[2], 0).slice(0, 3), [0, 1, 0], 2 / 255) && nearC(G.sample(L[2], 1).slice(0, 3), [1, 1, 1], 3 / 255), 'grd HSB green, Lab white (D50→D65)');
  ok(near(G.sample(L[3], 0.25)[0], 0.5, 0.02), 'grd midpoint 25% puts the 50/50 mix at 25%');
  let threw = '';
  try { B.importGRD(Uint8Array.from([0x38, 0x42, 0x47, 0x52, 0, 3, 0, 1])); } catch (e) { threw = e.message; }
  ok(/version 3/.test(threw), 'old grd version explained: ' + threw);
  const viaBytes = await F.importBytes(grd, 'set.grd');
  ok(viaBytes.length === 4, 'importBytes routes .grd');

  // zip: stored round trip, and deflate entries read back
  const z = B.writeZip([{ name: 'a.map', data: F.toMAP(L[0]) }, { name: 'b.ggr', data: F.exportText('ggr', L[2], { n: 16 }) }, { name: 'a.map', data: F.toMAP(L[3]) }]);
  const files = await B.readZip(z);
  ok(files.length === 3 && files[2].name === 'a_2.map', 'zip names de-duplicated: ' + files.map(f => f.name));
  ok(B.crc32(new TextEncoder().encode('123456789')) === 0xcbf43926, 'crc32 check value');
  const back = await F.importBytes(z, 'bundle.zip');
  ok(back.length === 3 && nearC(G.sample(back[0], 0.5).slice(0, 3), [0.5, 0, 0.5], 3 / 255), 'zip of .map/.ggr re-imports');

  // a deflated zip, as Krita writes .kpl
  const xml = `<?xml version="1.0"?><ColorSet version="1.0" name="Krita test" columns="3">
    <ColorSetEntry name="c" spot="false" bitdepth="U8"><RGB space="sRGB" r="0" g="0" b="1"/><Position row="0" column="2"/></ColorSetEntry>
    <ColorSetEntry name="a" spot="false" bitdepth="U8"><RGB space="sRGB" r="1" g="0" b="0"/><Position row="0" column="0"/></ColorSetEntry>
    <ColorSetEntry name="b" spot="false" bitdepth="U8"><Gray g="0.5"/><Position row="0" column="1"/></ColorSetEntry>
  </ColorSet>`;
  const deflate = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const raw = new TextEncoder().encode(xml), comp = await deflate(raw);
  const kz = B.writeZip([{ name: 'mimetype', data: 'krita/x-colorset' }, { name: 'colorset.xml', data: comp }]);
  // mark entry 2 as deflated with the real sizes (writeZip stores; patch method + sizes like a real deflating writer)
  const v = new DataView(kz.buffer);
  const patch = (sig, at) => { for (let i = 0; i < kz.length - 4; i++) if (v.getUint32(i, true) === sig) at(i); };
  let seen = 0;
  patch(0x04034b50, i => { if (seen++ === 1) { v.setUint16(i + 8, 8, true); v.setUint32(i + 14, B.crc32(raw), true); v.setUint32(i + 22, raw.length, true); } });
  seen = 0;
  patch(0x02014b50, i => { if (seen++ === 1) { v.setUint16(i + 10, 8, true); v.setUint32(i + 16, B.crc32(raw), true); v.setUint32(i + 24, raw.length, true); } });
  const K = await F.importBytes(kz, 'test.kpl');
  ok(K.length === 1 && K[0].name === 'Krita test' && K[0].stops.length === 3, 'kpl: one gradient through 3 swatches');
  ok(nearC(K[0].stops[0].c, [1, 0, 0]) && nearC(K[0].stops[1].c, [0.5, 0.5, 0.5]) && nearC(K[0].stops[2].c, [0, 0, 1]), 'kpl swatches in grid order, gray read');

  // GIMP palette
  const gpl = F.importText('GIMP Palette\nName: Three\nColumns: 3\n#\n255   0   0\tRed\n  0 255   0\tGreen\n  0   0 255\tBlue\n', 'x.gpl');
  ok(gpl.length === 1 && gpl[0].name === 'Three' && gpl[0].stops.length === 3 && nearC(gpl[0].stops[1].c, [0, 1, 0]), 'gpl palette → 3-stop gradient');

  // packs: export → import gives the same 256 colours
  const pk = F.toPack([L[0], L[3]], { name: 'My Pack!', author: 'Brad' });
  ok(pk.slug === 'my-pack' && pk.index.count === 2 && pk.index.author === 'Brad' && pk.index.bytes === pk.json.length, 'pack meta ' + JSON.stringify(pk.index));
  const P2 = F.importText(pk.json, 'my-pack.json');
  let worst = 0;
  [L[0], L[3]].forEach((g, k) => { const a = G.bake(g, 256), b = G.bake(P2[k], 256); for (let i = 0; i < 256; i++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a[i * 4 + c] - b[i * 4 + c])); });
  ok(P2.length === 2 && P2[0].name === 'RGB two' && worst <= 1, 'pack round trip within 1/255: ' + worst);
  ok(P2[0].tags.includes('My Pack!') && P2[0].tags.includes('Brad'), 'pack import tags name + author');

  // GLSL arrays
  const a2 = F.exportText('glslarr', L[0], { n: 8, glslArr: 'webgl2' }), a1 = F.exportText('glslarr', L[0], { n: 8, glslArr: 'webgl1' });
  ok(/const vec3 RGB_TWO\[8\] = vec3\[8\]\(/.test(a2) && (a2.match(/vec3\(/g) || []).length === 8, 'glsl array webgl2: 8 entries');
  ok(/uniform vec3 uRgbTwo\[8\];/.test(a1) && /k < 7/.test(a1) && /new Float32Array/.test(a1), 'glsl array webgl1: uniform + loop + JS');
}

// ───────── 1.6.0: similar / colour search / sort, blend & breed, flame accumulator ─────────
{
  const mk = (cols, name) => G.makeGradient(cols.map((c, i) => G.stop(i / (cols.length - 1), c)), { name, space: 'oklab' });
  const fire = mk([[0, 0, 0], [0.8, 0.1, 0], [1, 0.8, 0.2], [1, 1, 1]], 'fire');
  const fire2 = mk([[0.02, 0, 0], [0.82, 0.12, 0], [1, 0.82, 0.22], [1, 1, 1]], 'fire2');
  const ice = mk([[0, 0, 0.1], [0.1, 0.4, 0.9], [0.8, 0.95, 1]], 'ice');
  const sig = g => SIM.signature(G.bake(g, 256));
  const sF = sig(fire), sF2 = sig(fire2), sI = sig(ice), sR = sig(G.makeGradient(fire.stops.map(x => G.stop(1 - x.p, x.c)).reverse(), { space: 'oklab' }));
  ok(SIM.distance(sF, sF).d < 1e-6, 'signature: self distance 0');
  ok(SIM.distance(sF, sF2).d < SIM.distance(sF, sI).d / 5, 'near-copy far closer than a different gradient');
  const rv = SIM.distance(sF, sR);
  ok(rv.d < 0.01 && rv.reversed, 'reversed copy matches and is flagged reversed ' + rv.d.toFixed(4));
  const blue = C.srgbToOklab([0.1, 0.4, 0.9]);
  ok(SIM.colourDistance(sI, blue) < 0.03 && SIM.colourDistance(sF, blue) > 0.15, 'colour search: ice contains that blue, fire does not');
  const items = [{ name: 'b', sig: sF }, { name: 'a', sig: sI }, { name: 'c', sig: sig(mk([[0.5, 0.5, 0.5], [0.6, 0.6, 0.6]], 'grey')) }];
  ok(SIM.sortItems(items, 'name').map(i => i.name).join('') === 'abc', 'sort by name');
  ok(SIM.sortItems(items, 'chroma')[2].name === 'c' && SIM.sortItems(items, 'muted')[0].name === 'c', 'sort by colourfulness puts grey last / first');
  ok(SIM.sortItems(items, 'hue').map(i => i.name).join('') === 'bac', 'sort by hue: warm, cool, then grey');
  ok(SIM.sortItems(items, 'light')[0].sig === SIM.sortItems(items, 'dark')[2].sig, 'light/dark sorts are mirror images');
  ok(SIM.sortItems(items, '').map(i => i.name).join('') === 'bac', 'no sort keeps order');
  // blend
  const b0 = SIM.blend(fire, ice, 0), b1 = SIM.blend(fire, ice, 1), bh = SIM.blend(fire, ice, 0.5);
  ok(SIM.distance(sig(b0), sF).d < 0.01 && SIM.distance(sig(b1), sI).d < 0.01, 'blend t=0 is A, t=1 is B');
  const dA = SIM.distance(sig(bh), sF).d, dB = SIM.distance(sig(bh), sI).d;
  ok(Math.abs(dA - dB) < 0.03 && dA > 0.03, 'blend t=0.5 sits between A and B ' + dA.toFixed(3) + ' ' + dB.toFixed(3));
  const kids = SIM.breed(fire, ice, C.rng(42));
  ok(kids.length === 9 && kids.every(k => k.stops.length >= 2 && k.stops.every(x => x.c.every(v => v >= 0 && v <= 1))), 'breed: 9 valid children');
  ok(new Set(kids.map(k => k.tags[1])).size === 4, 'breed uses all four routes');
  const ks = kids.map(sig);
  ok(ks.every((x, i) => ks.every((y, j) => i === j || SIM.distance(x, y).d > 0.002)), 'children differ from each other');
  // flame
  const fl = new Flame(12345);
  ok(isFinite(fl.r) && fl.r > 0 && fl.xf.length >= 2, 'flame builds and frames');
  const acc = new FlameAccum(fl, 96, 64, { cx: 0, cy: 0, zoom: 0.5 }, 8);
  while (!acc.finished) acc.step(50);
  const px = acc.pack();
  let lit = 0, maxD = 0; for (let i = 0; i < 96 * 64; i++) { const d = px[i * 4] * 256 + px[i * 4 + 1]; if (d) lit++; maxD = Math.max(maxD, d); }
  ok(lit > 96 * 64 * 0.05 && maxD === 65535, `flame lights ${lit} of ${96 * 64} pixels, densest = full scale`);
  const fl2 = new Flame(12345);
  ok(JSON.stringify(fl2.xf.map(x => [x.a, x.f])) === JSON.stringify(fl.xf.map(x => [x.a, x.f])), 'flame is reproducible from its seed');
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
