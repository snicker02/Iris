// Iris — procedural gradient generators. Each: { id, name, params:[...], make(P, seed) -> gradient, random(r) -> P }
import {
  rng, oklchToSrgb, maxChroma, srgbToOklab, oklabToSrgb, cieXYZ, xyzToLinear, linearToSrgb, blackbodyLinear, clamp01, hslToRgb,
} from './color.js';
import { makeGradient, stop } from './gradient.js';
import { fromFunction, cosineColor, simplifyTo } from './analysis.js';
import { EXTRA_GENERATORS, GROUP_ORDER } from './gen-extra.js';
export { GROUP_ORDER };

const R = (key, label, min, max, step, def) => ({ key, label, min, max, step, def, type: 'range' });
const S = (key, label, options, def) => ({ key, label, options, def, type: 'select' });
const B = (key, label, def) => ({ key, label, def, type: 'check' });
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const between = (r, a, b) => a + (b - a) * r();
const safeLch = (L, C, H, k = 0.98) => oklchToSrgb([L, Math.min(C, maxChroma(L, H) * k), H]);

export const COSINE_PRESETS = {
  Rainbow: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 1], [0, 0.33, 0.67]],
  Sunset: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 1], [0, 0.1, 0.2]],
  Teal: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 1], [0.3, 0.2, 0.2]],
  Candy: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 0.5], [0.8, 0.9, 0.3]],
  Copper: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 0.7, 0.4], [0, 0.15, 0.2]],
  Lagoon: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [2, 1, 0], [0.5, 0.2, 0.25]],
  Ember: [[0.8, 0.5, 0.4], [0.2, 0.4, 0.2], [2, 1, 1], [0, 0.25, 0.25]],
};

