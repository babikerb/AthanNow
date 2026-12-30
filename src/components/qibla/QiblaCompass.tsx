/**
 * The Qibla compass dial, on its own: the Qibla tab draws it, and so can any screen on a sky (the
 * onboarding's location step). It knows nothing of the screen around it: no safe areas, no tab bar,
 * no words above or below it. It draws a square `size` points wide and nothing outside it.
 *
 * Drawn natively where the build has the qibla-compass module (SwiftUI, turned by Core Location at the
 * display's own rate, with its own tap and VoiceOver announcement on facing the Qibla). Builds from
 * before it get the JavaScript dial, turned on the native driver by `qibla.headingAnim`.
 *
 * The look: one quiet ring on the sky in the sky's track tone, eight marks, N E S W kept upright, the
 * Kaaba riding the ring at the Qibla's bearing, the phone's needle fixed pointing up. Facing the
 * Qibla, the ring fills with the accent and the needle and the Kaaba take it too. No filled disc,
 * no outline round a surface, no glow.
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
 *   face          The colour behind the Kaaba where it sits on the ring (the sky there), so the ring
 *                 is cut under it. Default clear. `skyFace(period, y, blend)` samples the full sky.
 *   active        The compass runs (sensor on). Default true. Turn it off when the screen is away.
 *   aligned       Facing the Qibla, for the JavaScript dial's lock. Default: qibla.isAligned at the
 *                 compass's best accuracy while active. (The native dial works this out itself.)
 *   unavailable   No magnetometer (known from `onStatus`): the JavaScript dial stays north-up and
 *                 shows the Qibla's bearing. Default false.
 *   restartNonce  Bump it to start the native compass afresh ("Try again"). Default 0.
 *   onStatus      What the native dial reports when it changes: { available, stalled, settled,
 *                 accuracy, heading, aligned }. Never called by the JavaScript dial.
 *   compact       A lighter dial for small sizes: the JavaScript dial drops its fine ticks, degree
 *                 numbers and centre readout. The native dial is the same either way.
 *   style         For the square's own box (margins, position).
 *
 * Also exported: `hasNativeCompass`, `CompassStatus`, `QiblaInk`, `qiblaInk()`, `skyFace()`,
 * `QIBLA_COMPASS_SIZE`, `qiblaRingRadius(size)`.
 */
import { hasNativeCompass, QiblaCompass as NativeQiblaCompass, type CompassStatus } from 'qibla-compass';
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '../../design/theme';
import type { QiblaData } from '../../hooks/useQibla';
import { mix, mixStops, type SkyBlend } from '../sky/blend';
import { SCENES, SKY_TONES, SKY_TONES_STRONG, type ScenePeriod, type SkyTone } from '../sky/palettes';
import { textStyle, type as typeScale } from '../../theme/theme';

export { hasNativeCompass, type CompassStatus };

/** The colours the dial is drawn in: a sky tone (see SKY_TONES). */
export type QiblaInk = { text: string; secondary: string; tertiary: string; track: string; hairline: string; accent: string };

/** The sky's tone for text on it, as the dial's ink; the strong one under Increase Contrast. */
export function qiblaInk(tone: SkyTone, highContrast = false): QiblaInk {
  return (highContrast ? SKY_TONES_STRONG : SKY_TONES)[tone];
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
const MARK_BOX = { w: 34, h: 22 };
const NEEDLE = { w: 14, h: 72 };

// Fine ticks every 5 degrees (full dial), or the eight marks alone (compact).
const TICKS = Array.from({ length: 72 }, (_, i) => i * 5);
const TICKS_COMPACT = Array.from({ length: 8 }, (_, i) => i * 45);
// Labelled marks: letters at the cardinals, degree numbers between (full dial only).
const MARKS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => ({
  deg,
  label: deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg),
  cardinal: deg % 90 === 0,
}));
const MARKS_COMPACT = MARKS.filter((m) => m.cardinal);

