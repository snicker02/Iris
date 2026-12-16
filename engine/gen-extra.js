// Iris — extra generators (2.1.0): physics colours, banded / cyclic, metallic & specular, noise, natural materials.
// Same contract as generators.js: { id, group, name, hint, params, seeded?, make(P, seed, ctx) -> gradient, random(r) -> P }.
// ctx.base (optional) is the gradient that was loaded before the generator started — used by "Banded" when its source is
// the current gradient. Every make() works without ctx.
import {
  rng, srgbToOklab, oklabToSrgb, oklchToSrgb, maxChroma, cieXYZ, xyzToLinear, planck, linearToSrgb, srgbToLinear,
  labToLch, lchToLab, parseHex, clamp01,
} from './color.js';
import { makeGradient, stop, sample } from './gradient.js';
import { fromFunction, simplifyTo } from './analysis.js';

const R = (key, label, min, max, step, def) => ({ key, label, min, max, step, def, type: 'range' });
const S = (key, label, options, def) => ({ key, label, options, def, type: 'select' });
const B = (key, label, def) => ({ key, label, def, type: 'check' });
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const between = (r, a, b) => a + (b - a) * r();
const fx = (v, d = 2) => +v.toFixed(d);
const safeLch = (L, C, H, k = 0.98) => oklchToSrgb([clamp01(L), Math.max(0, Math.min(C, maxChroma(clamp01(L), H) * k)), H]);
const lum = l => 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];

// ── spectral helpers ────────────────────────────────────────────────────────────────────────────
const WL = []; for (let w = 380; w <= 780; w += 5) WL.push(w);
const CMF = WL.map(cieXYZ);
// linear RGB of a spectrum, white-balanced so that the reference spectrum `ref` (array over WL) comes out neutral grey of Y=1
function balancer(ref) {
  let X = 0, Y = 0, Z = 0;
  WL.forEach((w, i) => { X += ref[i] * CMF[i][0]; Y += ref[i] * CMF[i][1]; Z += ref[i] * CMF[i][2]; });
  const white = xyzToLinear([X / Y, 1, Z / Y]);
  return spec => {
    let x = 0, y = 0, z = 0;
    WL.forEach((w, i) => { const s = spec[i] * ref[i]; x += s * CMF[i][0]; y += s * CMF[i][1]; z += s * CMF[i][2]; });
    const l = xyzToLinear([x / Y, y / Y, z / Y]);
    return [l[0] / white[0], l[1] / white[1], l[2] / white[2]];
  };
}
const FLAT = WL.map(() => 1);
const SUN = WL.map(w => planck(w, 5778));
const balFlat = balancer(FLAT), balSun = balancer(SUN);

// bring a linear colour into gamut: negatives → add white (desaturate), >1 → roll toward white, keeping luminance
export function fitLinear(l) {
  let c = l.slice(), Y = Math.max(0, lum(c));
  const mn = Math.min(c[0], c[1], c[2]);
  if (mn < 0) { const k = Y / Math.max(1e-9, Y - mn); c = c.map(v => Y + (v - Y) * k); }
  const mx = Math.max(c[0], c[1], c[2]);
  if (mx > 1) {
    if (Y >= 1) return [1, 1, 1];
    const k = (1 - Y) / Math.max(1e-9, mx - Y);
    c = c.map(v => Y + (v - Y) * k);
  }
  return c.map(clamp01);
}
// vivid colour of one wavelength (max channel 1)
const specCache = new Map();
export function spectralLinear(w) {
  const key = Math.round(w * 4);
  if (specCache.has(key)) return specCache.get(key);
  let l = xyzToLinear(cieXYZ(w));
  const mn = Math.min(l[0], l[1], l[2]);
  if (mn < 0) l = l.map(x => x - mn);
  const mx = Math.max(l[0], l[1], l[2], 1e-9);
  l = l.map(x => x / mx);
  specCache.set(key, l);
  return l;
}

// two-beam thin-film reflectance colour. d: film thickness nm, n: film index, sub: 'air' | 'water' | 'metal', angle: degrees
export function thinFilmLinear(d, n, sub, angle = 0) {
  const ns = sub === 'water' ? 1.33 : sub === 'glass' ? 1.52 : 1.0;
  const st = Math.sin(angle * Math.PI / 180) / n, ct = Math.sqrt(Math.max(0, 1 - st * st));
  const r1 = (1 - n) / (1 + n);
  const r2 = sub === 'metal' ? 0.45 : (n - ns) / (n + ns);   // metal: strong back reflection (artistic, tuned for vivid temper colours)
  const norm = (Math.abs(r1) + Math.abs(r2)) ** 2;
  const spec = WL.map(w => {
    const delta = 4 * Math.PI * n * d * ct / w;
    return (r1 * r1 + r2 * r2 + 2 * r1 * r2 * Math.cos(delta)) / norm;
  });
  return balFlat(spec);
}

// sample a function of t into linear colours, normalise to peak luminance × exposure, fit gamut, simplify
function fromLinearFn(fn, name, opts) {
  const N = opts.samples || 256, lin = [];
  let peak = 1e-9;
  for (let i = 0; i < N; i++) { const l = fn(i / (N - 1)); lin.push(l); peak = Math.max(peak, lum(l)); }
  const k = opts.normalize === false ? (opts.exposure || 1) : (opts.exposure || 1) * (opts.peak || 0.8) / peak;
  const st = lin.map((l, i) => stop(i / (N - 1), linearToSrgb(fitLinear(l.map(v => v * k)))));
  const g = makeGradient(st, { name, space: 'oklab', tags: opts.tags });
  const s = simplifyTo(g, opts.maxStops || 24);
  s.name = name; s.tags = opts.tags || []; s.interp = opts.interp || 'spline';
  return s;
}