export const GENERATORS = [
  {
    id: 'cosine', group: 'Classic', name: 'Cosine (iq)',
    hint: 'a + b·cos(2π(c·t + d)) per channel — exported to GLSL as the exact formula.',
    params: [S('preset', 'Preset', ['—'].concat(Object.keys(COSINE_PRESETS)), '—')].concat(
      [['a', 'Offset a', 1, 0.5], ['b', 'Amplitude b', 1, 0.5], ['c', 'Frequency c', 3, 1], ['d', 'Phase d', 1, null]].flatMap(([k, lab, max, def]) =>
        ['r', 'g', 'b'].map(ch => R(k + ch, `${lab} · ${ch.toUpperCase()}`, 0, max, 0.01, def === null ? { r: 0, g: 0.33, b: 0.67 }[ch] : def)))),
    make(P) {
      const p = { a: [P.ar, P.ag, P.ab], b: [P.br, P.bg, P.bb], c: [P.cr, P.cg, P.cb], d: [P.dr, P.dg, P.db] };
      return fromFunction(t => cosineColor(p, t), 'Cosine', { maxStops: 20, interp: 'spline', gen: Object.assign({ type: 'cosine' }, p), tags: ['cosine'] });
    },
    random(r) {
      const P = {};
      const c = pick(r, [1, 1, 1, 0.5, 2, 'mix']);
      ['r', 'g', 'b'].forEach(ch => {
        P['a' + ch] = +between(r, 0.35, 0.65).toFixed(2);
        P['b' + ch] = +between(r, 0.25, 0.5).toFixed(2);
        P['c' + ch] = c === 'mix' ? +between(r, 0.4, 1.6).toFixed(2) : c;
        P['d' + ch] = +r().toFixed(2);
      });
      P.preset = '—';
      return P;
    },
  },
  {
    id: 'ramp', group: 'Classic', name: 'Perceptual ramp',
    hint: 'OKLCH sequential map with monotone lightness — safe for data, smooth for art.',
    params: [R('L0', 'Lightness start', 0, 1, 0.01, 0.15), R('L1', 'Lightness end', 0, 1, 0.01, 0.95),
      R('H0', 'Hue start', 0, 360, 1, 280), R('turns', 'Hue turns', -1.5, 1.5, 0.01, -0.45),
      R('C0', 'Chroma start', 0, 0.37, 0.005, 0.12), R('C1', 'Chroma end', 0, 0.37, 0.005, 0.1),
      R('arch', 'Chroma arch', 0, 0.3, 0.005, 0.08), R('gam', 'Lightness gamma', 0.4, 2.5, 0.01, 1)],
    make(P) {
      return fromFunction(t => {
        const L = P.L0 + (P.L1 - P.L0) * Math.pow(t, P.gam);
        const C = Math.max(0, P.C0 + (P.C1 - P.C0) * t + P.arch * Math.sin(Math.PI * t));
        return safeLch(L, C, P.H0 + P.turns * 360 * t);
      }, 'Ramp', { maxStops: 12, interp: 'spline', tags: ['sequential'] });
    },
    random(r) {
      const dark = r() < 0.75;
      return {
        L0: dark ? +between(r, 0.08, 0.3).toFixed(2) : +between(r, 0.85, 0.97).toFixed(2),
        L1: dark ? +between(r, 0.85, 0.98).toFixed(2) : +between(r, 0.15, 0.35).toFixed(2),
        H0: Math.round(r() * 360), turns: +between(r, -0.7, 0.7).toFixed(2),
        C0: +between(r, 0.04, 0.16).toFixed(3), C1: +between(r, 0.03, 0.15).toFixed(3),
        arch: +between(r, 0, 0.14).toFixed(3), gam: +between(r, 0.8, 1.3).toFixed(2),
      };
    },
  },
  {
    id: 'diverging', group: 'Classic', name: 'Diverging',
    hint: 'Two hues meeting at a neutral centre — equal lightness on both arms.',
    params: [R('HA', 'Hue left', 0, 360, 1, 255), R('HB', 'Hue right', 0, 360, 1, 25),
      R('Le', 'End lightness', 0.1, 0.8, 0.01, 0.42), R('Lc', 'Centre lightness', 0.5, 1, 0.01, 0.96),
      R('Ce', 'End chroma', 0, 0.3, 0.005, 0.16), R('Cc', 'Centre chroma', 0, 0.1, 0.005, 0.01)],
    make(P) {
      return fromFunction(t => {
        const u = Math.abs(t - 0.5) * 2, H = t < 0.5 ? P.HA : P.HB;
        const L = P.Lc + (P.Le - P.Lc) * Math.pow(u, 0.9);
        const C = P.Cc + (P.Ce - P.Cc) * Math.sin(u * Math.PI / 2);
        return safeLch(L, C, H);
      }, 'Diverging', { maxStops: 11, interp: 'spline', tags: ['diverging'] });
    },
    random(r) {
      const HA = Math.round(r() * 360);
      return { HA, HB: Math.round((HA + between(r, 120, 220)) % 360), Le: +between(r, 0.3, 0.55).toFixed(2), Lc: +between(r, 0.85, 0.98).toFixed(2), Ce: +between(r, 0.1, 0.2).toFixed(3), Cc: +between(r, 0, 0.03).toFixed(3) };
    },
  },
  {
    id: 'harmony', group: 'Classic', name: 'Colour harmony',
    hint: 'Classic colour-wheel schemes, laid out with a lightness ramp.',
    params: [R('H', 'Base hue', 0, 360, 1, 200), S('scheme', 'Scheme', ['analogous', 'complementary', 'split', 'triadic', 'tetradic', 'monochrome'], 'triadic'),
      R('n', 'Colours', 2, 9, 1, 5), R('Llo', 'Lightness low', 0, 1, 0.01, 0.3), R('Lhi', 'Lightness high', 0, 1, 0.01, 0.85),
      R('C', 'Chroma', 0, 0.37, 0.005, 0.14), B('hard', 'Hard bands', false)],
    make(P) {
      const offs = { analogous: [0, 30, -30, 60, -60], complementary: [0, 180], split: [0, 150, 210], triadic: [0, 120, 240], tetradic: [0, 90, 180, 270], monochrome: [0] }[P.scheme];
      const n = P.n | 0, stops = [];
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : i / (n - 1);
        const H = P.H + offs[i % offs.length] + (P.scheme === 'monochrome' ? 0 : Math.floor(i / offs.length) * 12);
        stops.push(stop(t, safeLch(P.Llo + (P.Lhi - P.Llo) * t, P.C, H)));
      }
      if (P.hard) {
        const hs = [];
        stops.forEach((s, i) => { hs.push(stop(i / n, s.c), stop((i + 1) / n, s.c)); });
        return makeGradient(hs, { name: 'Harmony bands', space: 'oklab', tags: ['harmony'] });
      }
      return makeGradient(stops, { name: 'Harmony', space: 'oklch', hue: 'shorter', interp: 'smooth', tags: ['harmony'] });
    },
    random(r) {
      return { H: Math.round(r() * 360), scheme: pick(r, ['analogous', 'complementary', 'split', 'triadic', 'tetradic']), n: 3 + Math.floor(r() * 5), Llo: +between(r, 0.15, 0.45).toFixed(2), Lhi: +between(r, 0.7, 0.95).toFixed(2), C: +between(r, 0.08, 0.2).toFixed(3), hard: r() < 0.2 };
    },
  },
  {
    id: 'cubehelix', group: 'Classic', name: 'Cubehelix',
    hint: 'Dave Green (2011): a helix around the grey diagonal, lightness always increasing.',
    params: [R('s', 'Start colour', 0, 3, 0.01, 0.5), R('rot', 'Rotations', -3, 3, 0.01, -1.5), R('hue', 'Hue (saturation)', 0, 3, 0.01, 1.2),
      R('gam', 'Gamma', 0.3, 2.5, 0.01, 1), R('lo', 'Start lightness', 0, 1, 0.01, 0), R('hi', 'End lightness', 0, 1, 0.01, 1)],
    make(P) {
      return fromFunction(t => {
        const l = P.lo + (P.hi - P.lo) * t, phi = 2 * Math.PI * (P.s / 3 + P.rot * l);
        const lg = Math.pow(l, P.gam), a = P.hue * lg * (1 - lg) / 2, c = Math.cos(phi), s = Math.sin(phi);
        return [lg + a * (-0.14861 * c + 1.78277 * s), lg + a * (-0.29227 * c - 0.90649 * s), lg + a * (1.97294 * c)];
      }, 'Cubehelix', { maxStops: 16, interp: 'spline', tags: ['cubehelix', 'sequential'] });
    },
    random(r) { return { s: +(r() * 3).toFixed(2), rot: +between(r, -2.5, 2.5).toFixed(2), hue: +between(r, 0.6, 2).toFixed(2), gam: +between(r, 0.7, 1.3).toFixed(2), lo: +between(r, 0, 0.15).toFixed(2), hi: +between(r, 0.85, 1).toFixed(2) }; },
  },
  {
    id: 'random', group: 'Random', seeded: true, name: 'Random stops',
    hint: 'Seeded random colours in a chosen style.',
    params: [R('n', 'Stops', 2, 16, 1, 6), S('style', 'Style', ['vivid', 'pastel', 'dark', 'earthy', 'neon', 'jewel', 'any'], 'vivid'),
      B('sortL', 'Sort by lightness', false), S('interp', 'Interpolation', ['linear', 'smooth', 'spline', 'step'], 'smooth')],
    make(P, seed) {
      const r = rng(seed), stops = [];
      const n = P.n | 0;
      for (let i = 0; i < n; i++) {
        const H = r() * 360;
        let L, C;
        switch (P.style) {
          case 'pastel': L = between(r, 0.8, 0.93); C = between(r, 0.04, 0.09); break;
          case 'dark': L = between(r, 0.12, 0.42); C = between(r, 0.04, 0.14); break;
          case 'earthy': L = between(r, 0.3, 0.75); C = between(r, 0.03, 0.1); break;
          case 'neon': L = between(r, 0.65, 0.9); C = 0.4; break;
          case 'jewel': L = between(r, 0.38, 0.6); C = 0.3; break;
          case 'any': L = r(); C = r() * 0.3; break;
          default: L = between(r, 0.5, 0.85); C = 0.3;
        }
        const Hh = P.style === 'earthy' ? 20 + r() * 90 : H;
        stops.push({ L, c: safeLch(L, C, Hh) });
      }
      if (P.sortL) stops.sort((a, b) => a.L - b.L);
      return makeGradient(stops.map((s, i) => stop(n === 1 ? 0 : i / (n - 1), s.c)), { name: 'Random ' + P.style, space: 'oklab', interp: P.interp, tags: ['random'] });
    },
    random(r) { return { n: 3 + Math.floor(r() * 6), style: pick(r, ['vivid', 'pastel', 'dark', 'earthy', 'neon', 'jewel']), sortL: r() < 0.4, interp: pick(r, ['linear', 'smooth', 'spline']) }; },
  },
  {
    id: 'drift', group: 'Random', seeded: true, name: 'OKLab drift',
    hint: 'A smoothed random walk through OKLab — organic, wandering palettes.',
    params: [R('n', 'Steps', 3, 24, 1, 9), R('step', 'Step size', 0.02, 0.3, 0.005, 0.12), R('L', 'Mean lightness', 0.1, 0.95, 0.01, 0.6),
      R('pull', 'Pull to grey', 0, 1, 0.01, 0.3)],
    make(P, seed) {
      const r = rng(seed);
      let lab = [P.L, (r() - 0.5) * 0.2, (r() - 0.5) * 0.2];
      const stops = [];
      const n = P.n | 0;
      for (let i = 0; i < n; i++) {
        stops.push(stop(i / (n - 1), oklabToSrgb(lab)));
        const d = [(r() - 0.5), (r() - 0.5), (r() - 0.5)], len = Math.hypot(...d) || 1;
        lab = [
          clamp01(lab[0] + d[0] / len * P.step * 1.4 + (P.L - lab[0]) * P.pull * 0.5),
          lab[1] + d[1] / len * P.step - lab[1] * P.pull * 0.5,
          lab[2] + d[2] / len * P.step - lab[2] * P.pull * 0.5,
        ];
      }
      return makeGradient(stops, { name: 'Drift', space: 'oklab', interp: 'spline', tags: ['drift'] });
    },
    random(r) { return { n: 5 + Math.floor(r() * 10), step: +between(r, 0.06, 0.2).toFixed(3), L: +between(r, 0.35, 0.8).toFixed(2), pull: +between(r, 0.1, 0.6).toFixed(2) }; },
  },
  {
    id: 'blackbody', group: 'Physics', name: 'Blackbody',
    hint: 'Planck radiator colours through the CIE 1931 observer — physically based heat.',
    params: [R('T0', 'Temp start (K)', 800, 12000, 50, 1000), R('T1', 'Temp end (K)', 800, 40000, 50, 12000),
      B('bright', 'Brightness ramp (glow)', true), B('log', 'Log temperature scale', true)],
    make(P) {
      return fromFunction(t => {
        const T = P.log ? P.T0 * Math.pow(P.T1 / P.T0, t) : P.T0 + (P.T1 - P.T0) * t;
        let l = blackbodyLinear(T);
        const mx = Math.max(l[0], l[1], l[2], 1e-9);
        l = l.map(x => Math.max(0, x / mx));
        if (P.bright) { const k = Math.pow(Math.min(1, t * 1.6), 2.2); l = l.map(x => x * k); }
        return linearToSrgb(l);
      }, 'Blackbody', { maxStops: 14, interp: 'spline', tags: ['physical', 'heat'] });
    },
    random(r) { return { T0: 800 + Math.round(r() * 30) * 50, T1: 5000 + Math.round(r() * 200) * 50, bright: r() < 0.6, log: true }; },
  },
  {
    id: 'spectrum', group: 'Physics', name: 'Spectrum',
    hint: 'Visible-light wavelengths through the CIE observer, desaturated into sRGB.',
    params: [R('w0', 'λ start (nm)', 380, 700, 1, 400), R('w1', 'λ end (nm)', 400, 780, 1, 700),
      R('sat', 'Saturation', 0, 1, 0.01, 0.9), B('taper', 'Fade at the ends', false)],
    make(P) {
      return fromFunction(t => {
        const w = P.w0 + (P.w1 - P.w0) * t;
        let l = xyzToLinear(cieXYZ(w));
        const mn = Math.min(l[0], l[1], l[2]);
        if (mn < 0) l = l.map(x => x - mn);                 // add white until it fits
        const mx = Math.max(l[0], l[1], l[2], 1e-9);
        l = l.map(x => x / mx);
        const y = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
        l = l.map(x => y + (x - y) * P.sat);
        if (P.taper) { const k = Math.min(1, cieXYZ(w)[1] * 3); l = l.map(x => x * k); }
        return linearToSrgb(l);
      }, 'Spectrum', { maxStops: 16, interp: 'spline', tags: ['physical', 'rainbow'] });
    },
    random(r) { const a = 380 + Math.round(r() * 150); return { w0: a, w1: Math.min(780, a + 120 + Math.round(r() * 200)), sat: +between(r, 0.6, 1).toFixed(2), taper: r() < 0.3 }; },
  },
  {
    id: 'hsl', group: 'Classic', name: 'HSL sweep',
    hint: 'Old-school hue sweep (what most apps call a rainbow) — handy for retro looks.',
    params: [R('h0', 'Hue start', 0, 360, 1, 0), R('h1', 'Hue end', -720, 720, 1, 300), R('s', 'Saturation', 0, 1, 0.01, 1), R('l', 'Lightness', 0, 1, 0.01, 0.5)],
    make(P) {
      return fromFunction(t => hslToRgb([P.h0 + (P.h1 - P.h0) * t, P.s, P.l]), 'HSL sweep', { maxStops: 14, tags: ['rainbow'] });
    },
    random(r) { const h0 = Math.round(r() * 360); return { h0, h1: h0 + Math.round(between(r, 60, 400)), s: +between(r, 0.5, 1).toFixed(2), l: +between(r, 0.35, 0.65).toFixed(2) }; },
  },
];

