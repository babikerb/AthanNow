/**
 * The Qibla compass dial, on its own: the Qibla tab draws it, and so can any screen on a sky (the
 * onboarding's location step). It knows nothing of the screen around it: no safe areas, no tab bar,
 * no words above or below it. It draws a square `size` points wide and nothing outside it.
 *
 * Drawn natively where the build has the qibla-compass module (SwiftUI, turned by Core Location at the
 * display's own rate, with its own tap and VoiceOver announcement on facing the Qibla). Builds from
 * before it get the JavaScript dial, turned on the native driver by `qibla.headingAnim`.
 *
 * The look: a flat translucent face (`dialFace(ink)`, from the palette) inside one ring in the sky's
 * track tone, so the dial stands out on night and day skies alike; N E S W kept upright and four
 * short marks between them, all centred on one circle inside the ring; the Kaaba on a solid badge in
 * the ink riding the ring at the Qibla's bearing; the phone's needle fixed pointing up. Facing the
 * Qibla, the ring fills with the accent and the needle and the badge take it too. No shadow, no glow.
 *
 * Props
 *   qibla         Required. What `useQibla()` returns (or these fields of it): headingAnim, heading,
 *                 qiblaBearing, hasLocation, toleranceDeg, declination, isAligned, headingAccuracy,
 *                 settled. Call it as `useQibla(lat, lng, active, liveFix, hasNativeCompass)` so the
 *                 JavaScript sensor stays off where the native dial reads the heading itself.
 *   size          The square's side in points. Default 324 (a 300 point dial and room for the notch).
 *                 The ring itself is about 72% of it.
 *   ink           The colours, as CSS strings: { text, secondary, tertiary, track, hairline, accent }.
 *                 Default the light sky tone. `qiblaInk(tone, highContrast)` gives the sky's own.
 *   face          The sky's colour where the Kaaba rides the ring: the Kaaba is cut in it on its solid
 *                 badge. Default clear (then the Kaaba is drawn alone, in the ink, with no badge).
 *                 `skyFace(period, y, blend)` samples the full sky.
 *   active        The compass runs (sensor on). Default true. Turn it off when the screen is away.
 *   aligned       Facing the Qibla, for the JavaScript dial's lock. Default: qibla.isAligned at the
 *                 compass's best accuracy while active. (The native dial works this out itself.)
 *   unavailable   No magnetometer (known from `onStatus`): the JavaScript dial stays north-up, so
 *                 the Kaaba sits at the Qibla's true direction. Default false.
 *   restartNonce  Bump it to start the native compass afresh ("Try again"). Default 0.
 *   onStatus      What the native dial reports when it changes: { available, stalled, settled,
 *                 accuracy, heading, aligned }. Never called by the JavaScript dial.
 *   badge         The Kaaba's badge in set colours: { fill, glyph } as hex (the Qibla tab: a solid hue
 *                 with the Kaaba in white, the same facing or not). Default: the ink's badge with the
 *                 Kaaba cut in the sky's colour (`face`), taking the accent when facing.
 *   compact       Kept for callers; both dials now draw the same four marks at any size. Neither
 *                 dial shows a degree anywhere.
 *   style         For the square's own box (margins, position).
 *
 * Also exported: `hasNativeCompass`, `CompassStatus`, `QiblaInk`, `QiblaBadge`, `qiblaInk()`, `dialFace()`, `skyFace()`,
 * `QIBLA_COMPASS_SIZE`, `qiblaRingRadius(size)`.
 */
import { hasNativeCompass, QiblaCompass as NativeQiblaCompass, type CompassStatus } from 'qibla-compass';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '../../design/theme';
import type { QiblaData } from '../../hooks/useQibla';
import { mix, mixStops, type SkyBlend } from '../sky/blend';
import { SCENES, SKY_TONES, SKY_TONES_STRONG, type ScenePeriod, type SkyTone } from '../sky/palettes';
import { palette, textStyle, type as typeScale } from '../../theme/theme';

export { hasNativeCompass, type CompassStatus };

