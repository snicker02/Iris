// node tests/test.mjs — engine + format round-trip checks (no DOM)
import * as C from '../engine/color.js';
import * as G from '../engine/gradient.js';
import * as A from '../engine/analysis.js';
import * as F from '../engine/formats.js';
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

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