GENERATORS.push(...EXTRA_GENERATORS);
// keep the menu grouped: stable sort by group order
GENERATORS.sort((x, y) => GROUP_ORDER.indexOf(x.group) - GROUP_ORDER.indexOf(y.group));

export function defaults(gen) { const P = {}; gen.params.forEach(p => (P[p.key] = p.def)); return P; }

// ── image extraction ──
// px: Uint8ClampedArray RGBA, w, h
export function fromImage(px, w, h, method, n = 8, seed = 1) {
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 40000)));
  const S = [];
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = (y * w + x) * 4;
    if (px[i + 3] < 16) continue;
    const c = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
    S.push({ c, lab: srgbToOklab(c), x: x / Math.max(1, w - 1), y: y / Math.max(1, h - 1) });
  }
  if (!S.length) return makeGradient([stop(0, [0, 0, 0]), stop(1, [1, 1, 1])], { name: 'Image' });
  if (method === 'row' || method === 'column') {
    const B = 128, acc = Array.from({ length: B }, () => [0, 0, 0, 0]);   // enough slices for 64 colours
    S.forEach(s => { const b = Math.min(B - 1, Math.floor((method === 'row' ? s.x : s.y) * B)); acc[b][0] += s.lab[0]; acc[b][1] += s.lab[1]; acc[b][2] += s.lab[2]; acc[b][3]++; });
    const st = acc.map((a, i) => (a[3] ? stop(i / (B - 1), oklabToSrgb([a[0] / a[3], a[1] / a[3], a[2] / a[3]])) : null)).filter(Boolean);
    return simplifyTo(makeGradient(st, { name: 'Image ' + method }), n);
  }
  if (method === 'tones') {
    // average colour per lightness band — the image's own tonal map (ideal for gradient-mapping it back)
    const B = 96, acc = Array.from({ length: B }, () => [0, 0, 0, 0]);   // enough bands for 64 colours
    S.forEach(s => { const b = Math.min(B - 1, Math.floor(clamp01(s.lab[0]) * B)); acc[b][0] += s.lab[0]; acc[b][1] += s.lab[1]; acc[b][2] += s.lab[2]; acc[b][3]++; });
    const st = [];
    acc.forEach((a, i) => { if (a[3] > 2) st.push(stop(i / (B - 1), oklabToSrgb([a[0] / a[3], a[1] / a[3], a[2] / a[3]]))); });
    if (st.length < 2) return makeGradient([stop(0, S[0].c), stop(1, S[S.length - 1].c)], { name: 'Image tones' });
    const p0 = st[0].p, p1 = st[st.length - 1].p;
    st.forEach(s => (s.p = (s.p - p0) / Math.max(1e-6, p1 - p0)));
    return simplifyTo(makeGradient(st, { name: 'Image tones' }), n);
  }
  // k-means++ in OKLab (up to 64 colours)
  const r = rng(seed), k = Math.max(2, Math.min(64, n));
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const C = [S[Math.floor(r() * S.length)].lab.slice()];
  // each sample's distance to its nearest centre, updated against only the newest centre (O(samples × k), not × k²)
  const d2 = new Float64Array(S.length).fill(Infinity);
  while (C.length < k) {
    const last = C[C.length - 1];
    let sum = 0;
    for (let i = 0; i < S.length; i++) { const d = dist(S[i].lab, last); if (d < d2[i]) d2[i] = d; sum += d2[i]; }
    if (sum <= 1e-12) break;   // fewer distinct colours in the image than asked for
    let u = r() * sum, j = 0;
    while (j < S.length - 1 && (u -= d2[j]) > 0) j++;
    C.push(S[j].lab.slice());
  }
  const cnt = new Array(C.length).fill(0), own = new Int32Array(S.length).fill(-1);
  for (let it = 0; it < 20; it++) {
    const acc = C.map(() => [0, 0, 0, 0]);
    let moved = 0;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      let bi = 0, bd = Infinity;
      for (let ci = 0; ci < C.length; ci++) { const d = dist(s.lab, C[ci]); if (d < bd) { bd = d; bi = ci; } }
      if (own[i] !== bi) { own[i] = bi; moved++; }
      acc[bi][0] += s.lab[0]; acc[bi][1] += s.lab[1]; acc[bi][2] += s.lab[2]; acc[bi][3]++;
    }
    acc.forEach((a, i) => { if (a[3]) C[i] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; cnt[i] = a[3]; });
    if (moved === 0) break;   // settled
  }
  let cl = C.map((c, i) => ({ lab: c, n: cnt[i] })).filter(c => c.n > 0);
  if (method === 'kmeans-hue') cl.sort((a, b) => Math.atan2(a.lab[2], a.lab[1]) - Math.atan2(b.lab[2], b.lab[1]));
  else if (method === 'kmeans-path') {
    // greedy nearest-neighbour chain from the darkest cluster: smoothest walk through the palette
    cl.sort((a, b) => a.lab[0] - b.lab[0]);
    const chain = [cl.shift()];
    while (cl.length) {
      const last = chain[chain.length - 1].lab;
      let bi = 0, bd = Infinity;
      cl.forEach((c, i) => { const d = Math.hypot(c.lab[0] - last[0], c.lab[1] - last[1], c.lab[2] - last[2]); if (d < bd) { bd = d; bi = i; } });
      chain.push(cl.splice(bi, 1)[0]);
    }
    cl = chain;
  } else cl.sort((a, b) => a.lab[0] - b.lab[0]);
  const weighted = method === 'kmeans-weighted';
  const tot = cl.reduce((a, c) => a + c.n, 0);
  let acc = 0;
  const st = cl.map((c, i) => {
    let p;
    if (weighted) { p = (acc + c.n / 2) / tot; acc += c.n; } else p = cl.length === 1 ? 0 : i / (cl.length - 1);
    return stop(p, oklabToSrgb(c.lab));
  });
  if (weighted) { st.unshift(stop(0, st[0].c)); st.push(stop(1, st[st.length - 1].c)); }
  return makeGradient(st, { name: 'Image palette', space: 'oklab', interp: 'smooth', tags: ['image'] });
}
