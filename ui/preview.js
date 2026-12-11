// Iris — WebGL1 gradient preview. One fragment shader, ten scenes, 1024×1 LUT texture.
// Scene 9 (flame) is accumulated on the CPU (ui/flame.js) and handed over as a packed texture.
import { Flame, FlameAccum } from './flame.js';
const VS = `attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uLut;
uniform sampler2D uImg;
uniform sampler2D uFlame;   // packed flame histogram: RG log density, BA colour coordinate
uniform vec4 uTile;         // xy offset, zw scale of this draw within the full image (tiles for stills)
uniform float uFlameGamma;
uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uZoom;
uniform float uMode;
uniform float uCycles;
uniform float uOffset;
uniform float uMirror;
uniform float uTime;
uniform float uHasImg;
uniform float uImgAspect;
varying vec2 vUv;

float wrapT(float t) {
  t = t * uCycles + uOffset;
  if (uMirror > 0.5) return 1.0 - abs(2.0 * fract(t * 0.5) - 1.0);
  float w = fract(t);
  if (t > 0.0 && w < 1e-5) w = 1.0;
  return w;
}
vec4 lut(float t) { return texture2D(uLut, vec2((clamp(t, 0.0, 1.0) * 1023.0 + 0.5) / 1024.0, 0.5)); }
vec4 pal(float t) { return lut(wrapT(t)); }

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 6; i++) { v += a * vnoise(p); p = r * p * 2.02 + 3.1; a *= 0.5; }
  return v;
}
float escape(vec2 z, vec2 c) {
  for (int i = 0; i < 400; i++) {
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    float m = dot(z, z);
    if (m > 256.0) return float(i) + 1.0 - log2(log2(m) * 0.5);
  }
  return -1.0;
}
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 cdiv(vec2 a, vec2 b) { return cmul(a, vec2(b.x, -b.y)) / max(dot(b, b), 1e-12); }
vec3 checker(vec2 fc) {
  vec2 q = floor(fc / 10.0);
  return mix(vec3(0.75), vec3(0.95), mod(q.x + q.y, 2.0));
}
void main() {
  vec2 uv0 = uTile.xy + vUv * uTile.zw;
  vec2 fc = uv0 * uRes;
  float asp = uRes.x / max(uRes.y, 1.0);
  vec2 p = (uv0 - 0.5) * vec2(asp, 1.0) / uZoom + uCenter;
  vec4 col;
  if (uMode < 0.5) {
    col = uv0.y > 0.5 ? lut(uv0.x) : pal(uv0.x);
  } else if (uMode < 1.5) {
    float n = escape(vec2(0.0), p);
    col = n < 0.0 ? vec4(0.0, 0.0, 0.0, 1.0) : pal(sqrt(n) * 0.12);
  } else if (uMode < 2.5) {
    float n = escape(p, vec2(-0.8, 0.156));
    col = n < 0.0 ? vec4(0.0, 0.0, 0.0, 1.0) : pal(sqrt(n) * 0.16);
  } else if (uMode < 3.5) {
    vec2 q = vec2(fbm(p * 1.5), fbm(p * 1.5 + vec2(5.2, 1.3)));
    vec2 r = vec2(fbm(p * 1.5 + 4.0 * q + vec2(1.7, 9.2) + 0.05 * uTime), fbm(p * 1.5 + 4.0 * q + vec2(8.3, 2.8)));
    col = pal(clamp(fbm(p * 1.5 + 4.0 * r) * 1.5 - 0.25, 0.0, 1.0));
  } else if (uMode < 4.5) {
    float r = length(p), a = atan(p.y, p.x) / 6.2831853;
    col = pal(fract(a * 3.0 + log(max(r, 1e-4)) * 0.6 + 0.5 * sin(r * 6.0)));
  } else if (uMode < 5.5) {
    vec2 q = p * 1.6;
    float h = fbm(q), e = 0.004 / uZoom;
    vec3 nrm = normalize(vec3(fbm(q - vec2(e, 0.0)) - fbm(q + vec2(e, 0.0)), fbm(q - vec2(0.0, e)) - fbm(q + vec2(0.0, e)), 2.0 * e * 1.6 / 0.6));
    float d = clamp(dot(nrm, normalize(vec3(-0.5, 0.6, 0.6))), 0.0, 1.0);
    vec4 c = pal(clamp(h * 1.6 - 0.3, 0.0, 1.0));
    col = vec4(c.rgb * (0.35 + 0.75 * d), c.a);
  } else if (uMode < 6.5) {
    float v = 0.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      vec2 s = 0.7 * vec2(cos(fi * 1.7 + 0.1 * uTime), sin(fi * 2.3 + 0.13 * uTime));
      v += sin(length(p - s) * 14.0);
    }
    col = pal(v * 0.125 + 0.5);
  } else if (uMode > 8.5) {
    vec4 f = texture2D(uFlame, uv0);
    float dens = (f.r * 65280.0 + f.g * 255.0) / 65535.0;
    float ci = (f.b * 65280.0 + f.a * 255.0) / 65535.0;
    col = vec4(pal(ci).rgb * pow(dens, uFlameGamma), 1.0);
  } else if (uMode > 7.5) {
    // Newton's method on z^3 - 1: colour by the root reached, shaded by how long it took
    vec2 z = p * 1.6;
    float n = 0.0;
    for (int i = 0; i < 64; i++) {
      vec2 z2 = cmul(z, z);
      vec2 step = cdiv(cmul(z2, z) - vec2(1.0, 0.0), 3.0 * z2);
      z -= step;
      if (dot(step, step) < 1e-10) break;
      n += 1.0;
    }
    float root = mod(floor(atan(z.y, z.x) / 6.2831853 * 3.0 + 0.5) + 3.0, 3.0);
    col = pal(root / 3.0 + n * 0.02);
  } else {
    if (uHasImg < 0.5) { col = pal(uv0.x); }
    else {
      vec2 uv = uv0 - 0.5;
      float ca = asp / uImgAspect;
      if (ca > 1.0) uv.x *= ca; else uv.y /= ca;
      uv = uv / uZoom + vec2(uCenter.x, -uCenter.y) * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) col = vec4(0.0, 0.0, 0.0, 1.0);
      else {
        vec3 s = texture2D(uImg, vec2(uv.x, 1.0 - uv.y)).rgb;
        col = pal(dot(s, vec3(0.2126, 0.7152, 0.0722)));
      }
    }
  }
  gl_FragColor = vec4(mix(checker(fc), col.rgb, col.a), 1.0);
}`;

