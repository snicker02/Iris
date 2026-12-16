// Iris v2.1.0 — gradient workshop & shared library for snicker02.github.io
// © Brad Stefanov (snicker02) — MIT
import {
  hex, parseColor, srgbToOklch, oklchToSrgb, maxChroma, simulateCVD, contrastRatio, rng, clamp01,
} from './engine/color.js';
import * as G from './engine/gradient.js';
import { profile, stats, evenOutStops, evenOutResample, simplify } from './engine/analysis.js';
import { GENERATORS, GROUP_ORDER, defaults, fromImage, COSINE_PRESETS } from './engine/generators.js';
import { builtins, CATEGORIES } from './engine/presets.js';
import { EXPORTS, exportText, serialize, deserialize, importText, importBytes, importStripPixels, toPNG, toUGR, toPack, writeZip, bundle, slug, fromLutBytes } from './engine/formats.js';
import { Preview, attachNav } from './ui/preview.js';
import { BarEditor } from './ui/editor.js';
import { signature, distance, colourDistance, sortItems, SORTS, blend, breed } from './engine/similar.js';
import { srgbToOklab } from './engine/color.js';

export const VERSION = '2.1.0';
const $ = id => document.getElementById(id);
const SG = window.SnickerGradients;
const COARSE = matchMedia('(pointer: coarse)').matches;
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
};

const S = {
  g: null, sel: 0, hist: [], redo: [],
  lch: null,             // requested OKLCH of the selected stop (keeps hue while chroma is 0)
  lib: (f => (validFilter(f) ? f : 'all'))(LS.get('iris.libFilter', 'all')),
  genId: LS.get('iris.gen', 'cosine'), genP: {}, seed: (Math.random() * 1e9) | 0,
  img: null, imgSeed: 1, cvd: 'none',
  sort: LS.get('iris.libSort', ''), colour: null, similar: null,   // library: sort key, colour filter (hex), similar-to snapshot
  blA: null, blB: null,   // blend & breed parents
};

// ───────────────────────── toast ─────────────────────────
let toastT = 0;
function toast(msg, ms = 2200) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }

// ───────────────────────── records <-> gradients ─────────────────────────
function toRecord(g) {
  const r = serialize(g);
  r.id = g.id; r.fav = !!g.fav; r.source = 'Iris';
  r.lut = SG._encode(G.bake(g, 256));
  const prev = SG.get(g.id);
  if (prev) r.created = prev.created;
  return r;
}
function fromRecord(r) { const g = deserialize(r); g.id = r.id; g.fav = !!r.fav; return g; }
const isMine = g => !!(g && SG.get(g.id));

// ───────────────────────── history / commit ─────────────────────────
function commit(ng, label, sel, before) {
  if (before !== false) {
    S.hist.push(typeof before === 'string' ? before : JSON.stringify(S.g));
    if (S.hist.length > 150) S.hist.shift();
    S.redo = [];
  }
  const keep = { id: S.g ? S.g.id : ng.id, fav: S.g ? S.g.fav : false };
  S.g = G.normalize(ng);
  if (!S.g.id) S.g.id = keep.id;
  if (S.g.fav === undefined) S.g.fav = keep.fav;
  S.sel = Math.max(0, Math.min(S.g.stops.length - 1, sel === undefined ? S.sel : sel));
  S.lch = null;
  refresh();
}
// replace the whole gradient (load from library / generator) — new identity unless keepId
function load(g, label, keepId) {
  const ng = G.clone(g);
  if (!keepId) { ng.id = G.newId(); ng.fav = false; }
  S.hist.push(JSON.stringify(S.g)); S.redo = [];
  S.g = G.normalize(ng); S.sel = 0; S.lch = null;
  refresh();
}
function undo() { if (!S.hist.length) return; S.redo.push(JSON.stringify(S.g)); S.g = G.normalize(JSON.parse(S.hist.pop())); S.sel = Math.min(S.sel, S.g.stops.length - 1); S.lch = null; refresh(); }
function redo() { if (!S.redo.length) return; S.hist.push(JSON.stringify(S.g)); S.g = G.normalize(JSON.parse(S.redo.pop())); S.sel = Math.min(S.sel, S.g.stops.length - 1); S.lch = null; refresh(); }

// slider gesture helper: first input snapshots history, change commits once
function gesture(el, onInput, label) {
  let before = null;
  el.addEventListener('input', () => { if (before === null) before = JSON.stringify(S.g); onInput(el); live(); });
  el.addEventListener('change', () => { if (before === null) return; const b = before; before = null; commit(G.clone(S.g), label, S.sel, b); });
}

// ───────────────────────── rendering ─────────────────────────
let pv = null, editor = null;
let slowT = 0, saveT = 0;
function live() {   // cheap refresh while dragging
  editor.render();
  pushLut();
  renderStop();
  renderHeader();
  clearTimeout(slowT); slowT = setTimeout(slow, 140);
}
function refresh() {
  editor.render();
  pushLut();
  renderStop();
  renderGradientPanel();
  renderHeader();
  clearTimeout(slowT); slowT = setTimeout(slow, 60);
  clearTimeout(saveT); saveT = setTimeout(() => LS.set('iris.current', Object.assign(serialize(S.g), { id: S.g.id, fav: !!S.g.fav })), 300);
}
function slow() { renderAnalysis(); renderExport(); markLibCurrent(); }

function pushLut() {
  if (!pv) return;
  const lut = G.bake(S.g, 1024);
  if (S.cvd !== 'none') {
    for (let i = 0; i < 1024; i++) {
      const c = simulateCVD([lut[i * 4] / 255, lut[i * 4 + 1] / 255, lut[i * 4 + 2] / 255], S.cvd);
      lut[i * 4] = Math.round(c[0] * 255); lut[i * 4 + 1] = Math.round(c[1] * 255); lut[i * 4 + 2] = Math.round(c[2] * 255);
    }
  }
  pv.setLut(lut);
}

function renderHeader() {
  if (document.activeElement !== $('gName')) $('gName').value = S.g.name;
  $('bUndo').disabled = !S.hist.length; $('bRedo').disabled = !S.redo.length;
  if (window.__kit) window.__kit.syncHistory();
  $('bFav').classList.toggle('on', !!S.g.fav); $('bFav').textContent = S.g.fav ? '★' : '☆';
  $('bSave').textContent = isMine(S.g) ? 'Save' : 'Save to library';
  $('libDelete').disabled = !isMine(S.g);
}

const fmt = (x, d = 3) => (+x).toFixed(d);
function setTrack(el, stopsFn, n = 13) {
  const parts = [];
  for (let i = 0; i < n; i++) parts.push(stopsFn(i / (n - 1)));
  el.style.setProperty('--trk', `linear-gradient(90deg, ${parts.join(', ')})`);
}
function renderStop() {
  const s = S.g.stops[S.sel];
  if (!s) return;
  $('stopIdx').textContent = S.sel + 1; $('stopCount').textContent = S.g.stops.length;
  const lch = S.lch || srgbToOklch(s.c);
  const [L, C, H] = lch;
  if (document.activeElement !== $('sHex')) $('sHex').value = s.a < 0.999 ? hex(s.c) + Math.round(s.a * 255).toString(16).padStart(2, '0') : hex(s.c);
  $('sColor').value = hex(s.c);
  const set = (id, v, out, txt) => { if (document.activeElement !== $(id) || !$(id).matches(':active')) $(id).value = v; $(out).textContent = txt; };
  set('sPos', s.p, 'oPos', (s.p * 100).toFixed(1) + '%');
  set('sL', L, 'oL', fmt(L));
  set('sC', C, 'oC', fmt(C));
  set('sH', H, 'oH', Math.round(H) + '°');
  set('sA', s.a, 'oA', Math.round(s.a * 100) + '%');
  const last = S.sel >= S.g.stops.length - 1;
  $('sM').disabled = last;
  set('sM', s.m, 'oM', last ? '—' : Math.round(s.m * 100) + '%');
  $('sGamut').classList.toggle('out', C > maxChroma(L, H) + 0.002);
  $('sGamut').title = C > maxChroma(L, H) + 0.002 ? 'Requested chroma is outside sRGB — shown clipped' : '';
  setTrack($('sL'), t => hex(oklchToSrgb([t, C, H])));
  setTrack($('sC'), t => hex(oklchToSrgb([L, t * 0.37, H])));
  setTrack($('sH'), t => hex(oklchToSrgb([L, Math.max(C, 0.04), t * 360])), 19);
  $('sA').style.setProperty('--trk', `linear-gradient(90deg, transparent, ${hex(s.c)}), repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 0 0 / 10px 10px`);
  $('sDel').disabled = S.g.stops.length <= 2;
}
function renderGradientPanel() {
  $('gSpace').value = S.g.space; $('gHue').value = S.g.hue; $('gInterp').value = S.g.interp;
  $('gHue').disabled = !(S.g.space === 'oklch' || S.g.space === 'hsl');
  $('gBands').value = S.g.bands; $('oBands').textContent = S.g.bands ? S.g.bands : 'off';
}