/** The colours the dial is drawn in: a sky tone (see SKY_TONES). */
export type QiblaInk = { text: string; secondary: string; tertiary: string; track: string; hairline: string; accent: string };

/** The sky's tone for text on it, as the dial's ink; the strong one under Increase Contrast. */
export function qiblaInk(tone: SkyTone, highContrast = false): QiblaInk {
  return (highContrast ? SKY_TONES_STRONG : SKY_TONES)[tone];
}

/** Light ink (a night or dark sky) or dark ink (a bright one), from the ink's own text colour. */
function isLightInk(ink: QiblaInk): boolean {
  const m = toHex(ink.text).match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
  if (!m) return true;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 128;
}

/** The dial's face for this ink: a flat translucent disc that reads on the sky behind it. */
export function dialFace(ink: QiblaInk): string {
  return isLightInk(ink) ? palette.qibla.faceOnNight : palette.qibla.faceOnDay;
}

/** The full-screen sky's colour at `y` (0 top, 1 bottom) for a period, part-way to the next if it's turning. */
export function skyFace(period: ScenePeriod, y: number, blend?: SkyBlend | null): string {
  const stops = blend ? mixStops(SCENES[period].full.sky, SCENES[blend.to].full.sky, blend.colorK, blend.k) : SCENES[period].full.sky;
  if (y <= stops[0][1]) return stops[0][0];
  for (let i = 1; i < stops.length; i++) {
    const [c1, o1] = stops[i];
    const [c0, o0] = stops[i - 1];
    if (y <= o1) return mix(c0, c1, (y - o0) / (o1 - o0));
  }
  return stops[stops.length - 1][0];
}

/** The square the dial is laid out in, at full size. */
export const QIBLA_COMPASS_SIZE = 324;
/** The ring's radius for a square of `size` (the Kaaba rides it; the native dial's ring is 78% of its 300 point face). */
export const qiblaRingRadius = (size: number) => (size / QIBLA_COMPASS_SIZE) * 150 * 0.78;

/** Clear, for the native side (which reads hex only and draws clear for anything else). */
const CLEAR = 'transparent';

/** A CSS colour (six or eight digit hex, or rgb/rgba) as eight digit hex: the native compass reads hex only. */
function toHex(color: string): string {
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (!m) return color;
  const h = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
  return `#${h(+m[1])}${h(+m[2])}${h(+m[3])}${h((m[4] === undefined ? 1 : +m[4]) * 255)}`.toUpperCase();
}

// The tab bar's Kaaba (scripts/draw-kaaba.py): one design everywhere.
const KAABA = require('../../../assets/kaaba-tab.png');

// The JavaScript dial's geometry, in its own 324 point square (scaled to `size`).
const DIAL = 300;
const R = DIAL / 2;
const RING_R = R * 0.78;
const LINE = 2;
const KAABA_SIZE = 16;
const KAABA_BOX = 30;
const MARK_BOX = 24;
/** The circle every mark is centred on, this far inside the ring: N E S W and the four short marks share it. */
const MARK_R = RING_R - 16;
const NEEDLE = { w: 14, h: 72 };

// Four short marks between the letters, as the native dial.
const TICKS = [45, 135, 225, 315];
const TICK_H = 6;
// Labelled marks: the letters stand at the cardinals, where their marks would be (no degree numbers).
const MARKS = [
  { deg: 0, label: 'N' },
  { deg: 90, label: 'E' },
  { deg: 180, label: 'S' },
  { deg: 270, label: 'W' },
];

