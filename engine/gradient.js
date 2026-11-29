// Iris — gradient model, interpolation and stop operations.
//
// Gradient = {
//   v:1, id, name, tags:[],
//   stops: [{ p:0..1, c:[r,g,b] (sRGB 0..1), a:0..1, m:0.05..0.95 (midpoint of the segment to the right) }],
//   space: 'oklab'|'oklch'|'linear'|'srgb'|'hsl',
//   hue:   'shorter'|'longer'|'increasing'|'decreasing'   (polar spaces only)
//   interp:'linear'|'smooth'|'spline'|'step',
//   bands: 0 (off) | N posterize bands,
//   gen:   null | { type:'cosine', a:[3], b:[3], c:[3], d:[3] }   (kept for exact GLSL export)
// }
import {
  clamp01, srgbToLinear, linearToSrgb, srgbToOklab, oklabToSrgb, labToLch, oklchToSrgb, rgbToHsl, hslToRgb,
} from './color.js';

export const SPACES = ['oklab', 'oklch', 'linear', 'srgb', 'hsl'];
export const HUES = ['shorter', 'longer', 'increasing', 'decreasing'];
export const INTERPS = ['linear', 'smooth', 'spline', 'step'];

let idn = 0;
export const newId = () => 'g' + Date.now().toString(36) + (idn++).toString(36) + Math.random().toString(36).slice(2, 6);

export function stop(p, c, a = 1, m = 0.5) { return { p, c: c.slice(0, 3), a, m }; }

export function makeGradient(stops, opts = {}) {
  return normalize({
    v: 1, id: opts.id || newId(), name: opts.name || 'Untitled', tags: opts.tags || [],
    stops, space: opts.space || 'oklab', hue: opts.hue || 'shorter', interp: opts.interp || 'linear',
    bands: opts.bands || 0, gen: opts.gen || null,
  });
}

export function clone(g) { return JSON.parse(JSON.stringify(g)); }

export function normalize(g) {
  g.stops = (g.stops || []).map(s => ({
    p: clamp01(+s.p || 0), c: (s.c || [0, 0, 0]).slice(0, 3).map(x => clamp01(+x || 0)),
    a: s.a === undefined ? 1 : clamp01(+s.a), m: s.m === undefined ? 0.5 : Math.min(0.95, Math.max(0.05, +s.m)),
  }));
  if (!g.stops.length) g.stops = [stop(0, [0, 0, 0]), stop(1, [1, 1, 1])];
  if (g.stops.length === 1) g.stops.push(stop(1, g.stops[0].c, g.stops[0].a));
  g.stops.sort((a, b) => a.p - b.p);
  if (!SPACES.includes(g.space)) g.space = 'oklab';
  if (!HUES.includes(g.hue)) g.hue = 'shorter';
  if (!INTERPS.includes(g.interp)) g.interp = 'linear';
  g.bands = Math.max(0, Math.min(256, Math.round(+g.bands || 0)));
  g.tags = Array.isArray(g.tags) ? g.tags : [];
  return g;
}

// ── colour space adapters: rgb → vec3 coords, coords → rgb; hueIdx says which coordinate is an angle ──
const ADAPT = {
  srgb: { to: c => c.slice(), from: v => v.map(clamp01), hue: -1 },
  linear: { to: srgbToLinear, from: v => linearToSrgb(v).map(clamp01), hue: -1 },
  oklab: { to: srgbToOklab, from: oklabToSrgb, hue: -1 },
  oklch: { to: c => labToLch(srgbToOklab(c)), from: oklchToSrgb, hue: 2, chroma: 1, achro: 0.0025 },
  hsl: { to: rgbToHsl, from: hslToRgb, hue: 0, chroma: 1, achro: 0.004 },
};

function fixHues(pts, hueIdx, chromaIdx, achro, mode) {
  // powerless hue: achromatic stops borrow the nearest chromatic neighbour's hue
  const n = pts.length;
  const chrom = pts.map(v => v[chromaIdx] > achro);
  if (!chrom.some(Boolean)) return;
  for (let i = 0; i < n; i++) {
    if (chrom[i]) continue;
    let j = 1;
    while (true) {
      if (i - j >= 0 && chrom[i - j]) { pts[i][hueIdx] = pts[i - j][hueIdx]; break; }
      if (i + j < n && chrom[i + j]) { pts[i][hueIdx] = pts[i + j][hueIdx]; break; }
      j++;
    }
  }
  for (let i = 1; i < n; i++) {
    const prev = pts[i - 1][hueIdx];
    let h = pts[i][hueIdx];
    let d = h - prev;
    d = ((d % 360) + 540) % 360 - 180;           // shortest signed difference in (-180,180]
    if (mode === 'longer') { if (d !== 0) d = d > 0 ? d - 360 : d + 360; else if (chrom[i] && chrom[i - 1]) d = 360; }
    else if (mode === 'increasing' && d < 0) d += 360;
    else if (mode === 'decreasing' && d > 0) d -= 360;
    pts[i][hueIdx] = prev + d;
  }
}

