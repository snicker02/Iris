// Iris — binary gradient / palette formats: Photoshop .grd, Krita .kpl, and plain .zip bundles.
// DOM-free (uses DecompressionStream for zip entries, available in browsers and Node 18+).
import { hsvToRgb, clamp01 } from './color.js';
import { makeGradient, stop } from './gradient.js';
import { simplify } from './analysis.js';

const faithful = (g, tol = 0.004) => { const s = simplify(g, tol); s.name = g.name; s.tags = g.tags; return s; };
const u8 = b => (b instanceof Uint8Array ? b : new Uint8Array(b));

export function sniffBinary(bytes) {
  const b = u8(bytes);
  if (b.length >= 4 && b[0] === 0x38 && b[1] === 0x42 && b[2] === 0x47 && b[3] === 0x52) return 'grd';   // '8BGR'
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'zip';   // 'PK\3\4'
  return null;
}

// ───────────────────────── Photoshop .grd (version 5, Photoshop 6 and later) ─────────────────────────
// The file is '8BGR', uint16 version 5, uint32 16, then an Action Descriptor:
// root { GrdL: [ { Grad: { 'Nm  ', GrdF, Intr, Clrs: [...], Trns: [...] } } ] }.

class Reader {
  constructor(bytes) { this.b = u8(bytes); this.v = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); this.o = 0; }
  need(n) { if (this.o + n > this.b.length) throw new Error('.grd file is truncated'); }
  u8() { this.need(1); return this.b[this.o++]; }
  u16() { this.need(2); const x = this.v.getUint16(this.o); this.o += 2; return x; }
  u32() { this.need(4); const x = this.v.getUint32(this.o); this.o += 4; return x; }
  i32() { this.need(4); const x = this.v.getInt32(this.o); this.o += 4; return x; }
  f64() { this.need(8); const x = this.v.getFloat64(this.o); this.o += 8; return x; }
  skip(n) { this.need(n); this.o += n; }
  ascii(n) { this.need(n); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.b[this.o + i]); this.o += n; return s; }
  unicode() {
    const n = this.u32();
    this.need(n * 2);
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.v.getUint16(this.o + i * 2));
    this.o += n * 2;
    return s.replace(/\0+$/, '');
  }
  id() { const n = this.u32(); return (n === 0 ? this.ascii(4) : this.ascii(n)).trim(); }
}

function readValue(r, type) {
  switch (type) {
    case 'Objc': case 'GlbO': return readDescriptor(r);
    case 'VlLs': { const n = r.u32(), out = []; for (let i = 0; i < n; i++) out.push(readValue(r, r.ascii(4))); return out; }
    case 'doub': return r.f64();
    case 'UntF': { const unit = r.ascii(4); return { unit, value: r.f64() }; }
    case 'UnFl': { const unit = r.ascii(4), n = r.u32(), v = []; for (let i = 0; i < n; i++) v.push(r.f64()); return { unit, values: v }; }
    case 'TEXT': return r.unicode();
    case 'enum': { const t = r.id(); return { type: t, value: r.id() }; }
    case 'long': return r.i32();
    case 'comp': { const hi = r.i32(), lo = r.u32(); return hi * 4294967296 + lo; }
    case 'bool': return !!r.u8();
    case 'type': case 'GlbC': { const name = r.unicode(); return { name, cls: r.id() }; }
    case 'alis': case 'tdta': { const n = r.u32(); r.skip(n); return null; }
    case 'obj ': {   // reference
      const n = r.u32();
      for (let i = 0; i < n; i++) {
        const k = r.ascii(4);
        if (k === 'prop') { r.unicode(); r.id(); r.id(); }
        else if (k === 'Clss') { r.unicode(); r.id(); }
        else if (k === 'Enmr') { r.unicode(); r.id(); r.id(); r.id(); }
        else if (k === 'rele') { r.unicode(); r.id(); r.i32(); }
        else if (k === 'Idnt' || k === 'indx') r.i32();
        else if (k === 'name') { r.unicode(); r.id(); r.unicode(); }
        else throw new Error('unsupported reference in .grd: ' + k);
      }
      return null;
    }
    default: throw new Error('unsupported value type in .grd: ' + JSON.stringify(type));
  }
}
function readDescriptor(r) {
  const o = { _name: r.unicode(), _class: r.id() };
  const n = r.u32();
  for (let i = 0; i < n; i++) { const key = r.id(); o[key] = readValue(r, r.ascii(4)); }
  return o;
}