// ── physics data ────────────────────────────────────────────────────────────────────────────────
// approximate visible lines [nm, relative intensity]
export const LINES = {
  Hydrogen: [[656.3, 1], [486.1, 0.32], [434.0, 0.16], [410.2, 0.08], [397.0, 0.04]],
  Helium: [[447.1, 0.45], [471.3, 0.12], [492.2, 0.1], [501.6, 0.3], [587.6, 1], [667.8, 0.3], [706.5, 0.22]],
  Neon: [[585.2, 0.5], [588.2, 0.3], [594.5, 0.4], [597.6, 0.2], [607.4, 0.4], [609.6, 0.5], [614.3, 0.6], [616.4, 0.3], [621.7, 0.3],
    [626.6, 0.5], [633.4, 0.6], [638.3, 0.7], [640.2, 1], [650.6, 0.7], [659.9, 0.3], [667.8, 0.4], [692.9, 0.5], [703.2, 0.7]],
  Sodium: [[589.0, 1], [589.6, 0.6], [568.8, 0.06], [498.3, 0.03], [616.0, 0.03]],
  Mercury: [[404.7, 0.4], [407.8, 0.1], [435.8, 1], [491.6, 0.05], [546.1, 0.9], [577.0, 0.3], [579.1, 0.3], [623.4, 0.05]],
  Argon: [[415.9, 0.2], [420.1, 0.3], [427.2, 0.15], [434.8, 0.3], [451.1, 0.15], [480.6, 0.3], [487.99, 0.4], [696.5, 0.6], [706.7, 0.5], [738.4, 0.5], [750.4, 1], [763.5, 0.9]],
  'Oxygen (aurora)': [[557.7, 1], [630.0, 0.45], [636.4, 0.15], [777.4, 0.2]],
  'Nitrogen (aurora)': [[391.4, 0.6], [427.8, 0.9], [470.9, 0.25], [522.8, 0.1], [650.0, 0.15], [661.0, 0.2], [670.5, 0.12]],
  'Sun (Fraunhofer)': [[393.4, 1], [396.8, 0.9], [430.8, 0.5], [438.4, 0.3], [486.1, 0.6], [516.7, 0.35], [518.4, 0.4], [527.0, 0.35],
    [589.0, 0.7], [589.6, 0.65], [656.3, 0.8], [686.7, 0.6], [759.4, 0.9]],
};
// pure-water absorption (1/m, after Pope & Fry 1997), 400–700 nm every 20 nm
const AW = [[400, 0.0066], [420, 0.0045], [440, 0.0064], [460, 0.0092], [480, 0.0145], [500, 0.0257], [520, 0.0477], [540, 0.0638],
  [560, 0.0708], [580, 0.108], [600, 0.2224], [620, 0.2755], [640, 0.30], [660, 0.41], [680, 0.465], [700, 0.624], [720, 1.17], [760, 2.5], [800, 2.0]];
