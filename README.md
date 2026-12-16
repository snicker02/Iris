# Iris — gradient workshop & shared library

**v1.6.2** · live at <https://snicker02.github.io/Iris/>

Iris builds, generates, analyses and exports gradients. It also keeps a **shared gradient library** that
every app on snicker02.github.io can read. Save a gradient once, then pick it in Kyma, Catoptron, Campfire or any
other app that loads `shared/gradients.js`.

No build step, no dependencies, WebGL1.

## What it does

**Editor**
- Drag stops on the bar. Click empty space to add a stop; drag a stop off the bar to delete it; double-click a stop to pick its colour.
- Per-segment **midpoints** (the diamonds). They use the same `u^(log .5 / log m)` curve as GIMP's "curved" segments.
- Edit a stop by **OKLCH sliders** (live in-gamut tracks), hex or any CSS colour (`oklch()`, `rgb()`, `hsl()`…), plus alpha.
- Interpolation **space**: OKLab, OKLCH (shorter / longer / increasing / decreasing hue), linear RGB, sRGB, HSL.
- **Curve**: linear, smoothstep, monotone spline (Fritsch–Carlson, so no overshoot) or step. Optional posterize bands.
- Hard edges: two stops at the same position. **Dup** makes one.
- Alpha is interpolated premultiplied, so fades to transparent keep their colour.
- Undo/redo (Ctrl+Z / Ctrl+Shift+Z). Ctrl+S saves. Arrow keys nudge. Del removes. `[` `]` step through stops.

**Transforms:** reverse, distribute, mirror, make loop, invert, sort by lightness, shift (wraps), hue rotate, chroma,
lightness and contrast in OKLCH.
- **Even out** moves stops so their spacing matches perceptual distance.
- **Uniformize** re-samples at equal OKLab arc length.
- **Simplify** keeps the fewest stops within a ΔE tolerance (Ramer–Douglas–Peucker in OKLab).

**Generators**
- Cosine palettes (Quilez)
- Perceptual OKLCH ramps
- Diverging maps
- Colour harmonies
- Cubehelix (Green 2011)
- Seeded random styles
- OKLab drift walks
- Retro HSL sweeps
- **Noise gradient** — fractal noise steering hue, lightness and chroma; chaos, octaves, grain, max stops
- **Physics colours**
  - Blackbody (Planck through the CIE 1931 observer)
  - Visible spectrum
  - Thin film — soap bubble, oil on water, oxide on metal, coating on glass (two-beam interference by thickness and angle)
  - Emission & absorption lines — hydrogen, helium, neon, sodium, mercury, argon, aurora oxygen and nitrogen, Fraunhofer lines in sunlight
  - Sky & sunlight — Rayleigh + haze scattering with ozone: horizon → zenith, overhead day → dusk, sun disc noon → sunset
  - Water depth — six water types (clear tropical to peat) over sand, white sand or rock
- **Banded / cyclic** — repeat, mirror, steps or alternating bands (2–64) of the current gradient, a hue cycle or light/dark;
  edge softness, shading inside each band, phase, seamless loop. Made for deep fractal zooms.
- **Metallic & specular** — gold, silver, copper, rose gold, brass, bronze, aluminium, platinum, chrome, titanium,
  gunmetal, bismuth oxide and anodised titanium under studio, horizon or brushed lighting, with Fresnel rims
- **Natural materials** — fire, lava, ice, ocean depth, forest, autumn, desert dusk, nebula, aurora, smoke, amethyst,
  sandstone, rust, malachite, marble, green marble, opal; variation, texture, softness

Generators are grouped in the Method menu. Seeded ones (random, drift, noise, metal, materials) have a 🔁 **Re-roll** button.

**Variations** shows nine random takes on the current method.

