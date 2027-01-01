import { controlTokens, spacingTokens as space, typeTokens } from '../design/tokens.generated';

/**
 * Past this text size Home and Qibla may scroll (the accessibility sizes); up to it they are one
 * fixed screen that fits every iPhone, 320 to 430 points across and 568 to 932 tall.
 */
export const FIXED_MAX_SCALE = 1.35;

const TOUCH = controlTokens.touch;
const line = (v: keyof typeof typeTokens.scale) => typeTokens.scale[v].line;
/** The Arabic name beside each prayer sets the row's least height. */
const ARABIC_LINE = typeTokens.arabic.caption.line;
const HERO_LINE = line('hero');
/** The display face is capped at 1.3 (design/Text). */
const DISPLAY_CAP = 1.3;

export type HomeFitInput = {
  winH: number;
  fontScale: number;
  insetTop: number;
  /** The tab bar's measured height (the home indicator included). */
  tabBarHeight: number;
  /** The day and the Hijri date one under the other. */
  stackDates: boolean;
  /** The trust line under the dates (the stand-in city, athans off). */
  trustLine: boolean;
};

export type HomeFit = {
  /** Only at the accessibility text sizes, and only when even the tightest step can't fit. */
  scroll: boolean;
  /** How far Home's words grow with Dynamic Type (their maxFontSizeMultiplier). */
  textCap: number;
  /** The text scale the layout was worked out at: min(fontScale, textCap). */
  fs: number;
  topPad: number;
  topGap: number;
  zoneMin: number;
  /** The hero's size against its token, for the shortest phones. */
  heroScale: number;
  listTop: number;
  rowMin: number;
  thirdsMin: number;
  spreadMin: number;
  ayahPad: number;
  /** Rows in the larger type, when there's room to spare. */
  roomy: boolean;
  /** The height the page needs at this step. */
  needs: number;
};

type Step = Omit<HomeFit, 'scroll' | 'textCap' | 'fs' | 'roomy' | 'needs' | 'rowMin' | 'thirdsMin'> & {
  row: (fs: number) => number;
  thirds: (fs: number) => number;
};

// The page compresses in a fixed order, every gap on the 4 point grid: row height, then the open sky,
// then the gaps and the hero's size. The ayah of the day always ends lg above the tab bar.
const STEPS: Step[] = [
  { topPad: space.sm, topGap: space.md, zoneMin: 72, heroScale: 1, listTop: space.lg, spreadMin: space.lg, ayahPad: space.md, row: (f) => Math.max(TOUCH, 24 * f + space.lg), thirds: (f) => Math.max(TOUCH, line('footnote') * f) },
  { topPad: space.sm, topGap: space.md, zoneMin: 72, heroScale: 1, listTop: space.lg, spreadMin: space.lg, ayahPad: space.md, row: (f) => Math.max(36, 24 * f + space.sm), thirds: (f) => Math.max(36, line('footnote') * f + space.md) },
  { topPad: space.sm, topGap: space.md, zoneMin: 36, heroScale: 1, listTop: space.lg, spreadMin: space.lg, ayahPad: space.md, row: (f) => Math.max(36, 24 * f + space.sm), thirds: (f) => Math.max(36, line('footnote') * f + space.md) },
  { topPad: space.sm, topGap: space.md, zoneMin: space.xxl, heroScale: 1, listTop: space.md, spreadMin: space.md, ayahPad: space.md, row: (f) => ARABIC_LINE * f + space.sm, thirds: (f) => line('footnote') * f + space.md },
  { topPad: space.sm, topGap: space.sm, zoneMin: space.lg, heroScale: 0.8, listTop: space.sm, spreadMin: space.sm, ayahPad: space.md, row: (f) => ARABIC_LINE * f + space.xs, thirds: (f) => line('footnote') * f + space.sm },
  { topPad: space.xs, topGap: space.sm, zoneMin: space.sm, heroScale: 0.65, listTop: space.sm, spreadMin: space.xs, ayahPad: space.sm, row: (f) => ARABIC_LINE * f + space.xs, thirds: (f) => line('footnote') * f + space.sm },
];

function needs(s: Step, fs: number, i: HomeFitInput, row = s.row(fs)): number {
  const dates = i.stackDates ? 2 * line('footnote') * fs + space.xxs : line('footnote') * fs;
  const trust = i.trustLine ? s.topGap + line('footnote') * fs : 0;
  const top = i.insetTop + s.topPad + TOUCH + s.topGap + dates + trust;
  const hero = HERO_LINE * s.heroScale * Math.min(fs, DISPLAY_CAP) + line('title3') * fs;
  const list = s.listTop + 6 * row + s.thirds(fs);
  const ayah = Math.max(TOUCH + space.md, 2 * s.ayahPad + (line('caption') + line('headline')) * fs + space.xxs);
  return top + s.zoneMin + hero + list + s.spreadMin + ayah + i.tabBarHeight + space.lg;
}

const fit = (s: Step, fs: number, textCap: number, i: HomeFitInput, scroll = false): HomeFit => {
  const base = needs(s, fs, i);
  // With room to spare on the roomiest step, the rows grow to 56 points and their type a step.
  const spare = s === STEPS[0] ? Math.max(0, i.winH - base) : 0;
  const rowMin = s === STEPS[0] ? Math.min(space.huge + space.sm, s.row(fs) + (spare * 0.6) / 6) : s.row(fs);
  const { row: _row, thirds, ...rest } = s;
  return { ...rest, scroll, textCap, fs, rowMin, thirdsMin: thirds(fs), roomy: rowMin >= space.huge, needs: needs(s, fs, i, rowMin) };
};

/**
 * Home's layout for a screen and a text size: the first step that fits, then (on the shortest phones at
 * the larger text sizes) the words held a little nearer the standard size until the page fits. It
 * scrolls only past FIXED_MAX_SCALE.
 */
export function homeFit(i: HomeFitInput): HomeFit {
  const large = i.fontScale > FIXED_MAX_SCALE;
  const cap = large ? 3 : FIXED_MAX_SCALE;
  const fs = Math.max(1, Math.min(i.fontScale, cap));
  // The accessibility sizes: the page scrolls over the skyline, as before.
  if (large) return fit(STEPS[1], fs, cap, i, true);
  for (const s of STEPS) if (needs(s, fs, i) <= i.winH) return fit(s, fs, cap, i);
  const tight = STEPS[STEPS.length - 1];
  // Fixed sizes: the words grow less, never below the standard size, until the page fits.
  if (needs(tight, 1, i) <= i.winH) {
    let lo = 1;
    let hi = fs;
    for (let n = 0; n < 12; n++) {
      const mid = (lo + hi) / 2;
      if (needs(tight, mid, i) <= i.winH) lo = mid;
      else hi = mid;
    }
    return fit(tight, lo, lo, i);
  }
  // A page no iPhone has (shorter than 568 points): scrolling rather than cut off.
  return fit(tight, 1, 1, i, true);
}
