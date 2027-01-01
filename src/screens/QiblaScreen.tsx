import { useIsFocused } from '@react-navigation/native';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Linking, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../design/Button';
import { Glass, GlassButton } from '../design/Glass';
import { haptic } from '../design/haptics';
import { FadeIn } from '../design/Skeleton';
import { Text } from '../design/Text';
import { SchemeOverride, useTheme } from '../design/theme';
import { LocationSheet } from '../components/LocationSheet';
import { hasNativeCompass, QIBLA_COMPASS_SIZE, QiblaCompass, qiblaInk, qiblaRingRadius, skyFace, type CompassStatus, type QiblaBadge, type QiblaInk } from '../components/qibla/QiblaCompass';
import { QiblaWords } from '../components/qibla/QiblaWords';
import SkyScene from '../components/SkyScene';
import { HILLS_UNITS } from '../components/sky/SkyIllustration';
import { accentFor } from '../components/sky/blend';
import { useHomeSky } from '../components/sky/homeSky';
import { SCENES } from '../components/sky/palettes';
import { useLocation } from '../context/LocationContext';
import { useSettings } from '../context/SettingsContext';
import { useQibla } from '../hooks/useQibla';
import { useFocusedStatusBar } from '../hooks/useStatusBar';
import { useTabBarClearance, useTabBarHeight } from '../hooks/useTabBarHeight';
import { formatDistance } from '../utils/units';
import { palette, radius, space, TOUCH_TARGET, type as typeScale, type TypeVariant } from '../theme/theme';
import { SKY_PILL_GLYPH, SKY_PILL_TEXT } from './AthanScreen';
import { FIXED_MAX_SCALE } from './homeLayout';

/** How long the compass may take before the screen says how to help it. */
const SLOW_MS = 2500;

/** The open sky under the top block before Home has drawn its own (Home publishes the real one). */
const MIN_ZONE = space.xxxl;

/** Room kept at the foot for a note (two lines, or a line and a button, on glass), so the compass never moves when one appears. */
const NOTE_RESERVE = TOUCH_TARGET + space.md * 2;
// Open sky between the words and the compass's notch (the sun or moon is above the words, so well clear of it).
const DIAL_GAP = space.xxxl;
/** The gap over the dial, tightening a step at a time on a short phone. */
const DIAL_GAPS = [DIAL_GAP, space.xxl, space.lg, space.md];
// Clear sky kept between the compass's drawing and the hills.
const HILLS_GAP = space.sm;
// The headline, then the line under it, grow with the text up to twice its size; the dial gives way.
const HEAD_MAX_SCALE = 2;
const LINE_MAX_SCALE = 2;
// From this text size the type steps down a size, as the onboarding's Qibla step.
const COMPACT_SCALE = 1.2;
// On the tab, the Kaaba is white on a solid badge of its own hue, so it reads on night and day skies alike.
const BADGE: QiblaBadge = { fill: palette.tiles.green, glyph: palette.tiles.glyph };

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

