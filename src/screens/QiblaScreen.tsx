import { useIsFocused } from '@react-navigation/native';
import { SymbolView } from 'expo-symbols';
import { hasNativeCompass, QiblaCompass, type CompassStatus } from 'qibla-compass';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Linking, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../design/Button';
import { haptic } from '../design/haptics';
import { FadeIn } from '../design/Skeleton';
import { useTheme as useDesignTheme } from '../design/theme';
import { colorTokens, textStyle, typeTokens } from '../design/tokens';
import { LocationSheet } from '../components/LocationSheet';
import SkyScene from '../components/SkyScene';
import { useHomeSky } from '../components/sky/homeSky';
import { SCENES, SKY_TONES } from '../components/sky/palettes';
import { HILLS_UNITS } from '../components/sky/SkyIllustration';
import { useLocation } from '../context/LocationContext';
import { useSettings } from '../context/SettingsContext';
import { useQibla } from '../hooks/useQibla';
import { useFocusedStatusBar } from '../hooks/useStatusBar';
import { useTabBarHeight } from '../hooks/useTabBarHeight';
import { formatDistance } from '../utils/units';
import { space } from '../theme/theme';

// The Qibla instrument is always night, in either app appearance (BRAND.md), so it reads the dark tokens directly.
const c = colorTokens.dark;

/** "#RRGGBB" or "rgba(r,g,b,a)" as "#RRGGBBAA": the native compass reads hex only. */
function toHex(color: string): string {
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (!m) return color;
  const h = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
  return `#${h(+m[1])}${h(+m[2])}${h(+m[3])}${h((m[4] === undefined ? 1 : +m[4]) * 255)}`.toUpperCase();
}

// The tab bar's Kaaba (scripts/draw-kaaba.py): one design everywhere.
const KAABA = require('../../assets/kaaba-tab.png');
const KAABA_SIZE = 22;

/** How long the compass may take before the screen says how to help it. */
const SLOW_MS = 2500;

/** Where the words at the top end (pt from the top of the screen), kept across visits so the sky never jumps. */
let lastHeroBottom: number | null = null;

/** Room kept under the dial for a note (three lines of it), so the compass doesn't move when one appears. */
const NOTE_RESERVE = typeTokens.scale.subhead.line * 3 + space.md;

const DIAL = 300;
const R = DIAL / 2;

// Fine ticks every 5°.
const TICKS = Array.from({ length: 72 }, (_, i) => i * 5);
// Labelled marks every 30°: letters at the cardinals, degree numbers elsewhere.
const MARKS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => ({
  deg,
  label: deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg),
  cardinal: deg % 90 === 0,
}));

const CARDINAL_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const CARDINAL_WORDS: Record<string, string> = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
const cardinalWord = (code: string) => {
  const w = CARDINAL_WORDS[code] ?? code;
  return w.charAt(0).toUpperCase() + w.slice(1);
};