// ───────────────────────── stop panel wiring ─────────────────────────
function setStopLch(L, C, H) {
  const s = S.g.stops[S.sel];
  S.lch = [L, C, H];
  s.c = oklchToSrgb([L, C, H]);
  S.g.gen = null;
}
function wireStop() {
  gesture($('sPos'), el => {
    const s = S.g.stops[S.sel];
    s.p = +el.value; S.g.gen = null;
    S.g.stops.sort((a, b) => a.p - b.p);
    S.sel = S.g.stops.indexOf(s);
  }, 'position');
  const lchIn = () => {
    const base = S.lch || srgbToOklch(S.g.stops[S.sel].c);
    setStopLch(+$('sL').value, +$('sC').value, +$('sH').value || base[2]);
  };
  ['sL', 'sC', 'sH'].forEach(id => gesture($(id), lchIn, 'colour'));
  gesture($('sA'), el => { S.g.stops[S.sel].a = +el.value; S.g.gen = null; }, 'alpha');
  gesture($('sM'), el => { S.g.stops[S.sel].m = +el.value; S.g.gen = null; }, 'midpoint');
  gesture($('sColor'), el => { S.g.stops[S.sel].c = parseColor(el.value).c; S.g.gen = null; S.lch = null; }, 'colour');
  $('sHex').addEventListener('change', () => {
    const c = parseColor($('sHex').value);
    if (!c) { toast('Not a colour: ' + $('sHex').value); renderStop(); return; }
    const ng = G.clone(S.g); ng.stops[S.sel].c = c.c; ng.stops[S.sel].a = c.a; ng.gen = null;
    commit(ng, 'colour');
  });
  $('sHex').addEventListener('keydown', e => { if (e.key === 'Enter') $('sHex').blur(); });
  $('sPrev').onclick = () => { S.sel = (S.sel - 1 + S.g.stops.length) % S.g.stops.length; S.lch = null; editor.render(); renderStop(); };
  $('sNext').onclick = () => { S.sel = (S.sel + 1) % S.g.stops.length; S.lch = null; editor.render(); renderStop(); };
  $('sDup').title = 'Duplicate — makes a hard edge you can drag apart';
  $('sDup').onclick = () => { const ng = G.clone(S.g); ng.stops.splice(S.sel + 1, 0, G.clone(ng.stops[S.sel])); ng.gen = null; commit(ng, 'duplicate', S.sel + 1); };
  $('sDel').onclick = deleteStop;

  $('gSpace').onchange = () => { const ng = G.clone(S.g); ng.space = $('gSpace').value; ng.gen = null; commit(ng, 'space'); };
  $('gHue').onchange = () => { const ng = G.clone(S.g); ng.hue = $('gHue').value; ng.gen = null; commit(ng, 'hue path'); };
  $('gInterp').onchange = () => { const ng = G.clone(S.g); ng.interp = $('gInterp').value; ng.gen = null; commit(ng, 'curve'); };
  gesture($('gBands'), el => { S.g.bands = +el.value; $('oBands').textContent = S.g.bands || 'off'; }, 'posterize');
  $('gName').addEventListener('change', () => { const ng = G.clone(S.g); ng.name = $('gName').value.trim() || 'Untitled'; commit(ng, 'rename'); });
  $('gName').addEventListener('keydown', e => { if (e.key === 'Enter') $('gName').blur(); });
}
function deleteStop() {
  if (S.g.stops.length <= 2) { toast('A gradient needs at least two stops'); return; }
  const ng = G.clone(S.g); ng.stops.splice(S.sel, 1); ng.gen = null;
  commit(ng, 'delete stop', Math.max(0, S.sel - 1));
}

// ───────────────────────── transforms ─────────────────────────
function wireTransforms() {
  const ops = {
    reverse: G.reverse, distribute: G.distribute, mirror: G.mirror, loop: G.makeLoop, invert: G.invertColors,
    sortL: G.sortByLightness, evenStops: evenOutStops, evenResample: g => evenOutResample(g, 24),
  };
  document.querySelectorAll('[data-op]').forEach(b => b.addEventListener('click', () => {
    const r = ops[b.dataset.op](S.g);
    r.name = S.g.name;
    commit(r, b.dataset.op);
    toast(b.textContent.trim());
  }));
  // live adjusters: preview from a base snapshot, commit on release, then reset to neutral
  const adj = [
    ['tShift', 'oShift', 0, v => v.toFixed(3), (g, v) => G.shift(g, v)],
    ['tHue', 'oTHue', 0, v => Math.round(v) + '°', (g, v) => G.adjust(g, { hue: v })],
    ['tChroma', 'oTChroma', 1, v => v.toFixed(2), (g, v) => G.adjust(g, { chroma: v })],
    ['tLight', 'oTLight', 0, v => v.toFixed(3), (g, v) => G.adjust(g, { light: v })],
    ['tContrast', 'oTContrast', 1, v => v.toFixed(2), (g, v) => G.adjust(g, { contrast: v })],
  ];
  adj.forEach(([id, out, neutral, show, fn]) => {
    const el = $(id);
    let base = null;
    el.addEventListener('input', () => {
      if (!base) base = G.clone(S.g);
      const v = +el.value;
      $(out).textContent = show(v);
      const r = fn(base, v);
      r.id = base.id; r.fav = base.fav; r.name = base.name;
      S.g = G.normalize(r);
      S.sel = Math.min(S.sel, S.g.stops.length - 1); S.lch = null;
      live();
    });
    el.addEventListener('change', () => {
      if (!base) return;
      const b = JSON.stringify(base); base = null;
      el.value = neutral; $(out).textContent = show(neutral);
      commit(G.clone(S.g), id, S.sel, b);
    });
  });
  const simpOut = () => ($('oTSimp').textContent = (+$('tSimp').value).toFixed(3));
  $('tSimp').addEventListener('input', simpOut); simpOut();
  $('bSimplify').onclick = () => {
    const n0 = S.g.stops.length, r = simplify(S.g, +$('tSimp').value);
    r.name = S.g.name; commit(r, 'simplify', 0);
    toast(`${n0} → ${r.stops.length} stops (max ΔE ${(+$('tSimp').value).toFixed(3)})`);
  };
  $('bResample').onclick = () => { const n = Math.max(2, Math.min(64, +$('tResN').value | 0)); const r = G.resample(S.g, n); r.name = S.g.name; commit(r, 'resample', 0); };
}

