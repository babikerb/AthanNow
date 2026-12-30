# BRAND.md — MyDeen (AthanNow)

**Thesis:** *A quiet room at dusk.* Ink-dark surfaces tinted toward the sky's own violet ink step up tonally, one soft lavender light marks what matters, and the sky does the talking.

**Personality:** reverent, calm, precise, warm, unhurried.
**Source of truth:** every value below lives in `design/tokens.json`; `node scripts/sync-tokens.mjs` checks the rules here (contrast, surface steps, sky guard-rails) and generates `src/design/tokens.generated.ts`, `widgets/DesignTokens.swift` and `modules/quran-reader/ios/Theme.swift`. If this file and the tokens disagree, the tokens win.

## 1. Palette (contrast ratios computed by the token validator; all body text at least 4.5:1 on the surfaces it is allowed on)
### Dark (default, priority)
The surfaces share the hue the sky ramps settle into at their foot (OKLCH h 300), so Home's sky, Qibla and every other tab read as one room at dusk.
| Token | Hex | Notes |
|---|---|---|
| `bg` | `#15101D` | near-black violet ink, the sky's bottom stop; never "purple UI" |
| `surface1` | `#1D1827` | grouped list rows, cards |
| `surface2` | `#272132` | raised: sheets, inputs, pressed rows |
| `surface3` | `#312A3E` | highest: popovers, selected control |
| `hairline` | `#FFFFFF14` (white 8%) | dividers at `StyleSheet.hairlineWidth`; never a solid grey border |
| `text` | `#F3EEE2` | 16.1:1 on bg, 11.9:1 on surface3. Never `#FFFFFF`. |
| `textSecondary` | `#A7AEBA` | 8.4:1 on bg, 6.1:1 on surface3 |
| `textTertiary` | `#99A0AC` | 7.1:1 on bg, 6.6:1 on surface1. **Only on bg/surface1, never over the sky** (sky screens use `skyTextSecondary`). |
| `glyphQuiet` | `#70767F` | **chevrons and decorative dividers only** (4.1:1 on bg, 3.8:1 on surface1; meets 3:1 non-text). Disabled controls use `textTertiary`. |
| `accent` / `accentText` | `#C9C0F7` | soft lavender, 11.0:1 on bg; `onAccent` `#080F1D` on it 11.3:1 |
| `accentSoft` | accent at 14% | selected wash on surfaces (lists, segments), never decoration |
| `skyText` / `skyTextSecondary` | `#F2EDF6` / at 82% | text on the always-night sky, validated against every stage with its scrim |
| `skyFill` / `skyHairline` / `skyWash` | sky text at 10% / 16% / 8% | translucent fills on the sky (location control, current-prayer box) |
| `success` `#7FB89A`, `warning` `#D9A25E`, `danger` `#E08A8A`, `info` `#7FA7C7` | | desaturated; at least 5.3:1 on every dark surface |

### Light (secondary, warm paper)
bg `#F4EDDC`, surface1 `#FAF5E9`, surface2 `#EAE2CF`, surface3 `#DFD5BF`, hairline ink at 11%, text `#2B251C` (13.0:1 on bg), secondary `#5C5345` (6.5:1), tertiary `#655C4D` (5.6:1), glyphQuiet `#8A8170`. Accent `#5B4FB0` (fills, `onAccent` white 6.6:1), accent text `#4A3F9A` (7.3:1 on bg): the same lavender family as dark, deepened. Semantic: success `#2F7050`, warning `#7E5410`, danger `#A33F3F`, info `#3B6584`, each at least 4.5:1 on bg, surface1 and surface2.

### Surface step rule (verified in OKLab)
bg L .186, surface1 .222, surface2 .262, surface3 .302 (steps .036 / .040 / .040), hue 299 to 302, chroma .027 / .030 / .032 / .037. Rule: adjacent dark surface steps differ by at least 0.028 L, every dark surface is either near neutral (C at most .015) or tinted cool (h 240 to 305), and chroma stays at or under .045, so it reads as ink, not a "purple theme". Rows are separated by the tonal step and the hairline.

### Accent budget (enforceable)
Accent may appear as (a) **one** filled or large element per screen: the primary button; (b) small state markers: active tab tint, selected check, toggle on, Qibla aligned. Prayer lists carry no accent: the current prayer sits in a soft box. No progress bars anywhere. Never on body text, decorative icons, borders or card backgrounds.

### Increase Contrast
Hairline to 18% (dark) / 22% (light); secondary, tertiary and quiet glyphs step one tone toward the text colour; accent unchanged. Generated as the `darkHC` / `lightHC` variants.

### Always-night surfaces
Home and Qibla always show the night sky (the same drawing, `src/components/sky/`, and the same ramps in the widgets) and use the sky-text tokens.

