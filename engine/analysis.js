// Iris — perceptual analysis, re-parametrisation, simplification and cosine-palette fitting.
import { srgbToOklab, labToLch, oklabToSrgb, simulateCVD } from './color.js';
import { compile, makeGradient, stop, clone, normalize } from './gradient.js';

export function profile(g, n = 256, cvd) {
  const f = compile(g);
  const out = { t: [], L: [], C: [], H: [], rgb: [], a: [], speed: [] };
  let prev = null;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), s = f(t);
    const rgb = cvd ? simulateCVD(s.slice(0, 3), cvd) : s.slice(0, 3);
    const lab = srgbToOklab(rgb), lch = labToLch(lab);
    out.t.push(t); out.L.push(lab[0]); out.C.push(lch[1]); out.H.push(lch[2]); out.rgb.push(rgb); out.a.push(s[3]);
    out.speed.push(prev ? Math.hypot(lab[0] - prev[0], lab[1] - prev[1], lab[2] - prev[2]) * (n - 1) : 0);
    prev = lab;
  }
  out.speed[0] = out.speed[1] || 0;
  return out;
}

export function stats(g, cvd) {
  const pr = profile(g, 256, cvd);
  const total = pr.speed.slice(1).reduce((a, b) => a + b, 0) / 255;   // OKLab path length
  const mean = pr.speed.reduce((a, b) => a + b, 0) / pr.speed.length;
  const sd = Math.sqrt(pr.speed.reduce((a, b) => a + (b - mean) * (b - mean), 0) / pr.speed.length);
  let inc = true, dec = true;
  for (let i = 1; i < pr.L.length; i++) {
    if (pr.L[i] < pr.L[i - 1] - 1e-4) inc = false;
    if (pr.L[i] > pr.L[i - 1] + 1e-4) dec = false;
  }
  const Lmin = Math.min(...pr.L), Lmax = Math.max(...pr.L);
  const ends = Math.hypot(...[0, 1, 2].map(k => srgbToOklab(pr.rgb[0])[k] - srgbToOklab(pr.rgb[255])[k]));
  return {
    length: total, jnd: total / 0.02,                         // ≈ number of distinguishable steps
    uniformity: mean > 1e-6 ? Math.max(0, 1 - sd / mean) : 1,    // 1 = perfectly even perceptual speed
    monotonic: inc ? 'rising' : dec ? 'falling' : 'no',
    Lmin, Lmax, Crange: Math.max(...pr.C), loops: ends < 0.02,
  };
}

// cumulative OKLab arc length, normalised 0..1, sampled at n points
function arcTable(g, n = 1024) {
  const f = compile(g);
  const cum = new Float64Array(n);
  let prev = srgbToOklab(f(0).slice(0, 3));
  for (let i = 1; i < n; i++) {
    const lab = srgbToOklab(f(i / (n - 1)).slice(0, 3));
    cum[i] = cum[i - 1] + Math.hypot(lab[0] - prev[0], lab[1] - prev[1], lab[2] - prev[2]);
    prev = lab;
  }
  const tot = cum[n - 1] || 1;
  for (let i = 0; i < n; i++) cum[i] /= tot;
  return cum;
}
function invArc(cum, u) {
  const n = cum.length;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m; else hi = m; }
  const span = cum[hi] - cum[lo];
  const f = span > 1e-12 ? (u - cum[lo]) / span : 0;
  return (lo + f) / (n - 1);
}

// Move existing stops so perceptual distance ∝ spacing (keeps stop count, resets midpoints)
export function evenOutStops(g) {
  const cum = arcTable(g);
  const n = cum.length;
  const out = clone(g);
  out.stops = g.stops.map(s => ({ ...s, p: cum[Math.round(s.p * (n - 1))], m: 0.5 }));
  out.gen = null;
  return normalize(out);
}
// Exact perceptual re-parametrisation: N stops sampled at equal arc-length steps
export function evenOutResample(g, N = 24) {
  const cum = arcTable(g), f = compile(g);
  const stops = [];
  for (let i = 0; i < N; i++) {
    const c = f(invArc(cum, i / (N - 1)));
    stops.push(stop(i / (N - 1), c.slice(0, 3), c[3]));
  }
  const out = clone(g);
  out.stops = stops; out.space = 'oklab'; out.interp = g.interp === 'step' ? 'step' : 'spline'; out.gen = null;
  return normalize(out);
}