function toCardinal(deg: number): string {
  return CARDINAL_8[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function toDeg(value: Animated.Value | Animated.AnimatedNode): Animated.AnimatedInterpolation<string> {
  return (value as Animated.Value).interpolate({
    inputRange: [-3600, 3600],
    outputRange: ['-3600deg', '3600deg'],
    extrapolate: 'extend',
  });
}

/**
 * The rotating rose (ticks, marks, Qibla marker). Memoised: it depends only on the heading *animated value* (stable), the
 * Qibla bearing and the lock animation values, so a new heading reading re-renders only the readout, not ~90 views.
 * The aligned state is a native-driver opacity crossfade between two stacked elements (no JS-driven colour or width).
 */
const Rose = React.memo(function Rose({
  headingAnim,
  qiblaBearing,
  hasLocation,
  lock,
  under,
}: {
  headingAnim: Animated.Value;
  qiblaBearing: number;
  hasLocation: boolean;
  lock: Animated.Value;
  under: Animated.AnimatedInterpolation<number>;
}) {
  const dialSpin = useMemo(() => toDeg(headingAnim), [headingAnim]);
  // Keep every labelled mark upright as the dial turns.
  const counters = useMemo(() => MARKS.map(({ deg }) => toDeg(Animated.subtract(new Animated.Value(-deg), headingAnim))), [headingAnim]);
  // The Kaaba marker stays upright too.
  const kaabaUpright = useMemo(() => toDeg(Animated.subtract(new Animated.Value(-qiblaBearing), headingAnim)), [qiblaBearing, headingAnim]);
  const ticks = useMemo(
    () =>
      TICKS.map((deg) => {
        const isCard = deg % 90 === 0;
        const isMajor = deg % 30 === 0;
        const h = isCard ? 14 : isMajor ? 10 : 5;
        const w = isCard ? 2 : 1;
        const bg = isCard ? c.skyText : isMajor ? c.textSecondary : c.skyHairline;
        return (
          <View
            key={deg}
            style={{
              position: 'absolute',
              width: w,
              height: h,
              backgroundColor: bg,
              top: R - h / 2,
              left: R - w / 2,
              transform: [{ rotate: `${deg}deg` }, { translateY: -(R - h / 2 - 4) }],
            }}
          />
        );
      }),
    [],
  );

  return (
    <Animated.View style={[styles.fill, { transform: [{ rotate: dialSpin }] }]}>
      {ticks}

      {/* A mark the Kaaba sits on is left out, so the two never draw over each other. */}
      {MARKS.map((m, i) => (hasLocation && Math.abs(((((m.deg - qiblaBearing) % 360) + 540) % 360) - 180) < 14 ? null : (
        <View
          key={m.deg}
          style={{
            position: 'absolute',
            width: 34,
            height: 22,
            top: R - 11,
            left: R - 17,
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ rotate: `${m.deg}deg` }, { translateY: -(R - 32) }],
          }}
        >
          <Animated.Text
            allowFontScaling={false}
            style={[m.cardinal ? styles.markLetter : styles.markNumber, m.label === 'N' && { color: c.danger }, { transform: [{ rotate: counters[i] }] }]}
          >
            {m.label}
          </Animated.Text>
        </View>
      )))}

      {/* Qibla marker riding the rim at the Qibla bearing: the Kaaba glyph, light until facing it, then in the accent. */}
      {hasLocation && (
        <View
          style={{
            position: 'absolute',
            width: 40,
            height: 40,
            top: R - 20,
            left: R - 20,
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ rotate: `${qiblaBearing}deg` }, { translateY: -(R - 30) }],
          }}
        >
          <Animated.View style={[styles.kaabaBox, { transform: [{ rotate: kaabaUpright }] }]}>
            <Animated.Image source={KAABA} style={[styles.kaaba, { tintColor: c.skyText, opacity: under }]} />
            <Animated.Image source={KAABA} style={[styles.kaabaLocked, { tintColor: c.accent, opacity: lock }]} />
          </Animated.View>
        </View>
      )}
    </Animated.View>
  );
});