const CARDINAL_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const CARDINAL_WORDS: Record<string, string> = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
const toCardinal = (deg: number) => CARDINAL_8[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

function toDeg(value: Animated.Value | Animated.AnimatedNode): Animated.AnimatedInterpolation<string> {
  return (value as Animated.Value).interpolate({ inputRange: [-3600, 3600], outputRange: ['-3600deg', '3600deg'], extrapolate: 'extend' });
}

/**
 * The rotating rose (ticks, marks, Kaaba). Memoised: it depends only on the heading *animated value*
 * (stable), the bearing and the lock values, so a new reading never re-renders it.
 * The aligned state is a native-driver opacity crossfade between two stacked copies.
 */
const Rose = React.memo(function Rose({
  headingAnim,
  qiblaBearing,
  hasLocation,
  lock,
  under,
  ink,
  face,
  badge,
}: {
  headingAnim: Animated.Value;
  qiblaBearing: number;
  hasLocation: boolean;
  lock: Animated.Value;
  under: Animated.AnimatedInterpolation<number>;
  ink: QiblaInk;
  face: string;
  badge?: QiblaBadge;
}) {
  const marks = MARKS;
  const dialSpin = useMemo(() => toDeg(headingAnim), [headingAnim]);
  // Every labelled mark, and the Kaaba, stay upright as the dial turns.
  const counters = useMemo(() => marks.map(({ deg }) => toDeg(Animated.subtract(new Animated.Value(-deg), headingAnim))), [headingAnim, marks]);
  const kaabaUpright = useMemo(() => toDeg(Animated.subtract(new Animated.Value(-qiblaBearing), headingAnim)), [qiblaBearing, headingAnim]);
  const ticks = useMemo(
    () =>
      TICKS.map((deg) => (
        <View
          key={deg}
          style={{
            position: 'absolute',
            width: 1.5,
            height: TICK_H,
            borderRadius: 0.75,
            backgroundColor: ink.secondary,
            top: R - TICK_H / 2,
            left: R - 0.75,
            transform: [{ rotate: `${deg}deg` }, { translateY: -MARK_R }],
          }}
        />
      )),
    [ink],
  );

  return (
    <Animated.View style={[styles.fill, { transform: [{ rotate: dialSpin }] }]}>
      {ticks}

      {/* Each letter is centred in a square at the dial's centre, pushed out along its bearing to the
          mark circle and turned back upright. A letter the Kaaba sits on is left out. */}
      {marks.map((m, i) =>
        hasLocation && Math.abs(((((m.deg - qiblaBearing) % 360) + 540) % 360) - 180) < 14 ? null : (
          <View
            key={m.deg}
            style={{
              position: 'absolute',
              width: MARK_BOX,
              height: MARK_BOX,
              top: R - MARK_BOX / 2,
              left: R - MARK_BOX / 2,
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ rotate: `${m.deg}deg` }, { translateY: -MARK_R }],
            }}
          >
            <Animated.Text
              allowFontScaling={false}
              style={[
                styles.markLetter,
                { color: m.label === 'N' ? ink.text : ink.secondary },
                { transform: [{ rotate: counters[i] }] },
              ]}
            >
              {m.label}
            </Animated.Text>
          </View>
        ),
      )}

      {/* The Kaaba riding the ring at the Qibla's bearing, cut in the sky's colour on a solid badge in
          the ink (the accent when facing), so it reads on the face and the sky alike. */}
      {hasLocation && (
        <View
          style={{
            position: 'absolute',
            width: KAABA_BOX,
            height: KAABA_BOX,
            top: R - KAABA_BOX / 2,
            left: R - KAABA_BOX / 2,
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ rotate: `${qiblaBearing}deg` }, { translateY: -RING_R }],
          }}
        >
          {badge ? (
            // A set badge: one solid hue with the Kaaba in its glyph colour, facing or not (the ring and
            // the needle say it).
            <Animated.View style={[styles.kaabaBox, { transform: [{ rotate: kaabaUpright }] }]}>
              <View style={[styles.kaabaBadge, { backgroundColor: badge.fill }]} />
              <Image source={KAABA} style={[styles.kaaba, { tintColor: badge.glyph }]} />
            </Animated.View>
          ) : face === CLEAR ? (
            <Animated.View style={[styles.kaabaBox, { transform: [{ rotate: kaabaUpright }] }]}>
              <Animated.Image source={KAABA} style={[styles.kaaba, { tintColor: ink.text, opacity: under }]} />
              <Animated.Image source={KAABA} style={[styles.kaaba, styles.kaabaLocked, { tintColor: ink.accent, opacity: lock }]} />
            </Animated.View>
          ) : (
            <Animated.View style={[styles.kaabaBox, { transform: [{ rotate: kaabaUpright }] }]}>
              <Animated.View style={[styles.kaabaBadge, { backgroundColor: ink.text, opacity: under }]} />
              <Animated.View style={[styles.kaabaBadge, { backgroundColor: ink.accent, opacity: lock }]} />
              <Image source={KAABA} style={[styles.kaaba, { tintColor: face }]} />
            </Animated.View>
          )}
        </View>
      )}
    </Animated.View>
  );
});

