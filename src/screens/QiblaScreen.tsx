import { useIsFocused } from '@react-navigation/native';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Linking, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../design/Button';
import { Glass, GlassButton } from '../design/Glass';
import { haptic } from '../design/haptics';
import { FadeIn } from '../design/Skeleton';
import { Text } from '../design/Text';
import { SchemeOverride, useTheme } from '../design/theme';
import { LocationSheet } from '../components/LocationSheet';
import { hasNativeCompass, QIBLA_COMPASS_SIZE, QiblaCompass, qiblaInk, qiblaRingRadius, skyFace, type CompassStatus, type QiblaInk } from '../components/qibla/QiblaCompass';
import SkyScene from '../components/SkyScene';
import { accentFor } from '../components/sky/blend';
import { useHomeSky } from '../components/sky/homeSky';
import { SCENES } from '../components/sky/palettes';
import { useLocation } from '../context/LocationContext';
import { useSettings } from '../context/SettingsContext';
import { useQibla } from '../hooks/useQibla';
import { useFocusedStatusBar } from '../hooks/useStatusBar';
import { useTabBarClearance, useTabBarHeight } from '../hooks/useTabBarHeight';
import { formatDistance } from '../utils/units';
import { radius, space, TOUCH_TARGET, type as typeScale } from '../theme/theme';
import { FIXED_MAX_SCALE, SKY_PILL_GLYPH, SKY_PILL_TEXT } from './AthanScreen';

/** How long the compass may take before the screen says how to help it. */
const SLOW_MS = 2500;

/** The open sky under the top block before Home has drawn its own (Home publishes the real one). */
const MIN_ZONE = space.xxxl;

/** Room kept at the foot for a note (two lines, or a line and a button, on glass), so the compass never moves when one appears. */
const NOTE_RESERVE = TOUCH_TARGET + space.md * 2;

/** The top block and the words, as last laid out, kept across visits so nothing jumps on a revisit. */
let lastTopH: number | null = null;
let lastHeroH: number | null = null;

/**
 * The dial's drawing within its square (both dials share it): the Kaaba's edge sits 132/324 of the
 * side out from the centre at the sides and bottom, the notch 144/324 at the top. The rest of the
 * square is clear sky, so it may run past its box.
 */
const DIAL_REACH_X = (132 * 2) / 324;
const DIAL_REACH_Y = (144 * 2) / 324;