/** The centre readout: the only part that re-renders on every heading reading. */
function Readout({ heading, qiblaBearing, unavailable, calibrating, aligned, lock, under }: { heading: number; qiblaBearing: number; unavailable: boolean; calibrating: boolean; aligned: boolean; lock: Animated.Value; under: Animated.AnimatedInterpolation<number> }) {
  if (unavailable) {
    // No compass: the dial stays north-up, so the Kaaba marker already sits at the true bearing. Show it statically.
    return (
      <>
        <Text style={styles.readoutDeg} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.2}>
          {Math.round(qiblaBearing)}°
        </Text>
        <Text style={styles.readoutCard} maxFontSizeMultiplier={1.2}>{cardinalWord(toCardinal(qiblaBearing))}</Text>
      </>
    );
  }
  if (calibrating) return null;
  const deg = `${Math.round(heading)}°`;
  return (
    <>
      <View>
        <Animated.Text style={[styles.readoutDeg, { opacity: under }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.2}>
          {deg}
        </Animated.Text>
        <Animated.Text style={[styles.readoutDeg, styles.stack, { color: c.accent, opacity: lock }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.2}>
          {deg}
        </Animated.Text>
      </View>
      {/* Said in words as well as colour, so it doesn't rest on colour alone. */}
      <Text style={styles.readoutCard} maxFontSizeMultiplier={1.2}>{aligned ? 'Facing the Qibla' : cardinalWord(toCardinal(heading))}</Text>
    </>
  );
}

function Compass({
  headingAnim,
  heading,
  qiblaBearing,
  isAligned,
  hasLocation,
  calibrating,
  unavailable,
}: {
  headingAnim: Animated.Value;
  heading: number;
  qiblaBearing: number;
  isAligned: boolean;
  hasLocation: boolean;
  calibrating: boolean;
  unavailable: boolean;
}) {
  // One warm moment: the accent appears only when the phone is facing the Qibla, earned with a short native-driver
  // crossfade (ring, lubber, crosshair, the Kaaba marker taking the accent, readout) instead of an instant swap.
  const { reduceMotion, motion } = useDesignTheme();
  const lock = useRef(new Animated.Value(isAligned ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(lock, {
      toValue: isAligned ? 1 : 0,
      duration: reduceMotion ? motion.duration.reducedFade : motion.duration.standard,
      useNativeDriver: true,
    }).start();
  }, [isAligned, reduceMotion, lock, motion]);

  // Underlays vanish at the very end of the crossfade so anti-aliased edges never fringe through the accent copy.
  // Memoised so the memoised Rose receives a stable prop and skips re-render on every heading change.
  const under = useMemo(() => lock.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }), [lock]);

  const a11yLabel = unavailable
    ? `Qibla is ${Math.round(qiblaBearing)} degrees from north, ${CARDINAL_WORDS[toCardinal(qiblaBearing)]}.`
    : calibrating
      ? 'Compass is calibrating.'
      : isAligned
        ? `Facing the Qibla. Heading ${Math.round(heading)} degrees, ${CARDINAL_WORDS[toCardinal(heading)]}.`
        : `Heading ${Math.round(heading)} degrees, ${CARDINAL_WORDS[toCardinal(heading)]}.${hasLocation ? ` Qibla is at ${Math.round(qiblaBearing)} degrees.` : ''}`;

  return (
    <View style={styles.dialWrap} accessible accessibilityRole="image" accessibilityLabel="Qibla compass" accessibilityValue={{ text: a11yLabel }}>
      {/* Fixed lubber pointer at the top: north-red until the Qibla is locked, then the accent (stacked, opacity crossfade) */}
      <Animated.View style={[styles.lubber, { borderTopColor: c.danger, opacity: under }]} />
      <Animated.View style={[styles.lubber, { borderTopColor: c.accent, opacity: lock }]} />

      <View style={styles.dial}>
        {/* Fixed crosshair */}
        <Animated.View style={[styles.crossV, { backgroundColor: c.hairline, opacity: under }]} />
        <Animated.View style={[styles.crossH, { backgroundColor: c.hairline, opacity: under }]} />
        <Animated.View style={[styles.crossV, { backgroundColor: c.accentSoft, opacity: lock }]} />
        <Animated.View style={[styles.crossH, { backgroundColor: c.accentSoft, opacity: lock }]} />

        <Rose headingAnim={headingAnim} qiblaBearing={qiblaBearing} hasLocation={hasLocation} lock={lock} under={under} />

        {/* Aligned ring: constant width, fades in over the hairline ring */}
        <Animated.View pointerEvents="none" style={[styles.ring, { opacity: lock }]} />

        {/* Fixed center heading readout */}
        <View style={styles.readout} pointerEvents="none">
          <Readout heading={heading} qiblaBearing={qiblaBearing} unavailable={unavailable} calibrating={calibrating} aligned={isAligned} lock={lock} under={under} />
        </View>
      </View>
    </View>
  );
}

