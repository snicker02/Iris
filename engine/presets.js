// Iris — built-in gradient collection. Compact form: [name, category, 'hex hex hex…', options]
// Evenly spaced unless a stop is written hex@pos (pos 0..100). Scientific maps are key-colour approximations
// of the matplotlib / Google originals, interpolated in OKLab with a monotone spline.
import { makeGradient, stop } from './gradient.js';
import { parseHex } from './color.js';
import { GENERATORS, COSINE_PRESETS, defaults } from './generators.js';

export const CATEGORIES = ['Scientific', 'Fire & Heat', 'Ice & Water', 'Nature', 'Sky & Sunset', 'Neon & Synth', 'Metal', 'Pastel', 'Psychedelic', 'Mono & Duotone', 'Fractal classics', 'Cosine'];

const RAW = [
  // Scientific
  ['Viridis', 'Scientific', '440154 482777 3f4a8a 31678e 26838f 1f9d8a 6cce5a b6de2b fee825', { interp: 'spline' }],
  ['Magma', 'Scientific', '000004 1c1044 4f127b 812581 b5367a e55964 fb8761 fec287 fcfdbf', { interp: 'spline' }],
  ['Inferno', 'Scientific', '000004 1f0c48 550f6d 88226a ba3655 e35933 f98e09 f9cb35 fcffa4', { interp: 'spline' }],
  ['Plasma', 'Scientific', '0d0887 46039f 7201a8 9c179e bd3786 d8576b ed7953 fb9f3a fdca26 f0f921', { interp: 'spline' }],
  ['Cividis', 'Scientific', '00224e 123570 3b496c 575d6d 707173 8a8678 a59c74 c3b369 e1cc55 fee838', { interp: 'spline' }],
  ['Turbo', 'Scientific', '30123b 4662d7 36aaf9 1ae4b6 72fe5e c8ef34 faba39 f66b19 ca2a04 7a0403', { interp: 'spline' }],
  ['Mako', 'Scientific', '0b0405 2b1c35 3e356b 3b5c92 3487a6 39aeac 60ceac b4e3c6 def5e5', { interp: 'spline' }],
  ['Rocket', 'Scientific', '03051a 2e1e3c 621e51 951b56 c81d4a ec4d3b f4875e f6b994 faebdd', { interp: 'spline' }],
  ['Coolwarm', 'Scientific', '3b4cc0 6a8bef 9abbff c9d7f0 edd1c2 f7a889 e26952 b40426', { interp: 'spline' }],
  ['Spectral', 'Scientific', '9e0142 d53e4f f46d43 fdae61 fee08b ffffbf e6f598 abdda4 66c2a5 3288bd 5e4fa2', { interp: 'spline' }],
  ['Twilight (cyclic)', 'Scientific', 'e2d9e2 9eb4c9 6678c0 5c3ba6 2f1436 6f1e5a b05c51 c8a39f e2d9e2', { interp: 'spline', tags: ['cyclic'] }],
  ['Greys', 'Scientific', '000000 ffffff'],
  // Fire & Heat
  ['Ember', 'Fire & Heat', '000000 3a0603@18 a11706@40 f05a0e@62 ffb52e@82 fff3c4'],
  ['Hellfire', 'Fire & Heat', '0b0000 4a0000 b00000 ff3d00 ff9a00 ffe866 ffffff', { interp: 'spline' }],
  ['Forge', 'Fire & Heat', '120707 4d1712 a33b12 e9781b f7c35c fff8e1'],
  ['Lava lamp', 'Fire & Heat', '1b0024 6a0035 c3002f ff4d00 ffa600 ffd59e', { interp: 'smooth' }],
  ['Iron glow', 'Fire & Heat', '000000 220000 6e0b00 c43c00 ff8800 ffd27a ffffff', { space: 'linear' }],
  ['Thermal camera', 'Fire & Heat', '000014 20005e 7a0085 c3006b f4433c fc9d1c fff18e ffffff', { interp: 'spline' }],
  // Ice & Water
  ['Glacier', 'Ice & Water', '02111b 0c3a5c 1b6f9c 4fb0d6 a9e3f2 f2fdff', { interp: 'spline' }],
  ['Deep ocean', 'Ice & Water', '000814 001d3d 003566 0a6e8a 4fc3c8 c5f3ea'],
  ['Lagoon', 'Ice & Water', '053b4c 087e8b 2ec4b6 9bf6e2 fdfffc'],
  ['Arctic', 'Ice & Water', 'ffffff dff6ff 9ddcf5 4ba3d6 1b4f8a 0a1a3a'],
  ['Caustics', 'Ice & Water', '00222d 006d77 83c5be edf6f9 83c5be 006d77 00222d', { tags: ['cyclic'] }],
  // Nature
  ['Forest floor', 'Nature', '1a1a0e 3b3a1a 5f5b2a 8b7d3a b7a65c dcd3a1'],
  ['Moss', 'Nature', '0f1a0b 26401a 4c7a2b 86b049 cde89a'],
  ['Desert', 'Nature', '3d2614 7a4a2a b9773f e0a96d f3d9b1 fff4e2'],
  ['Autumn', 'Nature', '3a0d0d 7f1d1d c2410c ea8f1a f2c14e e8e3a1', { interp: 'smooth' }],
  ['Terrain', 'Nature', '1f3b73@0 3f7cc4@18 e8dca0@20 6fa74a@30 2f6b2e@52 7a6a52@72 b9a88f@86 ffffff@100'],
  ['Lichen', 'Nature', '2b2d26 5b6b4f 98a983 c9d1a3 eef0d6'],
  ['Coral reef', 'Nature', '05445e 189ab4 75e6da ffd5a0 ff8c6b e34a5e'],
  // Sky & Sunset
  ['Golden hour', 'Sky & Sunset', '1d1145 6b2d5c c0504d f28c38 fbd26a fff3c4', { interp: 'spline' }],
  ['Dusk', 'Sky & Sunset', '0b132b 1c2541 3a506b 5bc0be fcbf49 f77f00'],
  ['Aurora', 'Sky & Sunset', '020b1a 06304b 0b7a75 3ef7a3 b3ff9e 7d4cdb 2d0b4f', { interp: 'spline' }],
  ['Daybreak', 'Sky & Sunset', '2e3a87 6a5acd e57eb4 ffb38a fff1c1'],
  ['Stormfront', 'Sky & Sunset', '0f1419 2c3e50 5d6d7e aab7b8 e5e8e8'],
  ['Night sky', 'Sky & Sunset', '000000 03071e 14213d 3c096c 7b2cbf c77dff'],
  // Neon & Synth
  ['Synthwave', 'Neon & Synth', '13002b 3c0663 8f0f9c ff2bd6 ff8a3d ffe66d', { interp: 'smooth' }],
  ['Vaporwave', 'Neon & Synth', 'ff71ce 01cdfe 05ffa1 b967ff fffb96'],
  ['Cyberpunk', 'Neon & Synth', '000000 1a0033 ff007f 00f0ff f9f871'],
  ['Laser', 'Neon & Synth', '000000@0 00ffea@48 ffffff@50 ff00d4@52 000000@100'],
  ['Electric', 'Neon & Synth', '0a0a23 2d00f7 6a00f4 db00b6 f20089 ffb600'],
  ['Blacklight', 'Neon & Synth', '050010 2b0a5c 6c1cff b84dff 39ff14 e6ff9e'],
  // Metal
  ['Gold', 'Metal', '3b2a08 8a6410 d4a017 f8e08e c99b2f 6e4c0b', { interp: 'spline' }],
  ['Silver', 'Metal', '2b2d31 6c7178 c9ced6 f5f7fa a8adb5 4d5157', { interp: 'spline' }],
  ['Copper', 'Metal', '2e1206 7a3412 c2682d f2b089 b56a3c 5a2610', { interp: 'spline' }],
  ['Rose gold', 'Metal', '4a2a2a 9c6b63 e0b0a2 fde3d8 c9917f 70423c', { interp: 'spline' }],
  ['Titanium', 'Metal', '1e2a3a 40566e 6b8fb3 d7b4f3 f3d89a 9fc5c9 3b5a6b', { interp: 'spline', tags: ['anodized'] }],
  ['Bismuth', 'Metal', '1d1a3a 3a3fd6 2ad7c5 f2e76a ff7ac2 7b2ff7 1d1a3a', { interp: 'spline', tags: ['iridescent', 'cyclic'] }],
  // Pastel
  ['Cotton candy', 'Pastel', 'ffc8dd ffafcc bde0fe a2d2ff cdb4db'],
  ['Sherbet', 'Pastel', 'fff1e6 fde2e4 fad2e1 e2ece9 bee1e6 dfe7fd'],
  ['Mint cream', 'Pastel', 'e8fff4 c7f9cc a3e4d7 9bc1f2 c9b8f5'],
  ['Peach', 'Pastel', 'fff5eb ffd8be ffb5a7 fcd5ce f8edeb'],
  // Psychedelic
  ['Acid', 'Psychedelic', 'ff00c8 ffe600 00ff85 00b3ff 8f00ff ff00c8', { space: 'oklch', hue: 'increasing', tags: ['cyclic'] }],
  ['Oil slick', 'Psychedelic', '0c0a1f 33157a 0f8a8a 9ce37d f7d14b f25f9c 5b1a8a 0c0a1f', { interp: 'spline', tags: ['iridescent', 'cyclic'] }],
  ['Mandala', 'Psychedelic', '1b0033 ff3cac ffe14d 2bd2ff 1b0033 ff8a00 7cff4f 1b0033'],
  ['Kaleido', 'Psychedelic', 'ff006e fb5607 ffbe0b 8338ec 3a86ff ff006e', { tags: ['cyclic'] }],
  ['Entoptic', 'Psychedelic', '000000 2e004f 9b00ff ff00a0 ff9100 fffb00 00ffb3 00a2ff 000000', { interp: 'spline', tags: ['cyclic'] }],
  ['Rainbow (OKLCH)', 'Psychedelic', 'ff0040 ff0040', { space: 'oklch', hue: 'longer', tags: ['rainbow', 'cyclic'] }],
  // Mono & Duotone
  ['Ink', 'Mono & Duotone', '0b0b0f f5f1e8'],
  ['Sepia', 'Mono & Duotone', '1a120b 5c3d1e a37a4c dcc29a fbf3e4'],
  ['Cyanotype', 'Mono & Duotone', '06213b 13497a 3a7bb8 b8d4ea ffffff'],
  ['Duotone red/navy', 'Mono & Duotone', '14213d e63946'],
  ['Duotone lime/purple', 'Mono & Duotone', '3c096c d9ed92'],
  ['Hard bands', 'Mono & Duotone', '000000@0 000000@25 555555@25 555555@50 aaaaaa@50 aaaaaa@75 ffffff@75 ffffff@100'],
  // Fractal classics
  ['Ultra classic', 'Fractal classics', '000764@0 206bcb@16 edffff@42 ffaa00@64 000200@86 000764@100', { interp: 'spline', tags: ['cyclic', 'mandelbrot'] }],
  ['Flame', 'Fractal classics', '000000 400000 c02000 ffa000 fff0a0 ffffff', { tags: ['flame'] }],
  ['Electric blue', 'Fractal classics', '000000 001060 0040ff 40c0ff ffffff 40c0ff 0040ff 001060 000000', { tags: ['cyclic'] }],
  ['Apo south-sea', 'Fractal classics', '021a36 06516d 2aa198 b5d99c f9f1c7 e98a52 a52a5e 3a0b3f', { interp: 'spline' }],
  ['Orbit trap', 'Fractal classics', 'ffffff 000000 ffd000 000000 00c8ff 000000 ffffff', { tags: ['cyclic'] }],
  ['Fire & ice', 'Fractal classics', '00ffff 0050a0 000010 a03000 ffd000', { interp: 'spline' }],
];