// ───────────────────────── generators ─────────────────────────
function genById(id) { return GENERATORS.find(g => g.id === id) || GENERATORS[0]; }
function buildGen() {
  const sel = $('genMethod');
  sel.innerHTML = GROUP_ORDER.map(grp => {
    const gs = GENERATORS.filter(g => (g.group || 'Classic') === grp);
    return gs.length ? `<optgroup label="${grp}">${gs.map(g => `<option value="${g.id}">${g.name}</option>`).join('')}</optgroup>` : '';
  }).join('');
  sel.value = genById(S.genId).id;
  sel.onchange = () => { S.genId = sel.value; S.genBase = null; LS.set('iris.gen', S.genId); buildGenParams(); $('variations').textContent = ''; };
  buildGenParams();
  $('genRandom').onclick = () => {
    const gen = genById(S.genId);
    S.seed = (Math.random() * 1e9) | 0;
    S.genP = Object.assign(defaults(gen), gen.random(rng(S.seed)));
    syncGenControls();
    load(makeGen(), 'generate');
    markGen();
  };
  $('genVariations').onclick = variations;
}
// the gradient a generator works from (Banded › Current gradient): whatever was loaded before the generator took over.
// If S.g changed since the generator last wrote it (load, undo, edit), that new gradient becomes the base.
function genCtx() {
  const sig = S.g ? JSON.stringify(S.g.stops) : '';
  if (!S.genBase || sig !== S.genOut) S.genBase = S.g ? G.clone(S.g) : null;
  return { base: S.genBase };
}
function markGen() { S.genOut = JSON.stringify(S.g.stops); }
function makeGen() {
  const gen = genById(S.genId);
  const g = gen.make(S.genP, S.seed, genCtx());
  if ($('genKeepName').checked && S.g) g.name = S.g.name;
  return g;
}
function buildGenParams() {
  const gen = genById(S.genId);
  S.genP = Object.assign(defaults(gen), LS.get('iris.genP.' + gen.id, {}));
  $('genHint').textContent = gen.hint + ' Changing any control generates.';
  const box = $('genParams');
  box.innerHTML = '';
  let pending = null;
  const fire = () => {
    LS.set('iris.genP.' + gen.id, S.genP);
    const g = makeGen();
    if (pending === null) pending = JSON.stringify(S.g);
    g.id = S.g.id; g.fav = S.g.fav;
    S.g = G.normalize(g); S.sel = 0; S.lch = null;
    markGen();
    live();
  };
  const done = () => {
    if (pending === null) return;
    const b = pending; pending = null;
    commit(G.clone(S.g), 'generate', 0, b);
    markGen();
  };
  gen.params.forEach(p => {
    const row = document.createElement('div');
    if (p.type === 'range') {
      row.className = 'sl';
      row.innerHTML = `<label>${p.label}</label><input type="range" min="${p.min}" max="${p.max}" step="${p.step}" data-k="${p.key}"><output></output>`;
      const el = row.querySelector('input'), out = row.querySelector('output');
      el.value = S.genP[p.key]; out.textContent = +(+S.genP[p.key]).toFixed(3);
      el.addEventListener('input', () => { S.genP[p.key] = +el.value; out.textContent = +(+el.value).toFixed(3); fire(); });
      el.addEventListener('change', done);
    } else if (p.type === 'select') {
      row.className = 'row2';
      row.innerHTML = `<label>${p.label}<select data-k="${p.key}">${p.options.map(o => `<option>${o}</option>`).join('')}</select></label>`;
      const el = row.querySelector('select');
      el.value = S.genP[p.key];
      el.addEventListener('change', () => {
        S.genP[p.key] = el.value;
        if (gen.id === 'cosine' && p.key === 'preset' && COSINE_PRESETS[el.value]) {
          const [a, b, c, d] = COSINE_PRESETS[el.value];
          ['r', 'g', 'b'].forEach((ch, k) => { S.genP['a' + ch] = a[k]; S.genP['b' + ch] = b[k]; S.genP['c' + ch] = c[k]; S.genP['d' + ch] = d[k]; });
          syncGenControls();
        }
        fire(); done();
      });
    } else if (p.type === 'check') {
      row.className = 'btns';
      row.innerHTML = `<label class="chk"><input type="checkbox" data-k="${p.key}"> ${p.label}</label>`;
      const el = row.querySelector('input');
      el.checked = !!S.genP[p.key];
      el.addEventListener('change', () => { S.genP[p.key] = el.checked; fire(); done(); });
    }
    box.appendChild(row);
  });
  if (gen.seeded) {
    const row = document.createElement('div');
    row.className = 'btns';
    row.innerHTML = '<button type="button" title="Same settings, new random seed">🔁 Re-roll</button>';
    row.querySelector('button').onclick = () => { S.seed = (Math.random() * 1e9) | 0; fire(); done(); };
    box.appendChild(row);
  }
}
function syncGenControls() {
  $('genParams').querySelectorAll('[data-k]').forEach(el => {
    const v = S.genP[el.dataset.k];
    if (el.type === 'checkbox') el.checked = !!v;
    else { el.value = v; const o = el.parentElement.querySelector('output'); if (o) o.textContent = +(+v).toFixed(3); }
  });
  LS.set('iris.genP.' + S.genId, S.genP);
}
function variations() {
  const gen = genById(S.genId), box = $('variations');
  box.textContent = '';
  const ctx = genCtx();
  for (let i = 0; i < 9; i++) {
    const seed = (Math.random() * 1e9) | 0;
    const P = Object.assign(defaults(gen), gen.random(rng(seed)));
    const g = gen.make(P, seed, ctx);
    const b = document.createElement('button');
    b.type = 'button'; b.title = 'Use this variation';
    b.innerHTML = `<i style="background:${G.cssPreview(g, 20)}"></i>`;
    b.onclick = () => { S.genP = P; S.seed = seed; syncGenControls(); if ($('genKeepName').checked) g.name = S.g.name; load(g, 'variation'); markGen(); };
    box.appendChild(b);
  }
}

// ───────────────────────── blend & breed ─────────────────────────
function recToGradient(rec) {
  if (rec.stops) return fromRecord(rec);
  const L = SG._decode(rec), rgb = new Uint8Array(768);
  for (let k = 0; k < 256; k++) { rgb[k * 3] = L[k * 4]; rgb[k * 3 + 1] = L[k * 4 + 1]; rgb[k * 3 + 2] = L[k * 4 + 2]; }
  return fromLutBytes(rgb, rec.name, rec.tags || []);
}
function renderBlend() {
  [['blA', S.blA, 'Use current'], ['blB', S.blB, 'Pick…']].forEach(([id, g, empty]) => {
    const b = $(id);
    b.querySelector('i').style.background = g ? G.cssPreview(g, 24) : '';
    b.querySelector('span').textContent = g ? g.name : empty;
  });
  $('blMix').disabled = $('blBreed').disabled = !(S.blA && S.blB);
}
function blendNow() { return blend(S.blA, S.blB, +$('blT').value); }
function wireBlend() {
  $('blA').onclick = () => { S.blA = G.clone(S.g); renderBlend(); };
  $('blB').onclick = async () => {
    const rec = await SG.pick({ title: 'Pick gradient B' });
    if (!rec) return;
    S.blB = recToGradient(rec); if (!S.blA) S.blA = G.clone(S.g);
    renderBlend();
  };
  $('blBRand').onclick = async () => {
    try { S.blB = recToGradient(await SG.random()); if (!S.blA) S.blA = G.clone(S.g); renderBlend(); } catch (e) { toast(e.message); }
  };
  $('blSwap').onclick = () => { [S.blA, S.blB] = [S.blB, S.blA]; renderBlend(); };
  $('blMix').onclick = () => { if (S.blA && S.blB) load(blendNow(), 'blend'); };
  $('oBlT').textContent = Math.round(+$('blT').value * 100) + '%';
  gesture($('blT'), el => {
    $('oBlT').textContent = Math.round(+el.value * 100) + '%';
    if (!S.blA || !S.blB) return;
    const g = blendNow(); g.id = S.g.id; S.g = G.normalize(g); S.sel = Math.min(S.sel, S.g.stops.length - 1); S.lch = null;
  }, 'blend');
  $('blBreed').onclick = () => {
    if (!S.blA || !S.blB) return;
    const box = $('breedGrid'), kids = breed(S.blA, S.blB, rng((Math.random() * 1e9) | 0));
    box.textContent = '';
    kids.forEach(k => {
      const b = document.createElement('button');
      b.type = 'button'; b.title = `${k.tags[1]} — use this child`;
      b.innerHTML = `<i style="background:${G.cssPreview(k, 24)}"></i>`;
      b.onclick = () => load(k, 'bred');
      box.appendChild(b);
    });
  };
  renderBlend();
}