// Fritsch–Carlson monotone cubic tangents for one channel
function monoTangents(x, y) {
  const n = x.length, m = new Array(n).fill(0), d = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) d[i] = (y[i + 1] - y[i]) / (x[i + 1] - x[i]);
  if (n === 2) { m[0] = m[1] = d[0]; return m; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return m;
}

// Compile a gradient into a fast sampler: f(t) -> [r,g,b,a] (sRGB, straight alpha)
export function compile(g) {
  const A = ADAPT[g.space] || ADAPT.oklab;
  const stops = g.stops.slice().sort((a, b) => a.p - b.p);
  const n = stops.length;
  const pts = stops.map(s => A.to(s.c));
  if (A.hue >= 0) fixHues(pts, A.hue, A.chroma, A.achro, g.hue);
  // premultiply non-hue coordinates by alpha so fades to transparent don't grey out
  const hasAlpha = stops.some(s => s.a < 0.999);
  const pre = pts.map((v, i) => {
    const a = stops[i].a;
    return [0, 1, 2].map(k => (k === A.hue || !hasAlpha ? v[k] : v[k] * a)).concat([a]);
  });
  const xs = stops.map(s => s.p);
  // runs separated by hard edges (coincident positions) for spline tangents
  let tangents = null;
  if (g.interp === 'spline' && n > 2) {
    tangents = pre.map(() => [0, 0, 0, 0]);
    let start = 0;
    for (let i = 1; i <= n; i++) {
      if (i === n || xs[i] - xs[i - 1] < 1e-9) {
        if (i - start >= 2) {
          const rx = xs.slice(start, i);
          for (let k = 0; k < 4; k++) {
            const mt = monoTangents(rx, pre.slice(start, i).map(v => v[k]));
            for (let j = 0; j < mt.length; j++) tangents[start + j][k] = mt[j];
          }
        }
        start = i;
      }
    }
  }
  const bands = g.bands | 0;
  const out = [0, 0, 0, 0];
  const v = [0, 0, 0, 0];
  return function sample(t) {
    t = clamp01(t);
    if (bands > 0) t = Math.min(1, (Math.floor(t * bands) + 0.5) / bands);
    let i = 0;
    if (t <= xs[0]) i = -1;
    else if (t >= xs[n - 1]) i = n;
    else { while (i < n - 2 && t >= xs[i + 1]) i++; }
    let src;
    if (i < 0) src = pre[0];
    else if (i >= n) src = pre[n - 1];
    else {
      const x0 = xs[i], x1 = xs[i + 1], h = x1 - x0;
      if (h < 1e-9) src = pre[i + 1];
      else {
        let u = (t - x0) / h;
        const mid = stops[i].m;
        if (Math.abs(mid - 0.5) > 1e-4) u = Math.pow(u, Math.log(0.5) / Math.log(mid));
        if (g.interp === 'step') {
          src = u < 1 ? pre[i] : pre[i + 1];
        } else {
          if (g.interp === 'smooth') u = u * u * (3 - 2 * u);
          const a = pre[i], b = pre[i + 1];
          if (tangents) {
            const u2 = u * u, u3 = u2 * u;
            const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
            const ta = tangents[i], tb = tangents[i + 1];
            for (let k = 0; k < 4; k++) v[k] = h00 * a[k] + h10 * h * ta[k] + h01 * b[k] + h11 * h * tb[k];
          } else {
            for (let k = 0; k < 4; k++) v[k] = a[k] + (b[k] - a[k]) * u;
          }
          src = v;
        }
      }
    }
    const al = clamp01(src[3]);
    let coords;
    if (hasAlpha) {
      const inv = al > 1e-6 ? 1 / al : 0;
      coords = [0, 1, 2].map(k => (k === A.hue ? src[k] : src[k] * inv));
      if (al <= 1e-6) {   // fully transparent: take the nearest stop colour so the RGB stays sensible
        const s = i < 0 ? 0 : i >= n ? n - 1 : (t - xs[i] < xs[Math.min(n - 1, i + 1)] - t ? i : Math.min(n - 1, i + 1));
        coords = pts[s];
      }
    } else coords = [src[0], src[1], src[2]];
    const rgb = A.from(coords);
    out[0] = rgb[0]; out[1] = rgb[1]; out[2] = rgb[2]; out[3] = al;
    return out;
  };
}

