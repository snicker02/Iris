// Iris — colour science core. All colours enter/leave as gamma-encoded sRGB in [0,1].
// OKLab / OKLCH after Björn Ottosson (2020). CVD matrices: Machado, Oliveira & Fernandes (2009), severity 1.0.

export const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;

export function toLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
export function toGamma(c) {
  if (c <= 0.0031308) return 12.92 * c;
  return 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
// sign-preserving versions so out-of-gamut values survive round trips
const lin = c => (c < 0 ? -toLinear(-c) : toLinear(c));
const gam = c => (c < 0 ? -toGamma(-c) : toGamma(c));

export function srgbToLinear(rgb) { return [lin(rgb[0]), lin(rgb[1]), lin(rgb[2])]; }
export function linearToSrgb(l) { return [gam(l[0]), gam(l[1]), gam(l[2])]; }

export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}
export function oklabToLinear([L, a, b]) {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.2914855480 * b;
  const l3 = l * l * l, m3 = m * m * m, s3 = s * s * s;
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3,
  ];
}
export const srgbToOklab = rgb => linearToOklab(srgbToLinear(rgb));
export const oklabToSrgbRaw = lab => linearToSrgb(oklabToLinear(lab));

export function labToLch([L, a, b]) {
  const C = Math.hypot(a, b);
  let H = Math.atan2(b, a) * 180 / Math.PI;
  if (H < 0) H += 360;
  return [L, C, H];
}
export function lchToLab([L, C, H]) {
  const h = H * Math.PI / 180;
  return [L, C * Math.cos(h), C * Math.sin(h)];
}
export const srgbToOklch = rgb => labToLch(srgbToOklab(rgb));

const EPS = 1e-4;
export function inGamut(rgb) { return rgb.every(c => c >= -EPS && c <= 1 + EPS); }

// OKLab → sRGB with gamut mapping: keep L and hue, bisect chroma down until it fits (CSS Color 4 style, simplified).
export function oklabToSrgb(lab) {
  let rgb = oklabToSrgbRaw(lab);
  if (inGamut(rgb)) return rgb.map(clamp01);
  const L = lab[0];
  if (L >= 1) return [1, 1, 1];
  if (L <= 0) return [0, 0, 0];
  const [, C, H] = labToLch(lab);
  let lo = 0, hi = C;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklabToSrgbRaw(lchToLab([L, mid, H])))) lo = mid; else hi = mid;
  }
  return oklabToSrgbRaw(lchToLab([L, lo, H])).map(clamp01);
}
export const oklchToSrgb = lch => oklabToSrgb(lchToLab(lch));

// max in-gamut chroma for a given L,H (used by slider tracks + generators)
export function maxChroma(L, H) {
  let lo = 0, hi = 0.4;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklabToSrgbRaw(lchToLab([L, mid, H])))) lo = mid; else hi = mid;
  }
  return lo;
}

export function rgbToHsl([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}
export function hslToRgb([h, s, l]) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}
export function hsvToRgb([h, s, v]) {
  const l = v * (1 - s / 2);
  const sl = l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l);
  return hslToRgb([h, sl, l]);
}