### The Quran reader
Its pages come from `palette.page` (white, cream, charcoal, dusk, midnight: background, ink, accent, recited) and, where the app sends no colours, the reader's own `palette.reader.pages` (night, charcoal, sepia, paper, with standard, soft and warm text tones). Recited words take the accent family (`#C9C0F7` on dark pages, `#4A3F9A` on light ones); every tone of text and the recited colour hold 4.5:1 on their page, tajweed colours 3:1. The listening capsule shows the reciter is heard with five short rounded bars in the page's ink that rise with the voice (resting as dots, standing still where motion is reduced): no glow, no blur, no gradient.

## 2. Typography
**One family:** the **system face** (SF Pro) for everything in English, display and hero numerals included (`type.families.display` and `text` are both `System`). **KFGQPC Hafs**, the mushaf's own face, for all Arabic (`arabicStyle(...)` in React Native, `Theme.Arabic` in SwiftUI).
**Scale** (pt size / line / tracking, weight): caption2 11/14/+0.2 600, caption 12/16/+0.2 500, footnote 13/18 500, subhead 15/20 500, body 17/24 400, bodyEmph 17/24 600, headline 17/22 600, title3 20/26/-0.2 600, title2 24/30/-0.4 700, title1 34/41/+0.4 700, display 40/44/-1.0 600, hero 64/68/-2.0 600 (countdown only).
Arabic sizes (size / line): caption 16/26, small 20/36, name 22/40, ayah 24/46, ayahLarge 26/50.
Rules: **tabular numerals** for every time, countdown and count; labels may be uppercase +0.8 at caption2/footnote only (prose is sentence case); all text scales with Dynamic Type, except documented fixed-budget zones on Home which cap at 1.3.

## 3. Spacing, radii, surfaces
4-pt grid: 2 4 8 12 16 20 24 32 48 64 (`xxs` to `giant`). Screen gutter 20 (16 on SE width). 
Radii (all `borderCurve: 'continuous'`): chip/control/button 12 · row group/card 20 · feature card 24 · sheet 32 (top) · pill = full. Radii vary by role — no one-size card.
**Surface model:** depth = tonal step bg → s1 → s2 → s3 + a hairline (`StyleSheet.hairlineWidth`), never a 1 point border round a container. **No drop shadows** except the unavoidable system shadow of native sheets. Inset-grouped lists on s1; sheets on s2; selected/pressed on s3 or accentSoft. Blur only for: tab bar and sheets over the sky.

## 4. Iconography (SF Symbols via expo-symbols)
One weight (**regular**; **semibold** for active tab), `hierarchical` rendering for informational glyphs, `palette` (accent+secondary) only for the single key icon per screen. Fill variant = active/selected. Tint from tokens only. No emoji, no custom SVG icons except the existing celestial art and the Qibla instrument. Tabs: Home `house` (fill active), Explore, Quran and Qibla (template images in `assets/`), Settings `gearshape` (fill active), Search `magnifyingglass`. The Calendar is a sheet opened from Home's month capsule, not a tab.

## 5. Tab bar (justification)
Each tab is a distinct daily-use destination (prayer, explore, Quran, direction, setup, search); the month's times open from Home. Native UITabBar retained (see Standing decisions); styled: tint = accent, unselected = textSecondary, bar background tinted toward bg, hairline top edge; selection haptic.

## 6. Motion
- Springs for state: `snappy {damping 22, stiffness 260, mass 1}`, `gentle {damping 26, stiffness 140}`; press-scale 0.97 on controls, 0.985 on rows, 120 ms.
- Durations: micro 120 · standard 240 · emphasis 420 · **sky crossfade 4 s** ease-in-out (stage boundary only).
- Entering: opacity + 8pt rise, staggered 40 ms, max 6 items; first launch, onboarding steps and sheet presentation only (never on tab switches).
- Sky: existing slow pulse/twinkle retained, nothing added. **Parallax rejected**: Home is no-scroll, device tilt needs a native sensor module (expo-sensors), and idle drift is a template tell. Crossfade is skipped (snap) when the app resumes from background across a stage change; Reduce Motion → 0.3 s.
- Reduce Motion: no parallax/pulse/stagger; crossfades become 0.3 s fades. Animations on native driver (`useNativeDriver: true`), no JS-driven per-frame loops.

## 7. Haptics map (expo-haptics)
Tab change / chip / segmented / toggle → `selectionAsync` · primary button & sheet open → `impact Light` · location set / settings saved → `notification Success` · permission denied / error → `notification Warning` · Qibla aligned → `impact Medium` once per entry (debounced) · scrolling, countdown ticks, text input → none.

## 8. Voice (copy)
Plain, specific, respectful. Sentence case. Names real things ("Fajr in 1 h 12 min", "Your location is off — choose a city instead"). No exclamation marks, no "Unlock/Supercharge/Seamless", no emoji. Arabic prayer names shown alongside Latin where space allows.