// Photoshop Lab is D50; adapt to D65 (Bradford) then to sRGB
function labD50ToSrgb(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const fi = t => (t > 6 / 29 ? t * t * t : 3 * (6 / 29) ** 2 * (t - 4 / 29));
  const X = 0.96422 * fi(fx), Y = fi(fy), Z = 0.82521 * fi(fz);
  const X6 = 0.9555766 * X - 0.0230393 * Y + 0.0631636 * Z;
  const Y6 = -0.0282895 * X + 1.0099416 * Y + 0.0210077 * Z;
  const Z6 = 0.0122982 * X - 0.0204830 * Y + 1.3299098 * Z;
  const lin = [3.2404542 * X6 - 1.5371385 * Y6 - 0.4985314 * Z6, -0.9692660 * X6 + 1.8760108 * Y6 + 0.0415560 * Z6, 0.0556434 * X6 - 0.2040259 * Y6 + 1.0572252 * Z6];
  return lin.map(c => clamp01(c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(c, 0), 1 / 2.4) - 0.055));
}
const num = v => (v == null ? 0 : typeof v === 'object' ? v.value : v);
function grdColour(c) {
  if (!c) return null;
  switch (c._class) {
    case 'RGBC': return [num(c.Rd), num(c.Grn), num(c.Bl)].map(x => clamp01(x / 255));
    case 'HSBC': return hsvToRgb([num(c.H), num(c.Strt) / 100, num(c.Brgh) / 100]).map(clamp01);
    case 'CMYC': { const [C, M, Y, K] = [c.Cyn, c.Mgnt, c.Ylw, c.Blck].map(x => num(x) / 100); return [C, M, Y].map(x => clamp01((1 - x) * (1 - K))); }
    case 'Grsc': { const g = 1 - num(c.Gry) / 100; return [g, g, g]; }
    case 'LbCl': return labD50ToSrgb(num(c.Lmnc), num(c.A), num(c.B));
    default: return null;   // book colours etc. carry no usable values
  }
}

// value of a track (colour or opacity) at t, Photoshop-style: a midpoint m in (0,1) between two stops
// is where the mix is 50/50 (the same power curve Iris uses for its stop midpoints).
function trackAt(track, t, mix) {
  if (t <= track[0].p) return track[0].v;
  const last = track[track.length - 1];
  if (t >= last.p) return last.v;
  let i = 1;
  while (track[i].p < t) i++;
  const a = track[i - 1], b = track[i], h = b.p - a.p;
  if (h < 1e-9) return b.v;
  const u = (t - a.p) / h, m = Math.min(0.99, Math.max(0.01, a.m));
  return mix(a.v, b.v, Math.pow(u, Math.log(0.5) / Math.log(m)));
}

function grdGradient(gr, base, k, opts) {
  const name = gr.Nm || `${base} ${k + 1}`;
  const fg = opts.foreground || [0, 0, 0], bg = opts.background || [1, 1, 1];
  // midpoint Mdpn (0..100) belongs to the stretch that starts at this stop
  const colours = (gr.Clrs || []).map(s => {
    const kind = s.Type && s.Type.value;
    const c = kind === 'FrgC' ? fg : kind === 'BckC' ? bg : grdColour(s.Clr) || [0.5, 0.5, 0.5];
    return { p: clamp01(num(s.Lctn) / 4096), v: c, m: (s.Mdpn == null ? 50 : num(s.Mdpn)) / 100 };
  }).sort((a, b) => a.p - b.p);
  const opac = (gr.Trns || []).map(s => ({ p: clamp01(num(s.Lctn) / 4096), v: clamp01(num(s.Opct) / 100), m: (s.Mdpn == null ? 50 : num(s.Mdpn)) / 100 }))
    .sort((a, b) => a.p - b.p);
  if (!colours.length) return null;
  if (!opac.length) opac.push({ p: 0, v: 1, m: 0.5 });
  const lerp3 = (a, b, f) => a.map((x, i) => x + (b[i] - x) * f), lerp = (a, b, f) => a + (b - a) * f;
  const centred = [...colours, ...opac].every(s => Math.abs(s.m - 0.5) < 1e-3);
  const tags = ['imported', 'grd'];
  const ps = [...new Set([0, 1, ...colours.map(s => s.p), ...opac.map(s => s.p)].map(p => +p.toFixed(6)))].sort((a, b) => a - b);
  const at = p => stop(p, trackAt(colours, p, lerp3), trackAt(opac, p, lerp));
  if (centred) return makeGradient(ps.map(at), { name, space: 'srgb', interp: 'linear', tags });   // exact: a stop at every location
  // off-centre midpoints are curves: sample each stretch densely, keeping every stop location exact
  const st = [at(ps[0])];
  for (let i = 1; i < ps.length; i++) for (let j = 1; j <= 32; j++) st.push(at(ps[i - 1] + (ps[i] - ps[i - 1]) * j / 32));
  return faithful(makeGradient(st, { name, space: 'srgb', interp: 'linear', tags }));
}