/** The headline's sentences, as the onboarding's Qibla step. */
const HEADS = {
  right: 'Turn right',
  left: 'Turn left',
  facing: 'Facing the Qibla',
  // Without a compass, the way in words (see heads below).
  way: 'Qibla',
  find: 'Find the Qibla',
  near: 'At the Kaaba',
};
type HeadKey = keyof typeof HEADS;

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

  const { width, height, fontScale } = useWindowDimensions();

  // The words, as the onboarding's Qibla step: a headline (which way to turn, or that you're facing
  // it) and a line under it (how far). While the compass picks up again (each time the tab
  // opens) the last headline stays, so nothing blinks.
  const located = !error && qibla.hasLocation;
  const byKaaba = located && qibla.toleranceDeg >= 30;
  const freshHead: HeadKey | null = !located
    ? 'find'
    : byKaaba
      ? 'near'
      : compassUnavailable || stalled
        ? 'way'
        : calibrating
          ? null
          : aligned
            ? 'facing'
            : turn > 0
              ? 'right'
              : 'left';
  // Without a working compass the headline gives the way in words.
  const heads: Record<HeadKey, string> = located ? { ...HEADS, way: `Face ${cardinalWord(qibla.qiblaBearing)}` } : HEADS;
  const lastHead = useRef<HeadKey>('way');
  if (freshHead) lastHead.current = freshHead;
  const head = freshHead ?? lastHead.current;
  // VoiceOver hears the headline once it has settled (iOS has no live regions): not the turns, which
  // the spoken guidance says, nor facing it, which is announced as it locks.
  const spokenHead = useRef<HeadKey>(head);
  useEffect(() => {
    if (!focused || head === spokenHead.current) return;
    const timer = setTimeout(() => {
      spokenHead.current = head;
      if (head !== 'left' && head !== 'right' && head !== 'facing') AccessibilityInfo.announceForAccessibility(heads[head]);
    }, 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [head, focused]);

  // Which note is at the foot, if any.
  const note = error ? null : compassUnavailable ? 'none' : stalled ? 'stalled' : slow && settling ? 'settling' : slow && calibrating ? 'calibrating' : slow && lowAccuracy ? 'unsure' : null;

  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();
  const clearance = useTabBarClearance();
  const gutter = width <= 375 ? space.lg : space.xl;

  // The onboarding's type, smaller on a short phone or with large text, as there.
  const compact = height < 700 || fontScale > COMPACT_SCALE;
  const headVariant: TypeVariant = compact ? 'title1' : 'display';
  const lineVariant: TypeVariant = compact ? 'subhead' : 'body';
  const headGap = compact ? space.md : space.lg;

  // Layout: the city at the top, Home's open sky for the clouds and the sun or moon, the words, then
  // the compass as the hero, as big as the room left above the hills and the note's place allows.
  // One screen, never scrolling. The blocks are measured (set only when they change, so a layout
  // pass never loops); until then, worked out from the type sizes.
  const [topH, setTopH] = useState(() => lastTopH ?? insets.top + space.sm + TOUCH_TARGET);
  const [heroH, setHeroH] = useState(() => lastHeroH ?? typeScale.scale[headVariant].line + headGap + typeScale.scale[lineVariant].line);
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
  // The compass's room: from under the words to the hills (or the note's place, if that's higher).
  // The dial's drawing, not its square, is fitted: across, the Kaaba's reach meets the gutters; down,
  // the notch and the Kaaba stay inside the room (the square's clear corners may run past it).
  const hillsTop = height - groundLift - Math.round(HILLS_UNITS * (width / 390));
  const dialBottom = Math.min(hillsTop - HILLS_GAP, height - clearance - NOTE_RESERVE - space.md);
  // The dial wants half the width at least. On a short phone the gap over it comes in a step at a time
  // (on the grid) before the dial itself gets smaller; it is never drawn bigger than its room, so it
  // never runs onto the hills or the note.
  const wordsBottom = heroTop + heroH;
  const halfDial = width * 0.5 * DIAL_REACH_Y;
  const roomFor = (gap: number) => dialBottom - (wordsBottom + gap);
  const dialGap = DIAL_GAPS.find((g) => roomFor(g) >= halfDial) ?? DIAL_GAPS[DIAL_GAPS.length - 1];
  // Only at the accessibility text sizes, when the words leave no room for half a dial, the page scrolls
  // (the dial at half the width under them) rather than shrink the compass to nothing.
  const scroll = fontScale > FIXED_MAX_SCALE && roomFor(dialGap) < halfDial;
  const room = scroll ? halfDial : Math.max(0, roomFor(dialGap));
  const dialAcross = (width - gutter * 2) / DIAL_REACH_X;
  const dialDown = room / DIAL_REACH_Y;
  const dialSize = Math.round(Math.min(dialAcross, dialDown, QIBLA_COMPASS_SIZE * 1.5));
  const dialTop = wordsBottom + dialGap;

  // The sky where the Kaaba rides the top of the ring (where it is when you face it): the Kaaba is cut
  // in it on its solid badge.
  const [middle, setMiddle] = useState<{ y: number; h: number } | null>(null);
  const onMiddleLayout = (e: LayoutChangeEvent) => {
    const { y, height: h } = e.nativeEvent.layout;
    setMiddle((m) => (m && Math.abs(m.y - y) < 1 && Math.abs(m.h - h) < 1 ? m : { y, h }));
  };
  const kaabaY = middle ? middle.y + middle.h / 2 - qiblaRingRadius(dialSize) : dialTop + room / 2 - qiblaRingRadius(dialSize);
  const face = skyFace(period, Math.max(0, Math.min(1, kaabaY / height)), blend);

  const cityLabel = error || !cityName ? 'Choose city' : cityName;
  const miles = located ? formatDistance(qibla.distanceKm, location?.countryCode) : '';
  const lines = {
    // The city is on its button above: the line is the distance alone.
    from: byKaaba ? 'Any direction faces it' : `${miles} to Mecca`,
    none: error ? 'No city set' : 'Finding your location',
  };
  const line: keyof typeof lines = located ? 'from' : 'none';

  const openLocation = () => setLocationSheetOpen(true);
  const textOn = { color: ink.text };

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

      <QiblaPage scroll={scroll} bottom={clearance + NOTE_RESERVE}>
      {/* As Home: the city on the sky's glass, where it's changed. */}
      <View style={{ paddingTop: insets.top + space.sm, paddingHorizontal: gutter }} onLayout={onTopLayout}>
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
                  <Text variant="subhead" numberOfLines={1} maxFontSizeMultiplier={1.6} style={[textOn, SKY_PILL_TEXT]}>
                    {cityLabel}
                  </Text>
                </View>
              </GlassButton>
            ) : (
              <View style={styles.skyButton} />
            )}
          </SchemeOverride>
        </View>
      </View>

      {/* Home's open sky, for the clouds and the moon: nothing is laid over it. */}
      <View style={{ height: heroTop - topH }} />

      {/* The words, as the onboarding's Qibla step: which way to turn (or that you're facing it), then
          how far. Calm type, crossfading in place. */}
      <View
        style={{ paddingHorizontal: gutter }}
        accessible
        accessibilityRole="header"
        accessibilityLabel={`${heads[head]}. ${lines[line]}`}
        onLayout={onHeroLayout}
      >
        <QiblaWords lines={heads} current={head} color={ink.text} variant={headVariant} maxFontSizeMultiplier={HEAD_MAX_SCALE} />
        <View style={{ marginTop: headGap }}>
          <QiblaWords lines={lines} current={line} color={ink.secondary} variant={lineVariant} maxFontSizeMultiplier={LINE_MAX_SCALE} tabular />
        </View>
      </View>

      <View style={[styles.middle, { marginTop: dialGap, height: room }]} onLayout={onMiddleLayout}>
        {error ? (
          // No place, no Qibla: say so in clear sky, with the ways to give it one.
          <FadeIn style={[styles.errorState, { paddingHorizontal: gutter }]}>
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
            badge={BADGE}
          />
        )}
      </View>
      </QiblaPage>

      {/* A note when the compass needs help, on glass where Home keeps its ayah of the day. It sits in
          its own place, so the compass doesn't move when one appears. */}
      <View style={[styles.foot, { bottom: clearance, paddingHorizontal: gutter }]}>
        <View style={[styles.noteAnchor, { left: gutter, right: gutter }]}>
          <NoteCard note={note} scheme={glassScheme}>
            {/* What's wrong in the strong ink, what to do under it in the quiet one. */}
            {note === 'none' ? (
              <NoteText title="No compass" line={qibla.toleranceDeg >= 30 ? undefined : 'Use the sun or a landmark'} />
            ) : note === 'stalled' ? (
              <View style={styles.noteRow}>
                <View style={styles.flex}>
                  <NoteText title="Compass not responding" />
                </View>
                <Button label="Try again" variant="secondary" compact onPress={tryAgain} />
              </View>
            ) : note === 'settling' ? (
              <NoteText line="Hold your phone flat, away from metal" />
            ) : note === 'calibrating' ? (
              <NoteText title="Calibrating" line="Move your phone in a figure 8" />
            ) : note === 'unsure' ? (
              <NoteText title="Low accuracy" line="Move your phone in a figure 8" />
            ) : null}
          </NoteCard>
        </View>
      </View>
      <LocationSheet visible={locationSheetOpen} onClose={() => setLocationSheetOpen(false)} />
    </View>
  );
}