export class Preview {
  constructor(canvas) {
    this.c = canvas;
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    this._initGL();
    // GPU context loss (phones reclaim it when the tab is backgrounded): pause, then rebuild the
    // program and textures, re-upload the gradient and image, and re-accumulate a flame on restore.
    this.lost = false;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => {
      this._initGL();
      if (this._lut) this.setLut(this._lut);
      if (this._img) { const has = this.state.hasImg; this.setImage(this._img); this.state.hasImg = has; }
      this.acc = null;
      this.lost = false;
      this.dirty = true;
    });
    this.flame = new Flame((Math.random() * 1e9) | 0); this.acc = null;
    this.state = { mode: 1, cycles: 1, offset: 0, mirror: false, anim: false, hasImg: false, imgAspect: 1 };
    this.views = {};   // per-mode camera
    this.dirty = true; this.t0 = performance.now();
    this.ro = new ResizeObserver(() => { this.resize(); });
    this.ro.observe(canvas);
    this.resize();
    const loop = () => { requestAnimationFrame(loop); if (this.busy || this.lost) return; if (this.state.mode === 9) this.flameStep(); if (this.dirty || this.state.anim) this.draw(); };
    requestAnimationFrame(loop);
  }
  _initGL() {
    const gl = this.gl;
    const sh = (t, s) => {
      const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
      return o;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    this.u = {};
    ['uLut', 'uImg', 'uFlame', 'uTile', 'uFlameGamma', 'uRes', 'uCenter', 'uZoom', 'uMode', 'uCycles', 'uOffset', 'uMirror', 'uTime', 'uHasImg', 'uImgAspect'].forEach(k => (this.u[k] = gl.getUniformLocation(p, k)));
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const mk = unit => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      return t;
    };
    this.tLut = mk(0); this.tImg = mk(1); this.tFlame = mk(2);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);   // packed values: no filtering
    gl.uniform1i(this.u.uLut, 0); gl.uniform1i(this.u.uImg, 1); gl.uniform1i(this.u.uFlame, 2);
    gl.uniform4f(this.u.uTile, 0, 0, 1, 1); gl.uniform1f(this.u.uFlameGamma, 0.6);
  }
  defaultView(mode) {
    return { 1: { cx: -0.6, cy: 0, zoom: 0.42 }, 2: { cx: 0, cy: 0, zoom: 0.55 }, 7: { cx: 0, cy: 0, zoom: 1 }, 8: { cx: 0, cy: 0, zoom: 0.3 }, 9: { cx: 0, cy: 0, zoom: 0.5 } }[mode] || { cx: 0, cy: 0, zoom: 0.6 };
  }
  get view() { const m = this.state.mode; return this.views[m] || (this.views[m] = this.defaultView(m)); }
  resetView() { delete this.views[this.state.mode]; this.dirty = true; }
  resize() {
    const r = this.c.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; this.dirty = true; }
  }
  setLut(bytes) {   // Uint8ClampedArray 1024*4
    this._lut = bytes;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tLut);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, bytes.length / 4, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length));
    this.dirty = true;
  }
  setImage(img) {
    this._img = img;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tImg);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    this.state.hasImg = true; this.state.imgAspect = (img.width || 1) / (img.height || 1);
    this.dirty = true;
  }
  set(k, v) { this.state[k] = v; this.dirty = true; }
  newFlame(seed) { this.flame.reseed(seed == null ? (Math.random() * 1e9) | 0 : seed); this.acc = null; this.dirty = true; }
  // progressive flame: restart when size or camera changed, add ~10 ms of samples a frame until done
  flameStep() {
    const W = this.c.width, H = this.c.height, v = this.view;
    if (!this.acc || !this.acc.matches(this.flame, W, H, v)) this.acc = new FlameAccum(this.flame, W, H, v, 24);
    if (!this.acc.step(10)) return;
    this.uploadFlame(this.acc);
    this.dirty = true;
  }
  uploadFlame(acc) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tFlame);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, acc.W, acc.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, acc.pack());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }
  // the longest still side this GPU can render (flames are also capped by memory)
  maxStill() {
    const gl = this.gl;
    return Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 8192, this.state.mode === 9 ? 4096 : 8192);
  }
  // render the current scene at W×H in tiles; resolves to a PNG blob (null when the browser cannot hold the canvas)
  async still(W, H, onProgress = () => {}) {
    const gl = this.gl, s = this.state, v = this.view, T = 1024;
    this.busy = true;   // the live preview waits, so the still gets the whole CPU / GPU
    try { return await this.stillInner(W, H, onProgress, gl, s, v, T); } finally { this.busy = false; this.dirty = true; }
  }
  async stillInner(W, H, onProgress, gl, s, v, T) {
    if (s.mode === 9) {   // re-accumulate the flame at full size
      const spp = Math.max(6, Math.min(24, 8e7 / (W * H)));   // ~80M samples at most: about 10 s
      const acc = new FlameAccum(this.flame, W, H, v, spp);
      while (!acc.finished) { acc.step(60); onProgress(0.8 * acc.done / acc.target); await new Promise(r => setTimeout(r, 0)); }
      this.uploadFlame(acc);
      this.acc = null;   // the preview re-accumulates at its own size afterwards
    }
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    const tex = gl.createTexture(), fb = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, T, T, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const buf = new Uint8Array(T * T * 4), tiles = Math.ceil(W / T) * Math.ceil(H / T);
    let done = 0;
    try {
      this.setUniforms(W, H, v, s);
      for (let y0 = 0; y0 < H; y0 += T) for (let x0 = 0; x0 < W; x0 += T) {
        const tw = Math.min(T, W - x0), th = Math.min(T, H - y0);
        gl.viewport(0, 0, tw, th);
        gl.uniform4f(this.u.uTile, x0 / W, y0 / H, tw / W, th / H);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        const img = ctx.createImageData(tw, th);
        for (let r = 0; r < th; r++) img.data.set(buf.subarray((th - 1 - r) * tw * 4, (th - r) * tw * 4), r * tw * 4);
        ctx.putImageData(img, x0, H - y0 - th);
        onProgress((s.mode === 9 ? 0.8 : 0) + (s.mode === 9 ? 0.2 : 1) * (++done / tiles));
        await new Promise(r => setTimeout(r, 0));
      }
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform4f(this.u.uTile, 0, 0, 1, 1);
      this.dirty = true;
    }
    return new Promise(res => out.toBlob(res, 'image/png'));
  }
  setUniforms(W, H, v, s) {
    const gl = this.gl;
    gl.uniform2f(this.u.uRes, W, H);
    gl.uniform2f(this.u.uCenter, v.cx, v.cy);
    gl.uniform1f(this.u.uZoom, v.zoom);
    gl.uniform1f(this.u.uMode, s.mode);
    gl.uniform1f(this.u.uCycles, s.cycles);
    gl.uniform1f(this.u.uOffset, s.offset);
    gl.uniform1f(this.u.uMirror, s.mirror ? 1 : 0);
    gl.uniform1f(this.u.uTime, (performance.now() - this.t0) / 1000);
    gl.uniform1f(this.u.uHasImg, s.hasImg ? 1 : 0);
    gl.uniform1f(this.u.uImgAspect, s.imgAspect);
  }
  draw() {
    const gl = this.gl, s = this.state, v = this.view;
    this.resize();
    gl.viewport(0, 0, this.c.width, this.c.height);
    if (s.anim) s.offset = (s.offset + 0.003) % 1;
    this.setUniforms(this.c.width, this.c.height, v, s);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.dirty = false;
  }
  // pan by pixel delta, zoom about a pixel point
  pan(dx, dy) {
    const v = this.view, h = this.c.getBoundingClientRect().height || 1;
    v.cx -= dx / h / v.zoom; v.cy += dy / h / v.zoom; this.dirty = true;
  }
  zoomAt(f, px, py) {
    const v = this.view, r = this.c.getBoundingClientRect(), h = r.height || 1;
    const ax = (px - r.width / 2) / h, ay = -(py - r.height / 2) / h;
    const wx = v.cx + ax / v.zoom, wy = v.cy + ay / v.zoom;
    v.zoom = Math.min(1e6, Math.max(0.05, v.zoom * f));
    v.cx = wx - ax / v.zoom; v.cy = wy - ay / v.zoom;
    this.dirty = true;
  }
}