// ───────────────────────── preview still ─────────────────────────
// for the snicker-kit glue (kit-glue.js): the preview at W × H with the real colours, undo state, library refresh
window.irisKit = {
  size: () => { const c = $('gl'); return [c.width, c.height]; },
  maxStill: () => (pv ? pv.maxStill() : 0),
  async still(W, H, onProgress) {
    if (!pv) throw new Error('The preview needs WebGL');
    const cvd = S.cvd; if (cvd !== 'none') { S.cvd = 'none'; pushLut(); }
    try { return await pv.still(W, H, onProgress); }
    finally { if (cvd !== 'none') { S.cvd = cvd; pushLut(); } }
  },
  history: () => ({ undo: S.hist.length > 0, redo: S.redo.length > 0 }),
  undo: () => undo(), redo: () => redo(),
  onSwitch: () => setTimeout(() => { slow(); libCheckSoon(); }, 0),
};
function wireStill() {
  $('stGo').onclick = async () => {
    if (!pv) { toast('The preview needs WebGL'); return; }
    const long = Math.min(+$('stSize').value, pv.maxStill()), c = $('gl'), asp = c.width / Math.max(1, c.height);
    const W = asp >= 1 ? long : Math.round(long * asp), H = asp >= 1 ? Math.round(long / asp) : long;
    const btn = $('stGo'); btn.disabled = true;
    const cvd = S.cvd; if (cvd !== 'none') { S.cvd = 'none'; pushLut(); }   // stills use the real colours
    try {
      const blob = await pv.still(W, H, f => { $('stNote').textContent = `${W}×${H} · ${Math.round(f * 100)}%`; });
      if (!blob) throw new Error('this browser could not hold a canvas that large — try a smaller size');
      const mode = $('pMode').selectedOptions[0].textContent.toLowerCase().replace(/\s+/g, '-');
      download(blob, `${slug(S.g.name)}_${mode}_${W}x${H}.png`);
      $('stNote').textContent = `${W}×${H} saved` + (long < +$('stSize').value ? ` (capped at ${long} for this scene / GPU)` : '');
    } catch (e) { $('stNote').textContent = e.message; toast(e.message, 4000); }
    finally { if (cvd !== 'none') { S.cvd = cvd; pushLut(); } btn.disabled = false; }
  };
}

// ───────────────────────── image extraction ─────────────────────────
function imageFromBlob(blob) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(blob), im = new Image();
    im.onload = () => { URL.revokeObjectURL(u); res(im); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('not a readable image')); };
    im.src = u;
  });
}
async function setImage(blob, name) {
  const im = await imageFromBlob(blob);
  const max = 384, sc = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.naturalWidth * sc)); c.height = Math.max(1, Math.round(im.naturalHeight * sc));
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0, c.width, c.height);
  S.img = { c, px: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, name: name || 'image' };
  $('imgThumb').src = c.toDataURL('image/jpeg', 0.85); $('imgThumb').hidden = false; $('imgNone').hidden = true;
  const big = document.createElement('canvas');
  const sb = Math.min(1, 2048 / Math.max(im.naturalWidth, im.naturalHeight));
  big.width = Math.max(1, Math.round(im.naturalWidth * sb)); big.height = Math.max(1, Math.round(im.naturalHeight * sb));
  big.getContext('2d').drawImage(im, 0, 0, big.width, big.height);
  pv.setImage(big);
  $('pMode').value = '7'; pv.set('mode', 7); LS.set('iris.mode', 7); $('pMode').dispatchEvent(new Event('change'));
  return S.img;
}
function extract() {
  if (!S.img) { toast('Choose an image first'); return; }
  const g = fromImage(S.img.px, S.img.w, S.img.h, $('imgMethod').value, +$('imgN').value, S.imgSeed);
  g.name = (S.img.name || 'Image').replace(/\.[a-z0-9]+$/i, '') + ' palette';
  load(g, 'from image');
}
function wireImage() {
  $('imgFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { await setImage(f, f.name); extract(); } catch (er) { toast(er.message); }
  });
  $('imgN').addEventListener('input', () => ($('oImgN').textContent = $('imgN').value));
  $('imgN').addEventListener('change', () => S.img && extract());
  $('imgMethod').addEventListener('change', () => S.img && extract());
  $('imgExtract').onclick = extract;
  $('imgReroll').onclick = () => { S.imgSeed = (Math.random() * 1e9) | 0; extract(); };
  $('imgShelf').onclick = () => { if (shelf) shelf.open(); else toast('Shelf not available offline'); };
}