// ── hex / css parsing ──
export function hex(rgb) {
  return '#' + rgb.map(c => Math.round(clamp01(c) * 255).toString(16).padStart(2, '0')).join('');
}
export function hexA(rgb, a) {
  return a >= 0.999 ? hex(rgb) : hex(rgb) + Math.round(clamp01(a) * 255).toString(16).padStart(2, '0');
}
export function parseHex(s) {
  s = String(s).trim().replace(/^#/, '').replace(/^0x/i, '');
  if (/^[0-9a-f]{3,4}$/i.test(s)) s = s.split('').map(c => c + c).join('');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) return null;
  const n = i => parseInt(s.slice(i, i + 2), 16) / 255;
  return { c: [n(0), n(2), n(4)], a: s.length === 8 ? n(6) : 1 };
}
// parses #hex, rgb()/rgba(), hsl(), oklch(), oklab() and a handful of named colours
const NAMED = {
  black: '000000', white: 'ffffff', red: 'ff0000', lime: '00ff00', green: '008000', blue: '0000ff', yellow: 'ffff00',
  cyan: '00ffff', aqua: '00ffff', magenta: 'ff00ff', fuchsia: 'ff00ff', orange: 'ffa500', purple: '800080',
  gray: '808080', grey: '808080', silver: 'c0c0c0', maroon: '800000', navy: '000080', teal: '008080', olive: '808000',
  pink: 'ffc0cb', gold: 'ffd700', indigo: '4b0082', violet: 'ee82ee', transparent: '00000000',
};
function num(tok, scale) {
  tok = tok.trim();
  if (tok === 'none') return 0;
  if (tok.endsWith('%')) return parseFloat(tok) / 100 * (scale || 1);
  if (tok.endsWith('deg')) return parseFloat(tok);
  if (tok.endsWith('turn')) return parseFloat(tok) * 360;
  if (tok.endsWith('rad')) return parseFloat(tok) * 180 / Math.PI;
  return parseFloat(tok);
}
export function parseColor(str) {
  const s = String(str).trim().toLowerCase();
  if (NAMED[s]) return parseHex(NAMED[s]);
  if (s[0] === '#') return parseHex(s);
  const m = s.match(/^(rgba?|hsla?|oklch|oklab)\(([^)]*)\)$/);
  if (!m) return parseHex(s);
  const parts = m[2].replace(/\s*\/\s*/, ' / ').split(/[\s,]+/).filter(Boolean);
  let a = 1;
  const slash = parts.indexOf('/');
  let v = parts;
  if (slash >= 0) { a = num(parts[slash + 1], 1); v = parts.slice(0, slash); }
  else if (parts.length === 4) { a = num(parts[3], 1); v = parts.slice(0, 3); }
  if (v.length < 3) return null;
  let c;
  switch (m[1]) {
    case 'rgb': case 'rgba': c = v.map(t => (t.trim().endsWith('%') ? num(t, 1) : num(t) / 255)); break;
    case 'hsl': case 'hsla': c = hslToRgb([num(v[0]), num(v[1], 1), num(v[2], 1)]); break;
    case 'oklch': c = oklchToSrgb([num(v[0], 1), num(v[1], 0.4), num(v[2])]); break;
    case 'oklab': c = oklabToSrgb([num(v[0], 1), num(v[1], 0.4), num(v[2], 0.4)]); break;
  }
  if (!c || c.some(x => !isFinite(x))) return null;
  return { c: c.map(clamp01), a: clamp01(isFinite(a) ? a : 1) };
}

// ── perceptual metrics ──
export function deltaE(rgb1, rgb2) {   // ΔE_OK (Euclidean in OKLab), ≈ 1 JND per 0.02
  const a = srgbToOklab(rgb1), b = srgbToOklab(rgb2);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
export function luminance(rgb) {
  const l = srgbToLinear(rgb);
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
}
export function contrastRatio(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// ── colour-vision deficiency simulation (applied in linear RGB) ──
export const CVD = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.011820, 0.042940, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.303900],
};
export function simulateCVD(rgb, kind) {
  if (!kind || kind === 'none') return rgb;
  const l = srgbToLinear(rgb);
  if (kind === 'achroma') {
    const y = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    return linearToSrgb([y, y, y]).map(clamp01);
  }
  const M = CVD[kind];
  if (!M) return rgb;
  return linearToSrgb([
    M[0] * l[0] + M[1] * l[1] + M[2] * l[2],
    M[3] * l[0] + M[4] * l[1] + M[5] * l[2],
    M[6] * l[0] + M[7] * l[1] + M[8] * l[2],
  ]).map(clamp01);
}

// ── CIE 1931 colour matching (Wyman, Sloan & Shirley 2013 multi-lobe fit) ──
function g(x, mu, s1, s2) { const t = (x - mu) / (x < mu ? s1 : s2); return Math.exp(-0.5 * t * t); }
export function cieXYZ(lambda) {
  return [
    1.056 * g(lambda, 599.8, 37.9, 31.0) + 0.362 * g(lambda, 442.0, 16.0, 26.7) - 0.065 * g(lambda, 501.1, 20.4, 26.2),
    0.821 * g(lambda, 568.8, 46.9, 40.5) + 0.286 * g(lambda, 530.9, 16.3, 31.1),
    1.217 * g(lambda, 437.0, 11.8, 36.0) + 0.681 * g(lambda, 459.0, 26.0, 13.8),
  ];
}
export function xyzToLinear([X, Y, Z]) {
  return [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ];
}
// Planck spectral radiance (relative), λ in nm
export function planck(lambda, T) {
  const l = lambda * 1e-9, h = 6.62607015e-34, c = 2.99792458e8, k = 1.380649e-23;
  return (2 * h * c * c) / (Math.pow(l, 5) * (Math.exp((h * c) / (l * k * T)) - 1));
}
export function blackbodyLinear(T) {
  let X = 0, Y = 0, Z = 0;
  for (let w = 380; w <= 780; w += 5) {
    const p = planck(w, T), x = cieXYZ(w);
    X += p * x[0]; Y += p * x[1]; Z += p * x[2];
  }
  return xyzToLinear([X / Y, 1, Z / Y]);
}

// ── deterministic PRNG ──
export function rng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
