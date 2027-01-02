// Generates widgets/SkyScene.swift from the app's sky illustration, so the widget's sky is the
// same drawing as Home's (src/components/sky/palettes.ts + SkyIllustration.tsx).
//   node scripts/make-sky-swift.mjs          write
//   node scripts/make-sky-swift.mjs --check  fail if the Swift file is out of date
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const palettesSrc = fs.readFileSync(path.join(root, 'src/components/sky/palettes.ts'), 'utf8');
const illustration = fs.readFileSync(path.join(root, 'src/components/sky/SkyIllustration.tsx'), 'utf8');

const js = ts.transpileModule(palettesSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = {};
new Function('exports', js)(mod);
const { SCENES, STAR_FIELD, INK, SKY_TONES, SKY_TONES_STRONG } = mod;

const blendSrc = fs.readFileSync(path.join(root, 'src/components/sky/blend.ts'), 'utf8');
const blendJs = ts.transpileModule(blendSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const blendMod = {};
new Function('exports', 'require', blendJs)(blendMod, () => mod);
const { FADE_MINUTES } = blendMod;

const constPath = (name) => illustration.match(new RegExp(`const ${name} = '([^']+)'`))[1];

// The weather's drawing (clouds, rain, snow, fog) is Home's own data, read from its source so the
// widget's sky can't drift from it.
const life = fs.readFileSync(path.join(root, 'src/components/sky/SkyLife.tsx'), 'utf8');
/** The value of `const NAME(: type) = value;` in a source file, run as plain JS. */
function constValue(src, name, scope = {}) {
  const m = src.match(new RegExp(`const ${name}(?::[^=]+)? = ([\\s\\S]*?);\\r?\\n`));
  if (!m) throw new Error(`make-sky-swift: const ${name} not found`);
  return new Function(...Object.keys(scope), `return (${m[1]});`)(...Object.values(scope));
}
/** A number out of a line of source, failing loudly if the line changed. */
function grab(src, re, what) {
  const m = src.match(re);
  if (!m) throw new Error(`make-sky-swift: ${what} not found (its source changed; update the generator)`);
  return m.slice(1).map(Number);
}
// The traced cloud shapes (scripts/trace-clouds.mjs), each tone one SVG path in a box as tall as the cloud.
const shapesJs = ts.transpileModule(fs.readFileSync(path.join(root, 'src/components/sky/cloudShapes.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const shapesMod = {};
new Function('exports', shapesJs)(shapesMod);
const { CLOUD_SHAPES } = shapesMod;
const DEPTHS = constValue(illustration, 'DEPTHS');
const CLOUD_SPOTS = constValue(illustration, 'CLOUD_SPOTS');
// The drops and flakes (drops.ts): each one's place, pace and depth, and how rain looks by depth and level.
const dropsJs = ts.transpileModule(fs.readFileSync(path.join(root, 'src/components/sky/drops.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const dropsMod = {};
new Function('exports', dropsJs)(dropsMod);
const { DROPS, RAIN } = dropsMod;
const FOG_BANDS = constValue(life, 'FOG_BANDS', { RIDGE_MID: '', RIDGE_NEAR: '', FRONT: '' });
const [FOG_FRINGE] = grab(life, /const FOG_FRINGE = ([\d.]+);/, 'FOG_FRINGE');
// The bank of cloud overhead (canopy.ts): its layers, the heaps along their feet, how deep it hangs
// and its tones.
const canopySrc = fs.readFileSync(path.join(root, 'src/components/sky/canopy.ts'), 'utf8');
const CANOPY = constValue(canopySrc, 'CANOPY');
const PUFF_SHAPES = constValue(canopySrc, 'PUFF_SHAPES');
const PUFF_HEIGHTS = constValue(canopySrc, 'PUFF_HEIGHTS');
const [PUFF_STEP] = grab(canopySrc, /const PUFF_STEP = ([\d.]+);/, 'PUFF_STEP');
const [PUFF_STRETCH] = grab(canopySrc, /const PUFF_STRETCH = ([\d.]+);/, 'PUFF_STRETCH');
const [CANOPY_FROM] = grab(canopySrc, /export const CANOPY_FROM = ([\d.]+);/, 'CANOPY_FROM');
// How each layer thins away down the sky (canopy.ts CANOPY_FADE, canopyFade, CANOPY_FADE_STOPS).
const CANOPY_FADE = constValue(canopySrc, 'CANOPY_FADE');
grab(canopySrc, /return \{ from: depth \* CANOPY_FADE\[i\]\.from, to: base \+ \(bottom - base\) \* CANOPY_FADE\[i\]\.gone \};/, 'canopyFade');
const [FADE_STOP_COUNT] = grab(canopySrc, /CANOPY_FADE_STOPS: \[number, number\]\[\] = Array\.from\(\{ length: (\d+) \}/, 'CANOPY_FADE_STOPS');
grab(canopySrc, /return \[u, Math\.round\(\(1 - u \* u \* u \* \(u \* \(u \* 6 - 15\) \+ 10\)\) \* 1000\) \/ 1000\];/, 'CANOPY_FADE_STOPS ease');
const FADE_STOPS = Array.from({ length: FADE_STOP_COUNT }, (_, j) => {
  const u = j / (FADE_STOP_COUNT - 1);
  return [u, Math.round((1 - u * u * u * (u * (u * 6 - 15) + 10)) * 1000) / 1000];
});
const [openMax, openShare, shallow, fullAt] = grab(
  canopySrc,
  /const full = room \+ Math\.min\(([\d.]+), Math\.max\(0, open\) \* ([\d.]+)\);\s+return full \* lerp\(([\d.]+), 1, smooth\(CANOPY_FROM, ([\d.]+), cover\)\);/,
  'canopyDepth',
);
const [nearSky, midBody, midSky, farSky] = grab(
  canopySrc,
  /capLight\(mix\(look\.shade, skyTop, ([\d.]+)\), CANOPY\[0\]\.maxL\),\s+capLight\(mix\(mix\(look\.shade, look\.body, ([\d.]+)\), skyTop, ([\d.]+)\), CANOPY\[1\]\.maxL\),\s+capLight\(mix\(look\.lit, skyTop, ([\d.]+)\), CANOPY\[2\]\.maxL\),/,
  'canopyTones',
);
// Rain cloud (canopy.ts stormLevel, stormTones): what the drifting clouds turn to under a wet or closed sky.
const STORM = constValue(canopySrc, 'STORM');
const [stormSnow, stormFrom, stormTo] = grab(canopySrc, /fall === 'rain' \? 1 : fall === 'snow' \? ([\d.]+) : smooth\(([\d.]+), ([\d.]+), cover\)/, 'stormLevel');
const [stormFlat] = grab(canopySrc, /const flat = mix\(look\.lit, look\.body, ([\d.]+) \* level\);/, 'stormTones');
// The sun and moon's veil (SkyIllustration.tsx bodyVeil): none through rain or snow, gone as the sky closes over.
const [veilFloor, veilCloud, veilFrom, veilTo, veilFog, goneFrom, goneTo] = grab(
  illustration,
  /weather\.fall !== 'none' \? 0 : Math\.max\(([\d.]+), 1 - ([\d.]+) \* smooth\(([\d.]+), ([\d.]+), weather\.cloud\) - ([\d.]+) \* weather\.fog\) \* \(1 - smooth\(([\d.]+), ([\d.]+), weather\.cloud\)\)/,
  'bodyVeil',
);
const DECK = constValue(life, 'DECK');
const [DECK_H] = grab(life, /const DECK_H = ([\d.]+);/, 'DECK_H');
const [DECK_W] = grab(life, /const DECK_W = ([\d.]+);/, 'DECK_W');
const [cloudsUnder] = grab(life, /const drifting = canopy > 0 \? (\d+) : cloudCount;/, 'drifting');
const [fallingCover] = grab(canopySrc, /falling \? Math\.max\(cover, ([\d.]+)\) : cover/, 'canopyCover');
// Home's rain comes out of the bank half way down its lowest layer's thinning (the widget's falls from its open sky).
grab(life, /return \(f\.from \+ f\.to\) \* ([\d.]+) \* s;/, 'fallTop');
// cloudLook: how overcast pulls the tones (toward the deck's grey, then out of colour).
const [toShade, toGrey, litFlat, alphaOvercast] = grab(
  illustration,
  /mix\(hex, night \? WEATHER\.cloudShadeNight : WEATHER\.cloudShade, ([\d.]+) \* overcast\);\s+return mix\(toward, sameLightGrey\(toward\), \(night \? OVERCAST_DRAIN\.night : OVERCAST_DRAIN\.day\) \* ([\d.]+) \* overcast\);[\s\S]*?lit: mix\(heavy\(c\.lit\), body, ([\d.]+) \* overcast\), alpha: Math\.min\(1, c\.alpha \+ ([\d.]+) \* overcast\)/,
  'cloudLook',
);
const { CLOUDS } = mod;
const { WEATHER, SUNS, HALO, MOON, CRATERS, MILKY_WAY, MILKY_DUST, MILKY, MILKY_CLOUD, STAR_KINDS, SPARKLE_SIZE, FOG_ALPHA, OVERCAST_DRAIN, NIGHT_PERIODS } = mod;
const FOG_CAPS = constValue(life, 'FOG_CAPS');
const [NEW_MOON] = grab(fs.readFileSync(path.join(root, 'src/components/sky/moon.ts'), 'utf8'), /export const NEW_MOON = ([\d.]+);/, 'NEW_MOON');
// sameLightGrey from SkyIllustration.tsx, run here to give each sky its grey (cloud and fog drain it).
const greySrc = illustration.match(/export function sameLightGrey[\s\S]*?\r?\n}\r?\n/)[0];
const sameLightGrey = new Function(`${ts.transpileModule(greySrc.replace('export ', ''), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText}; return sameLightGrey;`)();
const rgbHex = (c) => `SkyRGB(0x${c.replace('#', '').toUpperCase()})`;

const n = (v) => (Number.isInteger(v) ? `${v}` : `${+v.toFixed(3)}`);
const pt = (x, y) => `CGPoint(x: ${n(x)}, y: ${n(y)})`;

/** SVG path data (M C L H V Z, absolute) -> Swift Path statements. */
function swiftPath(d) {
  const tokens = d.match(/[MCLHVZ]|-?\d*\.?\d+/g);
  const out = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  const num = () => parseFloat(tokens[i++]);
  while (i < tokens.length) {
    if (/[MCLHVZ]/.test(tokens[i])) cmd = tokens[i++];
    switch (cmd) {
      case 'M': cx = num(); cy = num(); out.push(`p.move(to: ${pt(cx, cy)})`); cmd = 'L'; break;
      case 'L': cx = num(); cy = num(); out.push(`p.addLine(to: ${pt(cx, cy)})`); break;
      case 'H': cx = num(); out.push(`p.addLine(to: ${pt(cx, cy)})`); break;
      case 'V': cy = num(); out.push(`p.addLine(to: ${pt(cx, cy)})`); break;
      case 'C': {
        const [x1, y1, x2, y2, x, y] = [num(), num(), num(), num(), num(), num()];
        out.push(`p.addCurve(to: ${pt(x, y)}, control1: ${pt(x1, y1)}, control2: ${pt(x2, y2)})`);
        cx = x; cy = y;
        break;
      }
      case 'Z': out.push('p.closeSubpath()'); cmd = ''; break;
      default: throw new Error(`Unsupported path command "${cmd}" in ${d}`);
    }
  }
  return out.map((l) => `    ${l}`).join('\n');
}

const hex = (c) => `Color(dtHex: 0x${c.replace('#', '').toUpperCase()})`;
/** '#RRGGBB' or 'rgba(r,g,b,a)' -> a Swift Color. */
const anyColor = (c) => {
  const m = c.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (!m) return hex(c);
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => n(+v / 255));
  return `Color(.sRGB, red: ${r}, green: ${g}, blue: ${b}, opacity: ${n(+m[4])})`;
};
const inks = (tones) =>
  Object.entries(tones)
    .map(([k, t]) => `  "${k}": SkyInk(text: ${anyColor(t.text)}, secondary: ${anyColor(t.secondary)}, tertiary: ${anyColor(t.tertiary)}, hairline: ${anyColor(t.hairline)}, track: ${anyColor(t.track)}, accent: ${anyColor(t.accent)}),`)
    .join('\n');

const periods = Object.keys(SCENES);
const sceneEntries = periods
  .map((k) => {
    const s = SCENES[k];
    const b = s.body;
    const body =
      b.kind === 'sun'
        ? `.sun(x: ${n(b.x)}, y: ${n(b.y)}, r: ${n(b.r)}, color: ${hex(b.color)})`
        : `.crescent(x: ${n(b.x)}, y: ${n(b.y)}, r: ${n(b.r)}, color: ${hex(b.color)}, waning: ${!!b.waning})`;
    return `    "${k}": SkyScenePalette(
      sky: [${s.sky.map(hex).join(', ')}],
      full: [${s.full.sky.map(([c, o]) => `.init(color: ${hex(c)}, location: ${n(o)})`).join(', ')}],
      fullGrey: [${s.full.sky.map(([c, o]) => `.init(color: ${hex(sameLightGrey(c))}, location: ${n(o)})`).join(', ')}],
      tone: "${s.full.tone}",
      ridges: [${s.ridges.map(hex).join(', ')}],
      body: ${body},
      stars: ${s.stars},
      starOpacity: ${n(s.starOpacity)},
      clouds: ${s.clouds}
    ),`;
  })
  .join('\n');

const stars = STAR_FIELD.map((s) => `  (${n(s.x)}, ${n(s.y)}, ${n(s.r)}, ${n(s.o)}),`).join('\n');

const swift = `// GENERATED by scripts/make-sky-swift.mjs from src/components/sky. Do not edit by hand.
// The widget's sky is the same illustration as the app's Home screen.

import SwiftUI

extension Color {
  init(dtHex v: UInt32) {
    self.init(.sRGB, red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255, opacity: 1)
  }
}

let SKY_INK = ${hex(INK)}

/// The sun for each sky (palettes.ts SUNS): its disc and two flat halo rings in \`halo\`, the inner one
/// (out to SKY_HALO_INNER radii) as solid as \`inner\`, the outer (to SKY_HALO_OUTER) as \`outer\`.
private let SKY_SUNS: [String: (disc: SkyRGB, halo: SkyRGB, inner: Double, outer: Double)] = [
${Object.entries(SUNS).map(([k, v]) => `  "${k}": (disc: ${rgbHex(v.disc)}, halo: ${rgbHex(v.halo)}, inner: ${n(v.inner)}, outer: ${n(v.outer)}),`).join('\n')}
]
let SKY_HALO_INNER: CGFloat = ${n(HALO.inner)}
let SKY_HALO_OUTER: CGFloat = ${n(HALO.outer)}

/// The sun's look for this sky, part-way to the next one's through a fade (SkyIllustration.tsx sunLook).
struct SkySunLook {
  let disc: Color
  let halo: Color
  let inner: Double
  let outer: Double
}
func sunLook(_ period: String, _ fade: SkyFade?) -> SkySunLook {
  let a = SKY_SUNS[period] ?? SKY_SUNS["dhuhr"]!
  let b = fade.flatMap { SKY_SUNS[$0.to] } ?? a
  let k = fade?.k ?? 0
  return SkySunLook(disc: a.disc.mix(b.disc, k).color, halo: a.halo.mix(b.halo, k).color, inner: a.inner + (b.inner - a.inner) * k, outer: a.outer + (b.outer - a.outer) * k)
}

/// The sun: a flat disc in two flat halo rings.
struct SkySun: View {
  let x: CGFloat
  let y: CGFloat
  let r: CGFloat
  let look: SkySunLook
  var t: CGAffineTransform = .identity

  var body: some View {
    let R = r * SKY_HALO_OUTER
    let ri = r * SKY_HALO_INNER
    func disc(_ q: CGFloat) -> Path { Path(ellipseIn: CGRect(x: x - q, y: y - q, width: q * 2, height: q * 2)) }
    var outerRing = disc(R)
    outerRing.addPath(disc(ri))
    var innerRing = disc(ri)
    innerRing.addPath(disc(r * 0.9))
    return ZStack {
      outerRing.applying(t).fill(look.halo, style: FillStyle(eoFill: true)).opacity(look.outer)
      innerRing.applying(t).fill(look.halo, style: FillStyle(eoFill: true)).opacity(look.inner)
      disc(r).applying(t).fill(look.disc)
    }
  }
}

/// The moon in three flat tones (palettes.ts MOON): the dark side barely lighter than the sky, the lit face, and its craters.
let SKY_MOON = ${hex(MOON.lit)}
let SKY_MOON_CRATER = ${hex(MOON.crater)}
let SKY_MOON_DARK = ${hex(MOON.dark)}
let SKY_MOON_DARK_ALPHA: Double = ${n(MOON.darkAlpha)}
/// Under this lit fraction the moon is new: only its dark side shows.
let SKY_NEW_MOON: Double = ${n(NEW_MOON)}
/// Craters on the fuller moons: centre and radius in moon radii.
private let SKY_CRATERS: [(CGFloat, CGFloat, CGFloat)] = [${CRATERS.map(([x, y, r]) => `(${n(x)}, ${n(y)}, ${n(r)})`).join(', ')}]

/// The milky way (palettes.ts MILKY_WAY): three faint layers, each one shape, its edge sampled as
/// (along, top, bottom) in a band 0 to 1 long and 1 wide; and the dust of tiny stars along its spine
/// (along, across, radius on a 390 wide sky, opacity).
private let SKY_MILKY_LAYERS: [(alpha: Double, edge: [(CGFloat, CGFloat, CGFloat)])] = [
${MILKY_WAY.map((l) => `  (${n(l.alpha)}, [${l.edge.map(([a, b, c]) => `(${n(a)}, ${n(b)}, ${n(c)})`).join(', ')}]),`).join('\n')}
]
private let SKY_MILKY_DUST: [(CGFloat, CGFloat, CGFloat, Double)] = [
${MILKY_DUST.map(([a, b, c, d]) => `  (${n(a)}, ${n(b)}, ${n(c)}, ${n(d)}),`).join('\n')}
]
let SKY_MILKY = ${hex(MILKY.color)}
let SKY_MILKY_DUST_COLOR = ${hex(MILKY.dust)}

/// A layer's outline (palettes.ts milkyPath): along its top edge and back along its bottom, curving
/// through the midpoints of the samples so no corner shows.
func milkyPath(_ edge: [(CGFloat, CGFloat, CGFloat)]) -> Path {
  let ring = edge.map { CGPoint(x: $0.0, y: $0.1) } + edge.reversed().map { CGPoint(x: $0.0, y: $0.2) }
  let mid = { (a: CGPoint, b: CGPoint) in CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2) }
  var p = Path()
  p.move(to: mid(ring[ring.count - 1], ring[0]))
  for i in ring.indices { p.addQuadCurve(to: mid(ring[i], ring[(i + 1) % ring.count]), control: ring[i]) }
  p.closeSubpath()
  return p
}

/// Where the milky way lies (palettes.ts milkyFrame, scene units): rising gently to the right from the
/// foot of the open sky at \`bottom\`, at least \`span\` tall; nil where there's no room for it.
func milkyFrame(_ top: CGFloat, _ bottom: CGFloat, span: CGFloat) -> (x0: CGFloat, y0: CGFloat, angle: CGFloat, len: CGFloat, wide: CGFloat)? {
  let lo = max(16, min(top, bottom - span))
  let h = bottom - lo
  if h < 56 { return nil }
  let wide = min(56, h * 0.46)
  let rise = max(0, min(84, h - wide * 1.45))
  let mid = lo + h / 2
  let x0: CGFloat = -24, x1: CGFloat = 414
  let y0 = mid + rise / 2, y1 = mid - rise / 2
  return (x0, y0, atan2(y1 - y0, x1 - x0), hypot(x1 - x0, y1 - y0), wide)
}

/// Each star of the field: 0 a dot, else a sparkle of that size (SPARKLE_SIZE, on a 390 wide sky).
private let SKY_STAR_KINDS: [Int] = [${STAR_KINDS.join(', ')}]
private let SKY_SPARKLE_SIZE: [CGFloat] = [${SPARKLE_SIZE.map(n).join(', ')}]

/// A four-point sparkle at (x, y), arms out to \`size\` (palettes.ts SPARKLE_PATH).
func sparklePath(_ x: CGFloat, _ y: CGFloat, _ size: CGFloat) -> Path {
  var p = Path()
  let c: CGFloat = 0.13 * size
  p.move(to: CGPoint(x: x, y: y - size))
  p.addQuadCurve(to: CGPoint(x: x + size, y: y), control: CGPoint(x: x + c, y: y - c))
  p.addQuadCurve(to: CGPoint(x: x, y: y + size), control: CGPoint(x: x + c, y: y + c))
  p.addQuadCurve(to: CGPoint(x: x - size, y: y), control: CGPoint(x: x - c, y: y + c))
  p.addQuadCurve(to: CGPoint(x: x, y: y - size), control: CGPoint(x: x - c, y: y - c))
  p.closeSubpath()
  return p
}

/// One star of the field: a dot of radius \`r\`, or its sparkle at \`scale\` (pt a scene unit), in its colour.
func starShape(_ i: Int, _ x: CGFloat, _ y: CGFloat, r: CGFloat, scale: CGFloat) -> (Path, Color) {
  let kind = i < SKY_STAR_KINDS.count ? SKY_STAR_KINDS[i] : 0
  if kind == 0 { return (Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), SKY_STAR_DOT) }
  return (sparklePath(x, y, SKY_SPARKLE_SIZE[kind] * scale), i % 2 == 1 ? SKY_STAR_GOLD : SKY_STAR)
}

/// How much the milky way shows for a sky this starry (SkyIllustration.tsx milkyLevel).
func milkyLevel(_ starOpacity: Double) -> Double { smooth(0.5, 0.72, starOpacity) }
/// How much of the milky way the weather leaves (SkyIllustration.tsx milkyClear): all of it when clear,
/// some when partly cloudy, none under rain, snow or heavy overcast.
func milkyClear(_ wx: SkyWeather?) -> Double {
  guard let wx else { return 1 }
  if wx.fall != "none" { return 0 }
  return (1 - smooth(${n(MILKY_CLOUD.from)}, ${n(MILKY_CLOUD.to)}, wx.cloud)) * max(0, 1 - wx.fog)
}

/// Periods drawn as night (palettes.ts NIGHT_PERIODS): night tones, and heavy cloud drains the sky less.
let SKY_NIGHT_PERIODS: Set<String> = [${NIGHT_PERIODS.map((p) => `"${p}"`).join(', ')}]
private func drainOf(_ p: String) -> Double { SKY_NIGHT_PERIODS.contains(p) ? ${n(OVERCAST_DRAIN.night)} : ${n(OVERCAST_DRAIN.day)} }
/// How much of the sky's colour cloud and fog drain (SkyIllustration.tsx skyDrain): by night it stays navy.
func skyDrain(_ period: String, _ fade: SkyFade?, _ wx: SkyWeather?) -> Double {
  guard let wx else { return 0 }
  let grey = min(0.7, smooth(0.45, 1, wx.cloud) * 0.6 + wx.fog * 0.35)
  guard let fade else { return grey * drainOf(period) }
  return grey * (drainOf(period) + (drainOf(fade.to) - drainOf(period)) * fade.k)
}

enum SkyBody {
  case sun(x: CGFloat, y: CGFloat, r: CGFloat, color: Color)
  case crescent(x: CGFloat, y: CGFloat, r: CGFloat, color: Color, waning: Bool)
}

struct SkyScenePalette {
  let sky: [Color]
  /// Home's full-screen sky (the full layout), top to bottom.
  let full: [Gradient.Stop]
  /// The same sky drained to greys as light as each stop (src/components/sky/SkyIllustration.tsx
  /// sameLightGrey): cloud and fog mix it in, so the text on it reads as well as ever.
  let fullGrey: [Gradient.Stop]
  /// Whether text on this sky is light or dark (SKY_INKS).
  let tone: String
  let ridges: [Color]
  let body: SkyBody
  let stars: Int
  let starOpacity: Double
  let clouds: Bool
}

let SKY_SCENES: [String: SkyScenePalette] = [
${sceneEntries}
]

/// What text on a sky is set in (src/components/sky/palettes.ts SKY_TONES): light on the dark skies,
/// dark on the pale daytime ones.
struct SkyInk {
  let text: Color
  let secondary: Color
  let tertiary: Color
  let hairline: Color
  let track: Color
  let accent: Color
  /// The wash behind the prayer whose time we're in.
  var wash: Color { text.opacity(0.08) }
}

let SKY_INKS: [String: SkyInk] = [
${inks(SKY_TONES)}
]

/// The same under Increase Contrast: nothing on the sky is faint.
let SKY_INKS_STRONG: [String: SkyInk] = [
${inks(SKY_TONES_STRONG)}
]

/// Minutes the sky takes to turn into each scene (src/components/sky/blend.ts).
let SKY_FADE_MINUTES: [String: Double] = [
${Object.entries(FADE_MINUTES).map(([k, v]) => `  "${k}": ${v},`).join('\n')}
]

/// A sky part-way to the next one.
struct SkyFade {
  let to: String
  let k: Double
}

/// The moon's lit fraction and lit side, as src/components/sky/moon.ts works them out (seen from the north).
func moonPhase(_ date: Date) -> (fraction: Double, litRight: Bool) {
  let rad = Double.pi / 180
  let T = (date.timeIntervalSince1970 / 86400 + 2440587.5 - 2451545) / 36525
  let D = (297.8501921 + 445267.1114034 * T) * rad
  let M = (357.5291092 + 35999.0502909 * T) * rad
  let N = (134.9633964 + 477198.8675055 * T) * rad
  var terms = 6.289 * sin(N)
  terms -= 2.1 * sin(M)
  terms += 1.274 * sin(2 * D - N)
  terms += 0.658 * sin(2 * D)
  terms += 0.214 * sin(2 * N)
  terms += 0.11 * sin(D)
  let i = Double.pi - D - rad * terms
  return (((1 + cos(i)) / 2 * 50).rounded() / 50, sin(i) > 0)
}

private let STAR_FIELD: [(CGFloat, CGFloat, CGFloat, Double)] = [
${stars}
]

private func ridgeFar() -> Path {
  var p = Path()
${swiftPath(constPath('RIDGE_FAR'))}
  return p
}

private func ridgeMid() -> Path {
  var p = Path()
${swiftPath(constPath('RIDGE_MID'))}
  return p
}

private func ridgeNear() -> Path {
  var p = Path()
${swiftPath(constPath('RIDGE_NEAR'))}
  return p
}

/// The low hill in front, in the app's ink (Home has no skyline: the ground settles into the page).
private func front() -> Path {
  var p = Path()
${swiftPath(constPath('FRONT'))}
  return p
}

// MARK: - The real sky (src/components/sky/skyStage.ts)

private let RAD = Double.pi / 180

/// Days since J2000 and the sidereal time, for the sun's and moon's places.
private func j2000(_ date: Date) -> Double { date.timeIntervalSince1970 / 86400 + 2440587.5 - 2451545 }

/// The sun's height above the horizon (degrees) and whether it is still climbing (morning).
func sunPosition(_ date: Date, lat: Double, lon: Double) -> (altitude: Double, rising: Bool) {
  let n = j2000(date)
  let L = (280.46 + 0.9856474 * n).truncatingRemainder(dividingBy: 360)
  let g = (357.528 + 0.9856003 * n).truncatingRemainder(dividingBy: 360) * RAD
  let lambda = (L + 1.915 * sin(g) + 0.02 * sin(2 * g)) * RAD
  let eps = (23.439 - 0.0000004 * n) * RAD
  let ra = atan2(cos(eps) * sin(lambda), cos(lambda))
  let dec = asin(sin(eps) * sin(lambda))
  let gmst = (18.697374558 + 24.06570982441908 * n).truncatingRemainder(dividingBy: 24)
  let ha = (gmst * 15 + lon) * RAD - ra
  let phi = lat * RAD
  let altitude = asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(ha)) / RAD
  return (altitude, sin(ha) < 0)
}

/// Where a sun or moon sits: x 0..1 across (facing the equator, east to west), h its height as a share
/// of the highest it climbs today (below 0 under the horizon).
struct SkyLight {
  let x: Double
  let h: Double
}

private func placeOf(_ ra: Double, _ dec: Double, _ date: Date, _ lat: Double, _ lon: Double) -> SkyLight {
  let n = j2000(date)
  let gmst = (18.697374558 + 24.06570982441908 * n).truncatingRemainder(dividingBy: 24)
  let ha = (gmst * 15 + lon) * RAD - ra
  let phi = lat * RAD
  let alt = asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(ha)) / RAD
  let az = (atan2(-sin(ha) * cos(dec), cos(phi) * sin(dec) - sin(phi) * cos(dec) * cos(ha)) / RAD + 360).truncatingRemainder(dividingBy: 360)
  let rel = lat >= 0 ? az - 180 : (az + 180).truncatingRemainder(dividingBy: 360) - 180
  let x = min(1, max(0, 0.5 + (lat >= 0 ? rel : -rel) / 240))
  let peak = max(10, 90 - abs(lat - dec / RAD))
  return SkyLight(x: x, h: alt / peak)
}

/// The real sun and moon for this moment and place (about a degree: plenty for a drawing).
func skyLights(_ date: Date, lat: Double, lon: Double) -> (sun: SkyLight, moon: SkyLight) {
  let n = j2000(date)
  let eps = (23.439 - 0.0000004 * n) * RAD
  func toEq(_ lambda: Double, _ beta: Double) -> (Double, Double) {
    let ra = atan2(sin(lambda) * cos(eps) - tan(beta) * sin(eps), cos(lambda))
    let dec = asin(sin(beta) * cos(eps) + cos(beta) * sin(eps) * sin(lambda))
    return (ra, dec)
  }
  let L = (280.46 + 0.9856474 * n) * RAD
  let g = (357.528 + 0.9856003 * n) * RAD
  let s = toEq(L + (1.915 * sin(g) + 0.02 * sin(2 * g)) * RAD, 0)
  let Lm = (218.316 + 13.176396 * n) * RAD
  let Mm = (134.963 + 13.064993 * n) * RAD
  let F = (93.272 + 13.22935 * n) * RAD
  let m = toEq(Lm + 6.289 * RAD * sin(Mm), 5.128 * RAD * sin(F))
  return (placeOf(s.0, s.1, date, lat, lon), placeOf(m.0, m.1, date, lat, lon))
}

/// One sky turning into the next over a band of sun heights, eased.
private func across(_ from: String, _ to: String, _ alt: Double, _ a: Double, _ b: Double) -> (String, SkyFade?) {
  let k = (alt - a) / (b - a)
  if k <= 0 { return (from, nil) }
  if k >= 1 { return (to, nil) }
  return (from, SkyFade(to: to, k: k * k * (3 - 2 * k)))
}

/// The sky for this moment, from where the sun really is (as Home): the sunset sky while the sun is
/// low, not for the whole of Maghrib; dark before Isha if the sky is dark by then.
func skyStage(_ date: Date, lat: Double, lon: Double, afterAsr: Bool, toAsr: SkyFade?, beforeMidnight: Bool) -> (period: String, fade: SkyFade?) {
  let (alt, rising) = sunPosition(date, lat: lat, lon: lon)
  if rising {
    if alt < -18 { return ("night", nil) }
    if alt < -12 { return across("night", "fajr", alt, -18, -12) }
    if alt < -6 { return ("fajr", nil) }
    if alt < 1 { return across("fajr", "sunrise", alt, -6, 1) }
    if alt < 4 { return ("sunrise", nil) }
    if alt < 14 { return across("sunrise", "dhuhr", alt, 4, 14) }
    return ("dhuhr", nil)
  }
  let day = afterAsr ? "asr" : "dhuhr"
  if alt > 16 { return (day, afterAsr ? nil : toAsr) }
  if alt > 3 { return across(day, "maghrib", alt, 16, 3) }
  if alt > -2 { return ("maghrib", nil) }
  if alt > -11 { return across("maghrib", "isha", alt, -2, -11) }
  return (beforeMidnight ? "isha" : "night", nil)
}

func smooth(_ a: Double, _ b: Double, _ v: Double) -> Double {
  let k = min(1, max(0, (v - a) / (b - a)))
  return k * k * (3 - 2 * k)
}

// MARK: - Weather (src/components/sky/SkyIllustration.tsx clouds, SkyLife.tsx rain, snow and fog)

/// A colour to mix in sRGB, as the app's \`mix\` does.
struct SkyRGB {
  let r: Double
  let g: Double
  let b: Double
  init(_ v: UInt32) {
    r = Double((v >> 16) & 0xFF) / 255
    g = Double((v >> 8) & 0xFF) / 255
    b = Double(v & 0xFF) / 255
  }
  init(r: Double, g: Double, b: Double) {
    self.r = r
    self.g = g
    self.b = b
  }
  func mix(_ o: SkyRGB, _ k: Double) -> SkyRGB {
    let k = min(1, max(0, k))
    return SkyRGB(r: r + (o.r - r) * k, g: g + (o.g - g) * k, b: b + (o.b - b) * k)
  }
  /// A grey as light as this is, by its luminance (SkyIllustration.tsx sameLightGrey).
  var sameLightGrey: SkyRGB {
    func lin(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
    let y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    let v = (y <= 0.0031308 ? 12.92 * y : 1.055 * pow(y, 1 / 2.4) - 0.055)
    let q = (min(255, max(0, (v * 255).rounded()))) / 255
    return SkyRGB(r: q, g: q, b: q)
  }
  var color: Color { Color(.sRGB, red: r, green: g, blue: b, opacity: 1) }
}

/// The weather outside, as the app reads it (src/components/sky/weather.ts), sent with the times.
/// Every field is optional on the wire, so an odd value never costs the widget its times.
struct SkyWeather: Codable {
  /// 0 clear to 1 overcast.
  let cloud: Double
  /// "none", "rain" or "snow", and how hard (0 to 1).
  let fall: String
  let fallLevel: Double
  /// 0 to 1.
  let fog: Double
  /// Metres a second, and the way it blows toward (east positive), -1 to 1.
  let wind: Double
  let windEast: Double
  /// When it was read (epoch seconds): the widget lets it go once it's a few hours old.
  let at: Double?

  enum CodingKeys: String, CodingKey {
    case cloud, fall, fallLevel, fog, wind, windEast, at
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    cloud = (try? c.decodeIfPresent(Double.self, forKey: .cloud)) ?? 0
    fall = (try? c.decodeIfPresent(String.self, forKey: .fall)) ?? "none"
    fallLevel = (try? c.decodeIfPresent(Double.self, forKey: .fallLevel)) ?? 0
    fog = (try? c.decodeIfPresent(Double.self, forKey: .fog)) ?? 0
    wind = (try? c.decodeIfPresent(Double.self, forKey: .wind)) ?? 0
    windEast = (try? c.decodeIfPresent(Double.self, forKey: .windEast)) ?? 0
    at = try? c.decodeIfPresent(Double.self, forKey: .at)
  }
}

/// Sunlit cloud tops, the shade pulled in under a cloud, fog by day and night, rain, snow, stars (WEATHER).
let SKY_CLOUD_LIGHT = ${rgbHex(WEATHER.cloudLight)}
let SKY_CLOUD_SHADE = ${rgbHex(WEATHER.cloudShade)}
let SKY_CLOUD_SHADE_NIGHT = ${rgbHex(WEATHER.cloudShadeNight)}
let SKY_FOG_DAY = ${hex(WEATHER.fog.day)}
let SKY_FOG_NIGHT = ${hex(WEATHER.fog.night)}
/// Fog's two tones: its long faint bands and the brighter ones over them (FOG_ALPHA).
let SKY_FOG_LOW: Double = ${n(FOG_ALPHA.low)}
let SKY_FOG_HIGH: Double = ${n(FOG_ALPHA.high)}
/// Rain in two tones, the near streaks and the far.
let SKY_RAIN_DAY = ${hex(WEATHER.rain.day.near)}
let SKY_RAIN_DAY_FAR = ${hex(WEATHER.rain.day.far)}
let SKY_RAIN_NIGHT = ${hex(WEATHER.rain.night.near)}
let SKY_RAIN_NIGHT_FAR = ${hex(WEATHER.rain.night.far)}
let SKY_SNOW = ${hex(WEATHER.snow)}
let SKY_SNOW_DOT = ${hex(WEATHER.snowDot)}
let SKY_STAR = ${hex(WEATHER.star)}
let SKY_STAR_GOLD = ${hex(WEATHER.starGold)}
let SKY_STAR_DOT = ${hex(WEATHER.starDot)}

/// Clouds in three flat tones for each sky (palettes.ts CLOUDS): the shade along the base, the body and
/// the lit tops; and how solid they are.
private let CLOUD_TONES: [String: (shade: SkyRGB, body: SkyRGB, lit: SkyRGB, alpha: Double)] = [
${Object.entries(CLOUDS).map(([k, c]) => `  "${k}": (shade: ${rgbHex(c.shade)}, body: ${rgbHex(c.body)}, lit: ${rgbHex(c.lit)}, alpha: ${n(c.alpha)}),`).join('\n')}
]

/// The cloud shapes (src/components/sky/cloudShapes.ts, traced from the design): each tone one SVG path
/// (M, C and Z) in a box as tall as the cloud, the base on y 0, the top at y -1, \`aspect\` long.
private let CLOUD_SHAPES: [(aspect: CGFloat, lit: String, body: String, shade: String)] = [
${CLOUD_SHAPES.map((c) => `  // ${c.name}\n  (aspect: ${n(c.aspect)}, lit: "${c.lit}", body: "${c.body}", shade: "${c.shade}"),`).join('\n')}
]

/// Three depths: far clouds small, faint and high; near ones big and solid. Each as tall as \`h\`, or
/// \`k\` of the open sky where that is smaller.
private let CLOUD_DEPTHS: [(h: CGFloat, k: CGFloat, a: Double)] = [
${DEPTHS.map((d) => `  (h: ${n(d.h)}, k: ${n(d.k)}, a: ${n(d.a)}),`).join('\n')}
]

/// In the order they gather as the sky clouds over: x (scene units), how far down the cloud band
/// (0 top, 1 bottom), depth (0 far, 2 near), shape, and how tall against its depth's height.
private let CLOUD_SPOTS: [(x: CGFloat, f: CGFloat, z: Int, v: Int, s: CGFloat)] = [
${CLOUD_SPOTS.map((c) => `  (x: ${n(c.x)}, f: ${n(c.f)}, z: ${c.z}, v: ${c.v}, s: ${n(c.s)}),`).join('\n')}
]

/// The bank of cloud overhead (canopy.ts CANOPY), near (highest) to far (lowest): how far down the bank
/// each layer reaches (share of its depth), how tall its heaps are, the lightest it may be (so the words
/// over it read), and the cover it comes in at and is whole by.
private let CANOPY_LAYERS: [(reach: CGFloat, puff: CGFloat, maxL: Double, from: Double, full: Double)] = [
${CANOPY.map((l) => `  (reach: ${n(l.reach)}, puff: ${n(l.puff)}, maxL: ${n(l.maxL)}, from: ${n(l.from)}, full: ${n(l.full)}),`).join('\n')}
]
/// Overcast's ceiling under a sky not heavy enough for the bank (SkyLife.tsx CloudDeck): long low banks
/// end to end along the top of the open sky, (x, scene units; shape), as tall as this share of it and
/// this much longer than its shape.
private let CLOUD_DECK: [(CGFloat, Int)] = [${DECK.map(([x, v]) => `(${n(x)}, ${v})`).join(', ')}]
private let CLOUD_DECK_H: CGFloat = ${n(DECK_H)}
private let CLOUD_DECK_W: CGFloat = ${n(DECK_W)}
/// How each layer of the bank thins away down the sky (canopy.ts CANOPY_FADE): full to \`from\` (share of
/// the bank's depth), gone \`gone\` of the way from the roots of its heaps to their tips.
private let CANOPY_FADE: [(from: CGFloat, gone: CGFloat)] = [${CANOPY_FADE.map((f) => `(from: ${n(f.from)}, gone: ${n(f.gone)})`).join(', ')}]
/// The thinning's ease, as stops (location, opacity): no corner at either end, so no line shows.
private let CANOPY_FADE_STOPS: [(CGFloat, Double)] = [${FADE_STOPS.map(([u, a]) => `(${n(u)}, ${n(a)})`).join(', ')}]
/// The shapes edging a layer in turn, and each heap's height against the row's.
private let CANOPY_PUFF_SHAPES: [Int] = [${PUFF_SHAPES.join(', ')}]
private let CANOPY_PUFF_HEIGHTS: [CGFloat] = [${PUFF_HEIGHTS.map(n).join(', ')}]

/// Each drop or flake: where across it falls, how quick, where in its fall it is, how near, its
/// length and opacity against the others of its depth, and how far off the wind's slant.
private let FALL_DROPS: [(x: Double, t: Double, d: Double, z: Double, l: Double, o: Double, a: Double)] = [
${DROPS.map((p) => `  (x: ${n(p.x)}, t: ${n(p.t)}, d: ${n(p.d)}, z: ${n(p.z)}, l: ${n(p.l)}, o: ${n(p.o)}, a: ${n(p.a)}),`).join('\n')}
]

/// Fog's banks in the valleys (scene units of the 340 tall scene): where each lies, and how thick.
private let FOG_BANDS: [(y: CGFloat, o: Double)] = [
${FOG_BANDS.map((b) => `  (y: ${n(b.y)}, o: ${n(b.o)}),`).join('\n')}
]
/// Each bank's long flat bands (SkyLife.tsx FOG_CAPS): x, how far below its line, length, thickness
/// (scene units), and whether it's the brighter tone.
private let FOG_CAPS: [(x: CGFloat, dy: CGFloat, l: CGFloat, t: CGFloat, hi: Bool)] = [
${FOG_CAPS.map(([x, dy, l, t, hi]) => `  (x: ${n(x)}, dy: ${n(dy)}, l: ${n(l)}, t: ${n(t)}, hi: ${hi}),`).join('\n')}
]

/// A cloud's three tones for this sky, and how solid it is.
struct SkyCloudLook {
  let shade: SkyRGB
  let body: SkyRGB
  let lit: SkyRGB
  let alpha: Double
}

/// A cloud's look for this sky (SkyIllustration.tsx cloudLook): heavier skies carry heavier clouds,
/// greyer, flatter lit, more solid, until overcast is one grey deck.
/// Once the sun is down the clouds' sunset-lit tops dim to the dusk's tones over the next few minutes
/// rather than staying lit until night (SkyIllustration.tsx cloudBlend).
func cloudFade(_ period: String, _ fade: SkyFade?, _ sunH: Double?) -> SkyFade? {
  guard let sunH, period == "maghrib" else { return fade }
  let dusk = smooth(0, -0.1, sunH)
  if dusk <= 0 { return fade }
  return SkyFade(to: "isha", k: max(fade?.to == "isha" ? fade!.k : 0, dusk))
}

func cloudLook(_ period: String, _ fade: SkyFade?, overcast: Double) -> SkyCloudLook {
  func look(_ p: String) -> SkyCloudLook {
    let c = CLOUD_TONES[p] ?? CLOUD_TONES["dhuhr"]!
    // By night heavy cloud goes slate navy, drained only a little.
    let night = SKY_NIGHT_PERIODS.contains(p)
    func heavy(_ v: SkyRGB) -> SkyRGB {
      let toward = v.mix(night ? SKY_CLOUD_SHADE_NIGHT : SKY_CLOUD_SHADE, ${n(toShade)} * overcast)
      return toward.mix(toward.sameLightGrey, drainOf(p) * ${n(toGrey)} * overcast)
    }
    let body = heavy(c.body)
    return SkyCloudLook(shade: heavy(c.shade), body: body, lit: heavy(c.lit).mix(body, ${n(litFlat)} * overcast), alpha: min(1, c.alpha + ${n(alphaOvercast)} * overcast))
  }
  let a = look(period)
  guard let fade else { return a }
  let b = look(fade.to)
  let k = fade.k
  return SkyCloudLook(shade: a.shade.mix(b.shade, k), body: a.body.mix(b.body, k), lit: a.lit.mix(b.lit, k), alpha: a.alpha + (b.alpha - a.alpha) * k)
}

/// How many clouds for this much cover (SkyLife.tsx): more, and nearer ones, as the sky fills.
func cloudCount(_ cover: Double) -> Int {
  cover < 0.12 ? 0 : cover < 0.4 ? 2 : 3
}

/// The cover the bank overhead is drawn for (canopy.ts canopyCover): rain or snow out of any sky hangs
/// it as though it were overcast.
func canopyCover(_ wx: SkyWeather) -> Double { wx.fall == "rain" || wx.fall == "snow" ? max(wx.cloud, ${n(fallingCover)}) : wx.cloud }
/// Whether the bank overhead hangs: only under an overcast sky, or rain or snow.
func canopyOn(_ wx: SkyWeather?) -> Bool { wx.map { canopyCover($0) >= ${n(CANOPY_FROM)} } ?? false }

/// How deep the bank overhead hangs (canopy.ts canopyDepth, scene units from the top), over a sky
/// \`cover\` cloudy, when the open sky starts \`room\` down and is \`open\` tall.
func canopyDepth(_ cover: Double, _ room: CGFloat, _ open: CGFloat) -> CGFloat {
  if cover < ${n(CANOPY_FROM)} || room < 24 { return 0 }
  let full = room + min(${n(openMax)}, max(0, open) * ${n(openShare)})
  return full * CGFloat(${n(shallow)} + (1 - ${n(shallow)}) * smooth(${n(CANOPY_FROM)}, ${n(fullAt)}, cover))
}

/// How much of each layer of the bank shows: they gather near to far as the sky fills.
func canopyLevels(_ cover: Double) -> [Double] { CANOPY_LAYERS.map { smooth($0.from, $0.full, cover) } }

/// One layer's foot for a bank \`depth\` deep (canopy.ts canopyLayer): where its flat body ends, how
/// low it reaches, and its heaps end to end, \`bleed\` past each side.
func canopyLayer(_ i: Int, _ depth: CGFloat, _ bleed: CGFloat) -> (base: CGFloat, bottom: CGFloat, puffs: [(x: CGFloat, w: CGFloat, h: CGFloat, v: Int)]) {
  let l = CANOPY_LAYERS[i]
  let ph = depth * l.puff
  let bottom = depth * l.reach
  var puffs: [(x: CGFloat, w: CGFloat, h: CGFloat, v: Int)] = []
  var x = -bleed - 18 - CGFloat(i) * 23
  var j = 0
  while x < 390 + bleed && j < 64 {
    let v = CANOPY_PUFF_SHAPES[(j + i * 2) % CANOPY_PUFF_SHAPES.count]
    let h = ph * CANOPY_PUFF_HEIGHTS[(j + i) % CANOPY_PUFF_HEIGHTS.count]
    let w = h * CLOUD_SHAPES[v].aspect * ${n(PUFF_STRETCH)}
    puffs.append((x: x, w: w, h: h, v: v))
    x += w * ${n(PUFF_STEP)}
    j += 1
  }
  return (base: bottom - ph, bottom: bottom, puffs: puffs)
}

/// Where layer \`i\` of a bank \`depth\` deep starts to thin and where it's gone (canopy.ts canopyFade).
func canopyFade(_ i: Int, _ depth: CGFloat) -> (from: CGFloat, to: CGFloat) {
  let l = CANOPY_LAYERS[i]
  let bottom = depth * l.reach
  let base = bottom - depth * l.puff
  return (from: depth * CANOPY_FADE[i].from, to: base + (bottom - base) * CANOPY_FADE[i].gone)
}

extension SkyRGB {
  /// Relative luminance (WCAG).
  var luminance: Double {
    func lin(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  }
  /// Darkened, its hue kept, until no lighter than \`maxL\` (canopy.ts capLight).
  func capped(_ maxL: Double) -> SkyRGB {
    let y = luminance
    if y <= maxL { return self }
    let k = maxL / y
    func lin(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
    func unlin(_ v: Double) -> Double { v <= 0.0031308 ? 12.92 * v : 1.055 * pow(v, 1 / 2.4) - 0.055 }
    func ch(_ v: Double) -> Double { (255 * unlin(lin(v) * k)).rounded(.down) / 255 }
    return SkyRGB(r: ch(r), g: ch(g), b: ch(b))
  }
}

/// The bank's three tones (canopy.ts canopyTones), near to far, each dark enough for the words over it.
func canopyTones(_ look: SkyCloudLook, _ skyTop: SkyRGB) -> [SkyRGB] {
  [
    look.shade.mix(skyTop, ${n(nearSky)}).capped(CANOPY_LAYERS[0].maxL),
    look.shade.mix(look.body, ${n(midBody)}).mix(skyTop, ${n(midSky)}).capped(CANOPY_LAYERS[1].maxL),
    look.lit.mix(skyTop, ${n(farSky)}).capped(CANOPY_LAYERS[2].maxL),
  ]
}

/// How far the drifting clouds turn to rain cloud (canopy.ts stormLevel): all the way under rain, most
/// of the way under snow (a lighter grey), and as a dry sky closes over.
func stormLevel(_ wx: SkyWeather) -> Double { wx.fall == "rain" ? 1 : wx.fall == "snow" ? ${n(stormSnow)} : smooth(${n(stormFrom)}, ${n(stormTo)}, wx.cloud) }

/// A cloud's tones \`level\` of the way to rain cloud (canopy.ts stormTones): pulled toward the sky
/// overhead and darkened, the lit tops flattened into the body first, low contrast greys of the sky's own colour.
func stormTones(_ look: SkyCloudLook, _ skyTop: SkyRGB, _ level: Double) -> SkyCloudLook {
  if level <= 0 { return look }
  let flat = look.lit.mix(look.body, ${n(stormFlat)} * level)
  func to(_ v: SkyRGB, _ sky: Double, _ maxL: Double) -> SkyRGB { v.mix(v.mix(skyTop, sky).capped(maxL), level) }
  return SkyCloudLook(shade: to(look.shade, ${n(STORM[0].sky)}, ${n(STORM[0].maxL)}), body: to(look.body, ${n(STORM[1].sky)}, ${n(STORM[1].maxL)}), lit: to(flat, ${n(STORM[2].sky)}, ${n(STORM[2].maxL)}), alpha: look.alpha)
}

/// One cloud laid out in the open sky (scene units): (x, y) the left end of its base.
struct SkyCloudPlace {
  let x: CGFloat
  let y: CGFloat
  let w: CGFloat
  let h: CGFloat
  let a: Double
  let z: Int
  let v: Int
}

/// The clouds for an open sky from \`zTop\`, \`zH\` tall (SkyIllustration.tsx cloudSet): kept to its
/// middle, clear of the words above and below it.
func cloudSet(_ zTop: CGFloat, _ zH: CGFloat) -> [SkyCloudPlace] {
  let margin = zH * 0.14
  let band = zH * 0.5
  return CLOUD_SPOTS.map { c -> SkyCloudPlace in
    let t = CLOUD_DEPTHS[c.z]
    let h = max(6, min(t.h, zH * t.k) * c.s)
    let top = zTop + margin + h
    return SkyCloudPlace(x: c.x, y: top + c.f * max(0, band - h), w: cloudWidth(c.v, h), h: h, a: t.a, z: c.z, v: c.v)
  }
}

/// How long a cloud of shape \`v\` is at \`h\` tall.
func cloudWidth(_ v: Int, _ h: CGFloat) -> CGFloat {
  h * CLOUD_SHAPES[v % CLOUD_SHAPES.count].aspect
}

/// An SVG path of absolute M, C and Z commands (as cloudShapes.ts writes them) as a Path.
private func cloudPath(_ d: String) -> Path {
  var p = Path()
  var nums: [CGFloat] = []
  var cmd: Character = " "
  var token = ""
  func number() {
    if let v = Double(token) { nums.append(CGFloat(v)) }
    token = ""
  }
  func flush() {
    switch cmd {
    case "M":
      if nums.count >= 2 { p.move(to: CGPoint(x: nums[0], y: nums[1])) }
    case "C":
      var i = 0
      while i + 5 < nums.count {
        p.addCurve(to: CGPoint(x: nums[i + 4], y: nums[i + 5]), control1: CGPoint(x: nums[i], y: nums[i + 1]), control2: CGPoint(x: nums[i + 2], y: nums[i + 3]))
        i += 6
      }
    case "Z":
      p.closeSubpath()
    default:
      break
    }
    nums.removeAll()
  }
  for ch in d {
    if ch == "M" || ch == "C" || ch == "Z" {
      number()
      flush()
      cmd = ch
    } else if ch == " " || ch == "," {
      number()
    } else if ch == "-" && !token.isEmpty {
      number()
      token = "-"
    } else {
      token.append(ch)
    }
  }
  number()
  flush()
  return p
}

/// Each shape's three tones, read once.
private let CLOUD_PATHS: [(lit: Path, body: Path, shade: Path)] = CLOUD_SHAPES.map { (lit: cloudPath($0.lit), body: cloudPath($0.body), shade: cloudPath($0.shade)) }

/// One cloud as Home draws it (SkyIllustration.tsx Cloud), in three flat tones laid down as one: the
/// silhouette lit, the body over it, the shade along the flat base over that. Shape \`v\`; (x, y) is the
/// left end of its base, \`w\` long and \`h\` tall, in scene units drawn through \`t\`.
struct SkyCloud: View {
  let x: CGFloat
  let y: CGFloat
  let w: CGFloat
  let h: CGFloat
  var v: Int = 0
  let look: SkyCloudLook
  let alpha: Double
  let t: CGAffineTransform

  var body: some View {
    let i = v % CLOUD_PATHS.count
    let c = CLOUD_PATHS[i]
    let m = CGAffineTransform(translationX: x, y: y).scaledBy(x: w / CLOUD_SHAPES[i].aspect, y: h).concatenating(t)
    ZStack {
      c.lit.applying(m).fill(look.lit.color)
      c.body.applying(m).fill(look.body.color)
      c.shade.applying(m).fill(look.shade.color)
    }
    .compositingGroup()
    .opacity(alpha)
  }
}

/// The top of each full-layout sky (palettes.ts), the colour the bank's far layer leans to.
private let SKY_TOP: [String: SkyRGB] = [
${periods.map((k) => `  "${k}": ${rgbHex(SCENES[k].full.sky[0][0])},`).join('\n')}
]

/// The bank of cloud overhead as Home draws it (canopy.ts, SkyLife.tsx Canopy), held still: three flat
/// layers far to near from the top of the widget, each edged below with the traced heaps turned over.
/// Scene units drawn through \`t\`.
struct SkyCanopy: View {
  let depth: CGFloat
  let tones: [SkyRGB]
  let levels: [Double]
  let alpha: Double
  let t: CGAffineTransform

  var body: some View {
    GeometryReader { geo in
      ZStack {
        ForEach([2, 1, 0], id: \\.self) { i in
          if levels[i] > 0 {
            layer(i).fill(tones[i].color).mask { fade(i, geo.size.height) }.opacity(levels[i] * max(alpha, 0.94))
          }
        }
      }
    }
  }

  /// The layer thinning away down the sky, gone about where its heaps begin (SkyLife.tsx CanopyLayer):
  /// soft overcast, no scalloped foot, no seam between layers.
  private func fade(_ i: Int, _ h: CGFloat) -> LinearGradient {
    let f = canopyFade(i, depth)
    let top = CGPoint(x: 0, y: f.from).applying(t).y, bottom = CGPoint(x: 0, y: f.to).applying(t).y
    return LinearGradient(
      stops: CANOPY_FADE_STOPS.map { Gradient.Stop(color: .black.opacity($0.1), location: $0.0) },
      startPoint: UnitPoint(x: 0.5, y: top / max(h, 1)),
      endPoint: UnitPoint(x: 0.5, y: bottom / max(h, 1))
    )
  }

  private func layer(_ i: Int) -> Path {
    let l = canopyLayer(i, depth, 12)
    var p = Path(CGRect(x: -12, y: -1, width: 414, height: l.base + 1.6))
    for f in l.puffs {
      let c = CLOUD_PATHS[f.v]
      p.addPath(c.lit, transform: CGAffineTransform(translationX: f.x, y: l.base).scaledBy(x: f.w / CLOUD_SHAPES[f.v].aspect, y: -f.h))
    }
    return p.applying(t)
  }
}

/// The illustration, authored on a 390 x 340 box and drawn like SVG \`xMidYMax slice\`:
/// it fills the frame, stays anchored to the bottom edge and crops sky (never ground).
struct SkySceneView: View {
  let period: String
  /// Set when a label sits over the top-left of the scene: a sun or moon there moves to the right side.
  var labelTopLeft: Bool = false
  var fade: SkyFade? = nil
  var date: Date = Date()
  /// The real sun and moon, where they are (Home's): drawn in place of the scene's own.
  var lights: (sun: SkyLight, moon: SkyLight)? = nil

  var body: some View {
    GeometryReader { geo in
      let scene = SKY_SCENES[period] ?? SKY_SCENES["night"]!
      let next = fade.flatMap { SKY_SCENES[$0.to] }
      let k = next == nil ? 0 : fade!.k
      let s = max(geo.size.width / 390, geo.size.height / 340)
      let t = CGAffineTransform(translationX: (geo.size.width - 390 * s) / 2, y: geo.size.height - 340 * s).scaledBy(x: s, y: s)
      ZStack {
        scene.sky.first!
        LinearGradient(colors: scene.sky, startPoint: .top, endPoint: .bottom)
          .frame(width: 390 * s, height: 340 * s)
          .position(x: geo.size.width / 2, y: geo.size.height - 170 * s)
        if let next {
          // The next sky coming in over this one.
          next.sky.first!.opacity(k)
          LinearGradient(colors: next.sky, startPoint: .top, endPoint: .bottom)
            .frame(width: 390 * s, height: 340 * s)
            .position(x: geo.size.width / 2, y: geo.size.height - 170 * s)
            .opacity(k)
        }
        starField(scene, t).opacity(1 - k)
        if let next { starField(next, t).opacity(k) }
        if scene.clouds {
          let look = cloudLook(period, nil, overcast: 0)
          SkyCloud(x: 52, y: 160, w: cloudWidth(2, 30), h: 30, v: 2, look: look, alpha: look.alpha, t: t)
          SkyCloud(x: 244, y: 182, w: cloudWidth(3, 22), h: 22, v: 3, look: look, alpha: look.alpha * 0.8, t: t)
        }
        if let lights {
          realBodies(lights, visibleTop: 340 - geo.size.height / s, t)
        } else {
          // One sun or moon at a time: whichever half of the fade this is.
          bodyShape(placed(k < 0.5 ? scene.body : next!.body, visibleTop: 340 - geo.size.height / s), t)
        }
        ridges(scene, t).opacity(next != nil && next!.ridges.isEmpty ? 1 - k : 1)
        if let next { ridges(next, t).opacity(k) }
        front().applying(t).fill(SKY_INK)
        Rectangle().fill(SKY_INK).frame(width: 392 * s, height: 22 * s).position(x: geo.size.width / 2, y: geo.size.height - 11 * s)
      }
    }
  }

  private func starField(_ scene: SkyScenePalette, _ t: CGAffineTransform) -> some View {
    ZStack {
      ForEach(0..<scene.stars, id: \\.self) { i in
        let st = STAR_FIELD[i]
        let star = starShape(i, st.0, st.1, r: st.2, scale: 1)
        star.0.applying(t).fill(star.1.opacity(st.3 * scene.starOpacity))
      }
    }
  }

  private func ridges(_ scene: SkyScenePalette, _ t: CGAffineTransform) -> some View {
    ZStack {
      if scene.ridges.count == 3 {
        ridgeFar().applying(t).fill(scene.ridges[0])
        ridgeMid().applying(t).fill(scene.ridges[1])
        ridgeNear().applying(t).fill(scene.ridges[2])
      }
    }
  }

  /// The real sun and moon in the open sky above the hills: across by where they are, up by how high
  /// they've climbed, sinking behind the hills as they set. The moon only once the sun is down; the
  /// sun warmer as it gets low.
  @ViewBuilder
  private func realBodies(_ l: (sun: SkyLight, moon: SkyLight), visibleTop: CGFloat, _ t: CGAffineTransform) -> some View {
    let horizon: CGFloat = 212
    let room = horizon - visibleTop
    let fit = { (r: CGFloat) in max(6, min(r, room / 2 - 4)) }
    let place = { (light: SkyLight, r: CGFloat) -> CGPoint in
      let top = visibleTop + r + 4
      let x = 24 + CGFloat(light.x) * 342
      // Clear of a label at the top left (the widget's city), as the illustrated bodies are.
      return CGPoint(x: labelTopLeft && x < 195 ? 390 - x : x, y: horizon - CGFloat(light.h) * (horizon - top))
    }
    let sunShown = smooth(-0.03, 0.01, l.sun.h)
    let moonShown = (1 - smooth(-0.08, -0.04, l.sun.h)) * smooth(-0.03, 0.01, l.moon.h)
    let sr = fit(17) / SKY_HALO_OUTER * 1.3
    let sp = place(l.sun, sr)
    let mr = fit(13)
    let mp = place(l.moon, mr)
    ZStack {
      if moonShown > 0 {
        moonView(mp.x, mp.y, mr, t).opacity(moonShown)
      }
      if sunShown > 0 {
        // Behind the hills as it sets: they are drawn over it.
        SkySun(x: sp.x, y: sp.y, r: sr, look: sunLook(period, fade), t: t).opacity(sunShown)
      }
    }
  }

  /// Keeps the body inside the visible part of the band and clear of a top-left label.
  private func placed(_ b: SkyBody, visibleTop: CGFloat) -> SkyBody {
    func fit(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) -> (CGFloat, CGFloat) {
      let nx = labelTopLeft && x < 195 ? 390 - x : x
      guard y < 200 else { return (nx, y) }
      return (nx, min(max(y, visibleTop + r + 6), 200 - r * 0.3))
    }
    switch b {
    case let .sun(x, y, r, color):
      let p = fit(x, y, r)
      return .sun(x: p.0, y: p.1, r: r, color: color)
    case let .crescent(x, y, r, color, waning):
      let p = fit(x, y, r)
      return .crescent(x: p.0, y: p.1, r: r, color: color, waning: waning)
    }
  }

  @ViewBuilder
  private func bodyShape(_ b: SkyBody, _ t: CGAffineTransform) -> some View {
    switch b {
    case let .sun(x, y, r, _):
      SkySun(x: x, y: y, r: r, look: sunLook(period, fade), t: t)
    case let .crescent(x, y, r, _, _):
      moonView(x, y, r, t)
    }
  }

  /// Tonight's moon in three flat tones (SkyIllustration.tsx Moon): the dark side barely lighter than
  /// the sky, the lit part by the real phase, and on fuller moons craters, only on the lit part.
  func moonView(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat, _ t: CGAffineTransform = .identity) -> some View {
    let phase = moonPhase(date)
    let tilt = (phase.litRight ? -18.0 : 18.0) * Double.pi / 180
    let lit = moonShape(x, y, r).applying(t)
    let craters = phase.fraction >= SKY_NEW_MOON ? smooth(0.3, 0.55, phase.fraction) : 0
    var spots = Path()
    for c in SKY_CRATERS {
      let cx = Double(x) + (Double(c.0) * cos(tilt) - Double(c.1) * sin(tilt)) * Double(r)
      let cy = Double(y) + (Double(c.0) * sin(tilt) + Double(c.1) * cos(tilt)) * Double(r)
      spots.addEllipse(in: CGRect(x: cx - Double(c.2 * r), y: cy - Double(c.2 * r), width: Double(c.2 * r) * 2, height: Double(c.2 * r) * 2))
    }
    return ZStack {
      Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)).applying(t).fill(SKY_MOON_DARK).opacity(SKY_MOON_DARK_ALPHA)
      if phase.fraction >= SKY_NEW_MOON {
        lit.fill(SKY_MOON)
        if craters > 0 { spots.applying(t).fill(SKY_MOON_CRATER).opacity(craters).clipShape(lit) }
      }
    }
    .compositingGroup()
  }

  /// The lit part of tonight's moon, tilted as Home draws it.
  func moonShape(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) -> Path {
    let phase = moonPhase(date)
    let side: Double = phase.litRight ? 1 : -1
    let tilt = side * -18 * Double.pi / 180
    let steps = 48
    var p = Path()
    func add(_ lx: Double, _ ly: Double) {
      let point = CGPoint(
        x: Double(x) + (lx * cos(tilt) - ly * sin(tilt)) * Double(r),
        y: Double(y) + (lx * sin(tilt) + ly * cos(tilt)) * Double(r)
      )
      if p.isEmpty { p.move(to: point) } else { p.addLine(to: point) }
    }
    // Down the lit limb, then back up the terminator.
    for n in 0...steps {
      let a = -Double.pi / 2 + Double.pi * Double(n) / Double(steps)
      add(side * cos(a), sin(a))
    }
    for n in 0...steps {
      let a = Double.pi / 2 - Double.pi * Double(n) / Double(steps)
      add(side * (1 - 2 * phase.fraction) * cos(a), sin(a))
    }
    p.closeSubpath()
    return p
  }
}

/// Home's sky as a whole widget's background, as Home's full layout draws it: the sky's gradient from
/// top to bottom (drained toward grey under heavy cloud or fog), its stars, the weather's clouds, rain,
/// snow and fog, and the real sun or moon over the clouds, kept to the zone given (shares of the
/// widget's width and height, clear of the text; nil for none), veiled by heavy cloud. No hills:
/// squeezed into a widget they read as an odd strip, so the sky runs to the bottom edge as Home's
/// page does. Widgets can't animate, so everything is where it would be at one moment.
struct SkyFullView: View {
  let period: String
  var fade: SkyFade? = nil
  var date: Date = Date()
  var lights: (sun: SkyLight, moon: SkyLight)? = nil
  var zone: CGRect? = nil
  /// Where stars may show, as shares of the widget's width and height: the open sky clear of the text.
  /// A star whose place falls outside every one of these is left out, so none ever lands on a word.
  var open: [CGRect] = []
  /// The open sky the clouds keep to, and rain and snow fall through (shares of the widget's width and
  /// height): clouds sit in its upper part, as Home's do, never down on the words; nil for none.
  var cloudBand: CGRect? = nil
  /// The weather outside when the app sent it lately; without it, the scene's own few clouds.
  var weather: SkyWeather? = nil

  var body: some View {
    GeometryReader { geo in
      let w = geo.size.width
      let h = geo.size.height
      let scene = SKY_SCENES[period] ?? SKY_SCENES["night"]!
      let next = fade.flatMap { SKY_SCENES[$0.to] }
      let k = next == nil ? 0 : fade!.k
      // Cloud and fog drain the colour from the sky without making it lighter or darker, hide the
      // stars, and veil the sun and moon (SkyIllustration.tsx, SkyLife.tsx).
      let grey = skyDrain(period, fade, weather)
      // A few stars show in the gaps under all but total cover; the moon glows through thin cover.
      let clear = weather.map { max(1 - $0.cloud * 1.1 - $0.fog, 0.6 * (1 - smooth(0.92, 1, $0.cloud)) * (1 - $0.fog)) } ?? 1
      // None through rain or snow, and gone as the sky closes over (SkyIllustration.tsx bodyVeil).
      let veil = weather.map { $0.fall == "rain" || $0.fall == "snow" ? 0 : max(${n(veilFloor)}, 1 - ${n(veilCloud)} * smooth(${n(veilFrom)}, ${n(veilTo)}, $0.cloud) - ${n(veilFog)} * $0.fog) * (1 - smooth(${n(goneFrom)}, ${n(goneTo)}, $0.cloud)) } ?? 1
      let milky = milkyLevel(scene.starOpacity + ((next ?? scene).starOpacity - scene.starOpacity) * k) * milkyClear(weather)
      let places = zone.map { bodyPlaces($0, w, h) } ?? []
      ZStack {
        LinearGradient(stops: scene.full, startPoint: .top, endPoint: .bottom)
        if let next {
          // The next sky coming in over this one.
          LinearGradient(stops: next.full, startPoint: .top, endPoint: .bottom).opacity(k)
        }
        if grey > 0 {
          ZStack {
            LinearGradient(stops: scene.fullGrey, startPoint: .top, endPoint: .bottom)
            if let next { LinearGradient(stops: next.fullGrey, startPoint: .top, endPoint: .bottom).opacity(k) }
          }
          .compositingGroup()
          .opacity(grey)
        }
        if milky > 0, let zone { milkyWay(zone, w, h).opacity(milky) }
        if clear > 0 {
          stars(scene, w, h).opacity((1 - k) * clear)
          if let next { stars(next, w, h).opacity(k * clear) }
        }
        if let band = cloudBand {
          let area = CGRect(x: band.minX * w, y: band.minY * h, width: band.width * w, height: band.height * h)
          // Rain and snow come down out of the clouds (behind them) and are gone before the words.
          if let wx = weather, wx.fall == "rain" || wx.fall == "snow" { falling(wx, area, w) }
          clouds(scene, next, k, area, w, places.map { ($0.x, $0.y, $0.reach, $0.shown * veil) })
          // The bank of cloud overhead, from the top of the widget down toward the open sky, as deep
          // as the sky is cloudy (SkyLife.tsx Canopy).
          if let wx = weather {
            let s = w / 390
            let depth = canopyDepth(canopyCover(wx), band.minY * h / s, band.height * h / s)
            if depth > 0 {
              let look = cloudLook(period, cloudFade(period, fade, lights?.sun.h), overcast: smooth(0.5, 1, wx.cloud))
              let top = SKY_TOP[period] ?? SKY_TOP["night"]!
              SkyCanopy(depth: depth, tones: canopyTones(look, top.mix(top.sameLightGrey, grey)), levels: canopyLevels(canopyCover(wx)), alpha: look.alpha, t: CGAffineTransform(scaleX: s, y: s))
            }
          }
        }
        if let zone { bodies(scene, next, k, zone, w, h).opacity(veil) }
        if let wx = weather, wx.fog > 0 { fog(wx, scene, next, k, w, h) }
      }
    }
  }

  /// Where a star of the field sits in a widget this size.
  private func starPoint(_ st: (CGFloat, CGFloat, CGFloat, Double), _ w: CGFloat, _ h: CGFloat) -> CGPoint {
    CGPoint(x: st.0 / 390 * w, y: 6 + (st.1 - 56) / 130 * h * 0.8)
  }

  /// The stars, only those that fall in the open sky (\`open\`), so they stay off the text.
  private func stars(_ scene: SkyScenePalette, _ w: CGFloat, _ h: CGFloat) -> some View {
    let areas = open.map { CGRect(x: $0.minX * w, y: $0.minY * h, width: $0.width * w, height: $0.height * h) }
    // Fewer as the sky fills (SkyIllustration.tsx starShare), none only under total cover.
    let share = weather.map { 1 - 0.6 * smooth(0.35, 0.95, $0.cloud) } ?? 1
    let count = Int((Double(scene.stars) * share).rounded())
    let shown: [Int] = (0..<count).filter { i in
      let p = starPoint(STAR_FIELD[i], w, h)
      return areas.contains { $0.contains(p) }
    }
    return ZStack {
      ForEach(shown, id: \\.self) { i in
        let st = STAR_FIELD[i]
        let p = starPoint(st, w, h)
        let star = starShape(i, p.x, p.y, r: st.2 * 0.8, scale: min(1, w / 390) * 0.8)
        star.0.fill(star.1.opacity(st.3 * scene.starOpacity))
      }
    }
  }

  /// The milky way at night: a faint river of stars rising gently to the right, kept inside the open
  /// sky (\`zone\`, shares of the widget), never behind the widget's words.
  @ViewBuilder
  private func milkyWay(_ zone: CGRect, _ w: CGFloat, _ h: CGFloat) -> some View {
    let s = w / 390
    if let f = milkyFrame(zone.minY * h / s, zone.maxY * h / s, span: 0) {
      let t = CGAffineTransform(scaleX: s, y: s).translatedBy(x: f.x0, y: f.y0).rotated(by: f.angle).scaledBy(x: f.len, y: f.wide)
      let c = cos(f.angle), sn = sin(f.angle)
      ZStack {
        ForEach(SKY_MILKY_LAYERS.indices, id: \\.self) { i in
          milkyPath(SKY_MILKY_LAYERS[i].edge).applying(t).fill(SKY_MILKY).opacity(SKY_MILKY_LAYERS[i].alpha)
        }
        ForEach(SKY_MILKY_DUST.indices, id: \\.self) { i in
          let d = SKY_MILKY_DUST[i]
          let x = (f.x0 + d.0 * f.len * c - d.1 * f.wide * sn) * s
          let y = (f.y0 + d.0 * f.len * sn + d.1 * f.wide * c) * s
          let r = max(0.4, d.2 * s)
          Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)).fill(SKY_MILKY_DUST_COLOR).opacity(d.3)
        }
      }
    }
  }

  /// Home's clouds laid out across \`area\` as across Home's open sky (390 scene units wide), far to near
  /// so nearer ones pass in front: as many as the cover calls for, by day or night, greyer toward
  /// overcast; without the weather, the scene's own three by day. A cloud is kept inside an edge of
  /// the area that isn't the widget's own edge, so none strays over the words beside it.
  @ViewBuilder
  private func clouds(_ scene: SkyScenePalette, _ next: SkyScenePalette?, _ k: Double, _ area: CGRect, _ w: CGFloat, _ avoid: [(x: CGFloat, y: CGFloat, reach: CGFloat, shown: Double)]) -> some View {
    let shown: Double = weather != nil ? 1 : (scene.clouds ? 1 - k : 0) + ((next ?? scene).clouds ? k : 0)
    // Under the bank nothing drifts: the bank is the weather (SkyLife.tsx).
    let banked = canopyOn(weather)
    let count = weather.map { banked ? min(cloudCount($0.cloud), ${cloudsUnder}) : cloudCount($0.cloud) } ?? 3
    if shown > 0, count > 0, area.width > 0, area.height > 0 {
      let overcast = weather.map { smooth(0.5, 1, $0.cloud) } ?? 0
      let lead = k < 0.5 || fade == nil ? period : fade!.to
      // Under rain, snow or a closed sky, rain cloud in the sky's own greys (SkyLife.tsx driftTones).
      let storm = weather.map { stormLevel($0) } ?? 0
      let top = SKY_TOP[period] ?? SKY_TOP["night"]!
      let look = weather != nil ? stormTones(cloudLook(period, cloudFade(period, fade, lights?.sun.h), overcast: max(overcast, storm)), top.mix(top.sameLightGrey, skyDrain(period, fade, weather)), storm) : cloudLook(scene.clouds ? period : lead, scene.clouds ? fade : nil, overcast: 0)
      let s = area.width / 390
      let t = CGAffineTransform(translationX: area.minX, y: area.minY).scaledBy(x: s, y: s)
      // A cloud fades as it nears the sun or moon (SkyLife.tsx clearOf), so neither is ever behind one.
      let clearOf = { (x: CGFloat, y: CGFloat, cw: CGFloat, ch: CGFloat) -> Double in
        avoid.reduce(1.0) { a, b in
          let lo = area.minX + x * s, hi = area.minX + (x + cw) * s
          let top = area.minY + (y - ch) * s, bottom = area.minY + y * s
          let dx = max(lo - b.x, 0, b.x - hi)
          let dy = max(top - b.y, 0, b.y - bottom)
          let reach = b.reach + 8 * s
          return a * (1 + (smooth(Double(reach), Double(reach + 26 * s), Double(hypot(dx, dy))) - 1) * min(1, b.shown * 3))
        }
      }
      let keepLeft = area.minX > 1
      let keepRight = area.maxX < w - 1
      let placed = Array(cloudSet(0, area.height / s).prefix(count).enumerated())
        .sorted { ($0.element.z, $0.offset) < ($1.element.z, $1.offset) }
        .map { $0.element }
      // Overcast without the bank: the clouds close into a grey ceiling of long low banks along the top (SkyLife.tsx).
      let deck = banked ? 0 : weather.map { smooth(0.7, 1, $0.cloud) } ?? 0
      let ch = area.height / s * CLOUD_DECK_H
      ZStack {
        if deck > 0 {
          ZStack {
            ForEach(CLOUD_DECK.indices, id: \\.self) { i in
              let b = CLOUD_DECK[i]
              let y = ch * 1.15 + CGFloat(i % 2) * ch * 0.08
              let cw = cloudWidth(b.1, ch) * CLOUD_DECK_W
              SkyCloud(x: b.0, y: y, w: cw, h: ch, v: b.1, look: look, alpha: clearOf(b.0, y, cw, ch), t: t)
            }
          }
          .compositingGroup()
          .opacity(look.alpha * deck * 0.9)
        }
        ForEach(placed.indices, id: \\.self) { i in
          let c = placed[i]
          let x0 = keepRight ? min(c.x, 390 - c.w) : c.x
          let x = keepLeft ? max(x0, 0) : x0
          SkyCloud(x: x, y: c.y, w: c.w, h: c.h, v: c.v, look: look, alpha: look.alpha * c.a * clearOf(x, c.y, c.w, c.h), t: t)
        }
      }
      .opacity(shown)
    }
  }

  /// Rain (fine streaks, all slanting the way the wind blows, a far faint layer behind a near clearer
  /// one) or snow (soft flakes of two sizes), as hard as it's coming down, each where it is in its fall:
  /// out of the clouds a little way down \`area\` and gone over its lower part (SkyLife.tsx Falling,
  /// held still).
  private func falling(_ wx: SkyWeather, _ area: CGRect, _ w: CGFloat) -> some View {
    let rain = wx.fall == "rain"
    let windEast = wx.windEast * min(1, wx.wind / 8)
    let top = area.minY + area.height * 0.3
    let span = area.height * 0.7
    let level = wx.fallLevel
    let p = period
    let night = p == "isha" || p == "night" || p == "fajr"
    // Fewer in a smaller sky than Home's.
    let full = rain ? 14 + 50 * level : 12 + 36 * level
    let count = span < 28 ? 0 : min(FALL_DROPS.count, Int((full * Double(min(1, 0.3 + area.width / 390))).rounded()))
    // A slant even in still air, so rain never reads as straight lines; with the wind, its way.
    let slant: CGFloat = abs(windEast) < 0.15 ? 0.1 : CGFloat(max(-0.26, min(0.26, windEast * 0.26)))
    return ZStack {
      ForEach(0..<count, id: \\.self) { i in
        let d = FALL_DROPS[i]
        // Far drops short, thin and faint, near ones longer and clearer, each its own length and
        // opacity (drops.ts rainLook); the far flakes (under a half) small, the near ones bigger.
        let near = d.z >= 0.5
        let z = near ? (d.z - 0.5) * 2 : d.z * 2
        let streak: Double = (${n(RAIN.len[0])} + ${n(RAIN.len[1])} * d.z) * d.l * (${n(RAIN.lenLevel[0])} + ${n(RAIN.lenLevel[1])} * level)
        let flake: Double = near ? 3.8 + 1.2 * z : 2 + 0.6 * z
        // A few of the near flakes are six-point flakes (SkyLife.tsx isFlake), the rest dots.
        let isFlake = !rain && near && Int((d.x * 100).rounded()) % 4 == 1
        let len = CGFloat(rain ? streak : flake) * 0.8 * (isFlake ? 2.6 : 1)
        let wide: CGFloat = rain ? (d.z >= ${n(RAIN.wideFrom)} ? 1.5 : 1) : len
        let rainPeak: Double = min(${n(RAIN.peakMax)}, (${n(RAIN.peak[0])} + ${n(RAIN.peak[1])} * d.z) * d.o * (${n(RAIN.peakLevel[0])} + ${n(RAIN.peakLevel[1])} * level))
        let peak: Double = rain ? rainPeak : (near ? 0.85 : 0.5)
        // All on the wind's slant, the near ones a touch steeper, each a hair off it.
        let tilt: CGFloat = rain ? slant * CGFloat(${n(1 - RAIN.steeper / 2)} + ${n(RAIN.steeper)} * d.z) + CGFloat(d.a) : slant
        let dx: CGFloat = rain ? span * tan(tilt) : CGFloat(windEast * 30)
        let o = d.d < 0.12 ? peak * d.d / 0.12 : d.d <= 0.6 ? peak : peak * (1 - d.d) / 0.4
        let across: CGFloat = CGFloat(d.x) * (area.width + 40) - 20
        let drift: CGFloat = dx * (CGFloat(d.d) - 0.5)
        let cx: CGFloat = area.minX + across + drift
        let cy: CGFloat = top - len / 2 + span * CGFloat(d.d)
        let turn = CGAffineTransform(translationX: cx, y: cy).rotated(by: -tilt)
        let tone: Color = rain ? (night ? (near ? SKY_RAIN_NIGHT : SKY_RAIN_NIGHT_FAR) : (near ? SKY_RAIN_DAY : SKY_RAIN_DAY_FAR)) : (near ? SKY_SNOW : SKY_SNOW_DOT)
        if isFlake {
          flakePath(len / 2.2).applying(turn).stroke(tone, style: StrokeStyle(lineWidth: max(0.8, len * 0.09), lineCap: .round)).opacity(o)
        } else {
          Path(roundedRect: CGRect(x: -wide / 2, y: -len / 2, width: wide, height: len), cornerRadius: wide / 2)
            .applying(turn)
            .fill(tone)
            .opacity(o)
        }
      }
    }
  }

  /// A simple six-point snowflake of radius \`r\` round 0, 0 (SkyLife.tsx FLAKE_PATH): three strokes, a V near each tip.
  private func flakePath(_ r: CGFloat) -> Path {
    var p = Path()
    for i in 0..<6 {
      let a = CGFloat(i) * .pi / 3
      p.move(to: .zero)
      p.addLine(to: CGPoint(x: cos(a) * 0.95 * r, y: sin(a) * 0.95 * r))
      let m = CGPoint(x: cos(a) * 0.55 * r, y: sin(a) * 0.55 * r)
      for side: CGFloat in [1, -1] {
        let b = a + side * .pi / 4
        p.move(to: m)
        p.addLine(to: CGPoint(x: m.x + cos(b) * 0.3 * r, y: m.y + sin(b) * 0.3 * r))
      }
    }
    return p
  }

  /// Fog: a gentle veil over the whole sky, thickening low down, and flat banks low down where Home's lie
  /// in the valleys, each from where it lies to the next with a fainter fringe above it; a little
  /// lighter than Home's, behind the day's prayers.
  private func fog(_ wx: SkyWeather, _ scene: SkyScenePalette, _ next: SkyScenePalette?, _ k: Double, _ w: CGFloat, _ h: CGFloat) -> some View {
    let p = k < 0.5 || fade == nil ? period : fade!.to
    let color = p == "isha" || p == "night" || p == "fajr" ? SKY_FOG_NIGHT : SKY_FOG_DAY
    let s = w / 390
    return ZStack {
      Rectangle().fill(color).opacity(0.08 * wx.fog)
      ForEach(FOG_BANDS.indices, id: \\.self) { i in
        let b = FOG_BANDS[i]
        let y0 = h * b.y / 340
        ForEach(FOG_CAPS.indices, id: \\.self) { j in
          let c = FOG_CAPS[j]
          let x = (c.x + CGFloat((i * 53) % 90) - 45) * s
          Path(roundedRect: CGRect(x: x, y: y0 + c.dy * s, width: c.l * s, height: c.t * s), cornerRadius: c.t * s / 2)
            .fill(color)
            .opacity((c.hi ? SKY_FOG_HIGH : SKY_FOG_LOW) * b.o / 0.5 * wx.fog * 0.85)
        }
      }
    }
  }

  /// Where the sun (kind 0) and moon (1) sit in the open part of the sky (pt): across it by where they are,
  /// up it by how high they've climbed, the sun's halo kept inside it, drawn whole (SkyIllustration.tsx
  /// placeBodies). The moon only once the sun is down.
  /// Without a place, the scene's own sun or moon in the middle. With how far round each the clouds keep
  /// clear, and how much of each shows.
  private func bodyPlaces(_ zone: CGRect, _ w: CGFloat, _ h: CGFloat) -> [(kind: Int, x: CGFloat, y: CGFloat, r: CGFloat, reach: CGFloat, shown: Double)] {
    let z = CGRect(x: zone.minX * w, y: zone.minY * h, width: zone.width * w, height: zone.height * h)
    let sr = max(4, min(11, (z.height / 2 - 2) / SKY_HALO_OUTER))
    let mr = max(6, min(11, z.height / 2 - 2)) * 0.85
    // Kept inside the open sky, clear of the widget's words: low in the sky it fades at the foot of it
    // as it sets and comes up there as it rises.
    let place = { (x: Double, up: Double, r: CGFloat) -> CGPoint in
      CGPoint(
        x: z.minX + r + CGFloat(min(1, max(0, x))) * max(0, z.width - 2 * r),
        y: z.maxY - r - CGFloat(min(1, max(0, up))) * max(0, z.height - 2 * r)
      )
    }
    let R = sr * SKY_HALO_OUTER
    guard let l = lights else {
      let scene = SKY_SCENES[period] ?? SKY_SCENES["night"]!
      let k = fade == nil ? 0 : fade!.k
      let b = (k < 0.5 || fade == nil) ? scene.body : (SKY_SCENES[fade!.to] ?? scene).body
      if case .sun = b { return [(0, z.midX, z.midY, sr, R, 1)] }
      return [(1, z.midX, z.midY, mr, mr * 1.25, 1)]
    }
    let sh = l.sun.h
    let sp = place(l.sun.x, sh, R)
    // The sun fades as it goes down and comes up; the moon comes out as the twilight deepens and fades
    // with the dawn (SkyIllustration.tsx placeBodies).
    let sunShown = smooth(-0.03, 0.05, sh)
    let moonShown = (1 - smooth(-0.14, -0.02, sh)) * smooth(-0.03, 0.05, l.moon.h)
    let mp = place(l.moon.x, l.moon.h, mr)
    var out: [(kind: Int, x: CGFloat, y: CGFloat, r: CGFloat, reach: CGFloat, shown: Double)] = []
    if moonShown > 0 { out.append((1, mp.x, mp.y, mr, mr * 1.25, moonShown)) }
    if sunShown > 0 { out.append((0, sp.x, sp.y, sr, R, sunShown)) }
    return out
  }

  /// The sun and moon where bodyPlaces puts them: the sun in its halo rings, the moon in three tones.
  private func bodies(_ scene: SkyScenePalette, _ next: SkyScenePalette?, _ k: Double, _ zone: CGRect, _ w: CGFloat, _ h: CGFloat) -> some View {
    let moon = SkySceneView(period: period, date: date)
    let places = bodyPlaces(zone, w, h)
    return ZStack {
      ForEach(places.indices, id: \\.self) { i in
        let b = places[i]
        if b.kind == 0 {
          SkySun(x: b.x, y: b.y, r: b.r, look: sunLook(period, fade)).opacity(b.shown)
        } else {
          moon.moonView(b.x, b.y, b.r).opacity(b.shown)
        }
      }
    }
  }
}
`;

const target = path.join(root, 'widgets/SkyScene.swift');
if (process.argv.includes('--check')) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (current.replace(/\r\n/g, '\n') !== swift) {
    console.error('widgets/SkyScene.swift is out of date. Run: node scripts/make-sky-swift.mjs');
    process.exit(1);
  }
  console.log('widgets/SkyScene.swift is up to date.');
} else {
  fs.writeFileSync(target, swift);
  console.log('Wrote widgets/SkyScene.swift');
}