export function sample(g, t) { return compile(g)(t).slice(); }

// Bake to n RGBA samples; returns Uint8ClampedArray (n*4) or Float32Array when float=true
export function bake(g, n = 256, float = false) {
  const f = compile(g);
  const arr = float ? new Float32Array(n * 4) : new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const c = f(n === 1 ? 0 : i / (n - 1));
    for (let k = 0; k < 4; k++) arr[i * 4 + k] = float ? c[k] : Math.round(c[k] * 255);
  }
  return arr;
}

// ── stop operations (all return a new gradient) ──
const withStops = (g, stops, extra) => normalize(Object.assign(clone(g), { stops, gen: null }, extra || {}));

export function reverse(g) {
  const s = g.stops.map(x => ({ ...x, p: 1 - x.p })).reverse();
  for (let i = 0; i < s.length - 1; i++) s[i].m = 1 - g.stops[g.stops.length - 2 - i].m;
  return withStops(g, s);
}
export function distribute(g) {
  const n = g.stops.length;
  return withStops(g, g.stops.map((s, i) => ({ ...s, p: n === 1 ? 0 : i / (n - 1) })));
}
export function mirror(g) {
  const half = g.stops.map(s => ({ ...s, p: s.p / 2 }));
  const back = g.stops.slice(0, -1).reverse().map(s => ({ ...s, p: 1 - s.p / 2 }));
  return withStops(g, half.concat(back));
}
export function makeLoop(g) {
  const s = g.stops.map(x => ({ ...x }));
  const first = s[0];
  if (s[s.length - 1].p < 1 - 1e-6 || s.length < 2) s.push({ ...first, p: 1 });
  else s[s.length - 1] = { ...first, p: 1 };
  if (first.p > 0) s.unshift({ ...first, p: 0 });
  return withStops(g, s);
}
// shift all positions by d with wrap-around; re-closes endpoints with the sampled colour
export function shift(g, d) {
  const f = compile(g);
  const s = [];
  // keep original stops, wrapped
  g.stops.forEach(x => { const p = (((x.p + d) % 1) + 1) % 1; s.push({ ...x, p }); });
  const at0 = f((((-d) % 1) + 1) % 1);
  s.push({ p: 0, c: at0.slice(0, 3), a: at0[3], m: 0.5 }, { p: 1, c: at0.slice(0, 3), a: at0[3], m: 0.5 });
  return withStops(g, s);
}
export function invertColors(g) { return withStops(g, g.stops.map(s => ({ ...s, c: s.c.map(x => 1 - x) }))); }

// OKLCH adjustments: hue shift (deg), chroma scale, lightness offset, contrast around L=0.5
export function adjust(g, { hue = 0, chroma = 1, light = 0, contrast = 1 } = {}) {
  return withStops(g, g.stops.map(s => {
    const [L, C, H] = labToLch(srgbToOklab(s.c));
    const L2 = clamp01((L - 0.5) * contrast + 0.5 + light);
    return { ...s, c: oklchToSrgb([L2, Math.max(0, C * chroma), H + hue]) };
  }));
}
export function sortByLightness(g) {
  const cols = g.stops.map(s => ({ ...s, L: srgbToOklab(s.c)[0] })).sort((a, b) => a.L - b.L);
  const pos = g.stops.map(s => s.p);
  return withStops(g, cols.map((s, i) => ({ p: pos[i], c: s.c, a: s.a, m: s.m })));
}

// resample to n evenly spaced stops (bakes current interpolation into sRGB stops)
export function resample(g, n, keepSpace) {
  const f = compile(g);
  const s = [];
  for (let i = 0; i < n; i++) { const t = i / (n - 1), c = f(t); s.push(stop(t, c.slice(0, 3), c[3])); }
  return withStops(g, s, keepSpace ? {} : { space: g.space, interp: g.interp === 'step' ? 'step' : 'linear', bands: g.bands });
}

// gradient stops from an evenly sampled array of {c,a}
export function fromSamples(samples, opts) {
  const n = samples.length;
  return makeGradient(samples.map((x, i) => stop(n === 1 ? 0 : i / (n - 1), x.c, x.a === undefined ? 1 : x.a)), opts);
}

// insert a stop at t with the current interpolated colour
export function insertAt(g, t) {
  const c = sample(g, t);
  const s = g.stops.map(x => ({ ...x }));
  s.push(stop(t, c.slice(0, 3), c[3]));
  const out = withStops(g, s);
  out.gen = null;
  return out;
}

export function cssPreview(g, n = 24) {
  const f = compile(g);
  const parts = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), c = f(t);
    parts.push(`rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${+c[3].toFixed(3)}) ${(t * 100).toFixed(2)}%`);
  }
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}