const interpTable = (T, x) => {
  if (x <= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [x0, y0] = T[i - 1], [x1, y1] = T[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
  return T[T.length - 1][1];
};
export const WATERS = {
  'Tropical clear': { chl: 0.05, cdom: 0.004, bbp: 0.0006 },
  'Open ocean': { chl: 0.3, cdom: 0.02, bbp: 0.0015 },
  'Glacial (rock flour)': { chl: 0.1, cdom: 0.01, bbp: 0.035 },
  Coastal: { chl: 3, cdom: 0.15, bbp: 0.012 },
  'Green lake': { chl: 12, cdom: 0.4, bbp: 0.02 },
  'Tea / peat water': { chl: 1, cdom: 2.5, bbp: 0.006 },
};
const BOTTOMS = { 'White sand': 0.55, Sand: 0.32, 'Dark rock': 0.06, None: 0 };
const kasten = e => { const ee = Math.max(-3.5, e); return 1 / (Math.sin(ee * Math.PI / 180) + 0.50572 * Math.pow(ee + 6.07995, -1.6364)); };

// ── metals: linear F0 (approximate, after common PBR tables) ─────────────────────────────────────
export const METALS = {
  Gold: [1.0, 0.766, 0.336], Silver: [0.972, 0.96, 0.915], Copper: [0.955, 0.638, 0.538], 'Rose gold': [0.98, 0.72, 0.62],
  Brass: [0.91, 0.778, 0.423], Bronze: [0.8, 0.55, 0.32], Aluminium: [0.913, 0.922, 0.924], Platinum: [0.673, 0.637, 0.585],
  Chrome: [0.55, 0.556, 0.554], Titanium: [0.616, 0.582, 0.544], Gunmetal: [0.36, 0.38, 0.41],
  'Bismuth (oxide)': 'film', 'Anodised titanium': 'film',
};

// ── natural materials ──────────────────────────────────────────────────────────────────────────
// ramp: colours across t (optional positions); strata: random layered bands from a palette; veins: base ramp with thin veins
export const MATERIALS = {
  Fire: { type: 'ramp', c: ['#000000', '#2a0500', '#7a0f02', '#c62d04', '#f2700d', '#fdb42e', '#fff1a8'], p: [0, 0.12, 0.3, 0.48, 0.64, 0.8, 1] },
  Lava: { type: 'ramp', c: ['#050404', '#1c1513', '#3b1410', '#8c1a07', '#d9420b', '#ff8c1a', '#ffd45c'], p: [0, 0.25, 0.45, 0.6, 0.75, 0.88, 1] },
  Ice: { type: 'ramp', c: ['#06142e', '#0d3b66', '#1f7fb0', '#62c3e0', '#b8ecf5', '#f4fdff'] },
  'Ocean depth': { type: 'ramp', c: ['#020814', '#04213f', '#064d77', '#0b7f9e', '#2bb3b8', '#8fe0cf', '#f2f6ee'] },
  Forest: { type: 'ramp', c: ['#06110a', '#10301a', '#1f4d24', '#3e6e2a', '#6f9a34', '#b3c95a', '#e9eda0'] },
  Autumn: { type: 'ramp', c: ['#2b120a', '#6a1f0f', '#a8340f', '#d9661a', '#eda12b', '#f6d46b', '#fbf0c2'] },
  'Desert dusk': { type: 'ramp', c: ['#1d1838', '#3d2c5c', '#7a4a78', '#c06f7c', '#ef9f7d', '#fbd08e', '#fff1cf'] },
  Nebula: { type: 'ramp', c: ['#020108', '#1b0a33', '#4a1063', '#8e1f7d', '#d0458f', '#f08fb0', '#7fd3e6', '#f7fbff'], p: [0, 0.15, 0.3, 0.45, 0.6, 0.72, 0.86, 1] },
  Aurora: { type: 'ramp', c: ['#030915', '#06243a', '#0b5c4a', '#21b46f', '#7dff9e', '#5ad1c4', '#7a4fb8', '#e06fc9'] },
  Smoke: { type: 'ramp', c: ['#050506', '#1b1c20', '#3a3d45', '#626876', '#959cab', '#c9ced8', '#f3f4f6'] },
  'Amethyst geode': { type: 'ramp', c: ['#12051f', '#2f0f4d', '#5b2489', '#8b54c2', '#b98fe0', '#e2cff5', '#fbf8ff'] },
  Sandstone: { type: 'strata', c: ['#7b3f1d', '#a4592b', '#c98a4b', '#e2b47a', '#f1d9ac', '#b5652f', '#8f4a26', '#d8a066'], n: [8, 16] },
  Rust: { type: 'strata', c: ['#1e0f08', '#4a1d0c', '#7f3110', '#b2521a', '#d47a2c', '#8a6a4a', '#3a2a20'], n: [7, 14] },
  Malachite: { type: 'strata', c: ['#062a1c', '#0d4a30', '#14684a', '#1f8a5f', '#38b27c', '#7fd6a7', '#0a3a26'], n: [18, 36] },
  Marble: { type: 'veins', c: ['#f4f1ea', '#ebe6dc', '#f8f6f2', '#efeae1'], v: ['#6b6b6e', '#2d2d30', '#a8a39a'], n: [3, 8], w: 0.006 },
  'Green marble': { type: 'veins', c: ['#0f3d2e', '#145a42', '#0b2e22', '#18664b'], v: ['#e8efe9', '#9ec7b3', '#d9e6dd'], n: [4, 9], w: 0.006 },
  Opal: { type: 'veins', c: ['#eef2f5', '#dfe8ee', '#f7f9fb', '#e6eef2'], v: ['#3fd0c9', '#6a7cff', '#ff7ab6', '#ffd166', '#5ef08a'], n: [5, 10], w: 0.018 },
};

// ── value noise ────────────────────────────────────────────────────────────────────────────────
function noise1(seed) {
  const r = rng(seed), T = Array.from({ length: 256 }, () => r());
  return x => {
    const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    return T[i & 255] + (T[(i + 1) & 255] - T[i & 255]) * u;
  };
}
function fbm(n, x, oct, gain = 0.5) {
  let s = 0, a = 1, tot = 0, f = 1;
  for (let o = 0; o < oct; o++) { s += a * n(x * f + o * 17.31); tot += a; a *= gain; f *= 2; }
  return s / tot;
}

// ── colour jitter in OKLCH ─────────────────────────────────────────────────────────────────────
function jitter(rgb, r, v) {
  const [L, C, H] = labToLch(srgbToOklab(rgb));
  const L2 = clamp01(L + (r() - 0.5) * 0.16 * v);
  const C2 = Math.max(0, C * (1 + (r() - 0.5) * 0.7 * v));
  const H2 = H + (r() - 0.5) * 50 * v;
  return oklabToSrgb(lchToLab([L2, C2, H2]));
}
const hexRgb = h => parseHex(h).c.slice(0, 3);

// add small in-between stops with OKLab noise (texture)
function addDetail(stops, detail, r) {
  const k = Math.round(detail * 3);
  if (!k) return stops;
  const out = [];
  for (let i = 0; i < stops.length; i++) {
    out.push(stops[i]);
    const a = stops[i], b = stops[i + 1];
    if (!b || b.p - a.p < 1e-4) continue;
    const la = srgbToOklab(a.c), lb = srgbToOklab(b.c);
    for (let j = 1; j <= k; j++) {
      const f = j / (k + 1), amp = 0.05 * detail;
      const lab = [0, 1, 2].map(q => la[q] + (lb[q] - la[q]) * f + (r() - 0.5) * amp * (q ? 0.6 : 1));
      out.push(stop(a.p + (b.p - a.p) * (f + (r() - 0.5) * 0.5 / (k + 1)), oklabToSrgb(lab)));
    }
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
export const EXTRA_GENERATORS = [
  // ── Physics ──
  {
    id: 'thinfilm', group: 'Physics', name: 'Thin film (soap, oil, oxide)',
    hint: 'Interference colours of a film as it gets thicker — soap bubbles, oil slicks, heated metal oxide.',
    params: [S('film', 'Film', ['Soap bubble', 'Oil on water', 'Oxide on metal', 'Coating on glass'], 'Soap bubble'),
      R('d0', 'Thickness start (nm)', 0, 2000, 5, 0), R('d1', 'Thickness end (nm)', 0, 2000, 5, 900),
      R('dn', 'Index tweak (±)', -0.3, 0.3, 0.01, 0), R('angle', 'Viewing angle °', 0, 80, 1, 0),
      R('exp', 'Exposure', 0.2, 2, 0.01, 0.75), R('detail', 'Detail (max stops)', 8, 96, 1, 40)],
    make(P) {
      const sub = { 'Soap bubble': 'air', 'Oil on water': 'water', 'Oxide on metal': 'metal', 'Coating on glass': 'glass' }[P.film] || 'air';
      const n = ({ air: 1.33, water: 1.47, metal: 2.3, glass: 1.9 })[sub] + (+P.dn || 0);
      return fromLinearFn(t => thinFilmLinear(P.d0 + (P.d1 - P.d0) * t, n, sub, P.angle),
        'Thin film ' + P.film.toLowerCase(), { samples: 384, maxStops: P.detail | 0, exposure: P.exp, normalize: false, tags: ['physical', 'iridescent'] });
    },
    random(r) {
      const film = pick(r, ['Soap bubble', 'Oil on water', 'Oxide on metal', 'Coating on glass']);
      const d0 = Math.round(between(r, 0, 400) / 5) * 5;
      return { film, dn: fx(between(r, -0.08, 0.08)), d0, d1: d0 + Math.round(between(r, 300, 1400) / 5) * 5, angle: Math.round(between(r, 0, 50)), exp: fx(between(r, 0.6, 1)), detail: 40 };
    },
  },
  {
    id: 'emission', group: 'Physics', name: 'Emission & absorption lines',
    hint: 'Spectral lines of glowing gases (neon signs, nebulae, aurora) or the dark Fraunhofer lines in sunlight.',
    params: [S('el', 'Element', Object.keys(LINES), 'Hydrogen'), S('mode', 'Mode', ['emission', 'absorption'], 'emission'),
      R('w0', 'λ start (nm)', 380, 700, 1, 380), R('w1', 'λ end (nm)', 420, 780, 1, 720),
      R('width', 'Line width (nm)', 0.5, 20, 0.1, 3), R('glow', 'Glow halo', 0, 1, 0.01, 0.4),
      R('bg', 'Background spectrum', 0, 0.6, 0.01, 0.04), R('gain', 'Brightness', 0.3, 4, 0.01, 1.4),
      R('detail', 'Detail (max stops)', 16, 128, 1, 64)],
    make(P) {
      const L = LINES[P.el] || LINES.Hydrogen, absorb = P.mode === 'absorption';
      const w = Math.max(0.3, P.width);
      const prof = lam => L.reduce((s, [c, a]) => {
        const d = lam - c;
        return s + a * (Math.exp(-0.5 * (d / w) ** 2) + P.glow * 0.35 * Math.exp(-Math.abs(d) / (w * 5)));
      }, 0);
      return fromLinearFn(t => {
        const lam = P.w0 + (P.w1 - P.w0) * t, sc = spectralLinear(lam);
        const taper = Math.min(1, cieXYZ(lam)[1] * 4 + 0.08);
        if (absorb) { const k = Math.max(0, 1 - Math.min(1, prof(lam))); return sc.map(v => (0.25 + 0.75 * v) * k * taper * P.gain * 0.7); }
        const I = prof(lam) * P.gain + P.bg * taper;
        return sc.map(v => v * I);
      }, P.el + (absorb ? ' absorption' : ' emission'), { samples: 1024, maxStops: P.detail | 0, normalize: false, interp: 'linear', tags: ['physical', 'spectrum'] });
    },
    random(r) {
      const el = pick(r, Object.keys(LINES));
      return { el, mode: el.startsWith('Sun') ? 'absorption' : (r() < 0.15 ? 'absorption' : 'emission'), w0: 380, w1: 720,
        width: fx(between(r, 1.2, 8), 1), glow: fx(between(r, 0.1, 0.8)), bg: fx(between(r, 0, 0.12)), gain: fx(between(r, 1, 2.2)), detail: 64 };
    },
  },
  {
    id: 'sky', group: 'Physics', name: 'Sky & sunlight (scattering)',
    hint: 'Rayleigh + haze scattering of sunlight through the atmosphere, with ozone for the blue hour.',
    params: [S('view', 'Show', ['Sky: horizon → zenith', 'Sky overhead: day → dusk', 'Sun disc: noon → sunset'], 'Sky: horizon → zenith'),
      R('sun', 'Sun elevation °', -4, 90, 0.5, 8), R('az', 'Facing (0 = toward sun)', 0, 180, 1, 0),
      R('haze', 'Haze', 0, 4, 0.01, 0.6), R('ozone', 'Ozone', 0, 3, 0.01, 1),
      R('exp', 'Exposure', 0.2, 3, 0.01, 1), B('flip', 'Reverse', false)],
    make(P) {
      const tauR = WL.map(w => 0.098 * Math.pow(550 / w, 4.08));
      const tauA = WL.map(w => P.haze * 0.07 * Math.pow(550 / w, 1.3));
      const tauO = WL.map(w => P.ozone * 0.08 * Math.exp(-(((w - 600) / 75) ** 2)));
      const tau = WL.map((w, i) => tauR[i] + tauA[i] + tauO[i]);
      const hg = (c, g) => (1 - g * g) / Math.pow(1 + g * g - 2 * g * c, 1.5) / (4 * Math.PI);
      const skyAt = (es, ev, phi) => {
        const r = Math.PI / 180, ms = kasten(es), mv = kasten(ev);
        const cg = Math.sin(es * r) * Math.sin(ev * r) + Math.cos(es * r) * Math.cos(ev * r) * Math.cos(phi * r);
        const pR = 3 / (16 * Math.PI) * (1 + cg * cg), pA = hg(cg, 0.72);
        return balSun(WL.map((w, i) => {
          const tt = tau[i], scat = tauR[i] * pR + tauA[i] * pA;
          const dm = mv - ms;
          const path = Math.abs(dm) < 1e-4 ? tt * mv * Math.exp(-tt * mv) : mv * (Math.exp(-tt * ms) - Math.exp(-tt * mv)) / dm;
          return scat * path / Math.max(1e-6, tt) * 4 * Math.PI;
        }));
      };
      const sunAt = es => balSun(WL.map((w, i) => Math.exp(-tau[i] * kasten(es))));
      const fn = t => {
        const u = P.flip ? 1 - t : t;
        if (P.view.startsWith('Sun disc')) return sunAt(90 - u * 92.5);
        if (P.view.startsWith('Sky overhead')) return skyAt(60 - u * 64, 90, 0);
        return skyAt(P.sun, 0.5 + u * 89.5, P.az);
      };
      return fromLinearFn(fn, P.view.startsWith('Sun') ? 'Sunlight' : 'Sky', { samples: 128, maxStops: 14, exposure: P.exp, tags: ['physical', 'sky'] });
    },
    random(r) {
      return { view: pick(r, ['Sky: horizon → zenith', 'Sky: horizon → zenith', 'Sky overhead: day → dusk', 'Sun disc: noon → sunset']),
        sun: fx(between(r, -3, 40), 1), az: Math.round(between(r, 0, 180)), haze: fx(between(r, 0.1, 2.5)), ozone: fx(between(r, 0.6, 1.6)), exp: fx(between(r, 0.8, 1.4)), flip: false };
    },
  },
  {
    id: 'water', group: 'Physics', name: 'Water depth',
    hint: 'Colour of water over a bottom as it deepens — absorption, algae, dissolved organics and back-scatter.',
    params: [S('type', 'Water', Object.keys(WATERS), 'Tropical clear'), S('bottom', 'Bottom', Object.keys(BOTTOMS), 'White sand'),
      R('depth', 'Max depth (m)', 0.5, 120, 0.5, 30), R('curve', 'Depth curve', 0.5, 3, 0.01, 1.5),
      B('dark', 'Fade into darkness', true), R('exp', 'Exposure', 0.3, 3, 0.01, 1)],
    make(P) {
      const W = WATERS[P.type] || WATERS['Tropical clear'], rho = BOTTOMS[P.bottom] ?? 0.32;
      const a = WL.map(w => interpTable(AW, w) + 0.06 * Math.pow(W.chl, 0.65) * (Math.exp(-(((w - 440) / 45) ** 2)) + 0.45 * Math.exp(-(((w - 675) / 15) ** 2)) + 0.15)
        + W.cdom * Math.exp(-0.014 * (w - 440)));
      const bb = WL.map(w => 0.0038 * Math.pow(400 / w, 4.32) + W.bbp * Math.pow(550 / w, 0.8));
      const K = WL.map((w, i) => 1.1 * (a[i] + bb[i]));
      const Rinf = WL.map((w, i) => 0.33 * bb[i] / (a[i] + bb[i]));
      const sandTint = w => rho * (P.bottom === 'Sand' ? 0.75 + 0.5 * (w - 400) / 380 : 1);
      const k490 = K[WL.indexOf(490)];
      const fn = t => {
        const z = P.depth * Math.pow(t, P.curve);
        const spec = WL.map((w, i) => { const e = Math.exp(-2 * K[i] * z); return Rinf[i] * (1 - e) + sandTint(w) * 0.5 * e; });
        let l = balSun(spec);
        if (P.dark) { const f = Math.exp(-k490 * z * 0.6); l = l.map(v => v * f); }
        return l;
      };
      return fromLinearFn(fn, 'Water · ' + P.type.toLowerCase(), { samples: 128, maxStops: 14, exposure: P.exp, tags: ['physical', 'water'] });
    },
    random(r) {
      return { type: pick(r, Object.keys(WATERS)), bottom: pick(r, ['White sand', 'Sand', 'Sand', 'Dark rock', 'None']), depth: Math.round(between(r, 5, 80)),
        curve: fx(between(r, 1, 2.2)), dark: r() < 0.7, exp: fx(between(r, 0.9, 1.3)) };
    },
  },

  // ── Banded / cyclic ──
  {
    id: 'banded', group: 'Banded & cyclic', name: 'Banded / cyclic',
    hint: 'Repeats a palette in N bands for deep zooms — "Current gradient" bands whatever you had loaded.',
    params: [S('src', 'Source', ['Current gradient', 'Hue cycle', 'Light / dark'], 'Current gradient'),
      S('pattern', 'Pattern', ['repeat', 'mirror', 'steps', 'alternate'], 'repeat'),
      R('n', 'Bands', 2, 64, 1, 8), R('soft', 'Edge softness', 0, 1, 0.01, 0), R('shade', 'Shading inside band', 0, 1, 0.01, 0.35),
      R('contrast', 'Alternate contrast', 0, 1, 0.01, 0.35), R('phase', 'Phase', 0, 1, 0.01, 0),
      R('H', 'Hue (cycle sources)', 0, 360, 1, 30), R('drift', 'Hue drift per band °', -90, 90, 1, 0),
      R('L', 'Lightness (cycle sources)', 0.2, 0.9, 0.01, 0.65), R('C', 'Chroma (cycle sources)', 0, 0.3, 0.005, 0.14),
      B('loop', 'Loop seamlessly', true)],
    make(P, seed, ctx) {
      const n = Math.max(2, P.n | 0);
      const base = ctx && ctx.base && ctx.base.stops ? ctx.base : null;
      const pal = (u, i) => {
        if (P.src === 'Current gradient' && base) return sample(base, clamp01(u)).slice(0, 3);
        const H = P.H + i * P.drift;
        if (P.src === 'Light / dark') return safeLch(0.15 + 0.8 * u, P.C, H);
        return safeLch(P.L + 0.08 * Math.sin(2 * Math.PI * u), P.C, H + 360 * u);
      };
      const shadeIt = (c, u) => {
        if (!P.shade) return c;
        const lab = srgbToOklab(c);
        lab[0] *= 1 - P.shade * 0.6 * u;
        return oklabToSrgb(lab);
      };
      const bandColour = (i, u) => {         // i: band index, u ∈ [0,1] inside band
        let c, uu = u;
        switch (P.pattern) {
          case 'mirror': uu = i % 2 ? 1 - u : u; c = pal(uu, i); break;
          case 'steps': c = pal((i + 0.5) / n, i); break;
          case 'alternate': {
            c = pal((i + 0.5) / n, i);
            const lab = srgbToOklab(c); lab[0] = clamp01(lab[0] * (i % 2 ? 1 - 0.55 * P.contrast : 1 + 0.25 * P.contrast)); c = oklabToSrgb(lab);
            break;
          }
          default: {
            c = pal(u, i);
            if (P.loop && u > 0.8) {
              const f = (u - 0.8) / 0.2, a = srgbToOklab(c), b = srgbToOklab(pal(0, i + 1));
              c = oklabToSrgb(a.map((v, k) => v + (b[k] - v) * f * f * (3 - 2 * f)));
            }
          }
        }
        return shadeIt(c, P.pattern === 'steps' || P.pattern === 'alternate' ? u : (P.pattern === 'mirror' ? uu : u));
      };
      const flat = (P.pattern === 'steps' || P.pattern === 'alternate') && !P.shade;
      const K = flat ? 2 : Math.max(2, Math.min(6, Math.floor(160 / n)));
      const w = P.soft * 0.5 / n;
      const stops = [];
      const ph = P.phase;
      for (let j = 0; j < n; j++) {
        const a = j / n + (j === 0 ? 0 : w / 2), b = (j + 1) / n - (j === n - 1 ? 0 : w / 2);
        for (let k = 0; k < K; k++) {
          const f = k / (K - 1);
          stops.push(stop(a + (b - a) * f, bandColour(j, f)));
        }
      }
      // phase: rotate the pattern along t (wraps around)
      let out = stops;
      if (ph > 0 && ph < 1) {
        const g0 = makeGradient(stops.map(x => Object.assign({}, x)), { space: 'oklab', interp: 'linear' });
        const cut = sample(g0, ph).slice(0, 3);
        const hi = stops.filter(x => x.p >= ph).map(x => stop(x.p - ph, x.c));
        const lo = stops.filter(x => x.p < ph).map(x => stop(x.p + 1 - ph, x.c));
        out = [stop(0, cut), ...hi, ...lo, stop(1, cut)];
      }
      return makeGradient(out, { name: `Banded ×${n}`, space: 'oklab', interp: 'linear', tags: ['banded', 'cyclic'] });
    },
    random(r) {
      return { src: pick(r, ['Hue cycle', 'Hue cycle', 'Light / dark']), pattern: pick(r, ['repeat', 'mirror', 'steps', 'alternate']),
        n: pick(r, [3, 4, 5, 6, 8, 8, 12, 16, 24]), soft: r() < 0.5 ? 0 : fx(between(r, 0.1, 0.8)), shade: fx(between(r, 0, 0.6)),
        contrast: fx(between(r, 0.2, 0.7)), phase: 0, H: Math.round(r() * 360), drift: Math.round(between(r, -40, 40)),
        L: fx(between(r, 0.5, 0.8)), C: fx(between(r, 0.08, 0.2), 3), loop: true };
    },
  },

  // ── Metallic ──
  {
    id: 'metal', group: 'Metallic', name: 'Metallic & specular', seeded: true,
    hint: 'Polished metal across a curved surface: tinted reflections, sharp highlights, Fresnel rims. Re-roll moves the lights.',
    params: [S('metal', 'Metal', Object.keys(METALS), 'Gold'), S('light', 'Lighting', ['studio', 'horizon', 'brushed'], 'studio'),
      R('hl', 'Highlights', 1, 6, 1, 2), R('sharp', 'Highlight sharpness', 0, 1, 0.01, 0.7), R('shadow', 'Shadow depth', 0, 1, 0.01, 0.6),
      R('tint', 'Colour depth', 1, 3, 0.01, 1.7), R('exp', 'Exposure', 0.3, 3, 0.01, 1.2), B('fresnel', 'Bright rims (Fresnel)', true), R('detail', 'Detail (max stops)', 8, 64, 1, 28)],
    make(P, seed) {
      const r = rng(seed);
      const F = METALS[P.metal] || METALS.Gold;
      const film = F === 'film', filmN = P.metal.startsWith('Bismuth') ? 2.2 : 2.45;
      const d0 = between(r, 60, 260), dr = between(r, 120, 380), wob = between(r, 0, 6.28);
      const lights = Array.from({ length: P.hl | 0 }, () => ({ c: between(r, 0.08, 0.92), k: between(r, 1.2, 4) }));
      const wid = 0.14 * (1 - P.sharp) + 0.006;
      const nz = noise1(seed ^ 0x5bd1);
      const env = t => {
        let e;
        if (P.light === 'horizon') {
          const h = 0.42 + (lights[0].c - 0.5) * 0.3;
          if (t < h) e = [0.07, 0.055, 0.04].map(v => v * (1 - P.shadow * 0.8) * (0.6 + 0.4 * t / h));
          else { const u = (t - h) / (1 - h); e = [1.25 - 0.9 * u, 1.3 - 0.75 * u, 1.4 - 0.45 * u]; }
          const hb = 3.5 * Math.exp(-(((t - h - wid * 0.6) / (wid * 0.6)) ** 2));
          e = e.map(v => v + hb);
        } else {
          const amb = 0.02 + 0.22 * (1 - P.shadow);
          let s = amb;
          lights.forEach(L => { s += L.k * Math.exp(-(((t - L.c) / wid) ** 2)) + 0.35 * Math.exp(-(((t - L.c) / (wid * 4 + 0.04)) ** 2)); });
          if (P.light === 'brushed') s *= 0.75 + 0.5 * fbm(nz, t * 60, 3) + 0.25 * Math.sin(t * 300 + wob);
          e = [s, s, s];
        }
        return e;
      };
      const fn = t => {
        const F0 = (film ? thinFilmLinear(d0 + dr * t + 40 * Math.sin(t * 9 + wob), filmN, 'metal').map(v => 0.12 + 0.88 * clamp01(v)) : F).map(v => Math.pow(v, P.tint || 1));
        const e = env(t);
        const ct = Math.cos((t - 0.5) * Math.PI * 0.96);
        const fr = P.fresnel ? Math.pow(1 - ct, 5) : 0;
        return e.map((v, k) => v * (F0[k] + (1 - F0[k]) * fr) * P.exp * 0.55);
      };
      return fromLinearFn(fn, P.metal, { samples: 512, maxStops: P.detail | 0, normalize: false, tags: ['metal'] });
    },
    random(r) {
      return { metal: pick(r, Object.keys(METALS)), light: pick(r, ['studio', 'studio', 'horizon', 'brushed']), hl: 1 + Math.floor(r() * 4),
        tint: fx(between(r, 1.3, 2.2)), sharp: fx(between(r, 0.4, 0.95)), shadow: fx(between(r, 0.3, 0.9)), exp: fx(between(r, 0.9, 1.6)), fresnel: r() < 0.7, detail: 28 };
    },
  },

  // ── Noise ──
  {
    id: 'noise', group: 'Random', name: 'Noise gradient', seeded: true,
    hint: 'Fractal noise steering hue, lightness and chroma along the gradient. Chaos = how fast it wanders, grain = fine texture.',
    params: [R('H', 'Base hue', 0, 360, 1, 210), R('Hr', 'Hue range °', 0, 360, 1, 120),
      R('L', 'Lightness', 0.1, 0.95, 0.01, 0.6), R('Lr', 'Lightness range', 0, 0.5, 0.01, 0.25), R('trend', 'Dark → light trend', -1, 1, 0.01, 0.3),
      R('C', 'Chroma', 0, 0.3, 0.005, 0.12), R('Cr', 'Chroma range', 0, 0.2, 0.005, 0.06),
      R('chaos', 'Chaos', 0, 1, 0.01, 0.3), R('oct', 'Octaves', 1, 5, 1, 3), R('grain', 'Grain', 0, 1, 0.01, 0),
      R('detail', 'Detail (max stops)', 4, 64, 1, 14)],
    make(P, seed) {
      const nh = noise1(seed), nl = noise1(seed ^ 0x9e37), nc = noise1(seed ^ 0x51ed), ng = noise1(seed ^ 0x2c1b);
      const f = 1.2 + P.chaos * 14, oc = P.oct | 0;
      return fromFunction(t => {
        const x = t * f;
        const H = P.H + P.Hr * (fbm(nh, x, oc) - 0.5) * 2;
        let L = P.L + P.trend * 0.45 * (t - 0.5) + P.Lr * (fbm(nl, x + 3.1, oc) - 0.5) * 2;
        if (P.grain) L += P.grain * 0.12 * (ng(t * 90) - 0.5) * 2;
        const C = P.C + P.Cr * (fbm(nc, x + 7.7, oc) - 0.5) * 2;
        return safeLch(L, C, H);
      }, 'Noise', { samples: 384, maxStops: P.detail | 0, interp: P.grain > 0.2 ? 'linear' : 'spline', tags: ['noise', 'random'] });
    },
    random(r) {
      return { H: Math.round(r() * 360), Hr: Math.round(between(r, 20, 260)), L: fx(between(r, 0.4, 0.75)), Lr: fx(between(r, 0.1, 0.35)), trend: fx(between(r, -0.6, 0.9)),
        C: fx(between(r, 0.05, 0.2), 3), Cr: fx(between(r, 0, 0.1), 3), chaos: fx(between(r, 0, 0.8)), oct: 2 + Math.floor(r() * 3), grain: r() < 0.25 ? fx(between(r, 0.2, 0.7)) : 0, detail: 16 };
    },
  },

  // ── Materials ──
  {
    id: 'material', group: 'Materials', name: 'Natural materials', seeded: true,
    hint: 'Fire, lava, ice, ocean, forest, stone, marble, opal, nebula… Variation and Re-roll give a new take every time.',
    params: [S('mat', 'Material', Object.keys(MATERIALS), 'Fire'), R('vary', 'Variation', 0, 1, 0.01, 0.35),
      R('detail', 'Detail / texture', 0, 1, 0.01, 0.2), R('soft', 'Softness (stone, veins)', 0, 1, 0.01, 0.3), B('rev', 'Reverse', false)],
    make(P, seed) {
      const M = MATERIALS[P.mat] || MATERIALS.Fire, r = rng(seed), v = P.vary;
      let st = [];
      if (M.type === 'ramp') {
        const n = M.c.length, pos = M.p || M.c.map((_, i) => i / (n - 1));
        let ps = pos.map((p, i) => (i === 0 || i === n - 1) ? p : p + (r() - 0.5) * v * 0.6 * Math.min(p - pos[i - 1], pos[i + 1] - p));
        st = M.c.map((h, i) => stop(ps[i], v ? jitter(hexRgb(h), r, v) : hexRgb(h)));
      } else if (M.type === 'strata') {
        const n = Math.round(between(r, M.n[0], M.n[1]));
        const ws = Array.from({ length: n }, () => -Math.log(1 - r() * 0.95) + 0.15);
        const tot = ws.reduce((a, b) => a + b, 0);
        let p = 0, last = -1;
        const edge = 0.5 * P.soft / n;
        ws.forEach((w, i) => {
          let ci = Math.floor(r() * M.c.length); if (ci === last) ci = (ci + 1) % M.c.length; last = ci;
          const c = jitter(hexRgb(M.c[ci]), r, 0.2 + v);
          const a = p / tot, b = (p + w) / tot; p += w;
          st.push(stop(i === 0 ? 0 : a + edge, c), stop(i === n - 1 ? 1 : Math.max(a + edge, b - edge), c));
        });
      } else {
        const nb = M.c.length;
        const baseCols = M.c.map(h => jitter(hexRgb(h), r, v * 0.6));
        const baseAt = t => {
          const x = t * (nb - 1), i = Math.min(nb - 2, Math.floor(x)), f = x - i;
          const a = srgbToOklab(baseCols[i]), b = srgbToOklab(baseCols[i + 1]);
          return oklabToSrgb(a.map((q, k) => q + (b[k] - q) * f));
        };
        const nv = Math.round(between(r, M.n[0], M.n[1]));
        const veins = Array.from({ length: nv }, () => ({ c: between(r, 0.03, 0.97), w: M.w * between(r, 0.4, 1.8) * (1 + P.soft * 2.5), col: jitter(hexRgb(pick(r, M.v)), r, v * 0.8) }))
          .sort((a, b) => a.c - b.c);
        const pts = [0, 1 / 3, 2 / 3, 1].map(t => stop(t, baseAt(t)));
        let prevEnd = 0;
        const kept = [];
        veins.forEach(V => {
          const a = V.c - V.w, b = V.c + V.w;
          if (a <= prevEnd + 0.002 || b >= 0.999) return;
          kept.push(V);
          pts.push(stop(a, baseAt(a)), Object.assign(stop(V.c, V.col), { vein: 1 }), stop(b, baseAt(b)));
          prevEnd = b;
        });
        pts.sort((x, y) => x.p - y.p);
        // keep base anchors only where they don't land inside a vein
        st = pts.filter(s => s.vein || !kept.some(V => s.p > V.c - V.w + 1e-6 && s.p < V.c + V.w - 1e-6)).map(s => stop(s.p, s.c));
      }
      st.sort((a, b) => a.p - b.p);
      if (st[0].p > 0) st.unshift(stop(0, st[0].c));
      if (st[st.length - 1].p < 1) st.push(stop(1, st[st.length - 1].c));
      st = addDetail(st, P.detail, r).map(s => Object.assign(s, { c: s.c.map(clamp01) }));
      if (P.rev) st = st.map(s => stop(1 - s.p, s.c)).reverse();
      const interp = M.type === 'ramp' ? 'spline' : 'linear';
      return makeGradient(st, { name: P.mat, space: 'oklab', interp, tags: ['material', P.mat.toLowerCase()] });
    },
    random(r) {
      return { mat: pick(r, Object.keys(MATERIALS)), vary: fx(between(r, 0.15, 0.7)), detail: fx(between(r, 0, 0.5)), soft: fx(between(r, 0, 0.7)), rev: false };
    },
  },
];

export const GROUP_ORDER = ['Classic', 'Random', 'Physics', 'Banded & cyclic', 'Metallic', 'Materials', 'Image'];
export { srgbToLinear };