// Ramer–Douglas–Peucker in OKLab+alpha: fewest linear-OKLab stops within tol ΔE of the original
export function simplify(g, tol = 0.01, M = 512) {
  const f = compile(g);
  const P = [];
  for (let i = 0; i < M; i++) { const c = f(i / (M - 1)); P.push({ t: i / (M - 1), lab: srgbToOklab(c.slice(0, 3)), a: c[3], c: c.slice(0, 3) }); }
  const keep = new Uint8Array(M); keep[0] = keep[M - 1] = 1;
  const st = [[0, M - 1]];
  while (st.length) {
    const [i, j] = st.pop();
    let worst = -1, wi = -1;
    for (let k = i + 1; k < j; k++) {
      const u = (P[k].t - P[i].t) / (P[j].t - P[i].t);
      const e = Math.hypot(
        P[i].lab[0] + (P[j].lab[0] - P[i].lab[0]) * u - P[k].lab[0],
        P[i].lab[1] + (P[j].lab[1] - P[i].lab[1]) * u - P[k].lab[1],
        P[i].lab[2] + (P[j].lab[2] - P[i].lab[2]) * u - P[k].lab[2],
        (P[i].a + (P[j].a - P[i].a) * u - P[k].a) * 0.5);
      if (e > worst) { worst = e; wi = k; }
    }
    if (worst > tol && wi > 0) { keep[wi] = 1; st.push([i, wi], [wi, j]); }
  }
  const stops = [];
  for (let k = 0; k < M; k++) if (keep[k]) stops.push(stop(P[k].t, P[k].c, P[k].a));
  const out = clone(g);
  out.stops = stops; out.space = 'oklab'; out.interp = 'linear'; out.bands = g.bands; out.gen = null;
  return normalize(out);
}
// as few stops as possible but at most maxStops
export function simplifyTo(g, maxStops) {
  let lo = 0.0005, hi = 0.5, best = simplify(g, hi);
  for (let i = 0; i < 18; i++) {
    const mid = Math.sqrt(lo * hi), r = simplify(g, mid);
    if (r.stops.length <= maxStops) { best = r; hi = mid; } else lo = mid;
  }
  return best;
}

// Least-squares fit of Inigo Quilez's cosine palette  col(t) = a + b·cos(2π(c·t + d))  per channel.
// For fixed frequency c the model is linear in (a, p, q):  a + p·cos(2πct) + q·sin(2πct). Grid search c.
function solve3(M, v) {
  const [a, b, c, d, e, f, g, h, i] = M;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-12) return null;
  const inv = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  return [0, 1, 2].map(r => (inv[r * 3] * v[0] + inv[r * 3 + 1] * v[1] + inv[r * 3 + 2] * v[2]) / det);
}
export function fitCosine(g, N = 128) {
  const f = compile(g);
  const ts = [], ys = [[], [], []];
  for (let i = 0; i < N; i++) { const t = i / (N - 1), c = f(t); ts.push(t); for (let k = 0; k < 3; k++) ys[k].push(c[k]); }
  const res = { a: [], b: [], c: [], d: [], rms: 0 };
  let err = 0;
  for (let k = 0; k < 3; k++) {
    let best = null;
    for (let cf = 0.02; cf <= 3.0001; cf += 0.01) {
      const w = 2 * Math.PI * cf;
      const M = [0, 0, 0, 0, 0, 0, 0, 0, 0], v = [0, 0, 0];
      for (let i = 0; i < N; i++) {
        const bs = [1, Math.cos(w * ts[i]), Math.sin(w * ts[i])];
        for (let r = 0; r < 3; r++) { v[r] += bs[r] * ys[k][i]; for (let s = 0; s < 3; s++) M[r * 3 + s] += bs[r] * bs[s]; }
      }
      const x = solve3(M, v);
      if (!x) continue;
      let e = 0;
      for (let i = 0; i < N; i++) { const p = x[0] + x[1] * Math.cos(w * ts[i]) + x[2] * Math.sin(w * ts[i]); e += (p - ys[k][i]) ** 2; }
      if (!best || e < best.e) best = { e, cf, x };
    }
    const [a, p, q] = best.x, b = Math.hypot(p, q), phi = Math.atan2(q, p);
    let d = -phi / (2 * Math.PI); d = ((d % 1) + 1) % 1;
    res.a.push(a); res.b.push(b); res.c.push(best.cf); res.d.push(d);
    err += best.e;
  }
  res.rms = Math.sqrt(err / (3 * N));
  return res;
}
export function cosineColor(p, t) {
  return [0, 1, 2].map(k => p.a[k] + p.b[k] * Math.cos(2 * Math.PI * (p.c[k] * t + p.d[k])));
}

// one gradient from a dense sample function f(t)->[r,g,b], simplified to an editable stop count
export function fromFunction(fn, name, opts = {}) {
  const N = opts.samples || 96;
  const stops = [];
  for (let i = 0; i < N; i++) { const t = i / (N - 1); const c = fn(t); stops.push(stop(t, c.map(x => Math.min(1, Math.max(0, x))))); }
  const g = makeGradient(stops, { name, space: 'oklab', tags: opts.tags });
  const s = opts.maxStops === 0 ? g : simplifyTo(g, opts.maxStops || 16);
  s.name = name; s.tags = opts.tags || []; s.gen = opts.gen || null;
  if (opts.interp) s.interp = opts.interp;
  return s;
}
export { oklabToSrgb };