// ───────────────────────── library ─────────────────────────
// filter keys: all | fav | mine | builtin | cat:<Category> | pack:<slug>
const PACKS = { index: [], data: new Map(), loading: new Map() };
const lutCache = new Map();
const escH = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function validFilter(f) {
  if (['all', 'fav', 'mine', 'builtin'].includes(f)) return true;
  if (/^cat:/.test(f)) return CATEGORIES.includes(f.slice(4));
  if (/^pack:/.test(f)) return true;
  return false;
}
async function loadIndex() {
  PACKS.index = (await SG.collections()).filter(p => p.slug !== 'iris-builtins');
  buildCollSelect();
  if (/^pack:/.test(S.lib) && !PACKS.index.some(p => 'pack:' + p.slug === S.lib)) S.lib = 'all';
  renderLibrary();
}
function loadPack(slug) {
  if (PACKS.data.has(slug)) return Promise.resolve(PACKS.data.get(slug));
  if (!PACKS.loading.has(slug)) {
    PACKS.loading.set(slug, SG.collection(slug).then(recs => {
      const meta = PACKS.index.find(p => p.slug === slug) || { name: slug, author: '' };
      const items = recs.map(r => ({ kind: 'pack', id: r.id, name: r.name, tags: r.tags, cat: meta.name, author: meta.author, rec: r, fav: false }));
      PACKS.data.set(slug, items);
      return items;
    }).catch(() => { PACKS.loading.delete(slug); return []; }));
  }
  return PACKS.loading.get(slug);
}
function mineItems() { return SG.list().map(r => ({ kind: 'mine', id: r.id, name: r.name, tags: r.tags || [], fav: !!r.fav, rec: r, cat: 'My library', created: r.created || r.updated || 0 })); }
function builtinItems() { return builtins().map(g => ({ kind: 'builtin', id: g.id, name: g.name, tags: g.tags || [], fav: false, g, cat: g.category })); }
async function libItems(f) {
  if (f === 'mine') return mineItems();
  if (f === 'fav') return mineItems().filter(i => i.fav);
  if (f === 'builtin') return builtinItems();
  if (f.startsWith('cat:')) return builtinItems().filter(i => i.cat === f.slice(4));
  if (f.startsWith('pack:')) return loadPack(f.slice(5));
  const packs = await Promise.all(PACKS.index.map(p => loadPack(p.slug)));
  return mineItems().concat(builtinItems(), ...packs);
}
function itemLut(i) {   // RGBA 256
  if (i.kind === 'builtin') { if (!lutCache.has(i.id)) lutCache.set(i.id, G.bake(i.g, 256)); return lutCache.get(i.id); }
  return SG._decode(i.rec);
}
// OKLab signature of an item, cached (saved gradients by their stored LUT, so edits re-key them)
const sigCache = new Map();
function itemSig(i) {
  const key = i.kind === 'mine' ? 'm:' + (i.rec.lut || i.id) : i.kind + ':' + i.id;
  let s = sigCache.get(key);
  if (!s) { s = signature(itemLut(i)); sigCache.set(key, s); }
  return (i.sig = s);
}
const COLOUR_TOL = 0.07;   // ΔE_OK: how close a gradient must come to the searched colour
async function similarItems() {
  const all = await libItems('all'), ref = S.similar.sig, out = [];
  S.similar.copies = 0;
  for (const i of all) {
    if (i.id === S.similar.id) continue;
    const r = distance(ref, itemSig(i));
    if (r.d < 0.003) { S.similar.copies++; continue; }   // the same gradient saved elsewhere
    out.push([r.d, i, r.reversed]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.slice(0, 120).map(([d, i, rev]) => { i.sim = d; i.simRev = rev; return i; });
}
function swatchCanvas(i) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 1;
  const x = c.getContext('2d'), img = x.createImageData(256, 1);
  img.data.set(itemLut(i)); x.putImageData(img, 0, 0);
  return c;
}
function packTotal() { return PACKS.index.reduce((a, p) => a + p.count, 0); }
function buildCollSelect() {
  const mineN = SG.list().length, favN = SG.list().filter(r => r.fav).length, bi = builtins().length;
  const authors = {};
  PACKS.index.forEach(p => { (authors[p.author] = authors[p.author] || []).push(p); });
  $('libColl').innerHTML =
    `<option value="all">Everything (${(mineN + bi + packTotal()).toLocaleString()})</option>` +
    `<option value="fav">★ Favourites (${favN})</option><option value="mine">My library (${mineN})</option>` +
    `<optgroup label="Iris built-ins"><option value="builtin">All built-ins (${bi})</option>${CATEGORIES.map(c => `<option value="cat:${escH(c)}">${escH(c)} (${builtins().filter(g => g.category === c).length})</option>`).join('')}</optgroup>` +
    Object.keys(authors).map(a => `<optgroup label="${escH(a)}">${authors[a].map(p => `<option value="pack:${escH(p.slug)}">${escH(p.name)} (${p.count})</option>`).join('')}</optgroup>`).join('');
  $('libColl').value = S.lib;
  $('libCount').textContent = mineN + ' saved';
}
function renderChips() {
  const chips = [['all', 'Everything'], ['fav', '★ Favourites'], ['mine', `Mine (${SG.list().length})`], ['builtin', 'Built-in']];
  $('libChips').innerHTML = chips.map(([k, l]) => `<button type="button" data-c="${k}" class="${S.lib === k ? 'on' : ''}">${l}</button>`).join('');
  if ($('libColl').value !== S.lib) $('libColl').value = S.lib;
}
let libToken = 0, libList = [], libShown = 0, libRaf = 0;
// load more cards whenever the end of the grid is within reach — a scroll check rather than an
// IntersectionObserver, so a fast fling that jumps past the end still loads (the panel scrolls on phones)
function libCheck() {
  libRaf = 0;
  const m = $('libGrid').querySelector('.more');
  if (!m) return;
  const r = m.getBoundingClientRect();
  if (!r.width && !r.height) return;   // tab hidden
  const g = $('libGrid').getBoundingClientRect();
  if (r.top < Math.min(innerHeight, g.bottom) + 500) { libMore(); libCheckSoon(); }
}
function libCheckSoon() { if (!libRaf) libRaf = requestAnimationFrame(libCheck); }
// what the library lists: the chosen collection narrowed by the search box
async function listedItems() {
  const q = $('libSearch').value.trim().toLowerCase();
  const all = S.similar ? await similarItems() : await libItems(S.lib);
  let list = q ? all.filter(i => i.name.toLowerCase().includes(q) || (i.tags || []).some(t => String(t).toLowerCase().includes(q)) || (i.cat || '').toLowerCase().includes(q)) : all;
  if (S.colour) {   // keep gradients that pass close to the colour; closest first unless another sort is chosen
    const lab = srgbToOklab(parseColor(S.colour).c);
    list = list.map(i => [colourDistance(itemSig(i), lab), i]).filter(x => x[0] < COLOUR_TOL).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }
  if (S.sort) { list.forEach(itemSig); list = sortItems(list, S.sort); }
  return { all, list };
}
async function renderLibrary() {
  renderChips();
  const my = ++libToken;
  if (S.lib === 'all' || S.similar || S.lib.startsWith('pack:')) {
    const need = S.lib === 'all' || S.similar ? PACKS.index.filter(p => !PACKS.data.has(p.slug)) : PACKS.index.filter(p => 'pack:' + p.slug === S.lib && !PACKS.data.has(p.slug));
    if (need.length) $('libNote').textContent = `Loading ${need.length === 1 ? need[0].name : need.length + ' collections'}…`;
  }
  const { all, list } = await listedItems();
  if (my !== libToken) return;
  libList = list;
  const grid = $('libGrid');
  grid.textContent = ''; grid.scrollTop = 0; libShown = 0;
  const meta = S.lib.startsWith('pack:') ? PACKS.index.find(p => 'pack:' + p.slug === S.lib) : null;
  const extra = (S.colour ? ` containing ${S.colour}` : '') + (S.sort ? ` · ${SORTS.find(x => x[0] === S.sort)[1].toLowerCase()}` : '');
  $('libNote').textContent = S.similar
    ? (libList.length ? `${libList.length} closest to “${S.similar.name}” from every collection${extra} — best match first${S.similar.copies ? ` (${S.similar.copies} identical cop${S.similar.copies === 1 ? 'y' : 'ies'} left out)` : ''}` : `Nothing close to “${S.similar.name}”${extra}.`)
    : !libList.length
    ? (S.colour && all.length ? `No gradient here contains ${S.colour}.` : S.lib === 'mine' ? 'Nothing saved yet — press Save, or import files.' : S.lib === 'fav' ? 'No favourites yet — tap ☆ on any gradient.' : all.length ? 'No match.' : 'Collection unavailable (offline?).')
    : `${libList.length.toLocaleString()} gradient${libList.length === 1 ? '' : 's'}${extra}${meta ? ` · ${meta.name} by ${meta.author}` : ''} · ☆ saves a favourite copy to your library`;
  $('libSimilar').classList.toggle('on', !!S.similar);
  libMore();
  libCheckSoon();
}
function libMore() {
  const grid = $('libGrid');
  const end = Math.min(libList.length, libShown + 60);
  const frag = document.createDocumentFragment();
  for (let k = libShown; k < end; k++) {
    const i = libList[k];
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'card' + (S.g && i.id === S.g.id ? ' cur' : '');
    b.dataset.id = i.id;
    b.title = i.name + (i.kind === 'pack' ? ` — ${i.cat} · ${i.author}` : i.tags.length ? ' — ' + i.tags.join(', ') : '') + (S.similar && i.sim != null ? ` · ΔE ${i.sim.toFixed(3)}${i.simRev ? ' (reversed)' : ''}` : '');
    b.innerHTML = `<span class="sw"></span><span class="nm">${escH(i.name)}</span><span class="star${i.fav ? ' on' : ''}" data-star="${escH(i.id)}" role="button" aria-label="Favourite">${i.fav ? '★' : '☆'}</span>`;
    b.firstChild.appendChild(swatchCanvas(i));
    b._item = i;
    frag.appendChild(b);
  }
  libShown = end;
  const old = grid.querySelector('.more'); if (old) old.remove();
  grid.appendChild(frag);
  if (libShown < libList.length) { const m = document.createElement('div'); m.className = 'more'; grid.appendChild(m); }
}
function markLibCurrent() { $('libGrid').querySelectorAll('.card').forEach(c => c.classList.toggle('cur', S.g && c.dataset.id === S.g.id)); }
function itemToGradient(i) {
  if (i.kind === 'builtin') return G.clone(i.g);
  if (i.kind === 'mine') return fromRecord(i.rec);
  const L = SG._decode(i.rec), rgb = new Uint8Array(768);
  for (let k = 0; k < 256; k++) { rgb[k * 3] = L[k * 4]; rgb[k * 3 + 1] = L[k * 4 + 1]; rgb[k * 3 + 2] = L[k * 4 + 2]; }
  return fromLutBytes(rgb, i.name, [i.cat, i.author]);
}
let libQuiet = false;
let libLastRandom = null;
// random pick from exactly what the library is showing: the chosen collection, narrowed by the search
async function randomFromLibrary() {
  const b = $('libRandom');
  b.disabled = true;
  try {
    const { list } = await listedItems();   // whole listing, not just the cards rendered so far
    if (!list.length) { toast('Nothing listed to pick from'); return; }
    let i = list[Math.floor(Math.random() * list.length)];
    if (list.length > 1 && i.id === libLastRandom) i = list[(list.indexOf(i) + 1) % list.length];
    libLastRandom = i.id;
    if (i.kind === 'mine') load(fromRecord(i.rec), 'random', true);
    else load(itemToGradient(i), 'random');
    toast(`🎲 ${i.name}${i.kind === 'pack' ? ` — ${i.cat} · ${i.author}` : ''}`);
  } finally { b.disabled = false; }
}
function wireLibrary() {
  $('libRandom').addEventListener('click', randomFromLibrary);
  document.addEventListener('scroll', libCheckSoon, true);
  window.addEventListener('resize', libCheckSoon);
  $('libChips').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; S.similar = null; S.lib = b.dataset.c; LS.set('iris.libFilter', S.lib); renderLibrary(); });
  $('libColl').addEventListener('change', () => { S.similar = null; S.lib = $('libColl').value; LS.set('iris.libFilter', S.lib); renderLibrary(); });
  $('libSort').innerHTML = SORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
  $('libSort').value = S.sort;
  $('libSort').addEventListener('change', () => { S.sort = $('libSort').value; LS.set('iris.libSort', S.sort); renderLibrary(); });
  const colourUi = () => {
    $('libColour').parentElement.classList.toggle('on', !!S.colour);
    $('libColourTxt').textContent = S.colour ? 'Has ' + S.colour : 'Has colour…';
    $('libColourClear').hidden = !S.colour;
  };
  let ct = 0;
  $('libColour').addEventListener('input', () => { S.colour = $('libColour').value; colourUi(); clearTimeout(ct); ct = setTimeout(renderLibrary, 120); });
  $('libColourClear').onclick = () => { S.colour = null; colourUi(); renderLibrary(); };
  $('libSimilar').onclick = () => {
    if (S.similar && S.similar.id === S.g.id) { S.similar = null; renderLibrary(); return; }
    S.similar = { id: S.g.id, name: S.g.name, sig: signature(G.bake(S.g, 256)) };
    $('libSearch').value = '';
    renderLibrary();
  };
  colourUi();
  let st = 0;
  $('libSearch').addEventListener('input', () => { clearTimeout(st); st = setTimeout(renderLibrary, 160); });
  $('libGrid').addEventListener('click', e => {
    const card = e.target.closest('.card');
    if (!card || !card._item) return;
    const i = card._item, star = e.target.closest('[data-star]');
    if (star) {
      e.stopPropagation();
      libQuiet = true;
      if (i.kind === 'mine') {
        i.fav = !i.fav; SG.setFav(i.id, i.fav);
        if (S.g.id === i.id) S.g.fav = i.fav;
      } else {   // built-in or pack: save a favourite copy to your library
        const g = itemToGradient(i); g.id = G.newId(); g.fav = true;
        try { SG.save(toRecord(g)); toast(`Saved “${g.name}” to your library ★`); } catch (er) { toast(er.message, 4000); }
        i.fav = true;
      }
      star.classList.toggle('on', i.fav); star.textContent = i.fav ? '★' : '☆';
      renderHeader();
      return;
    }
    if (i.kind === 'mine') load(fromRecord(i.rec), 'open', true);
    else load(itemToGradient(i), 'open');
  });
  $('libSaveCopy').onclick = () => { const g = G.clone(S.g); g.id = G.newId(); g.name = S.g.name + ' copy'; g.fav = false; SG.save(toRecord(g)); load(g, 'copy', true); toast('Saved a copy'); };
  let delArm = 0;
  $('libDelete').onclick = () => {
    if (!isMine(S.g)) return;
    if (Date.now() - delArm > 3000) { delArm = Date.now(); $('libDelete').textContent = 'Tap again to delete'; setTimeout(() => ($('libDelete').textContent = 'Delete current'), 3000); return; }
    delArm = 0; $('libDelete').textContent = 'Delete current';
    SG.remove(S.g.id); S.g.fav = false; toast(`Deleted “${S.g.name}” from your library (still open here)`); renderHeader();
  };
  wireBulk();
  SG.onChange(() => {
    buildCollSelect(); renderChips(); renderHeader();
    if (libQuiet) { libQuiet = false; return; }
    if (['all', 'mine', 'fav'].includes(S.lib)) renderLibrary();
  });
}
function saveCurrent() {
  if (String(S.g.id).startsWith('builtin:')) S.g.id = G.newId();
  try { SG.save(toRecord(S.g)); toast(`Saved “${S.g.name}” — available in every snicker02 app`); }
  catch (e) { toast(e.message, 4000); }
  renderHeader();
}

