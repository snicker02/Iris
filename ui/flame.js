// Iris — a small fractal-flame renderer for the preview (Scott Draves' algorithm, the one flam3,
// Apophysis and JWildfire use): the chaos game over a few non-linear transforms, a log-density
// histogram, and a colour coordinate that each transform pulls towards its own value. The colour
// coordinate is what looks up the gradient, so the flame shows the gradient the way JWildfire would.
// Output is packed into RGBA8 so WebGL1 can read it without float textures:
//   R,G = log density (16 bit), B,A = colour coordinate (16 bit).
import { rng } from '../engine/color.js';

// each variation writes its result into o[0], o[1] (no allocation in the hot loop)
const VARS = {
  linear: (x, y, R, o) => { o[0] = x; o[1] = y; },
  sinusoidal: (x, y, R, o) => { o[0] = Math.sin(x); o[1] = Math.sin(y); },
  spherical: (x, y, R, o) => { const r2 = x * x + y * y + 1e-9; o[0] = x / r2; o[1] = y / r2; },
  swirl: (x, y, R, o) => { const r2 = x * x + y * y, s = Math.sin(r2), c = Math.cos(r2); o[0] = x * s - y * c; o[1] = x * c + y * s; },
  horseshoe: (x, y, R, o) => { const r = Math.sqrt(x * x + y * y) + 1e-9; o[0] = (x - y) * (x + y) / r; o[1] = 2 * x * y / r; },
  polar: (x, y, R, o) => { o[0] = Math.atan2(x, y) / Math.PI; o[1] = Math.sqrt(x * x + y * y) - 1; },
  bubble: (x, y, R, o) => { const k = 4 / (x * x + y * y + 4); o[0] = x * k; o[1] = y * k; },
  heart: (x, y, R, o) => { const r = Math.sqrt(x * x + y * y), t = Math.atan2(x, y); o[0] = r * Math.sin(t * r); o[1] = -r * Math.cos(t * r); },
  julia: (x, y, R, o) => { const r = Math.sqrt(Math.sqrt(x * x + y * y)), t = Math.atan2(y, x) / 2 + (R() < 0.5 ? 0 : Math.PI); o[0] = r * Math.cos(t); o[1] = r * Math.sin(t); },
  disc: (x, y, R, o) => { const t = Math.atan2(x, y) / Math.PI, r = Math.PI * Math.sqrt(x * x + y * y); o[0] = t * Math.sin(r); o[1] = t * Math.cos(r); },
};
const NAMES = Object.keys(VARS);

export class Flame {
  constructor(seed = 1) { this.reseed(seed); }