/** The JavaScript dial (builds from before the native one), laid out in a 324 point square. */
function JsCompass({
  qibla,
  aligned,
  calibrating,
  unavailable,
  ink,
  face,
  badge,
}: {
  qibla: QiblaCompassProps['qibla'];
  aligned: boolean;
  calibrating: boolean;
  unavailable: boolean;
  ink: QiblaInk;
  face: string;
  badge?: QiblaBadge;
}) {
  // One warm moment: the accent appears only when facing the Qibla, earned with a short native-driver
  // crossfade (ring, notch, needle, Kaaba) instead of an instant swap.
  const { reduceMotion, motion } = useTheme();
  const lock = useRef(new Animated.Value(aligned ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(lock, { toValue: aligned ? 1 : 0, duration: reduceMotion ? motion.duration.reducedFade : motion.duration.standard, useNativeDriver: true }).start();
  }, [aligned, reduceMotion, lock, motion]);
  // Underlays vanish at the very end of the crossfade so anti-aliased edges never fringe through the accent copy.
  const under = useMemo(() => lock.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }), [lock]);

  // Spoken in directions, not numbers, as the screen's words.
  const { heading, qiblaBearing, hasLocation } = qibla;
  const a11yLabel = unavailable
    ? `The Qibla is to the ${CARDINAL_WORDS[toCardinal(qiblaBearing)]}.`
    : calibrating
      ? 'Compass is calibrating.'
      : aligned
        ? 'Facing the Qibla.'
        : `Facing ${CARDINAL_WORDS[toCardinal(heading)]}.${hasLocation ? ` The Qibla is to the ${CARDINAL_WORDS[toCardinal(qiblaBearing)]}.` : ''}`;

  return (
    <View style={styles.square} accessible accessibilityRole="image" accessibilityLabel="Qibla compass" accessibilityValue={{ text: a11yLabel }}>
      <View style={styles.dial}>
        {/* The face, then one ring in the track tone; facing the Qibla, an accent ring of the same width fades in over it. */}
        <View style={[styles.ring, { borderColor: ink.track, backgroundColor: dialFace(ink) }]} />
        <Animated.View style={[styles.ring, { borderColor: ink.accent, opacity: lock }]} />

        <Rose headingAnim={qibla.headingAnim} qiblaBearing={qiblaBearing} hasLocation={hasLocation} lock={lock} under={under} ink={ink} face={face} badge={badge} />

        {/* Where the phone points: a notch outside the ring, fixed at the top. */}
        <Animated.View style={[styles.notch, { borderTopColor: ink.text, opacity: under }]} />
        <Animated.View style={[styles.notch, { borderTopColor: ink.accent, opacity: lock }]} />

        {/* The needle alone in the middle, as the native dial: no readout, no degrees. */}
        <View style={styles.needleBox} pointerEvents="none">
          <Animated.View style={[styles.needle, { backgroundColor: ink.text, opacity: under }]} />
          <Animated.View style={[styles.needle, styles.stack, { backgroundColor: ink.accent, opacity: lock }]} />
        </View>
      </View>
    </View>
  );
}