// pointer navigation: one finger drag pans (2D scene), pinch zooms, two-finger drag pans, wheel zooms, double-tap resets
export function attachNav(canvas, pv) {
  const pts = new Map();
  let lastMid = null, lastDist = 0, lastTap = 0, tapHandled = false;
  const pos = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, pos(e));
    canvas.classList.add('drag');
    if (pts.size === 1) {
      const now = performance.now();
      if (now - lastTap < 320 && !tapHandled) { pv.resetView(); tapHandled = true; } else tapHandled = false;
      lastTap = now;
    }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; lastMid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; lastDist = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  });
  canvas.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId), cur = pos(e);
    pts.set(e.pointerId, cur);
    if (pts.size === 1) pv.pan(cur[0] - prev[0], cur[1] - prev[1]);
    else if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (lastMid) pv.pan(mid[0] - lastMid[0], mid[1] - lastMid[1]);
      if (lastDist > 0) pv.zoomAt(dist / lastDist, mid[0], mid[1]);
      lastMid = mid; lastDist = dist;
    }
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) { lastMid = null; lastDist = 0; } if (!pts.size) canvas.classList.remove('drag'); };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); const [x, y] = pos(e); pv.zoomAt(Math.exp(-e.deltaY * 0.0015), x, y); }, { passive: false });
  canvas.addEventListener('dblclick', e => { e.preventDefault(); if (!tapHandled) pv.resetView(); tapHandled = false; });
}