const CARDINAL_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const CARDINAL_WORDS: Record<string, string> = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
const toCardinal = (deg: number) => CARDINAL_8[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
const cardinalWord = (code: string) => {
  const w = CARDINAL_WORDS[code] ?? code;
  return w.charAt(0).toUpperCase() + w.slice(1);
};

function toDeg(value: Animated.Value | Animated.AnimatedNode): Animated.AnimatedInterpolation<string> {
  return (value as Animated.Value).interpolate({ inputRange: [-3600, 3600], outputRange: ['-3600deg', '3600deg'], extrapolate: 'extend' });
}

/**
 * The rotating rose (ticks, marks, Kaaba). Memoised: it depends only on the heading *animated value*
 * (stable), the bearing and the lock values, so a new reading re-renders only the readout.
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
  compact,
}: {
  headingAnim: Animated.Value;
  qiblaBearing: number;
  hasLocation: boolean;
  lock: Animated.Value;
  under: Animated.AnimatedInterpolation<number>;
  ink: QiblaInk;
  face: string;
  compact: boolean;
}) {
  const marks = compact ? MARKS_COMPACT : MARKS;
  const dialSpin = useMemo(() => toDeg(headingAnim), [headingAnim]);
  // Every labelled mark, and the Kaaba, stay upright as the dial turns.
  const counters = useMemo(() => marks.map(({ deg }) => toDeg(Animated.subtract(new Animated.Value(-deg), headingAnim))), [headingAnim, marks]);
  const kaabaUpright = useMemo(() => toDeg(Animated.subtract(new Animated.Value(-qiblaBearing), headingAnim)), [qiblaBearing, headingAnim]);
  const ticks = useMemo(
    () =>
      (compact ? TICKS_COMPACT : TICKS).map((deg) => {
        const isCard = deg % 90 === 0;
        const isMajor = deg % 45 === 0 || (!compact && deg % 30 === 0);
        const h = isCard ? 11 : isMajor ? 7 : 4;
        const w = isCard ? LINE : 1.5;
        const bg = isCard || isMajor ? ink.secondary : ink.hairline;
        return (
          <View
            key={deg}
            style={{
              position: 'absolute',
              width: w,
              height: h,
              borderRadius: w / 2,
              backgroundColor: bg,
              top: R - h / 2,
              left: R - w / 2,
              transform: [{ rotate: `${deg}deg` }, { translateY: -(RING_R - 6 - h / 2) }],
            }}
          />
        );
      }),
    [compact, ink],
  );

  return (
    <Animated.View style={[styles.fill, { transform: [{ rotate: dialSpin }] }]}>
      {ticks}

      {/* A mark the Kaaba sits on is left out, so the two never draw over each other. */}
      {marks.map((m, i) =>
        hasLocation && Math.abs(((((m.deg - qiblaBearing) % 360) + 540) % 360) - 180) < 14 ? null : (
          <View
            key={m.deg}
            style={{
              position: 'absolute',
              width: MARK_BOX.w,
              height: MARK_BOX.h,
              top: R - MARK_BOX.h / 2,
              left: R - MARK_BOX.w / 2,
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ rotate: `${m.deg}deg` }, { translateY: -(RING_R - 30) }],
            }}
          >
            <Animated.Text
              allowFontScaling={false}
              style={[
                m.cardinal ? styles.markLetter : styles.markNumber,
                { color: m.label === 'N' ? ink.text : m.cardinal ? ink.secondary : ink.tertiary },
                { transform: [{ rotate: counters[i] }] },
              ]}
            >
              {m.label}
            </Animated.Text>
          </View>
        ),
      )}

      {/* The Kaaba riding the ring at the Qibla's bearing, on a small disc of the sky so the ring stops under it. */}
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
          <Animated.View style={[styles.kaabaBox, { backgroundColor: face, transform: [{ rotate: kaabaUpright }] }]}>
            <Animated.Image source={KAABA} style={[styles.kaaba, { tintColor: ink.text, opacity: under }]} />
            <Animated.Image source={KAABA} style={[styles.kaaba, styles.kaabaLocked, { tintColor: ink.accent, opacity: lock }]} />
          </Animated.View>
        </View>
      )}
    </Animated.View>
  );
});