### Voice samples (before → after)
- Empty bookmarks: ~~"No bookmarks yet! Start reading!"~~ → "Nothing saved yet. Hold a page to keep your place."
- Location denied: ~~"Location access required"~~ → "Location is off, so times are for Mecca. Choose your city, or turn location on in Settings."
- Not found: "That page isn't here. Back to prayer times."
- Stale: "Showing times saved 2 days ago. They'll refresh when you're online."

## 9. States
Every data surface defines: skeleton (surface2 → surface3 low-contrast shimmer, 1.6 s), empty (one line of real copy + one action), error (what happened + retry), permission-denied (why we ask + Settings deep link). Loading never shows a spinner on Home — show last-known times. **Home states:** (1) normal; (2) *default location* (never resolved/denied): notice line under the date, "Times for Mecca · Choose your city", opens LocationSheet; (3) *stale cache* (>24 h): same slot, "Saved times · updated {n} days ago"; (4) *permission denied*: copy above + "Open Settings" deep link; (5) geocode failure in LocationSheet: inline error + retry. The `Syncing prayer times` branch is dead code (location is always seeded) and is replaced by state 2.

### Home Dynamic Type budget
Fixed-budget zones keep `NO_SCROLL_FONT_CAP` 1.3. Countdown: `numberOfLines={1}` + `adjustsFontSizeToFit` (min scale .6). Degradation order when height is short (SE, large type): rows shrink to a 36pt minimum, then the open sky shrinks to its floor; the Arabic names always stay. At the accessibility sizes the page scrolls and the date line stacks. Past rows: tertiary ink + VoiceOver "passed" (never opacity alone), on Home and in the Calendar.
**Home hierarchy:** the hero names the **next** prayer and its countdown › the day's list. **The soft box marks the current prayer** (the one whose time it is) on every surface: Home, the Calendar's today row, and the widgets. It is a tonal box (the sky's veil on Home, `surface3` in the Calendar), never the accent. Between midnight and Fajr nothing is boxed (last night's Isha isn't on today's list). Passed rows recede to the tertiary ink.
**Settings appearance note** (one line): "Home and Qibla always show the night sky; Appearance changes everything else."
**Tabs: decided** native `react-native-bottom-tabs`, token-styled; labels over the Dhuhr sky verified ≥4.5:1 in Phase 5.

## 10. Sky palette principles (Home hero: refine, don't redesign)
Stops authored in OKLCH, output hex, 6–8 stops/stage. Guard-rails (token validator enforces):
- Bottom stop of every stage converges to the ink family (L≈.20, C≤.04, h 295–305°), **including Isha** (cold navy `#070d18` is retired).
- **Hue travel:** adjacent stops differ ≤ 60° hue unless the step passes through low chroma (both stops C ≤ .045); total travel ≤ 200°. Dawn/dusk stages (fajr, sunrise, maghrib) may pass through a *muted* violet→rose (C ≤ .10, L ≤ .5) because that is what a real horizon does; saturated blue→violet→pink (neon) is never allowed. (Amended in 6b after art review: the earlier absolute ban contradicted the ramps the validator accepts; art-director to re-judge on device.) **Chroma ceiling** C ≤ .10 in the sky body, ≤ .13 only in the horizon band (warm band, lowest 25%).
- **Reads as a clock:** top-stop lightness spread between the brightest (Dhuhr) and darkest (Isha) stage ≥ 0.12 L. Dhuhr is a hazy dusty blue-grey, darker than before but still clearly the lightest; hero text keeps AA with the scrim.
- **Dither:** ship only after an on-device before/after on Isha/Fajr shows banding removed; 1–3% opacity monochrome PNG tile, static. If banding isn't visible, drop it.
- Crossfade 4 s once at stage boundary (see Motion).

## 11. Anti-AI checklist (PART 7) — enforced per screen
No neon purple→pink/blue→purple gradients · no gradient text · no glows on UI (celestial-body glow in the sky art is the one exception) · no sparkle motifs · blur only tab bar + sheets · varied card roles/radii · no emoji icons · one system face for English, KFGQPC Hafs for Arabic · no centered-hero-plus-3-cards · accent ≤ 1 primary use per screen region · no filler copy.
Pass criteria: a stranger shown a screenshot should not be able to say "template".

## 11b. Sky ramp construction
Ramps are authored as 8 OKLCH stops (0-3 sky, 4 pre-horizon, 5 horizon, 6 eased dissolve, 7 ink) and densified by `sync-tokens` with a Catmull-Rom spline in OKLCH (4 subdivisions per segment, 29 hex stops) so blends are perceptual and the horizon has no slope seam.

## 12. Panel record (Phase 2 gate)
Round 1: anti-ai-critic 7 APPROVE(cond) · art-director 7.5 REJECT · ux-strategist 7 REJECT. Round 2 amendments above address every MUST-FIX. Rejected ideas (revisit in decision round): surfaces hue-shifted per prayer stage (breaks native parity); countdown hue by stage (breaks accent budget); numeric badge on Athan tab (not on native bar without risk); parallax / idle drift.
