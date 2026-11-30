// Iris — gradient signatures for "find similar", colour search and sorting, plus blend / breed.
// Pure (no DOM). A signature is N evenly spaced samples in OKLab, taken from a 256-entry RGBA LUT.
import { srgbToOklab, oklabToSrgb, labToLch } from './color.js';
import { compile, makeGradient, stop } from './gradient.js';
import { simplify } from './analysis.js';

export const SIG_N = 32;

// lut: RGBA bytes (any length that is a multiple of 4). Returns Float32Array(SIG_N * 3) of OKLab.
export function signature(lut) {
  const n = lut.length / 4, s = new Float32Array(SIG_N * 3);
  for (let i = 0; i < SIG_N; i++) {
    const x = (i / (SIG_N - 1)) * (n - 1), k = Math.min(n - 2, Math.floor(x)), f = x - k;
    const c = [0, 1, 2].map(j => (lut[k * 4 + j] + (lut[k * 4 + 4 + j] - lut[k * 4 + j]) * f) / 255);
    const L = srgbToOklab(c);
    s[i * 3] = L[0]; s[i * 3 + 1] = L[1]; s[i * 3 + 2] = L[2];
  }
  return s;
}

// mean ΔE_OK between two signatures, and the same against B reversed; d is the smaller of the two
export function distance(a, b) {
  let f = 0, r = 0;
  for (let i = 0; i < SIG_N; i++) {
    const j = SIG_N - 1 - i;
    f += Math.hypot(a[i * 3] - b[i * 3], a[i * 3 + 1] - b[i * 3 + 1], a[i * 3 + 2] - b[i * 3 + 2]);
    r += Math.hypot(a[i * 3] - b[j * 3], a[i * 3 + 1] - b[j * 3 + 1], a[i * 3 + 2] - b[j * 3 + 2]);
  }
  f /= SIG_N; r /= SIG_N;
  return { d: Math.min(f, r), reversed: r < f };
}

// how close a gradient comes to one colour (OKLab): the nearest sample, ΔE_OK
export function colourDistance(sig, lab) {
  let best = Infinity;
  for (let i = 0; i < SIG_N; i++) best = Math.min(best, Math.hypot(sig[i * 3] - lab[0], sig[i * 3 + 1] - lab[1], sig[i * 3 + 2] - lab[2]));
  return best;
}

// sort keys: mean lightness, lightness range (contrast), mean chroma (colourfulness), and the
// chroma-weighted mean hue (greys, with no hue, sort after every colour)
export function metrics(sig) {
  let L = 0, lo = 1, hi = 0, C = 0, hx = 0, hy = 0;
  for (let i = 0; i < SIG_N; i++) {
    const l = sig[i * 3], a = sig[i * 3 + 1], b = sig[i * 3 + 2], c = Math.hypot(a, b);
    L += l; lo = Math.min(lo, l); hi = Math.max(hi, l); C += c; hx += a; hy += b;
  }
  const chroma = C / SIG_N, hue = (Math.atan2(hy, hx) * 180 / Math.PI + 360) % 360;
  return { light: L / SIG_N, contrast: hi - lo, chroma, hue: chroma < 0.02 || Math.hypot(hx, hy) / SIG_N < 0.01 ? 400 : hue };
}

export const SORTS = [
  ['', 'Collection order'],
  ['name', 'Name A → Z'],
  ['hue', 'Hue (red → violet)'],
  ['light', 'Light → dark'],
  ['dark', 'Dark → light'],
  ['contrast', 'Most contrast'],
  ['chroma', 'Most colourful'],
  ['muted', 'Most muted'],
  ['new', 'Newest saved'],
];
// items carry .sig (and .created for saved ones); returns a new array
export function sortItems(items, how) {
  if (!how) return items.slice();
  const m = new Map(items.map(i => [i, i.sig ? metrics(i.sig) : null]));
  const k = {
    name: i => i.name.toLowerCase(),
    hue: i => m.get(i) ? m.get(i).hue : 999,
    light: i => m.get(i) ? -m.get(i).light : 0,
    dark: i => m.get(i) ? m.get(i).light : 0,
    contrast: i => m.get(i) ? -m.get(i).contrast : 0,
    chroma: i => m.get(i) ? -m.get(i).chroma : 0,
    muted: i => m.get(i) ? m.get(i).chroma : 0,
    new: i => -(i.created || 0),
  }[how];
  if (!k) return items.slice();
  return items.map((i, n) => [k(i), n, i]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1])).map(x => x[2]);
}