export interface QiblaCompassProps {
  qibla: Pick<QiblaData, 'headingAnim' | 'heading' | 'qiblaBearing' | 'hasLocation' | 'toleranceDeg' | 'declination' | 'isAligned' | 'headingAccuracy' | 'settled'>;
  size?: number;
  ink?: QiblaInk;
  face?: string;
  active?: boolean;
  aligned?: boolean;
  unavailable?: boolean;
  restartNonce?: number;
  onStatus?: (status: CompassStatus) => void;
  badge?: QiblaBadge;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** The Kaaba's badge in set colours (hex): the circle's fill and the Kaaba drawn on it. */
export type QiblaBadge = { fill: string; glyph: string };

const noop = () => {};

export function QiblaCompass({
  qibla,
  size = QIBLA_COMPASS_SIZE,
  ink = SKY_TONES.light,
  face = CLEAR,
  active = true,
  aligned,
  unavailable = false,
  restartNonce = 0,
  onStatus,
  badge,
  style,
}: QiblaCompassProps) {
  const hex = useMemo(
    () => ({ text: toHex(ink.text), secondary: toHex(ink.secondary), track: toHex(ink.track), accent: toHex(ink.accent), face: toHex(dialFace(ink)) }),
    [ink],
  );

  if (hasNativeCompass) {
    return (
      <NativeQiblaCompass
        size={size}
        style={style}
        qiblaBearing={qibla.qiblaBearing}
        hasLocation={qibla.hasLocation}
        tolerance={qibla.toleranceDeg}
        declination={qibla.declination}
        active={active}
        restartNonce={restartNonce}
        textHex={hex.text}
        secondaryHex={hex.secondary}
        // The dial's face: a flat translucent disc inside the ring.
        hairlineHex={hex.face}
        rimHex={hex.track}
        accentHex={hex.accent}
        faceHex={face === CLEAR ? CLEAR : toHex(face)}
        // A set badge (empty for the ink's own, so builds read it as before).
        badgeHex={badge ? toHex(badge.fill) : ''}
        badgeGlyphHex={badge ? toHex(badge.glyph) : ''}
        subheadSize={typeScale.scale.subhead.size}
        onStatus={onStatus ?? noop}
      />
    );
  }

  const facing = aligned ?? (qibla.isAligned && qibla.headingAccuracy === 3 && active);
  const calibrating = !unavailable && (!qibla.settled || (qibla.headingAccuracy >= 0 && qibla.headingAccuracy <= 1));
  return (
    <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
      <View style={{ transform: [{ scale: size / QIBLA_COMPASS_SIZE }] }}>
        <JsCompass qibla={qibla} aligned={facing} calibrating={calibrating} unavailable={unavailable} ink={ink} face={face} badge={badge} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  square: { width: QIBLA_COMPASS_SIZE, height: QIBLA_COMPASS_SIZE, alignItems: 'center', justifyContent: 'center' },
  dial: { width: DIAL, height: DIAL, alignItems: 'center', justifyContent: 'center' },
  fill: { position: 'absolute', top: 0, left: 0, width: DIAL, height: DIAL },
  ring: { position: 'absolute', width: RING_R * 2, height: RING_R * 2, borderRadius: RING_R, borderWidth: LINE },
  notch: {
    position: 'absolute',
    top: R - RING_R - 26,
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 9,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  needleBox: { position: 'absolute', width: NEEDLE.w, height: NEEDLE.h, top: R - NEEDLE.h + NEEDLE.w / 2 },
  needle: { width: NEEDLE.w, height: NEEDLE.h, borderRadius: NEEDLE.w / 2 },
  markLetter: { ...textStyle('subhead'), fontWeight: '600' },
  kaabaBox: { width: KAABA_BOX, height: KAABA_BOX, borderRadius: KAABA_BOX / 2, alignItems: 'center', justifyContent: 'center' },
  kaabaBadge: { position: 'absolute', top: 0, left: 0, width: KAABA_BOX, height: KAABA_BOX, borderRadius: KAABA_BOX / 2 },
  kaaba: { width: KAABA_SIZE, height: KAABA_SIZE, resizeMode: 'contain' },
  // Centred over the first by the box's alignment.
  kaabaLocked: { position: 'absolute' },
  // A second copy stacked exactly on the first (crossfaded with opacity).
  stack: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignSelf: 'center' },
});