// ───────────────────────── analysis ─────────────────────────
function renderAnalysis() {
  const c = $('plot');
  const r = c.getBoundingClientRect();
  if (r.width < 10) return;   // hidden tab
  const d = Math.min(2, devicePixelRatio || 1);
  c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
  const x = c.getContext('2d'), W = c.width, H = c.height, strip = 18 * d, ph = H - strip * 2 - 8 * d;
  const pr = profile(S.g, 256, S.cvd === 'none' ? null : S.cvd);
  x.fillStyle = '#07090e'; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(255,255,255,.07)'; x.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const y = 4 * d + ph * i / 4; x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); }
  const maxS = Math.max(...pr.speed, 1e-6);
  const line = (vals, col, sc) => {
    x.strokeStyle = col; x.lineWidth = 1.6 * d; x.beginPath();
    vals.forEach((v, i) => { const px = i / 255 * W, py = 4 * d + ph * (1 - Math.min(1, Math.max(0, v * sc))); i ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.stroke();
  };
  line(pr.speed, 'rgba(56,226,199,.85)', 1 / maxS);
  line(pr.C, '#ff9f43', 1 / 0.37);
  line(pr.L, '#ffffff', 1);
  // strips: actual + lightness only
  for (let i = 0; i < 256; i++) {
    const px = Math.floor(i / 256 * W), pw = Math.ceil(W / 256) + 1, c3 = pr.rgb[i];
    x.fillStyle = hex(c3); x.fillRect(px, H - strip * 2, pw, strip);
    const g = Math.round(pr.L[i] * 255); x.fillStyle = `rgb(${g},${g},${g})`; x.fillRect(px, H - strip, pw, strip);
  }
  const st = stats(S.g, S.cvd === 'none' ? null : S.cvd);
  const s0 = S.g.stops[0].c, s1 = S.g.stops[S.g.stops.length - 1].c;
  const rows = [
    ['Perceptual length', `${st.length.toFixed(3)} ΔE`],
    ['Distinct steps', `≈ ${Math.round(st.jnd)}`],
    ['Uniformity', `${Math.round(st.uniformity * 100)}%`],
    ['Lightness', `${st.Lmin.toFixed(2)} → ${st.Lmax.toFixed(2)} · monotone: ${st.monotonic}`],
    ['Peak chroma', st.Crange.toFixed(3)],
    ['End contrast', `${contrastRatio(s0, s1).toFixed(2)} : 1`],
    ['Seamless loop', st.loops ? 'yes' : 'no'],
    ['Stops', `${S.g.stops.length} · ${S.g.space} · ${S.g.interp}${S.g.bands ? ' · ' + S.g.bands + ' bands' : ''}`],
  ];
  $('stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
}

// ───────────────────────── export ─────────────────────────
let exUrl = null;
function renderExport() {
  const id = $('exFormat').value, ex = EXPORTS.find(e => e.id === id);
  const show = (w, on) => { if ($(w).hidden === on) $(w).hidden = !on; };
  show('exNWrap', ex.opts.includes('n')); show('exCssWrap', ex.opts.includes('cssMode')); show('exGlslWrap', ex.opts.includes('glslMode')); show('exGlslArrWrap', ex.opts.includes('glslArr'));
  show('exWWrap', ex.opts.includes('w')); show('exHWrap', ex.opts.includes('h'));
  const isPng = id === 'png';
  if ($('exOut').hidden !== isPng) $('exOut').hidden = isPng; if ($('exImg').hidden === isPng) $('exImg').hidden = !isPng;
  if (isPng) {
    toPNG(S.g, +$('exW').value, +$('exH').value).then(b => { if (exUrl) URL.revokeObjectURL(exUrl); exUrl = URL.createObjectURL(b); $('exImg').src = exUrl; });
    return;
  }
  try { $('exOut').value = exportText(id, S.g, { n: +$('exN').value, cssMode: $('exCss').value, glslMode: $('exGlsl').value, glslArr: $('exGlslArr').value }); }
  catch (e) { $('exOut').value = '// ' + e.message; }
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function wireExport() {
  $('exFormat').innerHTML = EXPORTS.map(e => `<option value="${e.id}">${e.name}</option>`).join('');
  $('exFormat').value = LS.get('iris.exFormat', 'css');
  ['exFormat', 'exN', 'exCss', 'exGlsl', 'exGlslArr', 'exW', 'exH'].forEach(id => $(id).addEventListener('change', () => { LS.set('iris.exFormat', $('exFormat').value); renderExport(); }));
  $('exCopy').onclick = async () => {
    try {
      if ($('exFormat').value === 'png') {
        const b = await toPNG(S.g, +$('exW').value, +$('exH').value);
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
      } else await navigator.clipboard.writeText($('exOut').value);
      toast('Copied');
    } catch (e) { $('exOut').select(); toast('Copy blocked — text selected, press Ctrl+C'); }
  };
  $('exDownload').onclick = async () => {
    const id = $('exFormat').value, ex = EXPORTS.find(e => e.id === id), base = slug(S.g.name);
    if (id === 'png') download(await toPNG(S.g, +$('exW').value, +$('exH').value), `${base}_${$('exW').value}x${$('exH').value}.png`);
    else download(new Blob([$('exOut').value], { type: 'text/plain' }), `${base}.${ex.ext}`);
  };
  $('exShelf').onclick = () => {
    if (!window.SnickerShelf) { toast('Shelf not available offline'); return; }
    window.SnickerShelf.put(toPNG(S.g, +$('exW').value || 1024, +$('exH').value || 64), { app: 'Iris', name: S.g.name + '.png', params: serialize(S.g) })
      .then(() => toast('PNG strip on the Shelf')).catch(e => toast(e.message));
  };
}

// ───────────────────────── export many ─────────────────────────
async function bulkGradients() {
  const scope = $('bulkScope').value;
  if (scope === 'mine') return SG.list().map(fromRecord);
  if (scope === 'fav') return SG.list().filter(r => r.fav).map(fromRecord);
  return (await listedItems()).list.map(itemToGradient);
}
function bulkUi() {
  const f = $('bulkFormat').value;
  $('bulkNameWrap').hidden = $('bulkAuthorWrap').hidden = f !== 'pack';
  LS.set('iris.bulk', { scope: $('bulkScope').value, format: f });
}
function wireBulk() {
  const saved = LS.get('iris.bulk', {});
  if (saved.scope) $('bulkScope').value = saved.scope;
  if (saved.format) $('bulkFormat').value = saved.format;
  ['bulkScope', 'bulkFormat'].forEach(id => $(id).addEventListener('change', bulkUi));
  bulkUi();
  $('bulkGo').onclick = async () => {
    const list = await bulkGradients(), f = $('bulkFormat').value;
    if (!list.length) return toast('Nothing to export');
    const scope = $('bulkScope').value, base = scope === 'listed' ? 'iris-' + slug($('libColl') && $('libColl').selectedOptions[0] ? $('libColl').selectedOptions[0].textContent.replace(/\s*\([\d,]+\)$/, '') : 'list').replace(/_/g, '-') : scope === 'fav' ? 'iris-favourites' : 'iris-library';
    const n = list.length, files = ext => list.map(g => ({ name: `${slug(g.name)}.${ext}`, data: exportText(ext, g, { n: 32 }) }));
    if (f === 'json') download(new Blob([bundle(list)], { type: 'application/json' }), base + '.json');
    else if (f === 'ugr') download(new Blob([toUGR(list)], { type: 'text/plain' }), base + '.ugr');
    else if (f === 'css') download(new Blob([list.map(g => `/* ${g.name} */\n.${slug(g.name).replace(/_/g, '-')} { ${exportText('css', g, { n: 32, cssMode: 'baked' }).replace(/^\/\*.*\*\/\n/, '').trim()} }\n`).join('\n')], { type: 'text/css' }), base + '.css');
    else if (f === 'map' || f === 'ggr') download(new Blob([writeZip(files(f))], { type: 'application/zip' }), `${base}-${f}.zip`);
    else if (f === 'png') {
      const out = [];
      for (const g of list) out.push({ name: `${slug(g.name)}.png`, data: new Uint8Array(await (await toPNG(g, 1024, 64)).arrayBuffer()) });
      download(new Blob([writeZip(out)], { type: 'application/zip' }), `${base}-png.zip`);
    } else if (f === 'pack') {
      const p = toPack(list, { name: $('bulkName').value || $('bulkName').placeholder, author: $('bulkAuthor').value });
      download(new Blob([p.json], { type: 'application/json' }), p.slug + '.json');
      $('bulkNote').innerHTML = `Saved <code>${escH(p.slug)}.json</code> (${n} gradients). To publish it as an Iris collection, put it in <code>packs/</code> and add this to <code>packs/index.json</code>: <code>${escH(JSON.stringify(p.index))}</code>`;
    }
    toast(`Exported ${n} gradient${n === 1 ? '' : 's'}`);
  };
}

// ───────────────────────── import ─────────────────────────
function takeGradients(list, src) {
  if (!list.length) { toast('Nothing to import'); return; }
  if (list.length === 1) { load(list[0], 'import'); $('imMsg').textContent = `Imported “${list[0].name}” from ${src}. Press Save to keep it.`; return; }
  let n = 0;
  list.forEach(g => { g.id = G.newId(); try { SG.save(toRecord(g)); n++; } catch (e) { /* quota */ } });
  load(list[0], 'import');
  S.lib = 'mine'; LS.set('iris.libFilter', S.lib); renderLibrary();
  $('imMsg').textContent = `Imported ${n} gradients from ${src} into your library.`;
  toast(`${n} gradients added to your library`);
}
async function importFile(f) {
  if (/^image\//.test(f.type)) {
    const im = await imageFromBlob(f);
    const w = im.naturalWidth, h = im.naturalHeight;
    if (Math.min(w, h) <= 32 || Math.max(w, h) / Math.min(w, h) >= 8) {   // a gradient strip
      const c = document.createElement('canvas'), sc = Math.min(1, 1024 / Math.max(w, h));
      c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
      const x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height);
      const g = importStripPixels(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, f.name.replace(/\.[a-z0-9]+$/i, '') || 'Strip');
      takeGradients([g], f.name);
    } else {
      await setImage(f, f.name); extract();
      if (window.__kit) window.__kit.openSection('generate');
      toast('Image loaded — gradient extracted (Generate → From an image)');
    }
    return;
  }
  const list = await importBytes(new Uint8Array(await f.arrayBuffer()), f.name);
  takeGradients(list, f.name);
  const notes = [];
  if (list.skippedNoise) notes.push(`${list.skippedNoise} noise gradient${list.skippedNoise === 1 ? '' : 's'} skipped (Photoshop generates those, it doesn't store colours)`);
  if (list.skipped && list.skipped.length) notes.push(`${list.skipped.length} file${list.skipped.length === 1 ? '' : 's'} in the zip not recognised`);
  if (notes.length) $('imMsg').textContent += ' ' + notes.join('; ') + '.';
}
async function importFiles(files) {
  for (const f of files) { try { await importFile(f); } catch (e) { toast(`${f.name}: ${e.message}`, 4000); $('imMsg').textContent = `${f.name}: ${e.message}`; } }
}
function wireImport() {
  $('imGo').onclick = () => {
    const t = $('imText').value;
    if (!t.trim()) { toast('Paste something first'); return; }
    try { takeGradients(importText(t, 'Pasted'), 'pasted text'); } catch (e) { $('imMsg').textContent = e.message; toast(e.message); }
  };
  $('imFile').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; importFiles(fs); });
  let depth = 0;
  window.addEventListener('dragenter', e => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); depth++; document.body.classList.add('dropping'); } });
  window.addEventListener('dragover', e => { if ([...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dropping'); });
  window.addEventListener('drop', e => { e.preventDefault(); depth = 0; document.body.classList.remove('dropping'); const fs = [...(e.dataTransfer.files || [])]; if (fs.length) importFiles(fs); });
  window.addEventListener('paste', e => {
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && /text|search|number/.test(a.type)))) return;
    const items = [...((e.clipboardData && e.clipboardData.items) || [])];
    const img = items.find(i => i.type.startsWith('image/'));
    if (img) { e.preventDefault(); importFiles([img.getAsFile()]); return; }
    const txt = e.clipboardData.getData('text');
    if (txt && txt.trim()) { try { takeGradients(importText(txt, 'Pasted'), 'clipboard'); e.preventDefault(); } catch (er) { toast('Clipboard: ' + er.message); } }
  });
}