**Blend & breed:** set A (the gradient you're editing) and B (picked from your library or any collection, or 🎲).
The A ↔ B slider mixes them in OKLab live; **Blend** opens the mix. **Breed 9** makes nine children of four kinds:
blends at random amounts, crossovers (stretches of A and B joined with soft seams), A's lightness with B's hue and
chroma (or the reverse), and mutations (a mix with a small hue turn and chroma change).

**From an image:** k-means palette (sorted by lightness, hue, smoothest path, or weighted by area), a tonal map
(average colour per lightness band), or a row/column average. You can also drop a gradient strip image to import it.

**Library:** 77 built-ins in 12 categories, including:
- approximations of Viridis, Magma, Inferno, Plasma, Cividis, Turbo, Mako and Rocket
- fire, ice, metal and iridescent gradients
- fractal classics and cosine presets

Your own gradients sit alongside them. Starring a built-in saves a copy.

**Collections:** 13,508 gradients from community and open-licence packs, with full 256-colour fidelity:
- **Lea Wiggins:** 1 of a Kind, 2014, Crystal, Eyecandy, Fave Gradients, Glass, Glitterato, Holographics, KPT, Madeira, Material Girl, Opals, Pigments of Imagination, Prizm, Reds, Saturated Multicolors, Visual Assault
- **RK:** Alien Crypt, Gemstone, Neon Brite
- **Jane:** Jane's Jux
- **Andreas** (from Jux)
- **C-91:** Gradient Packs 1–5
- **Cadmonia:** Cadmonia's Gradient Pack
- **Phraktalous:** H.R. Giger
- **Tatasz:** Packs 1, 3, 4, 5, 6, 8
- **Visions of Chaos** (Softology's palette library, collected from many fractal artists and tools): Flam3 palettes
  (the classic flam3 / Apophysis set), Carr, Minerals, Jacco, Perlin & Simplex, MadFractalist, SGG, Jack's, Design
  palettes (Design Seeds, Kuler, Coolors, ColorSchemer, ColorBrewer), Sine palettes, and Miscellany A–L and M–Z
- **Scientific colour maps** — perceptually uniform maps made for data, and very good on fractals:
  - **Fabio Crameri:** Scientific Colour Maps (batlow, roma, hawaii, tokyo…), MIT
  - **Kristen M. Thyng:** cmocean, MIT
  - **Peter Kovesi:** Colorcet / CET maps, CC BY 4.0
  - **Ellert van der Velden:** CMasher, BSD-3-Clause
  - **More scientific maps:** Paul Tol, matplotlib (viridis, magma…), seaborn, Google Turbo, gnuplot, Yorick, VisPy,
    ImageJ, ParaView, napari, Christophe Leterrier's LUTs, cubehelix, cividis (BSD / MIT / CC0 / Apache licences),
    each named with its source
- **itmeo:** WebGradients (167 of the 180; the ones built from blend modes or layers aren't single gradients), MIT
- **uiGradients community:** uiGradients, MIT
- **CARTO:** CARTOColors (28 sequential, diverging and aggregation map schemes), CC BY 4.0
- **Webkul:** CoolHue (59 two-colour gradients, numbered as published), MIT

- **cpt-city** (J.J. Green's colour-gradient archive, <https://phillips.shef.ac.uk/pub/cpt-city/>): 6,204 gradients in 25
  packs — artist collections from Nevit Dilmen, Gacruxa, ElvenSword, J.J. Green, Blackheartedwolf, Peggy Jentoft, Meghan
  Miller, Michele Albert, David Gowers, Sarah Davison, Alan Horkan, Loadboy, Nicholas Rougeux, onecondcanadian,
  Ingerlise, GoSquared, Restless Concepts, Piecrust Design, Hult, Jim Mossman, Rafi, Diane Simoni and the GIMP team,
  plus **Science & maps** (scientific, elevation and bathymetry schemes) and a Miscellany. Each folder keeps its own
  licence — see [CREDITS-cpt-city.md](CREDITS-cpt-city.md). NonCommercial folders, ESRI's set and the Fractint maps
  are left out. Rebuilt with `tools/build-cpt-city.mjs` from cpt-city's GIMP-gradient package.

The open-licence packs are rebuilt from their published sources with `tools/build-open-packs.py` (it lists every
source and licence); ColorBrewer, MATLAB/Tableau (unknown licence) and categorical swatch sets are left out.

Pick a collection from the dropdown, or choose **Everything** and search across all 13,585. **🎲 Random** (or the R key) opens a random gradient from whatever is listed: the chosen collection, narrowed by the search. Everything downloads all collections, about 13.6 MB, the first time you open it. Cards load as you scroll.
**Sort** any listing by name, hue, lightness, contrast, colourfulness or newest saved. **Has colour…** keeps only
gradients that pass close to a colour you pick (closest first). **≈ Similar** lists the 120 gradients from every
collection that look most like the one you're editing — compared as 32 OKLab samples, forwards or reversed, with
identical copies left out (hover a card for its ΔE).
Opening a collection gradient turns it into editable stops that reproduce the original exactly (±1/255). Very
detailed gradients show their stops as thin ticks. Collections load only when opened, and every other app's picker
can browse them too.

**Analyze**
- Plots of lightness, chroma and perceptual speed
- Uniformity score, distinct-step estimate, monotonicity, peak chroma, end contrast, seamless-loop check
- Colour-vision simulation (deuteranopia, protanopia, tritanopia, greyscale; Machado 2009), applied to the preview and the plots

**Preview** (WebGL1, 1024-texel LUT): bar, Mandelbrot, Julia, warped noise, polar swirl, hill-shaded terrain,
interference, Newton (z³ − 1, coloured by root and speed), a **fractal flame**, and gradient-mapping your own image
(**🖼 image** on the preview bar). The preview also has repeat, mirror, colour cycling, pan/zoom and pinch controls.
- The flame is drawn the way flam3 / Apophysis / JWildfire draw them: the chaos game over 2–4 random transforms (10
  variations, optional rotational symmetry), a log-density histogram, and a colour coordinate that picks from the
  gradient. It builds up progressively; **🎲 flame** grows a different one.
- **Export → Preview still** saves the current scene as a PNG at 2K, 4K, 6K or 8K (long side), same view and colours,
  rendered in tiles. Flames are re-grown at full size, up to 4K (about 10 seconds).

## Formats

| Format | Export | Import |
|---|---|---|
| Iris JSON (single or library bundle) | ✓ | ✓ |
| Iris pack JSON (`[name, base64 RGB×256]` items, the format of `packs/`) | ✓ (Library → Export many) | ✓ |
| CSS `linear-gradient` — baked stops, or native `in oklab` / `in oklch longer hue` | ✓ | ✓ |
| PNG strip (256–4096 px) | ✓ | ✓ (any thin strip image) |
| GLSL ES 1.00 function — OKLab mix in-shader, sRGB mix, or cosine palette (least-squares fit) | ✓ | |
| GLSL array — WebGL2 `const vec3[N]`, or WebGL1 uniform array with the JS upload code | ✓ | |
| JWildfire / flam3 / Apophysis `<palette>` XML | ✓ | ✓ (multi-flame files too) |
| UltraFractal / JWildfire / Apophysis `.ugr` | ✓ | ✓ (many gradients per file) |
| Fractint / JWildfire `.map` | ✓ | ✓ |
| GIMP / Krita `.ggr` | ✓ | ✓ (all segment types; HSV segments approximated) |
| Godot 4 `Gradient` `.tres` (uses `interpolation_color_space = OKLab` when exact) | ✓ | ✓ |
| SVG `linearGradient` (Krita saves its stop gradients this way) | ✓ | ✓ |
| Photoshop `.grd` (version 5 — Photoshop 6 and later, Photopea) | | ✓ (many per file; RGB, HSB, CMYK, Lab, grey, foreground/background stops, opacity stops, midpoints; noise gradients skipped) |
| Krita `.kpl` / GIMP `.gpl` palettes | | ✓ (a gradient through the swatches) |
| `.zip` of any of the above | ✓ (Export many: .map, .ggr or PNG files) | ✓ |
| CSS for a whole collection (one class per gradient) | ✓ (Export many) | |
| JS hex array, Python/matplotlib colormap, hex list | ✓ | hex list |

## Using the shared library in another app

```html
<script src="https://snicker02.github.io/shared/gradients.js"></script>
```

```js
const g = await SnickerGradients.pick({ title: 'Palette', current: currentId }); // modal picker, or null
if (g) SnickerGradients.texture(gl, g, paletteTex);   // 256×1 RGBA, LINEAR, CLAMP — WebGL1 and 2
SnickerGradients.onChange(() => refreshMyPaletteMenu());
const rec = await SnickerGradients.random();          // uniform over the whole library (1.2.0)
const pal = SnickerGradients.rgb(rec);                // [[r,g,b], …] ×256, 0..255
const [pickBtn, randomBtn] = SnickerGradients.buttons({ className: 'btn', onPick: rec => usePalette(SnickerGradients.rgb(rec)) });
SnickerGradients.saveLut('My palette', pal);          // put an app's own palette into the library
const [r, gr, b, a] = SnickerGradients.sample(g, 0.25);  // CPU side
```

```glsl
// SnickerGradients.GLSL — paste once into your fragment shader
vec4 iris_lut(sampler2D lut, float t) {
  return texture2D(lut, vec2((clamp(t, 0.0, 1.0) * 255.0 + 0.5) / 256.0, 0.5));
}
```

The picker has a collection dropdown: **My library**, **Everything**, the Iris built-ins and every pack. For a picked
collection gradient, `id` is `pack:<slug>:<i>`. To look one up again later, call `await SnickerGradients.resolve(id)`.
You can also call `collections()` and `collection(slug)` directly.

Iris bakes each record's 256-entry LUT with its full interpolation, so consumer apps only read pixels. The
library is stored in `localStorage` (`snicker02.gradients.v1`). It changes live across open tabs and stays in the
visitor's browser.

`shared/gradients.js` here is the copy Iris uses itself. The canonical copy lives in the `snicker02.github.io` repo
under `shared/`. Keep the two identical.

## Files

```
index.html      UI shell
style.css
main.js         UI glue: state, history, panels
engine/         pure modules (no DOM except formats.toPNG)
  color.js      sRGB / linear / OKLab / OKLCH / HSL, gamut mapping, CVD, CIE observer, Planck
  gradient.js   model, interpolation (spaces, hue paths, monotone spline, midpoints, premultiplied alpha), operations
  analysis.js   perceptual profile, uniformize, simplify, cosine least-squares fit
  generators.js procedural generators + image extraction
  formats.js    every text import / export
  binformats.js Photoshop .grd, Krita .kpl, zip read/write
  similar.js    signatures, similarity, colour search, sort keys, blend & breed
  presets.js    built-in collection
ui/             preview.js (WebGL1), flame.js (flame renderer), editor.js (stop bar), tabs.js (phone layout)
shared/gradients.js   the cross-app library client
packs/          gradient collections: index.json + one JSON per pack ([name, base64 RGB×256])
tools/build-packs.mjs  node tools/build-packs.mjs <folder> [more folders]  — rebuilds the packs found in them (also re-bakes iris-builtins.json)
tests/test.mjs  node tests/test.mjs — colour maths, interpolation, round trips through every format, pack integrity
```

To add a new pack, add a line to `RULES` in `tools/build-packs.mjs` that maps a folder or file name to a collection
and author. Put folder-specific rules first, so generic words in file names can't match another artist's rule.
Duplicates across collections are removed automatically. The author's own collection keeps the copy, and Visions of
Chaos ranks last. Then rerun the tool. After you change the built-ins in `presets.js`, run `node tools/build-packs.mjs` with
no folder argument. The tests fail if `packs/iris-builtins.json` is out of sync.

## Changelog

- **2.1.0** — New generators: Thin film, Emission & absorption lines, Sky & sunlight, Water depth, Banded / cyclic, Metallic & specular, Noise gradient and Natural materials. The Method menu is grouped; seeded generators get a Re-roll button.
- **2.0.3** — From an image: up to **64 colours** (was 16), with faster k-means seeding; tonal map and row/column averages sample finely enough to use them all.
- **2.0.2** — Two more open-licence collections: **CARTOColors** (CARTO, CC BY 4.0) and **CoolHue** (Webkul, MIT), 87 gradients.
- **2.0.1** — Survives GPU context loss: the preview rebuilds and re-uploads the gradient and image when the browser restores the context (common on phones after switching apps).
- **2.0.0** — Desktop runs on snicker-kit, the shared snicker02 control system loaded from snicker02.github.io: a section rail on the left, each panel section is a floating palette beside the view (compact scrub fields, starred settings, search), and a standard top bar (Theme, Open, Export, Undo/Redo, Random, Reset, app buttons, Shelf, Fullscreen, Help). Export saves any width × height or a size preset as PNG, JPG or WebP. Phones use the kit's docked view with tabs, which replaces the app's own phone tabs. The gradient name, Save and ☆ sit in the top bar; the preview and the stop editor stay together in the view. Export (top bar) saves the preview at any size; the gradient formats (JSON, CSS, GLSL, palettes…) stay in the Export section.
- **1.6.2** — 6,204 gradients from the **cpt-city** archive in 25 packs, with per-folder credits and licences (CREDITS-cpt-city.md). Shared client 1.2.1: browsers no longer keep a stale collection list — the index is revalidated on every visit and each collection file is cached under its size, so new or rebuilt collections show up straight away.
- **1.6.1** — 819 more gradients in six open-licence collections: Crameri's Scientific Colour Maps, cmocean, Colorcet, CMasher, more scientific maps (Tol, matplotlib, Turbo…), WebGradients and uiGradients.
- **1.6.0** — library **sort**, **search by colour** and **≈ Similar**; **blend & breed** two gradients; **Newton** and **fractal flame** preview scenes; your own image for Image map from the preview bar; **Preview still** PNG at 2K–8K.
- **1.5.0** — imports Photoshop `.grd`, Krita `.kpl`, GIMP `.gpl`, Iris pack files and `.zip` bundles; exports GLSL arrays (WebGL2 / WebGL1); **Export many** turns your library, favourites or the listed collection into JSON, a shareable pack, `.ugr`, `.map` / `.ggr` / PNG zips or one CSS file.
- **1.4.1** — shared client 1.2.0: `random()`, `rgb()`, `buttons()` and `saveLut()` helpers for apps.
- **1.4.0** — 🎲 Random button (and R key) in the Library. It picks from the current collection and search.
- **1.3.0** — 1,514 more gradients: Andreas, C-91 (5 packs), Cadmonia, Phraktalous' H.R. Giger and Tatasz (6 packs).
  UltraFractal `.ugr` / `.gradient` files are now rasterised straight from their index/colour pairs, with no
  simplification. A new cross-collection duplicate pass removed 104 copies. Most were C-91, Tatasz and Lea Wiggins
  gradients that Visions of Chaos had re-saved, and each now lives only in its author's own collection.
- **1.2.0** — 3,358 Visions of Chaos palettes in 12 collections. `.map` files are now stored byte-for-byte when they
  hold 256 colours. The build tool takes several source folders.
- **1.1.0** — 1,651 community gradients (Lea Wiggins, RK, Jane) as lazy-loaded collections. Library has a collection
  dropdown, wrapping filter chips and incremental scrolling. Dense gradients get thin stop ticks. The shared picker
  (`shared/gradients.js` 1.1.0) browses every collection and adds `collections()`, `collection()` and `resolve()`.
  "Created with help from Claude AI" credit added.
- **1.0.0** — first release: editor, 10 generators, image extraction, 77 built-ins, analysis + CVD simulation,
  13 export formats, 10 import formats, shared cross-app library, Shelf hand-off, phone layout.

## Credits

Gradient collections by Lea Wiggins, RK, Jane (Jane's Jux), Andreas, C-91, Cadmonia, Phraktalous and Tatasz, from their
UltraFractal / Apophysis / JWildfire releases, and the
Visions of Chaos palette library by Softology, which collects palettes from many fractal artists and tools.
The gradients remain their authors'.

## License

MIT © Brad Stefanov (snicker02). The MIT licence covers the Iris code. Gradient collections are credited above.

---

Created with help from Claude AI

## UI themes & export file names

- **Theme picker** (the ◐ button, bottom-left; a tab on the view edge on phones): Default, Dark, Grey, Midnight, Light, Sepia, Contrast. The choice is shared by every snicker02 app, so you only pick it once.
- **Image and video exports** are named `Iris YYMMDDHHmm.<ext>` (png, jpg, webm, mp4…); a second export in the same minute gets ` 2` added.
- Both come from the shared `snicker-ui.js`.