// ───────────────────────── blend / breed ─────────────────────────
const N = 96;
function labSamples(g) {
  const f = compile(g), out = [];
  for (let i = 0; i < N; i++) { const c = f(i / (N - 1)); out.push({ lab: srgbToOklab(c.slice(0, 3)), a: c[3] }); }
  return out;
}
function fromSamples(samp, name, tags) {
  const g = makeGradient(samp.map((s, i) => stop(i / (N - 1), oklabToSrgb(s.lab), s.a)), { name, space: 'oklab', tags });
  const r = simplify(g, 0.004);
  r.name = name; r.tags = tags;
  return r;
}
const mixS = (a, b, t) => ({ lab: [0, 1, 2].map(k => a.lab[k] + (b.lab[k] - a.lab[k]) * t), a: a.a + (b.a - a.a) * t });

// A → B by t (0 = A, 1 = B), mixed in OKLab sample by sample
export function blend(gA, gB, t, name) {
  const A = labSamples(gA), B = labSamples(gB);
  return fromSamples(A.map((s, i) => mixS(s, B[i], t)), name || `${gA.name} × ${gB.name}`, ['blend']);
}

// children of A and B. Each child takes one of four routes, noted in its tags:
//   mix        a blend at a random amount
//   crossover  stretches of A and B, joined with short soft seams
//   swap       A's lightness with B's hue and chroma (or the other way round)
//   mutate     a mix, then a small hue turn and chroma change
export function breed(gA, gB, rand, count = 9) {
  const A = labSamples(gA), B = labSamples(gB), out = [];
  const lch = s => labToLch(s.lab);
  const fromLch = (L, C, H, a) => ({ lab: [L, C * Math.cos(H * Math.PI / 180), C * Math.sin(H * Math.PI / 180)], a });
  for (let n = 0; n < count; n++) {
    const kind = ['mix', 'crossover', 'swap', 'mutate'][n % 4];
    let s;
    if (kind === 'mix') {
      const t = 0.2 + rand() * 0.6;
      s = A.map((x, i) => mixS(x, B[i], t));
    } else if (kind === 'crossover') {
      const cuts = [0, ...Array.from({ length: 1 + Math.floor(rand() * 3) }, () => 0.1 + rand() * 0.8).sort((a, b) => a - b), 1];
      const first = rand() < 0.5 ? 0 : 1, w = 0.03 + rand() * 0.05;
      const side = t => { let k = 0; while (k < cuts.length - 2 && t >= cuts[k + 1]) k++; return (k + first) % 2; };
      // B's weight: which parent owns t, averaged over a small window so each cut is a soft seam
      s = A.map((x, i) => {
        const t = i / (N - 1);
        let wB = 0;
        for (let j = -4; j <= 4; j++) wB += side(Math.min(1, Math.max(0, t + w * j / 4)));
        return mixS(x, B[i], wB / 9);
      });
    } else if (kind === 'swap') {
      const [P, Q] = rand() < 0.5 ? [A, B] : [B, A];
      s = P.map((x, i) => { const p = lch(x), q = lch(Q[i]); return fromLch(p[0], q[1], q[2], x.a); });
    } else {
      const t = rand(), turn = (rand() - 0.5) * 60, cs = 0.8 + rand() * 0.4;
      s = A.map((x, i) => { const m = lch(mixS(x, B[i], t)); return fromLch(m[0], m[1] * cs, m[2] + turn, x.a); });
    }
    out.push(fromSamples(s, `${gA.name} × ${gB.name} ${n + 1}`, ['bred', kind]));
  }
  return out;
}
