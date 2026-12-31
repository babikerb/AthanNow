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
const PUFFS = constValue(illustration, 'PUFFS');
const FLECKS = constValue(illustration, 'FLECKS');
const [CROWN] = grab(illustration, /const CROWN = ([\d.]+);/, 'CROWN');
const [SHADE_DEPTH] = grab(illustration, /const SHADE_DEPTH = ([\d.]+);/, 'SHADE_DEPTH');
const [LIT_INSET] = grab(illustration, /const LIT_INSET = ([\d.]+);/, 'LIT_INSET');
const DEPTHS = constValue(illustration, 'DEPTHS');
const CLOUD_SPOTS = constValue(illustration, 'CLOUD_SPOTS');
const DROPS = constValue(life, 'DROPS');
const FOG_BANDS = constValue(life, 'FOG_BANDS', { RIDGE_MID: '', RIDGE_NEAR: '', FRONT: '' });
const [FOG_FRINGE] = grab(life, /const FOG_FRINGE = ([\d.]+);/, 'FOG_FRINGE');
const DECK = constValue(life, 'DECK');
const [DECK_H] = grab(life, /const DECK_H = ([\d.]+);/, 'DECK_H');
const [DECK_W] = grab(life, /const DECK_W = ([\d.]+);/, 'DECK_W');
// cloudLook: how overcast pulls the tones (toward the deck's grey, then out of colour).
const [toShade, toGrey, litFlat, alphaOvercast] = grab(
  illustration,
  /mix\(hex, WEATHER\.cloudShade, ([\d.]+) \* overcast\);\s+return mix\(toward, sameLightGrey\(toward\), ([\d.]+) \* overcast\);[\s\S]*?lit: mix\(heavy\(c\.lit\), body, ([\d.]+) \* overcast\), alpha: Math\.min\(1, c\.alpha \+ ([\d.]+) \* overcast\)/,
  'cloudLook',
);
const { CLOUDS } = mod;
const { WEATHER } = mod;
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
/// The real sun high and low (the midday and sunset suns), and the moon (Isha's).
let SKY_SUN_HIGH = ${hex(SCENES.dhuhr.body.color)}
let SKY_SUN_LOW = ${hex(SCENES.maghrib.body.color)}
let SKY_MOON = ${hex(SCENES.isha.body.color)}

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
  return (max(0.05, (1 + cos(i)) / 2), sin(i) > 0)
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
    if alt < -4 { return ("fajr", nil) }
    if alt < 0 { return across("fajr", "sunrise", alt, -4, 0) }
    if alt < 6 { return ("sunrise", nil) }
    if alt < 12 { return across("sunrise", "dhuhr", alt, 6, 12) }
    return ("dhuhr", nil)
  }
  let day = afterAsr ? "asr" : "dhuhr"
  if alt > 10 { return (day, afterAsr ? nil : toAsr) }
  if alt > 4 { return across(day, "maghrib", alt, 10, 4) }
  if alt > -3 { return ("maghrib", nil) }
  if alt > -10 { return across("maghrib", "isha", alt, -3, -10) }
  return (beforeMidnight ? "isha" : "night", nil)
}