export function importGRD(bytes, base = 'Photoshop', opts = {}) {
  const r = new Reader(bytes);
  if (r.ascii(4) !== '8BGR') throw new Error('not a Photoshop .grd file');
  const ver = r.u16();
  if (ver !== 5) throw new Error(`Photoshop .grd version ${ver} (Photoshop 5 or older) is not supported — re-save it from a newer Photoshop or Photopea`);
  if (r.u32() !== 16) throw new Error('unexpected .grd descriptor version');
  const root = readDescriptor(r);
  const list = root.GrdL || [];
  const out = [];
  let noise = 0;
  list.forEach((it, k) => {
    const gr = it && (it.Grad || it);
    if (!gr) return;
    if (gr.GrdF && gr.GrdF.value === 'ClNs') { noise++; return; }   // noise gradients are generated, not stored
    const g = grdGradient(gr, base, k, opts);
    if (g) out.push(g);
  });
  if (!out.length) throw new Error(noise ? `only noise gradients in this .grd (${noise}) — they have no stored colours` : 'no gradients in .grd');
  out.skippedNoise = noise;
  return out;
}

// writer for the same format — used by the tests to build .grd files exactly as Photoshop lays them out
export function writeGRD(gradients) {
  const parts = [];
  const pushU32 = x => { const a = new Uint8Array(4); new DataView(a.buffer).setUint32(0, x >>> 0); parts.push(a); };
  const pushI32 = x => { const a = new Uint8Array(4); new DataView(a.buffer).setInt32(0, x); parts.push(a); };
  const pushF64 = x => { const a = new Uint8Array(8); new DataView(a.buffer).setFloat64(0, x); parts.push(a); };
  const ascii = s => parts.push(Uint8Array.from(s, c => c.charCodeAt(0)));
  const uni = s => { const t = s + '\0'; pushU32(t.length); const a = new Uint8Array(t.length * 2), v = new DataView(a.buffer); for (let i = 0; i < t.length; i++) v.setUint16(i * 2, t.charCodeAt(i)); parts.push(a); };
  const id = s => { if (s.length === 4) { pushU32(0); ascii(s); } else { pushU32(s.length); ascii(s); } };
  const val = v => {
    if (v.t === 'Objc') { ascii('Objc'); desc(v.cls, v.items); }
    else if (v.t === 'VlLs') { ascii('VlLs'); pushU32(v.list.length); v.list.forEach(val); }
    else if (v.t === 'doub') { ascii('doub'); pushF64(v.v); }
    else if (v.t === 'UntF') { ascii('UntF'); ascii(v.unit); pushF64(v.v); }
    else if (v.t === 'TEXT') { ascii('TEXT'); uni(v.v); }
    else if (v.t === 'enum') { ascii('enum'); id(v.type); id(v.v); }
    else if (v.t === 'long') { ascii('long'); pushI32(v.v); }
  };
  const desc = (cls, items) => { uni(''); id(cls); pushU32(items.length); items.forEach(([k, v]) => { id(k); val(v); }); };
  ascii('8BGR'); parts.push(new Uint8Array([0, 5])); pushU32(16);
  const colour = c => {
    if (c.lab) return { t: 'Objc', cls: 'LbCl', items: [['Lmnc', { t: 'doub', v: c.lab[0] }], ['A   ', { t: 'doub', v: c.lab[1] }], ['B   ', { t: 'doub', v: c.lab[2] }]] };
    if (c.hsb) return { t: 'Objc', cls: 'HSBC', items: [['H   ', { t: 'UntF', unit: '#Ang', v: c.hsb[0] }], ['Strt', { t: 'doub', v: c.hsb[1] }], ['Brgh', { t: 'doub', v: c.hsb[2] }]] };
    return { t: 'Objc', cls: 'RGBC', items: [['Rd  ', { t: 'doub', v: c.rgb[0] }], ['Grn ', { t: 'doub', v: c.rgb[1] }], ['Bl  ', { t: 'doub', v: c.rgb[2] }]] };
  };
  desc('null', [['GrdL', { t: 'VlLs', list: gradients.map(g => ({ t: 'Objc', cls: 'Grdn', items: [['Grad', { t: 'Objc', cls: 'Grdn', items: [
    ['Nm  ', { t: 'TEXT', v: g.name }],
    ['GrdF', { t: 'enum', type: 'GrdF', v: g.noise ? 'ClNs' : 'CstS' }],
    ['Intr', { t: 'doub', v: 4096 }],
    ['Clrs', { t: 'VlLs', list: (g.colours || []).map(s => ({ t: 'Objc', cls: 'Clrt', items: [
      ...(s.type && s.type !== 'UsrS' ? [] : [['Clr ', colour(s)]]),
      ['Type', { t: 'enum', type: 'Clry', v: s.type || 'UsrS' }],
      ['Lctn', { t: 'long', v: s.loc }],
      ['Mdpn', { t: 'long', v: s.mid == null ? 50 : s.mid }],
    ] })) }],
    ['Trns', { t: 'VlLs', list: (g.opacity || []).map(s => ({ t: 'Objc', cls: 'TrnS', items: [
      ['Opct', { t: 'UntF', unit: '#Prc', v: s.op }],
      ['Lctn', { t: 'long', v: s.loc }],
      ['Mdpn', { t: 'long', v: s.mid == null ? 50 : s.mid }],
    ] })) }],
  ] }]] })) }]]);
  const len = parts.reduce((n, p) => n + p.length, 0), out = new Uint8Array(len);
  let o = 0; parts.forEach(p => { out.set(p, o); o += p.length; });
  return out;
}