/** A note's words: what's wrong, then what to do about it. */
function NoteText({ title, line }: { title?: string; line?: string }) {
  return (
    <View style={{ gap: space.xxs }}>
      {title ? (
        <Text variant="footnote" maxFontSizeMultiplier={FIXED_MAX_SCALE} style={styles.noteTitle}>
          {title}
        </Text>
      ) : null}
      {line ? (
        <Text variant="footnote" color={title ? 'textSecondary' : 'text'} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
          {line}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Qibla's page: one fixed screen that fits every iPhone, or, only at the accessibility text sizes when
 * the words leave the dial no room, a scrolling one (no bounce when it all fits).
 */
function QiblaPage({ scroll, bottom, children }: { scroll: boolean; bottom: number; children: React.ReactNode }) {
  if (!scroll) return <>{children}</>;
  return (
    <ScrollView style={styles.flex} contentContainerStyle={{ paddingBottom: bottom }} contentInsetAdjustmentBehavior="never" alwaysBounceVertical={false}>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  chrome: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md },
  skyButton: { height: TOUCH_TARGET, paddingHorizontal: space.lg, borderRadius: radius.pill },
  pill: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 },
  shrink: { flexShrink: 1 },
  flex: { flex: 1 },
  middle: { alignItems: 'center', justifyContent: 'center' },
  foot: { position: 'absolute', left: 0, right: 0, height: NOTE_RESERVE },
  // The note grows up from the foot (over the compass's own margin) rather than pushing anything.
  noteAnchor: { position: 'absolute', bottom: 0 },
  note: { borderCurve: 'continuous' },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  noteTitle: { fontWeight: '600' },
  errorState: { alignItems: 'center', justifyContent: 'center', gap: space.lg },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md },
});