  // a random flame; retried until the attractor covers a decent area (many random flames collapse)
  reseed(seed) {
    for (let tries = 0; tries < 12; tries++) {
      this.seed = (seed + tries * 7919) >>> 0;
      this.build(rng(this.seed));
      if (this.frame()) return;
    }
  }
  build(R) {
    const n = 2 + Math.floor(R() * 3);
    this.xf = [];
    for (let k = 0; k < n; k++) {
      const ang = R() * Math.PI * 2, sc = 0.35 + R() * 0.55, sk = (R() - 0.5) * 0.6;
      const vars = [[NAMES[Math.floor(R() * NAMES.length)], 0.5 + R() * 0.5]];
      if (R() < 0.6) vars.push([NAMES[Math.floor(R() * NAMES.length)], R() * 0.6]);
      const tot = vars.reduce((s, v) => s + v[1], 0);
      this.xf.push({
        a: sc * Math.cos(ang), b: -sc * Math.sin(ang + sk), c: (R() - 0.5) * 1.6,
        d: sc * Math.sin(ang), e: sc * Math.cos(ang + sk), f: (R() - 0.5) * 1.6,
        vars: vars.map(([v, w]) => [VARS[v], w / tot]), col: n === 1 ? 0 : k / (n - 1), w: 0.5 + R(),
      });
    }
    const sym = [1, 1, 2, 3, 4, 5, 6][Math.floor(R() * 7)];
    this.sym = [];
    for (let k = 1; k < sym; k++) this.sym.push([Math.cos(2 * Math.PI * k / sym), Math.sin(2 * Math.PI * k / sym)]);
    const W = this.xf.reduce((s, x) => s + x.w, 0);
    let acc = 0;
    this.cdf = this.xf.map(x => (acc += x.w / W));
    this.cx = 0; this.cy = 0; this.r = 1;
  }
  // centre and scale the attractor into roughly [-0.9, 0.9]; false when it is degenerate
  frame() {
    const R = rng(this.seed ^ 0x5bd1e995), xs = [], ys = [];
    const it = this.iterator(R);
    for (let i = 0; i < 24000; i++) { const p = it(); if (i > 40 && isFinite(p[0]) && isFinite(p[1])) { xs.push(p[0]); ys.push(p[1]); } }
    if (xs.length < 1000) return false;
    const q = (a, f) => a[Math.floor(f * (a.length - 1))];
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    const x0 = q(xs, 0.004), x1 = q(xs, 0.996), y0 = q(ys, 0.004), y1 = q(ys, 0.996);
    const span = Math.max(x1 - x0, y1 - y0);
    if (!(span > 1e-3) || !isFinite(span)) return false;
    this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2; this.r = span / 1.85;
    // reject flames that are one thin line or a few dots: count distinct cells on a 64² grid
    const seen = new Set();
    for (let i = 0; i < xs.length; i += 3) {
      const gx = Math.floor(((xs[i] - this.cx) / this.r + 1) * 32), gy = Math.floor(((ys[(i * 7) % ys.length] - this.cy) / this.r + 1) * 32);
      seen.add(gx * 97 + gy);
    }
    return seen.size > 300;
  }
  iterator(R) {
    let x = R() * 2 - 1, y = R() * 2 - 1, c = R();
    const xf = this.xf, cdf = this.cdf, sym = this.sym, ns = sym.length, P = [0, 0, 0], o = [0, 0];
    return () => {
      const u = R();
      if (ns && u < ns / (ns + xf.length)) {   // symmetry: rotate, keep the colour
        const s = sym[Math.floor(R() * ns)];
        const nx = x * s[0] - y * s[1]; y = x * s[1] + y * s[0]; x = nx;
      } else {
        const v = R();
        let k = 0; while (k < cdf.length - 1 && v > cdf[k]) k++;
        const t = xf[k];
        const ax = t.a * x + t.b * y + t.c, ay = t.d * x + t.e * y + t.f;
        let ox = 0, oy = 0;
        for (let j = 0; j < t.vars.length; j++) { const v = t.vars[j]; v[0](ax, ay, R, o); ox += v[1] * o[0]; oy += v[1] * o[1]; }
        x = ox; y = oy; c = (c + t.col) * 0.5;
        if (!isFinite(x) || !isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) { x = R() * 2 - 1; y = R() * 2 - 1; }
      }
      P[0] = x; P[1] = y; P[2] = c;
      return P;   // shared: read it before the next call
    };
  }
}

// one accumulation at a given size and camera (same mapping as the preview shader)
export class FlameAccum {
  constructor(flame, W, H, view, spp) {
    this.flame = flame; this.seed0 = flame.seed; this.W = W; this.H = H; this.view = { ...view };
    this.cnt = new Float32Array(W * H); this.col = new Float32Array(W * H);
    this.done = 0; this.target = Math.round(spp * W * H);
    this.it = flame.iterator(rng(flame.seed * 31 + 7));
    for (let i = 0; i < 40; i++) this.it();
    this.out = new Uint8Array(W * H * 4);
  }
  matches(flame, W, H, view) {
    return this.flame === flame && this.flame.seed === this.seed0 && this.W === W && this.H === H && this.view.cx === view.cx && this.view.cy === view.cy && this.view.zoom === view.zoom;
  }
  get finished() { return this.done >= this.target; }
  // run for up to ms milliseconds; returns true when anything was added
  step(ms) {
    if (this.finished) return false;
    const { W, H, cnt, col, flame } = this, asp = W / H, z = this.view.zoom, cx = this.view.cx, cy = this.view.cy;
    const t0 = performance.now(), it = this.it;
    let n = 0;
    while (this.done + n < this.target) {
      for (let k = 0; k < 4096; k++) {
        const p = it();
        // flame space → preview world → uv → pixel
        const wx = (p[0] - flame.cx) / flame.r, wy = (p[1] - flame.cy) / flame.r;
        const u = (wx - cx) * z / asp + 0.5, v = (wy - cy) * z + 0.5;
        if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
        const i = Math.floor(v * H) * W + Math.floor(u * W);
        cnt[i] += 1; col[i] += p[2];
      }
      n += 4096;
      if (performance.now() - t0 > ms) break;
    }
    this.done += n;
    return true;
  }
  pack() {
    const { cnt, col, out } = this;
    let mx = 0;
    for (let i = 0; i < cnt.length; i++) if (cnt[i] > mx) mx = cnt[i];
    const lm = Math.log1p(mx) || 1;
    for (let i = 0; i < cnt.length; i++) {
      const c = cnt[i], o = i * 4;
      if (!c) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
      const d = Math.round(Math.log1p(c) / lm * 65535), k = Math.round(Math.min(1, col[i] / c) * 65535);
      out[o] = d >> 8; out[o + 1] = d & 255; out[o + 2] = k >> 8; out[o + 3] = k & 255;
    }
    return out;
  }
}