// ───────────────────────── preview controls ─────────────────────────
function wirePreview() {
  const mode = LS.get('iris.mode', 1);
  $('pMode').value = String(mode); pv.set('mode', +mode);
  const modeUi = () => { const m = +$('pMode').value; $('pFlameNew').hidden = m !== 9; $('pImgWrap').hidden = m !== 7; };
  $('pMode').onchange = () => { pv.set('mode', +$('pMode').value); LS.set('iris.mode', +$('pMode').value); modeUi(); if (+$('pMode').value === 7 && !pv.state.hasImg) toast('Tap 🖼 image to map your own picture by brightness'); };
  modeUi();
  $('pFlameNew').onclick = () => pv.newFlame();
  $('pImgFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { await setImage(f, f.name); toast('Image mapped — Generate → From an image can also pull a gradient out of it'); } catch (er) { toast(er.message); }
  });
  $('pCycles').oninput = () => pv.set('cycles', Math.max(0.1, +$('pCycles').value || 1));
  $('pMirror').onchange = () => pv.set('mirror', $('pMirror').checked);
  $('pAnim').onchange = () => { pv.set('anim', $('pAnim').checked); if (!$('pAnim').checked) pv.set('offset', 0); };
  $('pCvd').onchange = () => { S.cvd = $('pCvd').value; pushLut(); renderAnalysis(); };
  if (COARSE) { $('stageHint').textContent = 'drag · pinch · two fingers · double-tap reset'; $('edHint').textContent = 'tap the bar to add · drag a stop · drag it off to delete · double-tap for colour'; }
}