/** The centre readout: the only part that re-renders on every heading reading. */
function Readout({ heading, qiblaBearing, unavailable, calibrating, aligned, lock, under, ink }: { heading: number; qiblaBearing: number; unavailable: boolean; calibrating: boolean; aligned: boolean; lock: Animated.Value; under: Animated.AnimatedInterpolation<number>; ink: QiblaInk }) {
  if (unavailable) {
    // No compass: the dial stays north-up, so the Kaaba already sits at the true bearing.
    return (
      <>
        <Text style={[styles.readoutDeg, { color: ink.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.2}>
          {Math.round(qiblaBearing)}°
        </Text>
        <Text style={[styles.readoutCard, { color: ink.secondary }]} maxFontSizeMultiplier={1.2}>
          {cardinalWord(toCardinal(qiblaBearing))}
        </Text>
      </>
    );
  }
  if (calibrating) return null;
  const deg = `${Math.round(heading)}°`;
  return (
    <>
      <View>
        <Animated.Text style={[styles.readoutDeg, { color: ink.text, opacity: under }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.2}>
          {deg}
        </Animated.Text>
        <Animated.Text style={[styles.readoutDeg, styles.stack, { color: ink.accent, opacity: lock }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.2}>
          {deg}
        </Animated.Text>
      </View>
      {/* The heading's direction; facing it is said by the screen's own words above. */}
      <Text style={[styles.readoutCard, { color: ink.secondary }]} maxFontSizeMultiplier={1.2}>
        {cardinalWord(toCardinal(heading))}
      </Text>
    </>
  );
}

/** The JavaScript dial (builds from before the native one), laid out in a 324 point square. */
function JsCompass({
  qibla,
  aligned,
  calibrating,
  unavailable,
  ink,
  face,
  compact,
}: {
  qibla: QiblaCompassProps['qibla'];
  aligned: boolean;
  calibrating: boolean;
  unavailable: boolean;
  ink: QiblaInk;
  face: string;
  compact: boolean;
}) {
  // One warm moment: the accent appears only when facing the Qibla, earned with a short native-driver
  // crossfade (ring, notch, needle, Kaaba, readout) instead of an instant swap.
  const { reduceMotion, motion } = useTheme();
  const lock = useRef(new Animated.Value(aligned ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(lock, { toValue: aligned ? 1 : 0, duration: reduceMotion ? motion.duration.reducedFade : motion.duration.standard, useNativeDriver: true }).start();
  }, [aligned, reduceMotion, lock, motion]);
  // Underlays vanish at the very end of the crossfade so anti-aliased edges never fringe through the accent copy.
  const under = useMemo(() => lock.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }), [lock]);

  const { heading, qiblaBearing, hasLocation } = qibla;
  const a11yLabel = unavailable
    ? `Qibla is ${Math.round(qiblaBearing)} degrees from north, ${CARDINAL_WORDS[toCardinal(qiblaBearing)]}.`
    : calibrating
      ? 'Compass is calibrating.'
      : aligned
        ? `Facing the Qibla. Heading ${Math.round(heading)} degrees, ${CARDINAL_WORDS[toCardinal(heading)]}.`
        : `Heading ${Math.round(heading)} degrees, ${CARDINAL_WORDS[toCardinal(heading)]}.${hasLocation ? ` Qibla is at ${Math.round(qiblaBearing)} degrees.` : ''}`;

  return (
    <View style={styles.square} accessible accessibilityRole="image" accessibilityLabel="Qibla compass" accessibilityValue={{ text: a11yLabel }}>
      <View style={styles.dial}>
        {/* One ring in the track tone; facing the Qibla, an accent ring of the same width fades in over it. */}
        <View style={[styles.ring, { borderColor: ink.track }]} />
        <Animated.View style={[styles.ring, { borderColor: ink.accent, opacity: lock }]} />

        <Rose headingAnim={qibla.headingAnim} qiblaBearing={qiblaBearing} hasLocation={hasLocation} lock={lock} under={under} ink={ink} face={face} compact={compact} />

        {/* Where the phone points: a notch outside the ring, fixed at the top. */}
        <Animated.View style={[styles.notch, { borderTopColor: ink.text, opacity: under }]} />
        <Animated.View style={[styles.notch, { borderTopColor: ink.accent, opacity: lock }]} />

        {compact || unavailable ? null : (
          <View style={styles.readout} pointerEvents="none">
            <Readout heading={heading} qiblaBearing={qiblaBearing} unavailable={unavailable} calibrating={calibrating} aligned={aligned} lock={lock} under={under} ink={ink} />
          </View>
        )}
        {compact ? (
          // The needle alone in the middle, as the native dial.
          <View style={styles.needleBox} pointerEvents="none">
            <Animated.View style={[styles.needle, { backgroundColor: ink.text, opacity: under }]} />
            <Animated.View style={[styles.needle, styles.stack, { backgroundColor: ink.accent, opacity: lock }]} />
          </View>
        ) : null}
        {unavailable ? (
          <View style={styles.readout} pointerEvents="none">
            <Readout heading={heading} qiblaBearing={qiblaBearing} unavailable calibrating={false} aligned={false} lock={lock} under={under} ink={ink} />
          </View>
        ) : null}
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
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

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
  compact = false,
  style,
}: QiblaCompassProps) {
  const hex = useMemo(() => ({ text: toHex(ink.text), secondary: toHex(ink.secondary), track: toHex(ink.track), accent: toHex(ink.accent) }), [ink]);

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
        // No glass inside the ring: the dial is the ring alone on the sky.
        hairlineHex={CLEAR}
        rimHex={hex.track}
        accentHex={hex.accent}
        faceHex={face === CLEAR ? CLEAR : toHex(face)}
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
        <JsCompass qibla={qibla} aligned={facing} calibrating={calibrating} unavailable={unavailable} ink={ink} face={face} compact={compact} />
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
  markNumber: { ...textStyle('caption2') },
  kaabaBox: { width: KAABA_BOX, height: KAABA_BOX, borderRadius: KAABA_BOX / 2, alignItems: 'center', justifyContent: 'center' },
  kaaba: { width: KAABA_SIZE, height: KAABA_SIZE, resizeMode: 'contain' },
  // Centred over the first by the box's alignment.
  kaabaLocked: { position: 'absolute' },
  // A second copy stacked exactly on the first (crossfaded with opacity).
  stack: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignSelf: 'center' },
  readout: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  // Room for "360°" at the hero size (three of its em), shrinking to fit past that.
  readoutDeg: { ...textStyle('hero'), width: typeScale.scale.hero.size * 3, textAlign: 'center' },
  readoutCard: { ...textStyle('subhead') },
});