// ───────────────────────── zip (read: stored + deflate; write: stored) ─────────────────────────
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

async function inflateRaw(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot unpack compressed .zip entries');
  const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

export async function readZip(bytes) {
  const b = u8(bytes), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('not a readable .zip file');
  const count = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const files = [], dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('damaged .zip directory');
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), lho = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    const start = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true);
    const raw = b.subarray(start, start + csize);
    files.push({ name, data: method === 0 ? raw.slice() : method === 8 ? await inflateRaw(raw) : null, method });
  }
  return files;
}

export function writeZip(files) {   // files: [{ name, data: Uint8Array | string }]; stored (no compression)
  const enc = new TextEncoder(), parts = [], dir = [];
  let off = 0;
  const now = new Date(), dtime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const ddate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const seen = new Set();
  for (const f of files) {
    let name = f.name, n = 2;
    while (seen.has(name.toLowerCase())) name = f.name.replace(/(\.[^.]+)?$/, m => `_${n++}${m}`);
    seen.add(name.toLowerCase());
    const nm = enc.encode(name), data = typeof f.data === 'string' ? enc.encode(f.data) : u8(f.data), crc = crc32(data);
    const h = new Uint8Array(30 + nm.length), hv = new DataView(h.buffer);
    hv.setUint32(0, 0x04034b50, true); hv.setUint16(4, 20, true); hv.setUint16(6, 0x0800, true); hv.setUint16(8, 0, true);
    hv.setUint16(10, dtime, true); hv.setUint16(12, ddate, true); hv.setUint32(14, crc, true);
    hv.setUint32(18, data.length, true); hv.setUint32(22, data.length, true); hv.setUint16(26, nm.length, true); h.set(nm, 30);
    const c = new Uint8Array(46 + nm.length), cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
    cv.setUint16(12, dtime, true); cv.setUint16(14, ddate, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, nm.length, true); cv.setUint32(42, off, true); c.set(nm, 46);
    parts.push(h, data); dir.push(c); off += h.length + data.length;
  }
  const dlen = dir.reduce((n, d) => n + d.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, dir.length, true); ev.setUint16(10, dir.length, true);
  ev.setUint32(12, dlen, true); ev.setUint32(16, off, true);
  const all = [...parts, ...dir, end], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0; all.forEach(p => { out.set(p, o); o += p.length; });
  return out;
}

// ───────────────────────── Krita .kpl palette (zip holding colorset.xml) ─────────────────────────
const attr = (tag, k) => { const m = tag.match(new RegExp(`\\b${k}="([^"]*)"`)); return m ? m[1] : null; };
export function kplColours(xml) {
  const name = attr((xml.match(/<ColorSet\b[^>]*>/) || [''])[0], 'name');
  const out = [];
  const re = /<ColorSetEntry\b([^>]*)>([\s\S]*?)<\/ColorSetEntry>/g;
  let m, k = 0;
  while ((m = re.exec(xml))) {
    const body = m[2], el = (body.match(/<(RGB|sRGB|CMYK|Lab|Gray|GRAY)\b[^>]*\/?>/) || [])[0];
    if (!el) continue;
    const kind = el.match(/<(\w+)/)[1].toUpperCase(), f = x => +(attr(el, x) || 0);
    let c;
    if (kind === 'RGB' || kind === 'SRGB') c = [f('r'), f('g'), f('b')];
    else if (kind === 'CMYK') c = [f('c'), f('m'), f('y')].map(x => (1 - x) * (1 - f('k')));
    else if (kind === 'LAB') c = labD50ToSrgb(f('L'), f('a'), f('b'));   // L 0..100, a/b about ±128
    else { const g = f('g'); c = [g, g, g]; }
    if (kind !== 'LAB' && c.some(x => x > 1)) c = c.map(x => x / 255);   // some writers store 0..255
    const pos = (body.match(/<Position\b[^>]*>/) || [])[0];
    out.push({ c: c.map(clamp01), row: pos ? +attr(pos, 'row') : 0, col: pos ? +attr(pos, 'column') : k, k: k++ });
  }
  out.sort((a, b) => a.row - b.row || a.col - b.col || a.k - b.k);
  return { name, colours: out.map(o => o.c) };
}