// ───────────────────────── keyboard ─────────────────────────
function wireKeys() {
  window.addEventListener('keydown', e => {
    const a = document.activeElement;
    const typing = a && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !/range|checkbox|color/.test(a.type)));
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveCurrent(); return; }
    if (typing) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (a && a.type === 'range') return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteStop(); }
    else if (e.key === '[') $('sPrev').click();
    else if ((e.key === 'r' || e.key === 'R') && !mod) randomFromLibrary();
    else if (e.key === ']') $('sNext').click();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const ng = G.clone(S.g), s = ng.stops[S.sel], d = (e.shiftKey ? 0.05 : 0.005) * (e.key === 'ArrowLeft' ? -1 : 1);
      s.p = clamp01(s.p + d); ng.gen = null;
      ng.stops.sort((x, y) => x.p - y.p);
      commit(ng, 'nudge', ng.stops.indexOf(s));
    }
  });
}

// ───────────────────────── shelf (shared image hand-off) ─────────────────────────
let shelf = null;
function mountShelf() {
  if (!window.SnickerShelf) { $('bShelf').hidden = true; return; }
  shelf = window.SnickerShelf.mount({
    app: 'Iris', button: $('bShelf'),
    getImage: () => toPNG(S.g, 1024, 64),
    getMeta: () => ({ name: S.g.name + '.png', params: serialize(S.g) }),
    onImage: async (file, item) => {
      if (item && item.app === 'Iris' && item.params && item.params.stops) { load(deserialize(item.params), 'shelf'); toast(`Loaded “${item.params.name}” from the Shelf`); return; }
      await importFile(file);
    },
  });
}

// ───────────────────────── boot ─────────────────────────
function seedLibrary() {
  if (LS.get('iris.seeded', false) || SG.list().length) return;
  const pick = ['Viridis', 'Magma', 'Turbo', 'Ember', 'Golden hour', 'Aurora', 'Glacier', 'Synthwave', 'Bismuth', 'Oil slick', 'Ultra classic', 'Cosine · Rainbow'];
  builtins().filter(b => pick.includes(b.name)).forEach(b => { const g = G.clone(b); g.id = G.newId(); g.tags = (g.tags || []).concat('starter'); try { SG.save(toRecord(g)); } catch (e) { /* ignore */ } });
  LS.set('iris.seeded', true);
}
function initialGradient() {
  const want = new URLSearchParams(location.search).get('g');
  if (want) { const r = SG.get(want); if (r) return fromRecord(r); }
  const cur = LS.get('iris.current', null);
  if (cur && cur.stops) { try { const g = deserialize(cur); g.id = cur.id || G.newId(); g.fav = !!cur.fav; return g; } catch (e) { /* ignore */ } }
  const g = G.clone(builtins().find(b => b.name === 'Golden hour')); g.id = G.newId(); return g;
}

function boot() {
  SG.packBase = new URL('packs/', location.href).href;
  seedLibrary();
  S.g = G.normalize(initialGradient());
  try { pv = new Preview($('gl')); attachNav($('gl'), pv); }
  catch (e) { console.error(e); $('stage').insertAdjacentHTML('beforeend', '<p class="note" style="position:absolute;inset:auto 10px 10px">WebGL unavailable — the editor, library and exports still work.</p>'); pv = null; }
  editor = new BarEditor($('barCanvas'), $('track'), {
    get: () => S.g, sel: () => S.sel,
    onSelect: i => { S.sel = i; S.lch = null; editor.render(); renderStop(); },
    onLive: (g, i) => { if (i !== undefined) S.sel = i; S.lch = null; live(); },
    onCommit: (g, label, i, before) => commit(g, label, i, before),
    onPick: i => { S.sel = i; S.lch = null; editor.render(); renderStop(); $('sColor').click(); },
  });
  if (pv) wirePreview();
  wireStop(); wireTransforms(); buildGen(); wireImage(); wireBlend(); wireLibrary(); wireExport(); wireStill(); wireImport(); wireKeys();
  $('bUndo').onclick = undo; $('bRedo').onclick = redo; $('bSave').onclick = saveCurrent;
  $('bFav').onclick = () => { S.g.fav = !S.g.fav; saveCurrent(); };
  buildCollSelect();
  renderLibrary();
  loadIndex();
  refresh();
  window.addEventListener('resize', () => { clearTimeout(slowT); slowT = setTimeout(slow, 120); });
  const sh = $('shelfScript');
  if (window.SnickerShelf) mountShelf();
  else if (window.__shelfFail) $('bShelf').hidden = true;
  else { sh.addEventListener('load', mountShelf); sh.addEventListener('error', () => ($('bShelf').hidden = true)); }
  window.Iris = { S, G, VERSION, refresh, load };   // console / test hook
}
boot();
