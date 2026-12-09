/* Iris on snicker-kit, the shared snicker02 desktop controls (loaded from the site root). Each panel section (Edit,
   Generate, Library, Analyze, Export, Import) becomes a kit section: a floating palette on desktop, a tab on phones.
   The kit turns their sliders, toggles, lists and colours into compact fields that drive the original inputs.
   MIT License, Copyright (c) 2026 Brad Stefanov (snicker02) */
const $ = (id) => document.getElementById(id);
// shared by the kit glue files: fit a rendered canvas to the size picked in the kit's Export panel and save it
function skFit(src, w, h, smooth) {
  if (src.width === w && src.height === h) return src;
  let cur = src, cw = src.width, ch = src.height;
  if (smooth !== false) {
    while (cw / 2 >= w && ch / 2 >= h) {
      const t = document.createElement('canvas'); t.width = Math.round(cw / 2); t.height = Math.round(ch / 2);
      const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, t.width, t.height);
      cur = t; cw = t.width; ch = t.height;
    }
  }
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const g = out.getContext('2d'); g.imageSmoothingEnabled = smooth !== false; g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, w, h);
  return out;
}
function skSave(canvas, o, base) {
  return new Promise((res, rej) => canvas.toBlob((b) => {
    if (!b) { rej(new Error('encode failed')); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = base + '.' + o.ext;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); res();
  }, o.mime, o.quality));
}

function start() {
  if (!window.SnickerKit) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:30px;font:15px system-ui;color:#ddd;background:#111;margin:0">The shared controls (snicker-kit.js) did not load from snicker02.github.io.</p>');
    return;
  }
  const K = window.irisKit;
  // the kit's Export menu takes over the "Preview still" PNG; the gradient formats (JSON, CSS, GLSL, …) stay in Export
  const still = $('stGo').closest('.group'); const park = document.createElement('div'); park.hidden = true; document.body.append(park); park.append(still);
  const ICONS = { edit: 'color', generate: 'random', library: 'preset', analyze: 'detail', export: 'export', import: 'open' };
  const secs = [...document.querySelectorAll('#panel > .sec')];
  secs[secs.length - 1].append($('credit'));
  const sections = secs.map((s) => ({ id: s.dataset.tab, title: s.querySelector(':scope > h2').textContent.trim(), icon: ICONS[s.dataset.tab] || 'dot', el: s }));
  const kit = window.SnickerKit.create({
    app: 'Iris', version: '2.0.0',
    viewer: $('view'),
    sections,
    presets: false,
    history: { undo: K.undo, redo: K.redo, state: K.history, keys: false },
    actions: {
      open: () => $('imFile').click(),
      random: () => $('genRandom').click(),
      shelf: window.SnickerShelf ? () => $('bShelf').click() : null
    },
    export: {
      formats: ['png', 'jpg', 'webp'], maxSize: 8192,
      source: () => K.size(),
      run: async (o) => {
        try {
          const max = K.maxStill() || 8192, k = Math.min(1, max / Math.max(o.w, o.h));
          const W = Math.round(o.w * k), H = Math.round(o.h * k);
          const blob = await K.still(W, H, (f) => kit.toast('Rendering ' + Math.round(f * 100) + '%'));
          if (!blob) throw new Error('this browser could not hold a canvas that large');
          const bmp = await createImageBitmap(blob);
          const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
          await skSave(skFit(c, o.w, o.h), o, 'iris'); kit.toast('Saved ' + o.w + ' × ' + o.h);
        } catch (e) { kit.toast('Export failed: ' + e.message); }
      }
    },
    keys: [['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'], ['Ctrl+S', 'Save to your library'], ['R', 'Random gradient from the library list'], ['Click / drag the bar', 'Add / move a stop (drag off to delete)']],
    about: 'Gradient workshop and the shared gradient library for every snicker02 app: edit stops under the bar, generate or extract gradients, browse the library, analyze, and export to JSON, CSS, GLSL, palettes and more. Export (top bar) saves the preview as a picture. Created with help from Claude AI.'
  });
  window.__kit = kit;
  ['gName', 'bSave', 'bFav'].forEach((id) => kit.addTop($(id)));
  $('bSave').classList.add('primary');
  document.querySelector('.sk-rail').addEventListener('click', K.onSwitch);
  $('top').hidden = true; $('app').hidden = true;
  kit.syncHistory();
}
(function wait(n) { if (window.irisKit || n > 400) start(); else setTimeout(() => wait(n + 1), 25); })(0);