const CARDINAL_WORDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
function cardinalWord(deg: number): string {
  return CARDINAL_WORDS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** A spoken turn without numbers: the vibrations say how near it is, the words say which way and roughly how far. */
function spokenTurn(turn: number): string | null {
  const by = Math.abs(turn);
  const dir = turn > 0 ? 'right' : 'left';
  if (by < 3) return null;
  if (by <= 20) return `Turn a little ${dir}`;
  if (by <= 70) return `Turn ${dir}`;
  if (by <= 135) return `Turn ${dir}, a long way`;
  return `Turn around, to the ${dir}`;
}

/**
 * A note on the sky's glass, as Home's ayah of the day: the glass forms when there's something to say
 * and dissolves when there isn't; the words fade in as each note takes the last one's place.
 */
function NoteCard({ note, scheme, children }: { note: string | null; scheme: 'light' | 'dark'; children: React.ReactNode }) {
  const t = useTheme();
  // Mounted with no glass, then the glass forms (glass that is there at once never forms).
  const [formed, setFormed] = useState(false);
  const [held, setHeld] = useState<{ note: string; children: React.ReactNode } | null>(note ? { note, children } : null);
  useEffect(() => {
    if (note) {
      setHeld({ note, children });
      const id = requestAnimationFrame(() => setFormed(true));
      return () => cancelAnimationFrame(id);
    }
    setFormed(false);
    // The last words stay while the glass dissolves.
    const id = setTimeout(() => setHeld(null), 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note]);
  // The same note's words can change (a button appears): keep them current.
  const content = note ? children : held?.children;
  if (!held && !note) return null;
  return (
    <SchemeOverride scheme={scheme}>
      <Glass shown={formed && !!note} style={[styles.note, { borderRadius: radius.card, paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md }]}>
        <FadeIn key={note ?? held?.note} when={formed && !!note}>
          {content}
        </FadeIn>
      </Glass>
    </SchemeOverride>
  );
}

export default function QiblaScreen() {
  const t = useTheme();
  const { cityName, location, hasRestored, permission, isDefault } = useLocation();
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  // Home's sky for this moment behind the compass, and everything on it in the sky's tone, as Home sets it.
  const homeSky = useHomeSky();
  const period = homeSky?.period ?? 'night';
  const blend = homeSky?.blend ?? null;
  const toneName = SCENES[period].full.tone;
  const ink = useMemo<QiblaInk>(() => {
    const base = qiblaInk(toneName, t.highContrast);
    return blend && !t.highContrast ? { ...base, accent: accentFor(period, blend.to, blend.colorK) } : base;
  }, [toneName, t.highContrast, blend, period]);
  // The buttons' glass, in the sky's light or dark, as Home's.
  const glassScheme = toneName === 'light' ? 'dark' : 'light';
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
  // Only while the times are still Mecca's stand-in (no real place yet): its bearing must never pass
  // as the user's. A saved city, or a last fix, still gets the compass if a fresh fix fails.
  const error = isDefault;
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
      const words = spokenTurn(turnRef.current);
      if (words) AccessibilityInfo.announceForAccessibility(words);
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

  // The words, as Home's next prayer: which way to turn, or that you're facing it. While the compass
  // picks up again (each time the tab opens) the last words stay, so nothing blinks or moves.
  const fresh: { title: string; sub: string; facing: boolean } | null =
    error || compassUnavailable || stalled || !qibla.hasLocation
      ? { title: 'Qibla', sub: error || !qibla.hasLocation ? 'No location yet' : 'the way to the Kaaba', facing: false }
      : qibla.toleranceDeg >= 30
        ? { title: 'Qibla', sub: 'Every direction faces it here', facing: false }
        : calibrating
          ? null
          : aligned
            ? { title: 'Facing', sub: 'the Qibla', facing: true }
            : { title: turn > 0 ? 'Turn right' : 'Turn left', sub: 'to face the Qibla', facing: false };
  const lastHero = useRef<{ title: string; sub: string; facing: boolean } | null>(null);
  if (fresh) lastHero.current = fresh;
  const hero = fresh ?? lastHero.current ?? { title: 'Qibla', sub: 'Finding your direction', facing: false };

  // Facing it is said with a check after the words; the words keep the sky's own ink, as Home's do.
  const check = useRef(new Animated.Value(hero.facing ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(check, {
      toValue: hero.facing ? 1 : 0,
      duration: t.reduceMotion ? t.motion.duration.reducedFade : t.motion.duration.standard,
      useNativeDriver: true,
    }).start();
  }, [hero.facing, t.reduceMotion, t.motion, check]);

  // Which note is at the foot, if any.
  const note = error ? null : compassUnavailable ? 'none' : stalled ? 'stalled' : slow && settling ? 'settling' : slow && calibrating ? 'calibrating' : slow && lowAccuracy ? 'unsure' : null;

  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();
  const clearance = useTabBarClearance();
  const gutter = width <= 375 ? space.lg : space.xl;

  // Layout, as Home's: the city and the line under it at the top, open sky for the clouds and the
  // moon, the words, then the compass as the hero, filling the room left down to the note's place at
  // the foot (as Home's list fills down to its tab bar), so the weight sits low. One screen,
  // never scrolling. The blocks are measured (set only when they change, so a layout pass never
  // loops); until then, worked out from the type sizes.
  const [topH, setTopH] = useState(() => lastTopH ?? insets.top + space.sm + TOUCH_TARGET + space.sm + typeScale.scale.footnote.line);
  const [heroH, setHeroH] = useState(() => lastHeroH ?? typeScale.scale.hero.line + typeScale.scale.title2.line);
  const onTopLayout = (e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    lastTopH = h;
    setTopH((v) => (v === h ? v : h));
  };
  const onHeroLayout = (e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    lastHeroH = h;
    setHeroH((v) => (v === h ? v : h));
  };
  // The sky is Home's exactly as Home draws it (published by Home): the same open sky, clouds, sun or
  // moon and hills, so switching tabs changes nothing in it. The words start where Home's do, under
  // that open sky, and the compass takes the room left.
  const zone = homeSky?.zone ?? { top: topH, bottom: topH + MIN_ZONE * 2 };
  const clearTop = homeSky?.clearTop ?? insets.top + space.sm + TOUCH_TARGET;
  const groundLift = homeSky?.groundLift ?? tabBarHeight;
  const heroTop = Math.max(topH, zone.bottom);
  // The middle's height. The dial's drawing, not its square, is fitted: across, the Kaaba's reach
  // meets the gutters; down, the notch and the Kaaba stay inside the middle (the square's clear
  // corners may run over the margins, where a note can still grow up over them).
  const room = height - heroTop - heroH - space.lg - NOTE_RESERVE - space.md - clearance;
  const dialAcross = (width - gutter * 2) / DIAL_REACH_X;
  const dialDown = room / DIAL_REACH_Y;
  const dialSize = Math.round(Math.max(width * 0.5, Math.min(dialAcross, dialDown, QIBLA_COMPASS_SIZE * 1.5)));

  // The sky where the Kaaba rides the top of the ring (where it is when you face it): the small disc
  // it sits on, so the ring stops under it without a mark of its own.
  const [middle, setMiddle] = useState<{ y: number; h: number } | null>(null);
  const onMiddleLayout = (e: LayoutChangeEvent) => {
    const { y, height: h } = e.nativeEvent.layout;
    setMiddle((m) => (m && Math.abs(m.y - y) < 1 && Math.abs(m.h - h) < 1 ? m : { y, h }));
  };
  const kaabaY = middle ? middle.y + middle.h / 2 - qiblaRingRadius(dialSize) : heroTop + heroH + space.lg;
  const face = skyFace(period, Math.max(0, Math.min(1, kaabaY / height)), blend);

  const distance = !error && qibla.hasLocation ? `${formatDistance(qibla.distanceKm, location?.countryCode)} to the Kaaba` : null;
  const cityLabel = error || !cityName ? 'Choose city' : cityName;

  const openLocation = () => setLocationSheetOpen(true);
  const textOn = { color: ink.text };
  const textSoft = { color: ink.secondary };

  return (
    <View style={[styles.container, { backgroundColor: SCENES[period].full.sky[0][0] }]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <SkyScene
          period={period}
          width={width}
          height={height}
          layout="full"
          clearTop={clearTop}
          zone={zone}
          arc={homeSky?.arc}
          lights={homeSky?.lights}
          weather={homeSky?.weather}
          blend={homeSky?.blend}
          moon={homeSky?.moon}
          groundLift={groundLift}
        />
      </View>

      {/* As Home: the city on the sky's glass, and under it how far the Kaaba is. */}
      <View style={{ paddingTop: insets.top + space.sm, paddingHorizontal: gutter, gap: space.sm }} onLayout={onTopLayout}>
        <View style={styles.chrome}>
          <SchemeOverride scheme={glassScheme}>
            {hasRestored ? (
              <GlassButton onPress={openLocation} label={`${cityLabel}, location`} hint="Changes the city" style={[styles.skyButton, styles.shrink]}>
                <View style={styles.pill}>
                  <SymbolView
                    name={error ? 'location.slash.fill' : location?.isManual ? 'mappin.circle.fill' : 'location.fill'}
                    size={SKY_PILL_GLYPH}
                    weight="semibold"
                    tintColor={ink.text}
                    style={{ width: space.lg, height: space.lg }}
                  />
                  <Text variant="subhead" numberOfLines={1} style={[textOn, SKY_PILL_TEXT]}>
                    {cityLabel}
                  </Text>
                </View>
              </GlassButton>
            ) : (
              <View style={styles.skyButton} />
            )}
          </SchemeOverride>
        </View>
        <View style={styles.metaLine} accessible accessibilityLabel={distance ?? undefined}>
          <Text variant="footnote" numberOfLines={1} style={[textOn, styles.shrink]}>
            {distance ?? ' '}
          </Text>
        </View>
      </View>

      {/* Home's open sky, for the clouds and the moon: nothing is laid over it. */}
      <View style={{ height: heroTop - topH }} />

      {/* The words, in Home's hero: which way to turn, then what for. */}
      <View style={{ paddingHorizontal: gutter }} accessibilityLiveRegion="polite" onLayout={onHeroLayout}>
        <Text variant="hero" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={textOn}>
          {hero.title}
        </Text>
        {/* The check trails the words and is always laid out, so nothing moves when it fades in. */}
        <View style={styles.subRow}>
          <Text variant="title2" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} style={[textOn, styles.shrink]}>
            {hero.sub}
          </Text>
          <Animated.View style={{ opacity: check }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <SymbolView
              name="checkmark.circle.fill"
              size={typeScale.scale.title2.size}
              tintColor={ink.text}
              style={{ width: typeScale.scale.title2.size, height: typeScale.scale.title2.size }}
            />
          </Animated.View>
        </View>
      </View>

      <View style={[styles.middle, { marginTop: space.lg }]} onLayout={onMiddleLayout}>
        {error ? (
          // No place, no Qibla: say so in clear sky, with the ways to give it one.
          <FadeIn style={[styles.errorState, { paddingHorizontal: gutter }]}>
            <Text variant="subhead" style={[textSoft, styles.center]}>
              The Qibla depends on where you are.
            </Text>
            <SchemeOverride scheme={glassScheme}>
              <View style={styles.actions}>
                <Button label="Choose city" variant="secondary" onPress={openLocation} />
                {permission === 'denied' && <Button label="Turn on location" variant="secondary" onPress={() => Linking.openSettings().catch(() => {})} />}
              </View>
            </SchemeOverride>
          </FadeIn>
        ) : (
          <QiblaCompass
            qibla={qibla}
            size={dialSize}
            ink={ink}
            face={face}
            active={focused}
            aligned={aligned}
            unavailable={compassUnavailable}
            restartNonce={restartNonce}
            onStatus={setNative}
          />
        )}
      </View>

      {/* A note when the compass needs help, on glass where Home keeps its ayah of the day. It sits in
          its own place, so the compass doesn't move when one appears. */}
      <View style={[styles.foot, { marginTop: space.md, marginBottom: clearance, paddingHorizontal: gutter }]}>
        <View style={[styles.noteAnchor, { left: gutter, right: gutter }]}>
          <NoteCard note={note} scheme={glassScheme}>
            {note === 'none' ? (
              <Text variant="footnote" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
                This device has no compass. Hold it with the top pointing north; the Qibla is{' '}
                {qibla.toleranceDeg >= 30 ? 'in every direction from here' : `to the ${cardinalWord(qibla.qiblaBearing)}`}.
              </Text>
            ) : note === 'stalled' ? (
              <View style={styles.noteRow}>
                <Text variant="footnote" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={styles.flex}>
                  The compass isn’t answering. Check it in Apple’s Compass app, then try again.
                </Text>
                <Button label="Try again" variant="secondary" compact onPress={tryAgain} />
              </View>
            ) : note === 'settling' ? (
              <Text variant="footnote" maxFontSizeMultiplier={FIXED_MAX_SCALE}>Hold your phone flat, away from magnets and metal.</Text>
            ) : note === 'calibrating' ? (
              <Text variant="footnote" maxFontSizeMultiplier={FIXED_MAX_SCALE}>Move your phone in a figure 8 a few times to calibrate it. Keep away from magnets and metal.</Text>
            ) : note === 'unsure' ? (
              <Text variant="footnote" maxFontSizeMultiplier={FIXED_MAX_SCALE}>The compass is a little unsure. Move your phone in a figure 8 to sharpen it.</Text>
            ) : null}
          </NoteCard>
        </View>
      </View>
      <LocationSheet visible={locationSheetOpen} onClose={() => setLocationSheetOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  chrome: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md },
  skyButton: { height: TOUCH_TARGET, paddingHorizontal: space.lg, borderRadius: radius.pill },
  pill: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 },
  metaLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md },
  shrink: { flexShrink: 1 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  foot: { height: NOTE_RESERVE },
  // The note grows up from the foot (over the compass's own margin) rather than pushing anything.
  noteAnchor: { position: 'absolute', bottom: 0 },
  note: { borderCurve: 'continuous' },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  errorState: { alignItems: 'center', justifyContent: 'center', gap: space.lg },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md },
});
