// Iris — gradient bar editor: stop handles, midpoint diamonds, add / drag / delete with pointer events.
import { bake, sample } from '../engine/gradient.js';
import { hex } from '../engine/color.js';

export class BarEditor {
  // hooks: { get():gradient, sel():index, onSelect(i), onLive(g), onCommit(g, label), onPick(i) }
  constructor(barCanvas, track, hooks) {
    this.bar = barCanvas; this.track = track; this.h = hooks;
    this.drag = null; this.lastTap = { i: -1, t: 0 };
    new ResizeObserver(() => this.drawBar()).observe(barCanvas);
    const add = e => {
      if (e.button > 0) return;
      const g = this.h.get();
      const t = this.tAt(e.clientX);
      const c = sample(g, t);
      const s = { p: t, c: c.slice(0, 3), a: c[3], m: 0.5 };
      const ng = JSON.parse(JSON.stringify(g));
      // keep the segment's midpoint ratio sensible by inserting without touching neighbours
      ng.stops.push(s); ng.gen = null;
      ng.stops.sort((a, b) => a.p - b.p);
      const i = ng.stops.indexOf(s);
      this.h.onCommit(ng, 'add stop', i);
      this.startDrag(e, i, true);
    };
    barCanvas.addEventListener('pointerdown', add);
    track.addEventListener('pointerdown', e => { if (e.target === track) add(e); });
    track.addEventListener('pointermove', e => this.move(e));
    const end = e => this.end(e);
    ['pointerup', 'pointercancel'].forEach(ev => { track.addEventListener(ev, end); barCanvas.addEventListener(ev, end); });
    this.dragging = () => !!this.drag;
  }
  tAt(x) { const r = this.track.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.left) / Math.max(1, r.width))); }
  drawBar() {
    const g = this.h.get();
    const c = this.bar, r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(2, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const x = c.getContext('2d');
    const row = bake(g, w), img = x.createImageData(w, 1);
    img.data.set(row);
    x.clearRect(0, 0, w, h);
    const tmp = this._tmp || (this._tmp = document.createElement('canvas'));
    tmp.width = w; tmp.height = 1; tmp.getContext('2d').putImageData(img, 0, 0);
    x.imageSmoothingEnabled = false;
    x.drawImage(tmp, 0, 0, w, h);
  }
  render() {
    const g = this.h.get(), sel = this.h.sel(), tr = this.track;
    this.drawBar();
    const n = g.stops.length;
    // reuse nodes where possible
    tr.textContent = '';
    const dense = n > 40;   // imported fractal gradients can carry hundreds of stops: draw them as ticks
    for (let i = 0; i < n - 1 && !dense; i++) {
      const a = g.stops[i], b = g.stops[i + 1];
      if (b.p - a.p < 0.012) continue;
      const md = document.createElement('div');
      md.className = 'md' + (Math.abs(a.m - 0.5) > 0.001 ? ' on' : '');
      md.style.left = ((a.p + (b.p - a.p) * a.m) * 100) + '%';
      md.title = 'Midpoint ' + Math.round(a.m * 100) + '% — drag, double-click to reset';
      md.dataset.seg = i;
      md.addEventListener('pointerdown', e => this.startMid(e, i));
      md.addEventListener('dblclick', () => { const ng = JSON.parse(JSON.stringify(g)); ng.stops[i].m = 0.5; ng.gen = null; this.h.onCommit(ng, 'reset midpoint', sel); });
      tr.appendChild(md);
    }
    g.stops.forEach((s, i) => {
      const h = document.createElement('div');
      h.className = 'h' + (dense ? ' thin' : '') + (i === sel ? ' sel' : '') + (this.drag && this.drag.kind === 'stop' && this.drag.kill && this.drag.i === i ? ' kill' : '');
      h.style.left = (s.p * 100) + '%';
      h.style.zIndex = i === sel ? 3 : 2;
      h.title = `${hex(s.c)} @ ${(s.p * 100).toFixed(1)}%`;
      h.innerHTML = `<i style="background:${hex(s.c)}"></i>`;
      h.addEventListener('pointerdown', e => {
        e.stopPropagation();
        const now = performance.now();
        if (this.lastTap.i === i && now - this.lastTap.t < 330) { this.lastTap = { i: -1, t: 0 }; this.h.onPick(i); return; }
        this.lastTap = { i, t: now };
        this.h.onSelect(i);
        this.startDrag(e, i, false);
      });
      tr.appendChild(h);
    });
  }
  startDrag(e, i, fresh) {
    const g = this.h.get();
    // fresh = stop was just added: its history entry already exists, so the drag itself adds none
    this.drag = { kind: 'stop', i, y0: e.clientY, before: fresh ? false : JSON.stringify(g), obj: g.stops[i], moved: false, kill: false };
    this.capture(e);
  }
  startMid(e, seg) {
    e.stopPropagation();
    this.drag = { kind: 'mid', seg, before: JSON.stringify(this.h.get()), moved: false };
    this.capture(e);
  }
  // capture on the persistent track: handles are rebuilt while dragging
  capture(e) { try { this.track.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } }
  move(e) {
    const d = this.drag;
    if (!d) return;
    const g = this.h.get();
    const t = this.tAt(e.clientX);
    if (d.kind === 'mid') {
      const a = g.stops[d.seg], b = g.stops[d.seg + 1];
      if (!a || !b) return;
      a.m = Math.min(0.95, Math.max(0.05, (t - a.p) / Math.max(1e-6, b.p - a.p)));
      g.gen = null; d.moved = true;
      this.h.onLive(g);
      return;
    }
    const s = d.obj;
    s.p = t;
    g.gen = null;
    const kill = g.stops.length > 2 && Math.abs(e.clientY - d.y0) > 56;
    d.kill = kill; d.moved = true;
    g.stops.sort((a, b) => a.p - b.p);
    d.i = g.stops.indexOf(s);
    this.h.onLive(g, d.i, kill);
  }
  end() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const g = this.h.get();
    if (d.kind === 'stop' && d.kill) {
      const ng = JSON.parse(JSON.stringify(g));
      ng.stops.splice(d.i, 1);
      this.h.onCommit(ng, 'delete stop', Math.max(0, d.i - 1), d.before);
      return;
    }
    if (d.moved) this.h.onCommit(JSON.parse(JSON.stringify(g)), d.kind === 'mid' ? 'midpoint' : 'move stop', d.kind === 'stop' ? d.i : this.h.sel(), d.before);
  }
}