export default function QiblaScreen() {
  const { cityName, status, location, hasRestored, permission } = useLocation();
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  // Home's sky for this moment behind the compass, and everything on it in the sky's tone, as Home sets it.
  const homeSky = useHomeSky();
  const period = homeSky?.period ?? 'night';
  const toneName = SCENES[period].full.tone;
  const ink = useMemo(() => {
    const tone = SKY_TONES[toneName];
    return { ...tone, hex: Object.fromEntries(Object.entries(tone).map(([k, v]) => [k, toHex(v)])) as Record<keyof typeof tone, string> };
  }, [toneName]);
  // The sky about the middle of the screen, where the dial is: the disc the Kaaba rides on.
  const face = SCENES[period].full.sky.reduce((best, stop) => (Math.abs(stop[1] - 0.45) < Math.abs(best[1] - 0.45) ? stop : best))[0];
  useFocusedStatusBar(toneName === 'dark' ? 'dark' : 'light');
  const latitude = location?.latitude ?? null;
  const longitude = location?.longitude ?? null;
  // The compass only runs while this tab is on screen.
  const focused = useIsFocused();
  // A chosen city is honoured as is; otherwise the compass takes a fresh fix each time it opens.
  // The compass is drawn natively where the build has it (SwiftUI, turned by Core Location at the
  // display's rate); the JavaScript one is for builds from before it.
  const qibla = useQibla(latitude, longitude, focused, !location?.isManual, hasNativeCompass);
  const [native, setNative] = useState<CompassStatus | null>(null);
  const [restartNonce, setRestartNonce] = useState(0);
  const heading = native ? native.heading : qibla.heading;
  const settled = native ? native.settled : qibla.settled;
  const accuracy = native ? native.accuracy : qibla.headingAccuracy;
  const stalled = native ? native.stalled : qibla.stalled;
  const tryAgain = () => (hasNativeCompass ? setRestartNonce((n) => n + 1) : qibla.restart());
  // Unresolved location (denied, failed, or never resolved) must not present Mecca's bearing as the user's.
  const error = status === 'denied' || status === 'error' || (status === 'idle' && hasRestored && !location?.isManual);
  // Only native code can tell that a device has no magnetometer at all (a Wi-Fi iPad).
  const compassUnavailable = native?.available === false;
  // Accuracy levels from expo-location: 3 within 20 degrees, 2 within 35, 1 within 50, 0 worse.
  // Below 2 the dial can't be trusted, so ask for calibration; at 2, show it but say so.
  // Also while the readings settle after the compass starts (each time the tab opens).
  const calibrating = !compassUnavailable && (!settled || (accuracy >= 0 && accuracy <= 1));
  const settling = !compassUnavailable && !settled && accuracy !== 0 && accuracy !== 1;
  const lowAccuracy = accuracy === 2;
  // The compass is usually ready in a blink: where you are shows from the start, and how to help it
  // only if it's still not sure after a while.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!focused || !(calibrating || lowAccuracy)) {
      setSlow(false);
      return;
    }
    const id = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(id);
  }, [focused, calibrating, lowAccuracy]);

  // Only count a lock when the compass is real, calibrated, and this tab is on screen (no buzzing from another tab,
  // no false lock from the static 0 heading when there is no compass).
  // Only call it facing the Qibla when the compass is at its best accuracy.
  const aligned = native ? native.aligned && focused : qibla.isAligned && qibla.headingAccuracy === 3 && focused;

  const wasAligned = useRef(false);
  const lastLockAt = useRef(0);
  useEffect(() => {
    // The native compass taps and announces it itself, in step with the dial taking the accent.
    if (!hasNativeCompass && aligned && !wasAligned.current && Date.now() - lastLockAt.current > 1500) {
      lastLockAt.current = Date.now();
      haptic.medium();
      AccessibilityInfo.announceForAccessibility('Facing the Qibla');
    }
    wasAligned.current = aligned;
  }, [aligned]);

  // Turning towards the Qibla without looking: vibrations that quicken as it nears, and spoken turns
  // under VoiceOver.
  const { accessibility } = useSettings();
  const guiding = focused && settled && qibla.hasLocation && !compassUnavailable && !stalled && !aligned && !error;
  // Degrees to turn: positive is right.
  const turn = ((((qibla.qiblaBearing - heading) % 360) + 540) % 360) - 180;
  const turnRef = useRef(turn);
  turnRef.current = turn;

  useEffect(() => {
    if (!guiding || !accessibility.qiblaVibration) return;
    let timer: ReturnType<typeof setTimeout>;
    const pulse = () => {
      haptic.light();
      timer = setTimeout(pulse, 160 + (Math.min(180, Math.abs(turnRef.current)) / 180) * 1300);
    };
    timer = setTimeout(pulse, 400);
    return () => clearTimeout(timer);
  }, [guiding, accessibility.qiblaVibration]);

  useEffect(() => {
    if (!guiding || !accessibility.qiblaSpoken) return;
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const say = () => {
      const by = Math.round(Math.abs(turnRef.current) / 5) * 5;
      if (by > 0) AccessibilityInfo.announceForAccessibility(`Turn ${turnRef.current > 0 ? 'right' : 'left'} ${by} degrees`);
    };
    AccessibilityInfo.isScreenReaderEnabled().then((on) => {
      if (!alive || !on) return;
      say();
      timer = setInterval(say, 4000);
    });
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [guiding, accessibility.qiblaSpoken]);

  const warned = useRef(false);
  useEffect(() => {
    // Only once it's seen: the tab is built before it's opened.
    if (!focused) return;
    if (error && !warned.current) haptic.warning();
    warned.current = error;
  }, [error, focused]);

  const { width, height } = useWindowDimensions();

  // The words at the top: which way to turn, or that you're facing it. While the compass picks up again
  // (each time the tab opens) the last words stay, so nothing blinks or moves.
  const fresh: { title: string; sub: string; accent: boolean } | null =
    error || compassUnavailable || stalled || !qibla.hasLocation
      ? { title: 'Qibla', sub: qibla.hasLocation ? 'the way to the Kaaba' : 'Choose your city', accent: false }
      : qibla.toleranceDeg >= 30
        ? { title: 'Qibla', sub: 'Every direction faces it here', accent: false }
        : calibrating
          ? null
          : aligned
            ? { title: 'Facing', sub: 'the Qibla', accent: true }
            : { title: turn > 0 ? 'Turn right' : 'Turn left', sub: 'to face the Qibla', accent: false };
  const lastHero = useRef<{ title: string; sub: string; accent: boolean } | null>(null);
  if (fresh) lastHero.current = fresh;
  const hero = fresh ?? lastHero.current ?? { title: 'Qibla', sub: 'Finding your direction', accent: false };
  const heroAccent = hero.accent;

  const { reduceMotion, motion } = useDesignTheme();
  // Facing it is said with a check as well as the accent: on a light sky the accent is the text's own colour.
  const check = useRef(new Animated.Value(heroAccent ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(check, {
      toValue: heroAccent ? 1 : 0,
      duration: reduceMotion ? motion.duration.reducedFade : motion.duration.standard,
      useNativeDriver: true,
    }).start();
  }, [heroAccent, reduceMotion, motion, check]);

  // Which note is under the dial.
  const note = error ? 'error' : compassUnavailable ? 'none' : stalled ? 'stalled' : slow && settling ? 'settling' : slow && calibrating ? 'calibrating' : slow && lowAccuracy ? 'unsure' : 'place';

  // No header on this screen: the compass is the entire point, so it gets the space.
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();
  const gutter = width <= 375 ? space.lg : space.xl;

  // Where the words end, measured, so the clouds and the sun keep to the sky under them. Rounded and set
  // only when it changes, so a layout pass never loops; the last one is kept so a revisit starts there.
  const [heroBottom, setHeroBottom] = useState<number>(
    () => lastHeroBottom ?? insets.top + space.lg + typeTokens.scale.caption.line + space.xs + typeTokens.scale.hero.line + typeTokens.scale.title2.line,
  );
  const onHeroLayout = (e: LayoutChangeEvent) => {
    const bottom = Math.round(e.nativeEvent.layout.y + e.nativeEvent.layout.height);
    lastHeroBottom = bottom;
    setHeroBottom((prev) => (prev === bottom ? prev : bottom));
  };
  // Home's sky as it is, with its open sky moved down under the words (the same height as Home's).
  const skyTop = heroBottom + space.md;
  const zoneHeight = homeSky?.zone ? Math.max(0, homeSky.zone.bottom - homeSky.zone.top) : 0;
  const zone = homeSky?.zone ? { top: skyTop, bottom: skyTop + zoneHeight } : undefined;
  const groundLift = homeSky?.groundLift ?? tabBarHeight;

  // The hills' ridge, from the bottom of the screen: the notes sit in clear sky above it.
  const ridge = groundLift + Math.round((HILLS_UNITS * width) / 390);
  const footPad = Math.max(space.lg, ridge - tabBarHeight + space.md);
  // The compass fills the width it has, and on a short phone the height between the words and the notes.
  const fitHeight = height - skyTop - ridge - space.md - NOTE_RESERVE - space.md;
  const dialSize = Math.round(Math.max(width * 0.5, Math.min(width - gutter * 2, fitHeight, 380)));
  // The JavaScript compass (older builds) scales its fixed dial to the same size.
  const dialScale = Math.min(1, dialSize / (DIAL + 24));
  const distance = !error && qibla.hasLocation ? `${formatDistance(qibla.distanceKm, location?.countryCode)} to the Kaaba` : null;

  return (
    <View style={[styles.container, { backgroundColor: SCENES[period].full.sky[0][0], paddingTop: insets.top, paddingBottom: tabBarHeight }]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <SkyScene
          period={period}
          width={width}
          height={height}
          layout="full"
          clearTop={skyTop}
          zone={zone}
          arc={homeSky?.arc}
          lights={homeSky?.lights}
          weather={homeSky?.weather}
          blend={homeSky?.blend}
          moon={homeSky?.moon}
          groundLift={groundLift}
        />
      </View>
      {/* As Home: where you are, how far the Kaaba is and which way to turn at the top left, the compass in the open sky. */}
      <View style={[styles.hero, { paddingHorizontal: gutter }]} accessibilityLiveRegion="polite" onLayout={onHeroLayout}>
        {/* The distance goes on with the city, or as a whole under it when the two don't fit on one line. */}
        <View style={styles.eyebrowRow}>
          {(!distance || (!error && cityName)) && (
            <Text style={[styles.eyebrow, { color: ink.secondary }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
              {(!error && cityName ? `${cityName}${distance ? ',' : ''}` : null) || ' '}
            </Text>
          )}
          {distance && (
            <Text style={[styles.eyebrow, { color: ink.secondary }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
              {distance}
            </Text>
          )}
        </View>
        <Text style={[styles.heroText, { color: heroAccent ? ink.accent : ink.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.3}>
          {hero.title}
        </Text>
        {/* The check trails the words and is always laid out, so nothing moves when it fades in. */}
        <View style={styles.subRow}>
          <Text style={[styles.heroSub, styles.subText, { color: heroAccent ? ink.accent : ink.secondary }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {hero.sub}
          </Text>
          <Animated.View style={{ opacity: check }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <SymbolView
              name="checkmark.circle.fill"
              size={typeTokens.scale.title2.size}
              tintColor={ink.accent}
              style={{ width: typeTokens.scale.title2.size, height: typeTokens.scale.title2.size }}
            />
          </Animated.View>
        </View>
      </View>

      <View style={styles.middle}>
        {error ? null : hasNativeCompass ? (
          <QiblaCompass
            size={dialSize}
            qiblaBearing={qibla.qiblaBearing}
            hasLocation={qibla.hasLocation}
            tolerance={qibla.toleranceDeg}
            declination={qibla.declination}
            active={focused}
            restartNonce={restartNonce}
            textHex={ink.hex.text}
            secondaryHex={ink.hex.secondary}
            hairlineHex={ink.hex.hairline}
            rimHex={ink.hex.track}
            accentHex={ink.hex.accent}
            faceHex={face}
            subheadSize={typeTokens.scale.subhead.size}
            onStatus={setNative}
          />
        ) : (
          <View style={{ transform: [{ scale: dialScale }] }}>
            <Compass
              headingAnim={qibla.headingAnim}
              heading={qibla.heading}
              qiblaBearing={qibla.qiblaBearing}
              isAligned={aligned}
              hasLocation={qibla.hasLocation}
              calibrating={calibrating}
              unavailable={compassUnavailable}
            />
          </View>
        )}
      </View>

      {/* A note when the compass needs help, in clear sky above the hills. Each note fades in as it takes the last one's place. */}
      <View style={[styles.foot, { paddingHorizontal: gutter, paddingBottom: footPad }]}>
        <FadeIn key={note} style={styles.noteBlock}>
          {error ? (
            <View style={styles.errorState}>
              <Text style={[styles.infoText, { color: ink.secondary }]}>The Qibla depends on where you are. Choose your city to see it.</Text>
              <View style={styles.errorActions}>
                <Button label="Choose city" variant="secondary" onPress={() => setLocationSheetOpen(true)} />
                {permission === 'denied' && <Button label="Turn on location" variant="secondary" onPress={() => Linking.openSettings().catch(() => {})} />}
              </View>
            </View>
          ) : compassUnavailable ? (
            <Text style={[styles.infoText, { color: ink.secondary }]}>
              This device has no compass. Hold it with the top pointing north; the Qibla is{' '}
              {qibla.toleranceDeg >= 30 ? 'in every direction from here' : `${toCardinal(qibla.qiblaBearing)}, ${Math.round(qibla.qiblaBearing)}° from north`}.
            </Text>
          ) : stalled ? (
            <View style={styles.errorState}>
              <Text style={[styles.infoText, { color: ink.secondary }]}>The compass isn’t answering. Check it in Apple’s Compass app, then try again.</Text>
              <Button label="Try again" variant="secondary" onPress={tryAgain} />
            </View>
          ) : slow && settling ? (
            <Text style={[styles.infoText, { color: ink.secondary }]}>Hold your phone flat, away from magnets and metal.</Text>
          ) : slow && calibrating ? (
            <Text style={[styles.infoText, { color: ink.secondary }]}>Move your phone in a figure 8 a few times to calibrate the compass. Keep away from magnets and metal.</Text>
          ) : slow && lowAccuracy ? (
            <Text style={[styles.infoText, { color: ink.secondary }]}>The compass is a little unsure. Move your phone in a figure 8 to sharpen it.</Text>
          ) : null}
        </FadeIn>
      </View>
      <LocationSheet visible={locationSheetOpen} onClose={() => setLocationSheetOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg },
  hero: { paddingTop: space.lg },
  eyebrowRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs, marginBottom: space.xs },
  eyebrow: { ...textStyle('caption'), textTransform: 'uppercase', flexShrink: 1 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  subText: { flexShrink: 1 },
  heroText: { ...textStyle('hero'), color: c.skyText },
  heroSub: { ...textStyle('title2'), color: c.skyText },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  foot: { gap: space.md },
  noteBlock: { minHeight: 0 },

  dialWrap: { width: DIAL + 24, height: DIAL + 24, alignItems: 'center', justifyContent: 'center' },
  // Concentric with the dial border (the rose is a child of `dial`, so no offset).
  fill: { position: 'absolute', top: 0, left: 0, width: DIAL, height: DIAL },
  lubber: {
    position: 'absolute',
    top: 0,
    zIndex: 10,
    width: 0,
    height: 0,
    borderLeftWidth: 9,
    borderRightWidth: 9,
    borderTopWidth: 16,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  dial: {
    width: DIAL,
    height: DIAL,
    borderRadius: R,
    borderWidth: 1,
    borderColor: c.skyHairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crossV: { position: 'absolute', width: 1, height: DIAL - 8, backgroundColor: c.hairline },
  crossH: { position: 'absolute', height: 1, width: DIAL - 8, backgroundColor: c.hairline },
  markLetter: { ...textStyle('headline'), color: c.skyText },
  markNumber: { ...textStyle('caption'), color: c.skyTextSecondary },
  kaabaBox: { width: KAABA_SIZE, height: KAABA_SIZE },
  kaaba: { width: KAABA_SIZE, height: KAABA_SIZE, resizeMode: 'contain' },
  kaabaLocked: { position: 'absolute', top: 0, left: 0, width: KAABA_SIZE, height: KAABA_SIZE, resizeMode: 'contain' },
  // Aligned ring overlay: same circle as the dial, accent, fades in (the base hairline ring never changes width).
  ring: { position: 'absolute', top: -1, left: -1, width: DIAL, height: DIAL, borderRadius: R, borderWidth: 2, borderColor: c.accent },
  // Second copy of an element stacked exactly on the first (crossfaded with opacity).
  stack: { position: 'absolute', top: 0, left: 0, right: 0 },
  readout: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  readoutDeg: { ...textStyle('hero'), color: c.skyText, width: 190, textAlign: 'center' },
  readoutCard: { ...textStyle('subhead'), color: c.textSecondary },

  errorState: { alignItems: 'center', justifyContent: 'center', gap: space.lg },
  errorActions: { flexDirection: 'row', gap: space.md },
  infoText: { ...textStyle('subhead'), color: c.textSecondary, textAlign: 'center' },
});