private func smooth(_ a: Double, _ b: Double, _ v: Double) -> Double {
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
let SKY_FOG_DAY = ${hex(WEATHER.fog.day)}
let SKY_FOG_NIGHT = ${hex(WEATHER.fog.night)}
let SKY_RAIN_DAY = ${hex(WEATHER.rain.day)}
let SKY_RAIN_NIGHT = ${hex(WEATHER.rain.night)}
let SKY_SNOW = ${hex(WEATHER.snow)}
let SKY_STAR = ${hex(WEATHER.star)}

/// Clouds in three flat tones for each sky (palettes.ts CLOUDS): the shaded base, the body and the lit
/// crown; how solid they are, and which side the light comes from (-1 left, 0 overhead, 1 right).
private let CLOUD_TONES: [String: (shade: SkyRGB, body: SkyRGB, lit: SkyRGB, alpha: Double, side: Double)] = [
${Object.entries(CLOUDS).map(([k, c]) => `  "${k}": (shade: ${rgbHex(c.shade)}, body: ${rgbHex(c.body)}, lit: ${rgbHex(c.lit)}, alpha: ${n(c.alpha)}, side: ${n(c.side)}),`).join('\n')}
]

/// Cumulus shapes: lobes heaped on a flat base, as (across, as a share of the length; centre above the
/// base and radius, as shares of the height). A heap, a long low bank, a tower.
private let CLOUD_PUFFS: [[(CGFloat, CGFloat, CGFloat)]] = [
${PUFFS.map((v) => `  [${v.map(([a, b, c]) => `(${n(a)}, ${n(b)}, ${n(c)})`).join(', ')}],`).join('\n')}
]

/// Wisps broken off at altitude beside each shape: (across and up; length and thickness, as shares of
/// the height).
private let CLOUD_FLECKS: [[(CGFloat, CGFloat, CGFloat, CGFloat)]] = [
${FLECKS.map((v) => `  [${v.map(([a, b, c, d]) => `(${n(a)}, ${n(b)}, ${n(c)}, ${n(d)})`).join(', ')}],`).join('\n')}
]
/// Lobes reaching this high make the lit crown; the shade shows this far under the body; the lit edge
/// on a crown lobe is this thick (share of the lobe).
private let CLOUD_CROWN: CGFloat = ${n(CROWN)}
private let CLOUD_SHADE_DEPTH: CGFloat = ${n(SHADE_DEPTH)}
private let CLOUD_LIT_INSET: CGFloat = ${n(LIT_INSET)}

/// Three depths: far clouds small, faint and high; near ones big and solid. Each as tall as \`h\`, or
/// \`k\` of the open sky where that is smaller.
private let CLOUD_DEPTHS: [(h: CGFloat, k: CGFloat, a: Double)] = [
${DEPTHS.map((d) => `  (h: ${n(d.h)}, k: ${n(d.k)}, a: ${n(d.a)}),`).join('\n')}
]

/// In the order they gather as the sky clouds over: x (scene units), how far down the cloud band
/// (0 top, 1 bottom), length against height, depth (0 far, 2 near) and shape.
private let CLOUD_SPOTS: [(x: CGFloat, f: CGFloat, w: CGFloat, z: Int, v: Int)] = [
${CLOUD_SPOTS.map((c) => `  (x: ${n(c.x)}, f: ${n(c.f)}, w: ${n(c.w)}, z: ${c.z}, v: ${c.v}),`).join('\n')}
]

/// Overcast's ceiling (SkyLife.tsx CloudDeck): long low banks end to end along the top of the open sky,
/// (x, scene units; shape), as tall as this share of it and this much longer than tall.
private let CLOUD_DECK: [(CGFloat, Int)] = [${DECK.map(([x, v]) => `(${n(x)}, ${v})`).join(', ')}]
private let CLOUD_DECK_H: CGFloat = ${n(DECK_H)}
private let CLOUD_DECK_W: CGFloat = ${n(DECK_W)}

/// Each drop or flake: where across it falls, how quick, where in its fall it is, how near.
private let FALL_DROPS: [(x: Double, t: Double, d: Double, z: Double)] = [
${DROPS.map((p) => `  (x: ${n(p.x)}, t: ${n(p.t)}, d: ${n(p.d)}, z: ${n(p.z)}),`).join('\n')}
]

/// Fog's banks in the valleys (scene units of the 340 tall scene): where each lies from, and how thick.
/// No hills here, so each is a flat band down to the next; its fringe reaches this far above it.
private let FOG_BANDS: [(y: CGFloat, o: Double)] = [
${FOG_BANDS.map((b) => `  (y: ${n(b.y)}, o: ${n(b.o)}),`).join('\n')}
]
private let FOG_FRINGE: CGFloat = ${n(FOG_FRINGE)}

/// A cloud's three tones for this sky, how solid it is and which side its light comes from.
struct SkyCloudLook {
  let shade: SkyRGB
  let body: SkyRGB
  let lit: SkyRGB
  let alpha: Double
  let side: Double
}

/// A cloud's look for this sky (SkyIllustration.tsx cloudLook): heavier skies carry heavier clouds,
/// greyer, flatter lit, more solid, until overcast is one grey deck.
func cloudLook(_ period: String, _ fade: SkyFade?, overcast: Double) -> SkyCloudLook {
  func look(_ p: String) -> SkyCloudLook {
    let c = CLOUD_TONES[p] ?? CLOUD_TONES["dhuhr"]!
    func heavy(_ v: SkyRGB) -> SkyRGB {
      let toward = v.mix(SKY_CLOUD_SHADE, ${n(toShade)} * overcast)
      return toward.mix(toward.sameLightGrey, ${n(toGrey)} * overcast)
    }
    let body = heavy(c.body)
    return SkyCloudLook(shade: heavy(c.shade), body: body, lit: heavy(c.lit).mix(body, ${n(litFlat)} * overcast), alpha: min(1, c.alpha + ${n(alphaOvercast)} * overcast), side: c.side * (1 - overcast))
  }
  let a = look(period)
  guard let fade else { return a }
  let b = look(fade.to)
  let k = fade.k
  return SkyCloudLook(shade: a.shade.mix(b.shade, k), body: a.body.mix(b.body, k), lit: a.lit.mix(b.lit, k), alpha: a.alpha + (b.alpha - a.alpha) * k, side: a.side + (b.side - a.side) * k)
}

/// How many clouds for this much cover (SkyLife.tsx): more, and nearer ones, as the sky fills.
func cloudCount(_ cover: Double) -> Int {
  cover < 0.12 ? 0 : cover < 0.35 ? 2 : cover < 0.6 ? 4 : cover < 0.85 ? 5 : 7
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
/// upper part, never down where the words are.
func cloudSet(_ zTop: CGFloat, _ zH: CGFloat) -> [SkyCloudPlace] {
  let band = zH * 0.62
  return CLOUD_SPOTS.map { c -> SkyCloudPlace in
    let t = CLOUD_DEPTHS[c.z]
    let h = max(8, min(t.h, zH * t.k))
    let top = zTop + h
    return SkyCloudPlace(x: c.x, y: top + c.f * max(0, band - h), w: h * c.w, h: h, a: t.a, z: c.z, v: c.v)
  }
}

/// A capsule from x0 to x1, its bottom on y, \`t\` tall.
private func cloudCapsule(_ x0: CGFloat, _ x1: CGFloat, _ y: CGFloat, _ t: CGFloat) -> Path {
  Path(roundedRect: CGRect(x: x0, y: y - t, width: max(0, x1 - x0), height: t), cornerRadius: t / 2)
}

private func cloudCircle(_ cx: CGFloat, _ cy: CGFloat, _ r: CGFloat) -> Path {
  Path(ellipseIn: CGRect(x: cx - r, y: cy - r, width: r * 2, height: r * 2))
}

/// A cloud's three tones as parts (SkyIllustration.tsx cloudShapes): the whole silhouette in shade;
/// the crown's lobes in light; the body over them, the silhouette raised off the base so the shade
/// shows along the underside, each crown lobe drawn back from the light so a lit edge is left on its
/// sunward side; and the wisps.
private func cloudShapes(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ v: Int, _ side: Double) -> (shade: [Path], lit: [Path], body: [Path], wisps: [Path]) {
  let lobes = CLOUD_PUFFS[v % CLOUD_PUFFS.count]
  let t = h * 0.3
  let d = h * CLOUD_SHADE_DEPTH
  let first = lobes.first!.0
  let last = lobes.last!.0
  let sd = CGFloat(side)
  let len = (sd * 0.6 * sd * 0.6 + 1).squareRoot()
  let ux = sd * 0.6 / len
  let uy = 1 / len
  func crown(_ l: (CGFloat, CGFloat, CGFloat)) -> Bool { l.1 + l.2 >= CLOUD_CROWN }
  func lobe(_ l: (CGFloat, CGFloat, CGFloat), _ dx: CGFloat = 0, _ dy: CGFloat = 0, _ shrink: CGFloat = 0) -> Path {
    cloudCircle(x + l.0 * w + dx, y - l.1 * h + dy, l.2 * h - shrink)
  }
  // The inside, through every lobe's centre down to the base, so the lobes read as one mass.
  func core(_ dy: CGFloat) -> Path {
    Path { p in
      p.move(to: CGPoint(x: x + first * w, y: y + dy))
      for l in lobes { p.addLine(to: CGPoint(x: x + l.0 * w, y: y - l.1 * h + dy)) }
      p.addLine(to: CGPoint(x: x + last * w, y: y + dy))
      p.closeSubpath()
    }
  }
  let shade = [cloudCapsule(x + w * 0.06, x + w * 0.94, y, t), core(0)] + lobes.map { lobe($0) }
  let lit = lobes.filter(crown).map { lobe($0, 0, -d) }
  let body = [cloudCapsule(x + w * 0.1, x + w * 0.9, y - d, t), core(-d)] + lobes.map { l -> Path in
    if !crown(l) { return lobe(l, 0, -d) }
    let e = l.2 * h * CLOUD_LIT_INSET
    return lobe(l, -ux * e, uy * e - d, e)
  }
  let wisps = CLOUD_FLECKS[v % CLOUD_FLECKS.count].flatMap { f -> [Path] in
    let cx = x + f.0 * w
    let by = y - f.1 * h - d
    return [cloudCapsule(cx - f.2 * h / 2, cx + f.2 * h / 2, by, f.3 * h), cloudCircle(cx - f.2 * h * 0.08, by - f.3 * h * 0.9, f.3 * h * 0.95)]
  }
  return (shade, lit, body, wisps)
}

/// Parts filled solid and flattened into one layer, so where they overlap never darkens.
private func solid(_ parts: [Path], _ t: CGAffineTransform, _ color: Color) -> some View {
  ZStack {
    ForEach(parts.indices, id: \\.self) { i in
      parts[i].applying(t).fill(color)
    }
  }
  .compositingGroup()
}

/// One cloud as Home draws it, in three flat tones laid down as one (so the shade never shows through
/// the body): a shaded base, the body, and its crown lit from the side the light comes from, with a
/// few wisps at altitude. (x, y) is the left end of its base, in scene units drawn through \`t\`.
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
    let c = cloudShapes(x, y, w, h, v, look.side)
    ZStack {
      solid(c.shade, t, look.shade.color)
      solid(c.lit, t, look.lit.color)
      solid(c.body, t, look.body.color)
      solid(c.wisps, t, look.body.color)
    }
    .compositingGroup()
    .opacity(alpha)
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
          SkyCloud(x: 52, y: 160, w: 96, h: 30, look: look, alpha: look.alpha, t: t)
          SkyCloud(x: 244, y: 182, w: 92, h: 22, v: 1, look: look, alpha: look.alpha * 0.8, t: t)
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
        Path(ellipseIn: CGRect(x: st.0 - st.2, y: st.1 - st.2, width: st.2 * 2, height: st.2 * 2))
          .applying(t)
          .fill(SKY_STAR.opacity(st.3 * scene.starOpacity))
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
    let low = 1 - smooth(0.05, 0.4, l.sun.h)
    let sr = fit(17)
    let sp = place(l.sun, sr)
    let mr = fit(13)
    let mp = place(l.moon, mr)
    ZStack {
      if moonShown > 0 {
        moonShape(mp.x, mp.y, mr).applying(t).fill(SKY_MOON).opacity(moonShown)
      }
      if sunShown > 0 {
        ZStack {
          Path(ellipseIn: CGRect(x: sp.x - sr, y: sp.y - sr, width: sr * 2, height: sr * 2)).applying(t).fill(SKY_SUN_HIGH)
          Path(ellipseIn: CGRect(x: sp.x - sr, y: sp.y - sr, width: sr * 2, height: sr * 2)).applying(t).fill(SKY_SUN_LOW).opacity(low)
        }
        .opacity(sunShown)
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
    case let .sun(x, y, r, color):
      Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)).applying(t).fill(color)
    case let .crescent(x, y, r, color, _):
      moonShape(x, y, r).applying(t).fill(color)
    }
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
      let grey = weather.map { min(0.7, smooth(0.45, 1, $0.cloud) * 0.6 + $0.fog * 0.35) } ?? 0
      let clear = weather.map { max(0, 1 - $0.cloud * 1.1 - $0.fog) } ?? 1
      let veil = weather.map { max(0.12, 1 - 0.85 * smooth(0.55, 1, $0.cloud) - 0.5 * $0.fog) } ?? 1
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
        if clear > 0 {
          stars(scene, w, h).opacity((1 - k) * clear)
          if let next { stars(next, w, h).opacity(k * clear) }
        }
        if let band = cloudBand {
          let area = CGRect(x: band.minX * w, y: band.minY * h, width: band.width * w, height: band.height * h)
          // Rain and snow come down out of the clouds (behind them) and are gone before the words.
          if let wx = weather, wx.fall == "rain" || wx.fall == "snow" { falling(wx, area, w) }
          clouds(scene, next, k, area, w)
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
    let shown: [Int] = (0..<scene.stars).filter { i in
      let p = starPoint(STAR_FIELD[i], w, h)
      return areas.contains { $0.contains(p) }
    }
    return ZStack {
      ForEach(shown, id: \\.self) { i in
        let st = STAR_FIELD[i]
        let p = starPoint(st, w, h)
        let r = st.2 * 0.8
        Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
          .fill(SKY_STAR.opacity(st.3 * scene.starOpacity))
      }
    }
  }

  /// Home's clouds laid out across \`area\` as across Home's open sky (390 scene units wide), far to near
  /// so nearer ones pass in front: as many as the cover calls for, by day or night, greyer toward
  /// overcast; without the weather, the scene's own three by day. A cloud is kept inside an edge of
  /// the area that isn't the widget's own edge, so none strays over the words beside it.
  @ViewBuilder
  private func clouds(_ scene: SkyScenePalette, _ next: SkyScenePalette?, _ k: Double, _ area: CGRect, _ w: CGFloat) -> some View {
    let shown: Double = weather != nil ? 1 : (scene.clouds ? 1 - k : 0) + ((next ?? scene).clouds ? k : 0)
    let count = weather.map { cloudCount($0.cloud) } ?? 3
    if shown > 0, count > 0, area.width > 0, area.height > 0 {
      let overcast = weather.map { smooth(0.5, 1, $0.cloud) } ?? 0
      let lead = k < 0.5 || fade == nil ? period : fade!.to
      let look = weather != nil ? cloudLook(period, fade, overcast: overcast) : cloudLook(scene.clouds ? period : lead, scene.clouds ? fade : nil, overcast: 0)
      let s = area.width / 390
      let t = CGAffineTransform(translationX: area.minX, y: area.minY).scaledBy(x: s, y: s)
      let keepLeft = area.minX > 1
      let keepRight = area.maxX < w - 1
      let placed = Array(cloudSet(0, area.height / s).prefix(count).enumerated())
        .sorted { ($0.element.z, $0.offset) < ($1.element.z, $1.offset) }
        .map { $0.element }
      // Overcast: the clouds close into a grey ceiling of long low banks along the top (SkyLife.tsx).
      let deck = weather.map { smooth(0.7, 1, $0.cloud) } ?? 0
      let ch = area.height / s * CLOUD_DECK_H
      ZStack {
        if deck > 0 {
          ZStack {
            ForEach(CLOUD_DECK.indices, id: \\.self) { i in
              let b = CLOUD_DECK[i]
              SkyCloud(x: b.0, y: ch * 1.15 + CGFloat(i % 2) * ch * 0.08, w: ch * CLOUD_DECK_W, h: ch, v: b.1, look: look, alpha: 1, t: t)
            }
          }
          .compositingGroup()
          .opacity(look.alpha * deck * 0.9)
        }
        ForEach(placed.indices, id: \\.self) { i in
          let c = placed[i]
          let x0 = keepRight ? min(c.x, 390 - c.w) : c.x
          let x = keepLeft ? max(x0, 0) : x0
          SkyCloud(x: x, y: c.y, w: c.w, h: c.h, v: c.v, look: look, alpha: look.alpha * c.a, t: t)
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
    let slant: CGFloat = abs(windEast) < 0.15 ? 0.14 : CGFloat(max(-0.42, min(0.42, windEast * 0.42)))
    return ZStack {
      ForEach(0..<count, id: \\.self) { i in
        let d = FALL_DROPS[i]
        // The far layer (under a half) small, faint and slow; the near one longer and clearer.
        let near = d.z >= 0.5
        let z = near ? (d.z - 0.5) * 2 : d.z * 2
        let streak: Double = (near ? 13 + 8 * z : 7 + 4 * z) * (0.8 + 0.45 * level)
        let flake: Double = near ? 3.8 + 1.2 * z : 2 + 0.6 * z
        let len = CGFloat(rain ? streak : flake) * 0.8
        let wide: CGFloat = rain ? (near ? 1.5 : 1) : len
        let rainPeak: Double = near ? 0.36 + 0.24 * level : 0.2 + 0.12 * level
        let peak: Double = rain ? rainPeak : (near ? 0.85 : 0.5)
        let dx: CGFloat = rain ? span * tan(slant) : CGFloat(windEast * 30)
        let o = d.d < 0.12 ? peak * d.d / 0.12 : d.d <= 0.6 ? peak : peak * (1 - d.d) / 0.4
        let across: CGFloat = CGFloat(d.x) * (area.width + 40) - 20
        let drift: CGFloat = dx * (CGFloat(d.d) - 0.5)
        let cx: CGFloat = area.minX + across + drift
        let cy: CGFloat = top - len / 2 + span * CGFloat(d.d)
        let turn = CGAffineTransform(translationX: cx, y: cy).rotated(by: -slant)
        Path(roundedRect: CGRect(x: -wide / 2, y: -len / 2, width: wide, height: len), cornerRadius: wide / 2)
          .applying(turn)
          .fill(rain ? (night ? SKY_RAIN_NIGHT : SKY_RAIN_DAY) : SKY_SNOW)
          .opacity(o)
      }
    }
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
      LinearGradient(colors: [color.opacity(0), color], startPoint: UnitPoint(x: 0.5, y: 0.45), endPoint: .bottom).opacity(0.22 * wx.fog)
      ForEach(FOG_BANDS.indices, id: \\.self) { i in
        let b = FOG_BANDS[i]
        let y0 = h * b.y / 340
        let y1 = i + 1 < FOG_BANDS.count ? h * FOG_BANDS[i + 1].y / 340 : h
        let fringe = FOG_FRINGE * s
        Path(CGRect(x: 0, y: y0 - fringe, width: w, height: max(0, y1 - y0 + fringe))).fill(color).opacity(b.o * 0.3 * wx.fog)
        Path(CGRect(x: 0, y: y0, width: w, height: max(0, y1 - y0))).fill(color).opacity(b.o * 0.4 * wx.fog)
      }
    }
  }

  /// The real sun and moon in the open part of the sky: across it by where they are, up it by how high
  /// they've climbed; the moon only once the sun is down, the sun warmer as it gets low. Without a
  /// place, the scene's own sun or moon in the middle of it.
  @ViewBuilder
  private func bodies(_ scene: SkyScenePalette, _ next: SkyScenePalette?, _ k: Double, _ zone: CGRect, _ w: CGFloat, _ h: CGFloat) -> some View {
    let z = CGRect(x: zone.minX * w, y: zone.minY * h, width: zone.width * w, height: zone.height * h)
    let r = max(6, min(11, z.height / 2 - 2))
    let place = { (x: Double, up: Double) -> CGPoint in
      CGPoint(
        x: z.minX + r + CGFloat(min(1, max(0, x))) * max(0, z.width - 2 * r),
        y: z.maxY - r - CGFloat(min(1, max(0, up))) * max(0, z.height - 2 * r)
      )
    }
    let moon = SkySceneView(period: period, date: date)
    if let l = lights {
      let sunShown = smooth(-0.03, 0.01, l.sun.h)
      let moonShown = (1 - smooth(-0.08, -0.04, l.sun.h)) * smooth(-0.03, 0.01, l.moon.h)
      let low = 1 - smooth(0.05, 0.4, l.sun.h)
      let sp = place(l.sun.x, l.sun.h)
      let mp = place(l.moon.x, l.moon.h)
      ZStack {
        if moonShown > 0 {
          moon.moonShape(mp.x, mp.y, r * 0.85).fill(SKY_MOON).opacity(moonShown)
        }
        if sunShown > 0 {
          ZStack {
            Path(ellipseIn: CGRect(x: sp.x - r, y: sp.y - r, width: r * 2, height: r * 2)).fill(SKY_SUN_HIGH)
            Path(ellipseIn: CGRect(x: sp.x - r, y: sp.y - r, width: r * 2, height: r * 2)).fill(SKY_SUN_LOW).opacity(low)
          }
          .opacity(sunShown)
        }
      }
    } else {
      let b = (k < 0.5 || next == nil) ? scene.body : next!.body
      switch b {
      case let .sun(_, _, _, color):
        Path(ellipseIn: CGRect(x: z.midX - r, y: z.midY - r, width: r * 2, height: r * 2)).fill(color)
      case let .crescent(_, _, _, color, _):
        moon.moonShape(z.midX, z.midY, r * 0.85).fill(color)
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