function parseStops(spec) {
  const toks = spec.trim().split(/\s+/);
  const out = toks.map((tok, i) => {
    const [h, pos] = tok.split('@');
    const c = parseHex(h);
    return stop(pos !== undefined ? +pos / 100 : i / Math.max(1, toks.length - 1), c.c, c.a);
  });
  return out;
}

let cache = null;
export function builtins() {
  if (cache) return cache;
  cache = RAW.map(([name, cat, spec, o = {}]) => {
    const g = makeGradient(parseStops(spec), {
      id: 'builtin:' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name, space: o.space || 'oklab', hue: o.hue, interp: o.interp || 'linear', tags: [cat].concat(o.tags || []),
    });
    g.builtin = true; g.category = cat;
    return g;
  });
  const cos = GENERATORS.find(x => x.id === 'cosine');
  Object.entries(COSINE_PRESETS).forEach(([name, [a, b, c, d]]) => {
    const P = defaults(cos);
    ['r', 'g', 'b'].forEach((ch, k) => { P['a' + ch] = a[k]; P['b' + ch] = b[k]; P['c' + ch] = c[k]; P['d' + ch] = d[k]; });
    const g = cos.make(P);
    g.id = 'builtin:cosine-' + name.toLowerCase(); g.name = 'Cosine · ' + name; g.tags = ['Cosine', 'cosine'];
    g.builtin = true; g.category = 'Cosine';
    cache.push(g);
  });
  return cache;
}
