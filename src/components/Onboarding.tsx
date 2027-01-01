import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ATHAN_VOICES, athanVoice, DEFAULT_ATHAN_VOICE } from '../config/athanVoices';
import { useLocation } from '../context/LocationContext';
import { useOnboarding } from '../context/OnboardingContext';
import { AsrMadhab, DEFAULT_SETTINGS, PrayerKey, useSettings } from '../context/SettingsContext';
import { Button } from '../design/Button';
import { haptic } from '../design/haptics';
import { ListGroup, ListRow } from '../design/List';
import { PressableScale } from '../design/PressableScale';
import { Text } from '../design/Text';
import { SchemeOverride, useTheme } from '../design/theme';
import { Toggle } from '../design/Toggle';
import { resolvePalette } from '../design/tokens';
import { distanceKm } from '../hooks/useLocation';
import { useQibla } from '../hooks/useQibla';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import { loadReciterPictures, useReciterPictures } from '../recitation/reciterPictures';
import { DEFAULT_RECITER, getReciter, RECITERS } from '../recitation/reciters';
import { control, palette, space, TOUCH_TARGET, type as typeScale, type TypeVariant } from '../theme/theme';
import { playAthanPreview, stopAthanPreview } from '../utils/athanPreview';
import { calcMethodForCountry } from '../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../utils/notifications';
import { getPrayerTimes } from '../utils/prayerEngine';
import { formatClock, localDayAnchor } from '../utils/time';
import { formatDistance } from '../utils/units';
import { LocationSheet } from './LocationSheet';
import { BackButton, ChoiceRow, EdgeSwipe, NAME_LINES, NAME_SCALE, ReciterTile, TextAction } from './onboarding/Chrome';
import { playFatihah, preloadFatihahs, stopFatihah, type FatihahEvent } from './onboarding/fatihahPreview';
import {
  compassUnder,
  DEFAULT_MINUTES_BEFORE,
  facingQibla,
  galleryShape,
  homeArc,
  fullName,
  isCompact,
  KAABA,
  layoutOf,
  nameLines,
  nextIndex,
  notificationSamples,
  onboardingGrid,
  periodNow,
  prevIndex,
  statementTop,
  STEP_ARC,
  STEP_SKY,
  STEPS,
  stepGrid,
  sunArc,
  welcomeGrid,
  type Flow,
  type Step,
} from './onboarding/logic';
import { OnboardingSky } from './onboarding/OnboardingSky';
import { SwapLine } from './onboarding/SwapLine';
import { NotificationPreview, notificationPreviewHeight, PREVIEW_AYAH } from './onboarding/NotificationPreview';
import { useReciterChoice } from './onboarding/useReciterChoice';
import { FadeScroll } from './onboarding/FadeScroll';
import { Greeting } from './onboarding/Greeting';
import { ReciterPicture } from './quran/ReciterPicture';
import { hasNativeCompass, QIBLA_COMPASS_SIZE, QiblaCompass, qiblaInk, skyFace, type CompassStatus } from './qibla/QiblaCompass';
import type { ScenePeriod } from './SkyScene';
import { useHomeSky } from './sky/homeSky';
import { moonPhase } from './sky/moon';
import { HALO, SCENES, SKY_TONES, SKY_TONES_STRONG } from './sky/palettes';
import { arcPoint, HILLS_UNITS } from './sky/SkyIllustration';

/**
 * First-run setup as one day passing over Home's own sky, which stays mounted throughout: Fajr on the
 * welcome, then sunrise, midday, Asr, Maghrib, after sunset and the night, and last the sky Home is
 * showing now, so the hand-off to Home has no cut. Every answer is written straight through the
 * settings, location and recitation contexts, so it takes effect at once and can be changed later.
 *
 *  1 Welcome (السلام عليكم written out, right to left)  2 Where you are (location, on tap; with the compass for finding the Qibla)  3 Asr time
 *  4 Notifications (the iOS prompt, on tap)  5 Reminders (which kinds, with notifications on)
 *  6 Sound (with notifications on)  7 Reciter (with the Quran tab; a tap plays them reciting
 *  Al-Fatihah)  8 Bismillah, on Home's own sky, and into the app.
 *
 * One grid for every step (onboardingGrid), in Apple's setup rhythm: Back and Skip in the top bar, the
 * headline in the upper third at the same place on every step, the step's content straight under its
 * own words, and the button at the foot (the safe area plus md) over the hills, which run with the sky
 * to the bottom edge. The welcome sets its greeting large a little above the middle; the last word sits
 * in the middle of Home's own sky; the Qibla puts the compass under its words; a choice has its rows,
 * banners or faces under the words and its sun or moon in the open sky under them (stepGrid). Every step's words and content are laid out out of sight first, and the
 * grid is placed from those, so nothing is estimated and nothing moves once it shows. The optional
 * steps have a Skip that keeps the usual choice. The whole flow is one fixed screen: a step's content
 * scrolls, fading at its edge, only where even the room down to the button is too little.
 */

// How far each kind of text grows with Dynamic Type.
const SCALE = { headline: 2, body: 2, footnote: 2 };
// The sky's own crossfade between steps (shorter than Home's slow one: a step is a moment).
const SKY_FADE_MS = 700;
// The sun gliding to the chosen Asr time.
const ASR_GLIDE_MS = 520;
// The welcome's greeting written out once, as the flow opens, inked right to left as a pen moves.
const GREETING_DRAW_MS = 2000;
// The welcome's moon drifting up once (about 6 points: a hundredth of its arc near the horizon).
const WELCOME_DRIFT_MS = 1200;
const WELCOME_DRIFT_ARC = 0.01;
// Steps cross-fade: the one leaving fades over this long as it settles a little up (down going back),
// while the next fades in over XFADE_MS rising the same way, on the same spring.
const LEAVE_MS = 280;
const LEAVE_BY = space.sm;
const XFADE_MS = 300;
// The words arriving: from a little below (above going back), one after another, on one spring.
const ARRIVE_FROM = space.sm;
const ARRIVE_STAGGER = 60;
// The tiles and faces after them, the same way.
const ITEM_STAGGER = ARRIVE_STAGGER;
const ITEM_FROM = space.sm;
// Bismillah: the words go, then the whole layer fades away over Home's own sky.
const BISMILLAH_FADE_MS = 600;
// Before there's a place, the compass waits dimmed.
const COMPASS_DIM = 0.4;
// Where the compass draws, as shares of its square down from its top (both dials are laid out the
// same in a 324 point square): its topmost mark, the notch over the ring (at about 0.057), and its
// lowest, the Kaaba's badge riding the ring (about 0.91). Each with a little to spare.
const NOTCH_AT = 0.05;
const DIAL_BOTTOM = 0.92;
// Across, the drawing reaches the Kaaba's edge 132 of 324 out from the centre each way (as the Qibla tab fits it).
const DIAL_REACH_X = (132 * 2) / 324;
// Never two haptics closer than this.
const HAPTIC_GAP_MS = 300;
// The reciters' faces: three to a row (2, 3, 3, 2), as big as the room allows, never smaller or bigger
// than these (see galleryShape).
const FACE_MIN = space.huge;
const FACE_MAX = space.giant + space.xxl;
// The reciter whose Al-Fatihah is on its way or being heard.
type Preview = { id: string; state: 'loading' | 'playing' } | null;

type Notif = 'unknown' | 'undetermined' | 'asking' | 'granted' | 'denied';

// One step, built: its words, its content, and its buttons.
type Built = {
  heads: Record<string, string>;
  head: string;
  lines: Record<string, string> | null;
  line: string;
  tabular: boolean;
  headlineLabel: string;
  object: React.ReactNode;
  primary: { label: string; onPress: () => void; loading?: boolean };
  secondary: { label: string; onPress: () => void } | null;
};

const SECOND_VOICE = 'qassas';
// The schools under each Asr choice wrap rather than cut off.
const ASR_DETAIL_LINES = 2;
// The words' measure: about thirty characters of the line under the headline, on every phone.
const MEASURE = typeScale.scale.body.size * 16;

// By the Kaaba every way faces it: no compass, no turning.
const nearKaaba = (km: number) => km < 5;

const lineOf = (v: TypeVariant) => typeScale.scale[v].line;

export function Onboarding() {
  const { active, mode, finish } = useOnboarding();
  const t = useTheme();
  const reduce = t.reduceMotion;
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const settings = useSettings();
  const { location, status, permission, hasRestored, refreshLocation, isDefault } = useLocation();
  const homeSky = useHomeSky();
  const reciter = useReciterChoice();
  const pictures = useReciterPictures();

  // The step whose words are on screen, and the step whose sky is: it moves first, in the same frame
  // the words start to leave.
  const [index, setIndex] = useState(0);
  const [skyIndex, setSkyIndex] = useState(0);
  const [citySheet, setCitySheet] = useState(false);
  const [notif, setNotif] = useState<Notif>('unknown');
  // Counts notifications being turned on here: the preview's first banner drops in each time.
  const [granted, setGranted] = useState(0);
  const [playing, setPlaying] = useState<string | null>(null);
  const [previewsOff, setPreviewsOff] = useState(false);
  // A reciter's Al-Fatihah: whose, and whether it's started; and a quiet note when it can't be had.
  const [fatihah, setFatihah] = useState<Preview>(null);
  const [fatihahOff, setFatihahOff] = useState(false);
  // The reciters' faces, decided as their step comes in (they show together or not at all), so the
  // grid never changes shape while it's on screen.
  const [faces, setFaces] = useState(false);
  // The sun gliding under the same sky (the welcome's moon, the Asr choice); 0 puts it straight there.
  const [glideMs, setGlideMs] = useState(0);
  const glideRef = useRef(0);
  glideRef.current = glideMs;
  const [drifted, setDrifted] = useState(false);
  const [now] = useState(() => new Date());
  const [dial, setDial] = useState<CompassStatus | null>(null);
  // Each step's words as they really laid out (the copy can wrap to a line more than the type sizes
  // promise): the layout makes room for the taller of the two, so nothing sits on the words.
  const [wordsSeen, setWordsSeen] = useState<Partial<Record<Step, number>>>({});
  const noteWords = (s: Step, h: number) => setWordsSeen((m) => (m[s] != null && Math.abs(m[s]! - h) < 1 ? m : { ...m, [s]: Math.ceil(h) }));
  // And each step's rows, banners or faces, laid out ahead of time out of sight, so every step is
  // placed from what's really there before it comes in (no estimates, nothing moving once it shows).
  const [contentSeen, setContentSeen] = useState<Partial<Record<Step, number>>>({});
  const noteContent = (s: Step, h: number) => setContentSeen((m) => (m[s] != null && Math.abs(m[s]! - h) < 1 ? m : { ...m, [s]: Math.ceil(h) }));
  // The screen has laid out: the first words come in once everything has been measured too.
  const [laidOut, setLaidOut] = useState(false);
  const started = useRef(false);
  const startRef = useRef<() => void>(() => {});
  const [facing, setFacing] = useState(false);
  // Bismillah or Close pressed: the button's glass dissolves as the layer fades.
  const [ending, setEnding] = useState(false);

  // Three groups of words and controls: the headline, the line under it, the controls.
  // Two sets of them: the step coming in and the one going out cross-fade on screen together, each on
  // its own set, in the same place on the grid. `cur` is the set on screen; `out` the step leaving.
  const sets = useRef([0, 1].map(() => ({ op: [0, 1, 2].map(() => new Animated.Value(0)), ty: [0, 1, 2].map(() => new Animated.Value(0)) }))).current;
  const [slots, setSlots] = useState<{ cur: number; out: { index: number; slot: number } | null }>({ cur: 0, out: null });
  const { op } = sets[slots.cur];
  // The tiles and faces, each coming in after the one before.
  const itemOp = useRef(RECITERS.map(() => new Animated.Value(1))).current;
  const itemTy = useRef(RECITERS.map(() => new Animated.Value(0))).current;
  // The compass is simply there with its step; it only fades as the step's words leave.
  const cOp = useRef(new Animated.Value(1)).current;
  // Leaving: the whole of onboarding fades away over Home, never cut.
  const leave = useRef(new Animated.Value(1)).current;
  // The welcome's greeting being written: 0 unwritten, 1 the ink filled.
  const pen = useRef(new Animated.Value(0)).current;
  const headRef = useRef<View>(null);
  const busy = useRef(false);
  const leaving = useRef(false);
  const entered = useRef(false);
  const lastTap = useRef(0);
  // A reciter has been tapped on this run: the line under the title names the chosen one from then on.
  const tappedReciter = useRef(false);
  // An Al-Fatihah has been heard on this run: the reciters' step plays the chosen one (Alafasy unless
  // changed) by itself only until one has, so coming back to it is quiet.
  const heardFatihah = useRef(false);
  // The reminder before each prayer's minutes, kept while it's switched off, to turn back on at.
  const lastMinutes = useRef(DEFAULT_MINUTES_BEFORE);

  // The styles, made once: the same animated nodes for the whole flow, so a re-render never swaps
  // one mid-entrance.
  const groupSets = useMemo(() => sets.map((st) => [0, 1, 2].map((i) => (reduce ? { opacity: st.op[i] } : { opacity: st.op[i], transform: [{ translateY: st.ty[i] }] }))), [reduce, sets]);
  const itemStyle = useMemo(() => itemOp.map((v, i) => (reduce ? { opacity: v } : { opacity: v, transform: [{ translateY: itemTy[i] }] })), [reduce, itemOp, itemTy]);
  const skyScale = useMemo(() => leave.interpolate({ inputRange: [0, 1], outputRange: [1.03, 1] }), [leave]);

  /** A haptic, never within HAPTIC_GAP_MS of the last one (it waits out the gap instead). */
  const tap = useCallback((kind: 'select' | 'medium' | 'success' | 'warning') => {
    const at = Date.now();
    const wait = lastTap.current + HAPTIC_GAP_MS - at;
    if (wait > 0) {
      lastTap.current = at + wait;
      setTimeout(() => haptic[kind](), wait);
      return;
    }
    lastTap.current = at;
    haptic[kind]();
  }, []);
  // A control that taps on its own (a button, a row): counted, so the next haptic keeps its distance.
  const tapped = useCallback(() => {
    lastTap.current = Date.now();
  }, []);

  const focusHeadline = useCallback(() => {
    setTimeout(() => {
      const node = headRef.current ? findNodeHandle(headRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 0);
  }, []);

  useEffect(() => {
    if (!active) {
      // Ready for a replay: the words wait for the next first layout.
      entered.current = false;
      started.current = false;
      setLaidOut(false);
      sets.forEach((st) => st.op.forEach((v) => v.setValue(0)));
      setSlots({ cur: 0, out: null });
      return;
    }
    setIndex(0);
    setSkyIndex(0);
    setNotif('unknown');
    setDrifted(false);
    setGlideMs(0);
    setEnding(false);
    setFatihah(null);
    setFatihahOff(false);
    tappedReciter.current = false;
    busy.current = false;
    leave.setValue(1);
    cOp.setValue(1);
    pen.setValue(reduce ? 1 : 0);
    // What notifications are already allowed, read without asking: the prompt waits for a tap.
    getNotificationPermissionState()
      .then((p) => {
        const granted = p.status === 'granted';
        setNotif(granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied');
      })
      .catch(() => setNotif('undetermined'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const step = STEPS[index];
  const layout = layoutOf(step);
  const wantsQuran = !!reciter;

  // The faces are looked up as the setup opens, and every reciter's Al-Fatihah fetched behind them,
  // so both are there by their step and a tap plays at once.
  useEffect(() => {
    if (!active || !wantsQuran) return;
    void loadReciterPictures();
    preloadFatihahs(RECITERS);
  }, [active, wantsQuran]);

  useEffect(
    () => () => {
      stopAthanPreview();
      stopFatihah();
    },
    [],
  );
  // Al-Fatihah stops as the reciters' step goes, however it goes.
  const onReciters = active && step === 'reciter';
  useEffect(() => {
    if (!onReciters) stopFatihah();
  }, [onReciters]);

  // A reciter's Al-Fatihah, from the device where it's been fetched ahead, otherwise streamed; the face
  // shows it loading, then playing.
  const hearFatihah = (id: string) => {
    setFatihahOff(false);
    playFatihah(getReciter(id), (e: FatihahEvent) => {
      if (e === 'loading' || e === 'playing') {
        if (e === 'playing') heardFatihah.current = true;
        setFatihah({ id, state: e });
      } else {
        setFatihah(null);
        if (e === 'failed') setFatihahOff(true);
      }
    });
  };
  // As the reciters' step comes in, the chosen voice (Alafasy by default) recites once by itself.
  const chosenReciter = reciter ? getReciter(reciter.id).id : DEFAULT_RECITER.id;
  useEffect(() => {
    if (onReciters && !heardFatihah.current) hearFatihah(chosenReciter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onReciters]);

  // First run picks the method for the user's country as soon as it's known; a replay keeps theirs.
  const country = location.countryCode;
  useEffect(() => {
    if (active && mode === 'initial' && country) settings.update({ calcMethod: calcMethodForCountry(country) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, country]);

  const located = hasRestored && status === 'ready' && (location.isManual || permission === 'granted');
  const locationOff = permission === 'denied' || status === 'denied';
  const km = distanceKm(location, KAABA);
  const byKaaba = located && nearKaaba(km);

  // A place found while on its step: the success tap.
  const wasLocated = useRef(located);
  useEffect(() => {
    if (located && !wasLocated.current && step === 'qibla') tap('success');
    wasLocated.current = located;
  }, [located, step, tap]);

  // The compass: drawn natively where the build has it, so the heading never passes through
  // JavaScript; the sensor runs only on its step, once there's a place.
  const compassShown = active && step === 'qibla' && layout === 'instrument' && !byKaaba;
  const compassLive = compassShown && located;
  // Drawn while the Qibla cross-fades out too; its sensor runs only while it's the step on screen.
  const compassDrawn = compassShown || (active && !byKaaba && slots.out != null && STEPS[slots.out.index] === 'qibla');
  const qibla = useQibla(location.latitude, location.longitude, compassLive, !location.isManual, hasNativeCompass);
  const qiblaForDial = useMemo(() => ({ ...qibla, hasLocation: qibla.hasLocation && located }), [qibla, located]);

  useEffect(() => {
    if (!compassLive) {
      setDial(null);
      setFacing(false);
      return;
    }
    const next = hasNativeCompass
      ? !!dial?.aligned
      : qibla.settled && qibla.headingAccuracy === 3 && facingQibla(qibla.heading, qibla.qiblaBearing, qibla.toleranceDeg, facing);
    if (next === facing) return;
    setFacing(next);
    // The native dial taps and announces it itself; the JavaScript one doesn't.
    if (next && !hasNativeCompass) {
      tap('medium');
      AccessibilityInfo.announceForAccessibility("You're facing the Qibla");
    }
  }, [compassLive, dial?.aligned, qibla.settled, qibla.headingAccuracy, qibla.heading, qibla.qiblaBearing, qibla.toleranceDeg, facing, tap]);

  // Today's times where the user is, with their method and Asr.
  const tz = location.timezone;
  const coords = useMemo(() => ({ latitude: location.latitude, longitude: location.longitude }), [location.latitude, location.longitude]);
  const dayKey = useMemo(() => localDayAnchor(now, tz).getTime(), [now, tz]);
  const times = useMemo(() => {
    try {
      return getPrayerTimes(coords, new Date(dayKey), settings.calcMethod, settings.asrMadhab, now);
    } catch {
      return null;
    }
  }, [coords, dayKey, settings.calcMethod, settings.asrMadhab, now]);
  // Both Asr times, for the choice between them.
  const asrTimes = useMemo(() => {
    const asrFor = (m: AsrMadhab) => {
      try {
        return getPrayerTimes(coords, new Date(dayKey), settings.calcMethod, m).listRows.find((r) => r.id === 'asr')?.time ?? null;
      } catch {
        return null;
      }
    };
    return { Standard: asrFor('Standard'), Hanafi: asrFor('Hanafi') };
  }, [coords, dayKey, settings.calcMethod]);
  const rowTime = (id: string) => times?.listRows.find((r) => r.id === id)?.time;
  const sunrise = rowTime('sunrise');
  const maghrib = rowTime('maghrib');

  // The last step's sky is Home's own; worked out the same way if Home hasn't drawn yet.
  const homePeriod: ScenePeriod = homeSky?.period ?? (times ? periodNow(now, times.currentPrayer, rowTime(times.currentPrayer)) : 'isha');
  const periodOf = (i: number): ScenePeriod => {
    const s = STEPS[i];
    return s === 'ready' ? homePeriod : STEP_SKY[s];
  };
  const toneOf = (i: number) => SCENES[periodOf(i)].full.tone;

  // ---- Layout: one grid for every step, placed from the words and content as they laid out ----
  const compact = isCompact(height, fontScale);
  const headVariant: TypeVariant = compact ? 'title1' : 'display';
  const lineVariant: TypeVariant = compact ? 'subhead' : 'body';
  const headGap = compact ? space.md : space.lg;
  const gutter = t.spacing.xxl;
  // The words' measure, the same on every step: about thirty characters of the line under the headline.
  const measure = Math.min(width - 2 * gutter, MEASURE);
  const sceneScale = width / 390;
  const hillsH = Math.round(HILLS_UNITS * sceneScale);
  // The setting sun stands on the skyline: this far above it is the top of its halo.
  const maghribBody = SCENES.maghrib.body;
  const maghribClear = (340 - HILLS_UNITS - (maghribBody.y - maghribBody.r * HALO.outer)) * sceneScale;
  const grid = onboardingGrid({ width, height, insetTop: insets.top, insetBottom: insets.bottom, compact, hillsH, maghribClear, words: wordsSeen });
  const { chromeH, footerH, buttonTop, headTop } = grid;
  // Each step's content straight under its own words (Apple's rhythm: title, content, then the button).
  const contentTopOf = (s: Step) => headTop + (wordsSeen[s] ?? 0) + grid.contentGap;
  // The room a step's content has, down to the actions: past that it scrolls.
  const roomOf = (s: Step) => Math.max(0, buttonTop - grid.gap - contentTopOf(s));
  // The open sky a step's sun or moon needs, with a little room for the clouds around it.
  const bodyRoom = (p: ScenePeriod) => 2 * (SCENES[p].body.r * sceneScale + space.sm) + space.lg;
  const rowFs = Math.min(fontScale, SCALE.body);
  // The reciters' faces: three to a row in the words' gutters, a real gap all round, as big as the room
  // down to the button allows (the moon then set below). Each name in full, on two lines at most,
  // centred, every one the same size.
  const nameH = NAME_LINES * lineOf('footnote') * Math.min(fontScale, NAME_SCALE);
  // A tile: its face, xs, the name, with xxs above and below.
  const tileExtra = 2 * space.xxs + space.xs + nameH;
  const contentRoom = roomOf('reciter');
  const shape = galleryShape({ count: RECITERS.length, width: width - 2 * gutter, room: contentRoom, rowGap: FACE_GAP, colGap: FACE_GAP, extra: tileExtra, inset: 2 * space.xs, min: FACE_MIN, max: FACE_MAX, cols: [3] });
  const { face, colW } = shape;
  const faceRows = shape.rows;
  // The notification preview: one banner above the setting sun, a little tighter where it must be.
  const bannerTight = notificationPreviewHeight(rowFs) > grid.athanFloor - contentTopOf('athan');
  // Each choice step's content under its words, its sun or moon in the open sky under it (see stepGrid).
  const placeOf = (s: Step) => {
    if (s === 'welcome') return welcomeGrid({ headTop, floor: grid.floor, content: contentSeen.welcome ?? 0, gap: grid.gap });
    const athan = s === 'athan';
    const period = s === 'ready' ? homePeriod : STEP_SKY[s];
    return stepGrid({
      contentTop: contentTopOf(s),
      floor: athan ? grid.athanFloor : grid.floor,
      hardFloor: athan ? grid.athanFloor : buttonTop - grid.gap,
      content: layoutOf(s) === 'choice' ? (contentSeen[s] ?? 0) : 0,
      body: athan ? 0 : bodyRoom(period),
      bodyGap: grid.bodyGap,
      setAt: grid.setAt,
    });
  };
  // On Home's own sky the last words sit in the middle of the sky, clear of Home's sun or moon.
  const readyArc = homeSky?.arc ?? (sunrise && maghrib ? homeArc(now, sunrise, maghrib) : 0.2);
  const wordsTopOf = (s: Step) => {
    if (s !== 'ready') return headTop;
    const home = homeSky?.zone;
    const at = home ? arcPoint(homePeriod, readyArc, width, home) : null;
    const b = SCENES[homePeriod].body;
    const reach = b.r * sceneScale * (b.kind === 'sun' ? HALO.outer : 1);
    return statementTop({ top: headTop, floor: grid.floor, height: wordsSeen.ready ?? 0, body: at ? { top: at.y - reach, bottom: at.y + reach } : null, gap: grid.gap });
  };
  // The instrument: the compass as big as on the Qibla tab, its drawing in the words' gutters (its
  // square's clear edges may run past them), from under the words down to the floor. The midday sun
  // and its clouds get a strip of open sky between the words and the dial only where that costs the
  // dial nothing (a tall phone); otherwise they're set behind the hills, never touching the dial.
  const sunPad = (SCENES[STEP_SKY.qibla].body.r + 6) * sceneScale;
  const dialOf = (from: number) => compassUnder({ bodyBottom: from, gap: 0, floor: grid.floor, width, margin: gutter, notchAt: NOTCH_AT, bottomAt: DIAL_BOTTOM, reachX: DIAL_REACH_X, max: QIBLA_COMPASS_SIZE * 1.5 });
  const qiblaTop = contentTopOf('qibla');
  const dialFull = dialOf(qiblaTop);
  const sunStrip = { top: qiblaTop, bottom: qiblaTop + 2 * sunPad };
  const dialUnderSun = dialOf(sunStrip.bottom + space.md);
  const sunFits = dialUnderSun.side >= dialFull.side;
  const qiblaZone = sunFits ? sunStrip : { top: grid.setAt, bottom: grid.setAt + 2 * sunPad };
  const dialAt = sunFits ? dialUnderSun : dialFull;
  const side = dialAt.side;
  const compassTop = dialAt.top;

  const zoneFor = (s: Step) => {
    // The last word is on Home's own sky, with Home's open sky (where Home publishes it ends).
    if (s === 'ready' && homeSky?.zone) return homeSky.zone;
    return layoutOf(s) === 'instrument' ? qiblaZone : placeOf(s).zone;
  };
  // Where the stars and the milky way keep clear: the top bar, the words, the content or the compass.
  const keepClearFor = (s: Step) => {
    const top = wordsTopOf(s);
    const bands = [
      { top: insets.top, bottom: chromeH },
      { top, bottom: top + (wordsSeen[s] ?? 0) },
    ];
    if (layoutOf(s) === 'choice') {
      const at = placeOf(s).contentTop;
      bands.push({ top: at, bottom: at + (contentSeen[s] ?? 0) });
    }
    if (layoutOf(s) === 'instrument') bands.push({ top: compassTop, bottom: compassTop + side });
    return bands;
  };
  const skyStep = STEPS[skyIndex];
  const zoneTop = zoneFor(skyStep).top;
  const zoneBottom = zoneFor(skyStep).bottom;
  const zone = useMemo(() => ({ top: zoneTop, bottom: zoneBottom }), [zoneTop, zoneBottom]);
  const clearKey = JSON.stringify(keepClearFor(skyStep));
  const keepClear = useMemo(() => JSON.parse(clearKey) as { top: number; bottom: number }[], [clearKey]);

  const skyPeriod = periodOf(skyIndex);
  const asrAt = asrTimes[settings.asrMadhab];
  const skyArc =
    skyStep === 'ready'
      ? readyArc
      : skyStep === 'asr' && asrAt && sunrise && maghrib
        ? sunArc(asrAt, sunrise, maghrib)
        : skyStep === 'welcome' && !drifted && !reduce
          ? STEP_ARC.welcome + WELCOME_DRIFT_ARC
          : STEP_ARC[skyStep];
  const latitude = location.latitude;
  const ownMoon = useMemo(() => moonPhase(new Date(dayKey), latitude), [dayKey, latitude]);
  const moon = homeSky?.moon ?? ownMoon;
  const onHomeSky = skyStep === 'ready';

  const tones = t.highContrast ? SKY_TONES_STRONG : SKY_TONES;
  const toneName = toneOf(index);
  const tone = tones[toneName];
  const veil = toneName === 'dark' ? palette.sky.cardOnDark : palette.sky.cardOnLight;
  // The step's one accent: the theme's, in the scheme that reads on this sky.
  const accent = resolvePalette(toneName === 'dark' ? 'light' : 'dark', t.highContrast).accent;
  const ground = SCENES[skyPeriod].full.sky[0][0];
  useStatusBarOverride(active, toneName === 'dark' ? 'dark' : 'light');

  const clock = (d: Date) => formatClock(d, settings.use24Hour, tz);
  const notificationsOn = notif === 'granted';
  const flow: Flow = { notificationsOn, recitation: !!reciter };

  // The reciters' faces are decided before their step (they show together or not at all), so the
  // grid has them measured and never changes shape while it's on screen.
  useEffect(() => {
    if (step !== 'reciter') setFaces(!!pictures);
  }, [pictures, step]);

  // The first words come in once the screen and every step's words and content have laid out.
  const measured = STEPS.every((s) => wordsSeen[s] != null && (layoutOf(s) !== 'choice' || contentSeen[s] != null));
  useEffect(() => {
    if (!active || !laidOut || !measured || started.current) return;
    started.current = true;
    startRef.current();
  });

  if (!active) return null;

  // The words coming in: each group springs up a little (down going back) as it fades in, one after
  // another, with no wait before the first; then the tiles or faces, and the last screen's lines.
  const arrive = (set: (typeof sets)[number], d: number, to: Step, done?: () => void) => {
    const { op, ty } = set;
    op.forEach((v) => v.setValue(0));
    ty.forEach((v) => v.setValue(reduce ? 0 : ARRIVE_FROM * d));
    const one = (i: number) =>
      reduce
        ? Animated.timing(op[i], { toValue: 1, duration: XFADE_MS, useNativeDriver: true })
        : Animated.parallel([
            Animated.timing(op[i], { toValue: 1, duration: XFADE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            Animated.spring(ty[i], { toValue: 0, ...t.motion.spring.gentle, useNativeDriver: true }),
          ]);
    Animated.stagger(reduce ? 0 : ARRIVE_STAGGER, [one(0), one(1), one(2)]).start(done);
    if (to === 'reciter') {
      itemOp.forEach((v) => v.setValue(0));
      itemTy.forEach((v) => v.setValue(reduce ? 0 : ITEM_FROM * d));
      const item = (i: number) => {
        const delay = reduce ? 0 : 2 * ARRIVE_STAGGER + i * ITEM_STAGGER;
        const fadeIn = Animated.timing(itemOp[i], { toValue: 1, delay, duration: XFADE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true });
        return reduce ? fadeIn : Animated.parallel([fadeIn, Animated.spring(itemTy[i], { toValue: 0, delay, ...t.motion.spring.gentle, useNativeDriver: true })]);
      };
      Animated.parallel(itemOp.map((_, i) => item(i))).start();
    }
  };

  const arrived = (_to: Step) => {
    busy.current = false;
    focusHeadline();
  };

  // The first words come in once everything is laid out, with the moon drifting up once.
  const firstLayout = () => {
    if (entered.current) return;
    entered.current = true;
    busy.current = true;
    setLaidOut(true);
  };
  startRef.current = () => {
    arrive(sets[slots.cur], 1, STEPS[0], () => arrived(STEPS[0]));
    if (reduce) pen.setValue(1);
    else Animated.timing(pen, { toValue: 1, duration: GREETING_DRAW_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
    if (!reduce) {
      setGlideMs(WELCOME_DRIFT_MS);
      setDrifted(true);
    }
  };

  const go = (to: number) => {
    if (busy.current || leaving.current || to === index) return;
    busy.current = true;
    stopAthanPreview();
    stopFatihah();
    if (playing) setPlaying(null);
    if (fatihah) setFatihah(null);
    if (glideRef.current) setGlideMs(0);
    const d = to > index ? 1 : -1;
    // The sky, the step leaving and the step coming in all cross-fade together: the new sky comes in
    // over the old (which keeps its own sun and clouds), the old step fades out on its set as it
    // settles away, and the new one rises in on the other set. The old one takes no touches.
    setSkyIndex(to);
    const outSlot = slots.cur;
    const inSlot = 1 - outSlot;
    const out = sets[outSlot];
    setSlots({ cur: inSlot, out: { index, slot: outSlot } });
    setIndex(to);
    const ease = Easing.inOut(Easing.cubic);
    const fades = out.op.map((v) => Animated.timing(v, { toValue: 0, duration: LEAVE_MS, easing: ease, useNativeDriver: true }));
    const lifts = reduce ? [] : out.ty.map((v) => Animated.spring(v, { toValue: -LEAVE_BY * d, ...t.motion.spring.gentle, useNativeDriver: true }));
    // Leaving the Qibla, the compass goes with the words; it never fades in.
    const compassOut = step === 'qibla' ? [Animated.timing(cOp, { toValue: 0, duration: LEAVE_MS, easing: ease, useNativeDriver: true })] : [];
    Animated.parallel([...fades, ...compassOut]).start(() => {
      // Full at once for the next time it shows; the faded step goes.
      cOp.setValue(1);
      setSlots((cur) => (cur.out?.slot === outSlot ? { ...cur, out: null } : cur));
    });
    if (lifts.length) Animated.parallel(lifts).start();
    arrive(sets[inSlot], d, STEPS[to], () => arrived(STEPS[to]));
  };
  const next = () => go(nextIndex(index, flow));
  const back = () => go(prevIndex(index, flow));

  // Bismillah (and a replay's Close): the words and the button's glass go, then the whole layer fades
  // over Home's own sky to show Home under it, opening out a little.
  const end = (complete: boolean) => {
    if (leaving.current) return;
    leaving.current = true;
    stopAthanPreview();
    stopFatihah();
    setPlaying(null);
    setFatihah(null);
    if (complete) {
      tap('success');
      settings.update({ onboardingComplete: true });
    }
    setEnding(true);
    const close = () => {
      finish();
      leaving.current = false;
      leave.setValue(1);
      setEnding(false);
    };
    if (reduce) return close();
    Animated.sequence([
      Animated.parallel(op.map((v) => Animated.timing(v, { toValue: 0, duration: t.motion.duration.standard, easing: Easing.in(Easing.quad), useNativeDriver: true }))),
      Animated.timing(leave, { toValue: 0, duration: BISMILLAH_FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]).start(close);
  };

  const askNotifications = async () => {
    setNotif('asking');
    try {
      const current = await getNotificationPermissionState();
      const p = current.status === 'granted' || !current.canAskAgain ? current : await requestNotificationPermissionState();
      if (p.status !== 'granted') {
        tap('warning');
        setNotif('denied');
        return;
      }
      setNotif('granted');
      tap('success');
      setGranted((n) => n + 1);
    } catch {
      setNotif('denied');
    }
  };

  const chooseAsr = (m: AsrMadhab) => {
    tapped();
    setGlideMs(ASR_GLIDE_MS);
    if (m !== settings.asrMadhab) settings.update({ asrMadhab: m });
  };

  // Sounds: silent, the default athan, and a second voice (theirs, on a replay, if they chose another).
  const voice = athanVoice(settings.notifications.athanVoice);
  const selectedSound = settings.notifications.athanSound ? voice.id : 'silent';
  const second = ATHAN_VOICES.find((v) => v.id === (voice.id !== ATHAN_VOICES[0].id ? voice.id : SECOND_VOICE)) ?? ATHAN_VOICES[1];
  const voices = [ATHAN_VOICES[0], second];
  const togglePreview = (id: string) => {
    if (playing === id) {
      stopAthanPreview();
      setPlaying(null);
      return;
    }
    const file = athanVoice(id).file;
    if (!file) return;
    const ok = playAthanPreview(file, () => setPlaying(null));
    setPreviewsOff(!ok);
    setPlaying(ok ? id : null);
  };
  const chooseSound = (id: string) => {
    tapped();
    if (id === 'silent') {
      stopAthanPreview();
      setPlaying(null);
      settings.updateNotifications({ athanSound: false });
      return;
    }
    settings.updateNotifications({ athanSound: true, athanVoice: id });
    if (playing !== id) togglePreview(id);
  };

  // ---- The steps ----
  // Every step is built each time: the one on screen, and all of them out of sight for measuring. The
  // headline and the line under it each crossfade between a step's few sentences in place, the longest
  // holding the room, so nothing moves as they change.
  const openCity = () => setCitySheet(true);
  // What notifications bring, as one lock screen banner fading through every kind the app sends, each
  // at the time it would really come today.
  const samples = notificationSamples({
    now,
    prayers: (times?.listRows ?? []).filter((r) => r.id !== 'sunrise'),
    fajr: rowTime('fajr'),
    maghrib,
    minutesBefore: settings.notifications.reminderMinutesBefore,
    ayah: PREVIEW_AYAH,
    clock,
  });
  const previewOf = (live: boolean) => (
    <NotificationPreview samples={samples} tight={bannerTight} tone={tone} veil={veil} fs={rowFs} maxScale={SCALE.body} ping={granted} live={live} />
  );
  // The reminders, written straight to the settings Settings uses: one switch for the five athans (as
  // Settings has it; Sunrise is its own), and the reminder before each prayer on at the minutes it
  // had (ten by default) or off.
  const n = settings.notifications;
  const athansOn = PRAYERS.some((k) => n.athanEnabled[k]);
  const setAthans = (on: boolean) => settings.updateNotifications({ athanEnabled: { ...n.athanEnabled, ...Object.fromEntries(PRAYERS.map((k) => [k, on])) } as Record<PrayerKey, boolean> });
  if (n.reminderMinutesBefore > 0) lastMinutes.current = n.reminderMinutesBefore;
  const build = (s: Step, live = false): Built => {
    let heads: Record<string, string> = { only: '' };
    let head = 'only';
    let lines: Record<string, string> | null = null;
    let line = 'only';
    let tabular = false;
    let headlineLabel = '';
    let object: React.ReactNode = null;
    let primary: { label: string; onPress: () => void; loading?: boolean } = { label: 'Continue', onPress: next };
    let secondary: { label: string; onPress: () => void } | null = null;

    switch (s) {
      case 'welcome': {
        // No headline at the top: the greeting itself, written out large in the middle of the screen,
        // with the two quiet lines under it, and the sky and its moon over it.
        headlineLabel = 'As Salamu Alaykum. Welcome to MyDeen.';
        object = (
          <View ref={live ? headRef : undefined} accessible accessibilityRole="header" accessibilityLabel={headlineLabel}>
            <Greeting width={width - 2 * gutter} color={tone.text} progress={pen} />
            <Text variant={compact ? 'title3' : 'title2'} maxFontSizeMultiplier={SCALE.headline} style={{ color: tone.text, marginTop: compact ? space.lg : space.xxl }}>
              As Salamu Alaykum.
            </Text>
            <Text variant={lineVariant} maxFontSizeMultiplier={SCALE.body} style={{ color: tone.secondary, marginTop: space.xxs }}>
              Welcome to MyDeen.
            </Text>
          </View>
        );
        primary = { label: 'Get started', onPress: next };
        if (mode === 'replay') secondary = { label: 'Close', onPress: () => end(false) };
        break;
      }

      case 'qibla': {
        heads = { find: 'Where are you?', found: 'Mecca is that way.', near: "You're by the Kaaba." };
        head = byKaaba ? 'near' : located ? 'found' : 'find';
        headlineLabel = heads[head];
        // Every sentence the step can show, so the words hold one size as the place is found.
        lines = {
          ask: 'Your prayer times, and the Qibla from where you stand.',
          off: 'Location is off. Pick your city instead.',
          error: "We couldn't find you just now. Try again, or choose a city.",
          from: `From ${location.city}, ${formatDistance(km, location.countryCode)}.`,
          facing: "You're facing the Qibla.",
          near: `${location.city}. Every way faces it.`,
        };
        line = byKaaba ? 'near' : located ? (facing ? 'facing' : 'from') : locationOff ? 'off' : status === 'error' ? 'error' : 'ask';
        tabular = located && !byKaaba;
        if (located) {
          secondary = { label: 'Choose a different city', onPress: openCity };
        } else if (locationOff) {
          primary = { label: 'Choose a city', onPress: openCity };
          // Never a dead end (no location and no network for the city search): carry on, and Home asks again.
          secondary = { label: 'Not now', onPress: next };
        } else if (status === 'error') {
          primary = { label: 'Choose a city', onPress: openCity };
          secondary = { label: 'Try again', onPress: () => refreshLocation() };
        } else {
          primary = { label: 'Use my location', onPress: () => refreshLocation(), loading: status === 'loading' };
          secondary = { label: 'Choose a city', onPress: openCity };
        }
        break;
      }

      case 'asr': {
        heads = { only: 'Your Asr time.' };
        headlineLabel = 'Your Asr time.';
        lines = null;
        const option = (m: AsrMadhab, title: string, detail: string) => (
          <ChoiceRow
            key={m}
            title={title}
            detail={detail}
            detailLines={ASR_DETAIL_LINES}
            trailing={asrTimes[m] ? clock(asrTimes[m]!) : undefined}
            selected={settings.asrMadhab === m}
            onPress={() => chooseAsr(m)}
            tone={tone}
            veil={veil}
            compact={compact}
          />
        );
        object = (
          <View accessibilityRole="radiogroup" style={{ gap: space.xs }}>
            {option('Standard', 'Earlier', "Shafi'i, Maliki, Hanbali")}
            {option('Hanafi', 'Later', 'Hanafi')}
          </View>
        );
        break;
      }

      case 'athan': {
        heads = { ask: 'Turn on notifications.', on: 'Notifications are on.' };
        head = notif === 'granted' ? 'on' : 'ask';
        headlineLabel = head === 'on' ? 'Notifications are on.' : 'Turn on notifications.';
        lines = {
          ask: 'For the athan at each prayer, and the reminders you choose.',
          on: 'Next, choose the reminders you want.',
          off: "They're off for now. You can turn them on in Settings.",
        };
        line = notif === 'denied' ? 'off' : notif === 'granted' ? 'on' : 'ask';
        // What they'll get: one banner fading through every kind, each at the time it comes.
        object = previewOf(live);
        if (notif === 'granted') {
          primary = { label: 'Continue', onPress: next };
        } else if (notif === 'denied') {
          primary = { label: 'Continue', onPress: next };
          secondary = { label: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) };
        } else {
          // The label stays while the system asks: nothing of ours changes under its alert.
          primary = { label: 'Turn on', onPress: askNotifications, loading: notif === 'unknown' };
          secondary = { label: 'Not now', onPress: next };
        }
        break;
      }

      case 'reminders': {
        heads = { only: 'Which reminders?' };
        headlineLabel = 'Which reminders?';
        lines = null;
        // On the sky's own scheme, so the group reads as the Settings app's on it. One short line each;
        // the group may stand over the hills, and only scrolls (fading, never cut) where even that's
        // too little (a short phone, the largest text).
        const mins = lastMinutes.current;
        const listScheme = toneName === 'dark' ? 'light' : 'dark';
        object = (
          <FadeScroll maxHeight={roomOf('reminders')} fade={resolvePalette(listScheme, t.highContrast).surface1}>
            <SchemeOverride scheme={listScheme}>
              <ListGroup>
                <ListRow title="Athan" accessory={<Toggle label="Athan at each prayer" value={athansOn} onValueChange={setAthans} />} />
                <ListRow
                  title="Before each prayer"
                  subtitle={`${mins} minutes before`}
                  accessory={<Toggle label="Before each prayer" hint={`${mins} minutes before`} value={n.reminderMinutesBefore > 0} onValueChange={(v) => settings.updateNotifications({ reminderMinutesBefore: v ? mins : 0 })} />}
                />
                <ListRow
                  title="Sunrise"
                  accessory={<Toggle label="Sunrise" hint="When Fajr time ends" value={n.athanEnabled.sunrise} onValueChange={(v) => settings.updateNotifications({ athanEnabled: { ...n.athanEnabled, sunrise: v } })} />}
                />
                <ListRow
                  title="Ayah of the day"
                  accessory={<Toggle label="Ayah of the day" hint="Half an hour after Fajr" value={n.ayahEnabled} onValueChange={(v) => settings.updateNotifications({ ayahEnabled: v })} />}
                />
                <ListRow
                  title="Tahajjud"
                  accessory={<Toggle label="Tahajjud" hint="When the last third of the night begins" value={n.tahajjudEnabled} onValueChange={(v) => settings.updateNotifications({ tahajjudEnabled: v })} />}
                />
              </ListGroup>
            </SchemeOverride>
          </FadeScroll>
        );
        break;
      }

      case 'sound': {
        heads = { only: 'Choose your athan.' };
        headlineLabel = 'Choose your athan.';
        // There are more athans in Settings: said on the line, so the rows keep their room.
        lines = { tap: 'Tap one to hear it. More in Settings.', off: "Previews aren't available right now. More in Settings." };
        line = previewsOff ? 'off' : 'tap';
        const glyph = typeScale.scale.title2.size;
        const play = (id: string, name: string) => {
          const on = playing === id;
          return (
            <PressableScale
              haptic="select"
              onPress={() => {
                tapped();
                togglePreview(id);
              }}
              accessibilityRole="button"
              accessibilityLabel={on ? `Stop ${name}` : `Play ${name}`}
            >
              <View style={styles.play}>
                <SymbolView
                  name={on ? 'waveform' : 'play.circle.fill'}
                  size={glyph}
                  tintColor={tone.text}
                  animationSpec={on && !reduce ? { repeating: true, variableAnimationSpec: { iterative: true, dimInactiveLayers: true, reversing: true } } : undefined}
                  style={styles.playGlyph}
                />
              </View>
            </PressableScale>
          );
        };
        object = (
          <View accessibilityRole="radiogroup" style={{ gap: space.xs }}>
            <ChoiceRow
              title="Silent"
              leading={
                <View style={styles.play}>
                  <SymbolView name="bell.fill" size={glyph} tintColor={tone.text} style={styles.playGlyph} />
                </View>
              }
              selected={selectedSound === 'silent'}
              onPress={() => chooseSound('silent')}
              tone={tone}
              veil={veil}
              compact={compact}
            />
            {voices.map((v) => (
              <ChoiceRow
                key={v.id}
                title={v.name}
                detail={v.region}
                leading={play(v.id, v.name)}
                leadingAction={{ label: playing === v.id ? 'Stop preview' : 'Play preview', onPress: () => togglePreview(v.id) }}
                selected={selectedSound === v.id}
                onPress={() => chooseSound(v.id)}
                tone={tone}
                veil={veil}
                hint="Selects it and plays a preview"
                compact={compact}
              />
            ))}
          </View>
        );
        break;
      }

      case 'reciter': {
        heads = { only: 'Whose recitation?' };
        headlineLabel = 'Whose recitation?';
        // The line asks for a tap, then is the chosen voice, full name, changing as a face is tapped.
        lines = { tap: 'Tap one to hear Al-Fatihah.', off: "Previews aren't available right now.", ...Object.fromEntries(RECITERS.map((r) => [r.id, fullName(r)])) };
        const chosen = reciter ? getReciter(reciter.id).id : RECITERS[0].id;
        line = fatihahOff ? 'off' : fatihah || tappedReciter.current ? chosen : 'tap';
        // A tap chooses them and plays their Al-Fatihah; the one playing, tapped again, stops.
        const pick = (id: string) => {
          tapped();
          tappedReciter.current = true;
          if (reciter && id !== chosen) reciter.set(id);
          if (fatihah?.id === id) {
            stopFatihah();
            setFatihah(null);
            return;
          }
          hearFatihah(id);
        };
        const soundOf = (id: string) => (fatihah?.id === id ? fatihah.state : null);
        if (faces) {
          const rows = faceRows.map((n, r) => {
            const from = faceRows.slice(0, r).reduce((a, b) => a + b, 0);
            return RECITERS.slice(from, from + n).map((x, c) => ({ x, i: from + c }));
          });
          // Where even the smallest faces don't fit (a short phone, the largest text), the grid scrolls,
          // fading into the night, rather than cutting a row.
          object = (
            <FadeScroll maxHeight={contentRoom} fade={SCENES[STEP_SKY.reciter].full.sky[SCENES[STEP_SKY.reciter].full.sky.length - 1][0]}>
            <View accessibilityRole="radiogroup" style={{ gap: FACE_GAP }}>
              {rows.map((row, r) => (
                <View key={r} style={[styles.row, styles.centred, { columnGap: FACE_GAP }]}>
                  {row.map(({ x, i }) => (
                    <Animated.View key={x.id} style={itemStyle[i]}>
                      <ReciterTile
                        name={nameLines(fullName(x))}
                        label={fullName(x)}
                        picture={<ReciterPicture reciter={x} size={face} />}
                        selected={x.id === chosen}
                        onPress={() => pick(x.id)}
                        tone={tone}
                        veil={veil}
                        accent={accent}
                        face={face}
                        width={colW}
                        sound={soundOf(x.id)}
                      />
                    </Animated.View>
                  ))}
                </View>
              ))}
            </View>
            </FadeScroll>
          );
        } else {
          const halfW = (width - 2 * gutter - space.sm) / 2;
          object = (
            <View accessibilityRole="radiogroup" style={[styles.row, styles.wrap, { columnGap: space.sm, rowGap: space.xs }]}>
              {RECITERS.map((x, i) => (
                <Animated.View key={x.id} style={itemStyle[i]}>
                  <ReciterTile name={fullName(x)} picture={null} selected={x.id === chosen} onPress={() => pick(x.id)} tone={tone} veil={veil} accent={accent} face={0} width={halfW} sound={soundOf(x.id)} />
                </Animated.View>
              ))}
            </View>
          );
        }
        break;
      }

      case 'ready':
        heads = { only: 'Bismillah.' };
        headlineLabel = 'Bismillah.';
        // Something real to go on with: the next prayer, at its time where they are.
        lines = { only: isDefault ? 'Times are for Mecca until you set your city.' : times ? `Next salah is ${times.nextPrayer}, at ${clock(times.nextPrayerTime)}.` : 'MyDeen is ready for you.' };
        primary = { label: 'Begin', onPress: () => end(true) };
        break;
    }
    return { heads, head, lines, line, tabular, headlineLabel, object, primary, secondary };
  };
  const built = Object.fromEntries(STEPS.map((x) => [x, build(x)])) as Record<Step, Built>;
  // The step on screen, built live (its preview moves; the copies laid out for measuring hold still).
  const builtLive = build(step, true);
  const { primary, secondary } = builtLive;


  // ---- The words ----
  const headMax = SCALE.headline;
  const lineMax = SCALE.body;
  // A step's words at the measure: live on screen (each group rising in turn), or still, for measuring.
  const wordsOf = (b: Built, s: Step, live: boolean, g?: (typeof groupSets)[number]) => s === 'welcome' ? <View /> : (
    <View style={{ maxWidth: measure }}>
      <Animated.View style={g ? g[0] : undefined}>
        <View ref={live ? headRef : undefined} accessible={live} accessibilityRole={live ? 'header' : undefined} accessibilityLabel={b.headlineLabel}>
          <SwapLine key={`${s}-head`} lines={b.heads} current={b.head} color={tone.text} variant={headVariant} maxFontSizeMultiplier={headMax} />
        </View>
      </Animated.View>
      {b.lines ? (
        <Animated.View style={[g ? g[1] : null, { marginTop: headGap }]}>
          <SwapLine key={`${s}-line`} lines={b.lines} current={b.line} color={tone.secondary} variant={lineVariant} maxFontSizeMultiplier={lineMax} tabular={b.tabular} />
        </Animated.View>
      ) : null}
    </View>
  );
  // What's on screen: the step leaving (while it fades) under the step coming in.
  const shownLayers = [...(slots.out && slots.out.index !== index ? [{ index: slots.out.index, slot: slots.out.slot, live: false }] : []), { index, slot: slots.cur, live: true }];
  const hidden = (live: boolean) => (live ? {} : ({ pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const));
  // Every step's content keeps to the words' gutters.
  const contentPad = (_s: Step) => gutter;

  const ink = qiblaInk(toneName, t.highContrast);
  const face0 = skyFace(periodOf(index), (compassTop + side / 2) / height);
  const pressPrimary = () => {
    tapped();
    primary.onPress();
  };
  const pressSecondary = secondary
    ? () => {
        tapped();
        secondary!.onPress();
      }
    : null;
  const showBack = index > 0;
  // Skip keeps the usual choice (on a replay, theirs) and moves on: Standard Asr, notifications left
  // unasked, the default athan, Mishary Alafasy. Any preview stops as the step goes.
  const keepDefaults = mode === 'initial';
  const skipFor = (s: Step): (() => void) | null => {
    switch (s) {
      case 'asr':
        return () => {
          if (keepDefaults && settings.asrMadhab !== 'Standard') settings.update({ asrMadhab: 'Standard' });
        };
      case 'athan':
        return notif === 'granted' || notif === 'asking' ? null : () => {};
      case 'reminders':
        return () => {
          if (!keepDefaults) return;
          const d = DEFAULT_SETTINGS.notifications;
          settings.updateNotifications({ athanEnabled: d.athanEnabled, reminderMinutesBefore: d.reminderMinutesBefore, ayahEnabled: d.ayahEnabled, tahajjudEnabled: d.tahajjudEnabled });
        };
      case 'sound':
        return () => {
          if (keepDefaults) settings.updateNotifications({ athanSound: true, athanVoice: DEFAULT_ATHAN_VOICE });
        };
      case 'reciter':
        return () => {
          if (keepDefaults && reciter && reciter.id !== DEFAULT_RECITER.id) reciter.set(DEFAULT_RECITER.id);
        };
      default:
        return null;
    }
  };
  const skip = skipFor(step);
  const pressSkip = () => {
    if (!skip || busy.current || leaving.current) return;
    tapped();
    stopAthanPreview();
    stopFatihah();
    setPlaying(null);
    setFatihah(null);
    skip();
    next();
  };

  return (
    <Animated.View onLayout={firstLayout} style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: ground, opacity: leave }]} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, !reduce && { transform: [{ scale: skyScale }] }]}>
        <OnboardingSky
          stage={skyIndex}
          period={skyPeriod}
          arc={skyArc}
          zone={zone}
          glideMs={glideMs}
          width={width}
          height={height}
          clearTop={chromeH}
          groundLift={grid.groundLift}
          keepClear={keepClear}
          blend={onHomeSky ? homeSky?.blend : null}
          lights={onHomeSky ? homeSky?.lights : undefined}
          weather={null}
          moon={moon}
          fadeMs={SKY_FADE_MS}
          reducedFadeMs={t.motion.duration.reducedFade}
          reduceMotion={reduce}
        />
      </Animated.View>

      {/* The Qibla: the real compass, drawn straight on the sky in its open middle. */}
      {compassDrawn && side > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.compass, { top: compassTop, left: (width - side) / 2, width: side, height: side, opacity: cOp }]}
        >
          <View style={{ opacity: located ? 1 : COMPASS_DIM }}>
            <QiblaCompass qibla={qiblaForDial} size={side} ink={ink} face={face0} active={compassLive} onStatus={setDial} compact={side < QIBLA_COMPACT_BELOW} />
          </View>
        </Animated.View>
      ) : null}

      {/* Back on the left; Skip on the right on a step that has a default to keep. */}
      <View style={[styles.topBar, { paddingTop: insets.top, height: chromeH, paddingLeft: gutter - t.spacing.md, paddingRight: gutter - t.spacing.lg }]}>
        {showBack ? <BackButton onPress={back} color={tone.text} /> : <View style={styles.backSpace} />}
        <View pointerEvents="box-none" style={styles.skipSlot}>
          {shownLayers.map((l) =>
            skipFor(STEPS[l.index]) ? (
              <Animated.View key={STEPS[l.index]} {...hidden(l.live)} style={[styles.skip, { opacity: sets[l.slot].op[0] }]}>
                <TextAction label="Skip" onPress={l.live ? pressSkip : () => {}} color={tone.secondary} hint="Keeps the usual choice and moves on" />
              </Animated.View>
            ) : null,
          )}
        </View>
      </View>

      {/* Every step's words and content, laid out out of sight: the grid is placed from these. */}
      <View pointerEvents="none" style={styles.measure} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {STEPS.map((s) => (
          <React.Fragment key={s}>
            <View style={[styles.content, { top: 0, paddingHorizontal: gutter }]} onLayout={(e) => noteWords(s, e.nativeEvent.layout.height)}>
              {wordsOf(built[s], s, false)}
            </View>
            {built[s].object ? (
              <View style={[styles.content, { top: 0, paddingHorizontal: contentPad(s) }]} onLayout={(e) => noteContent(s, e.nativeEvent.layout.height)}>
                {built[s].object}
              </View>
            ) : null}
          </React.Fragment>
        ))}
      </View>

      {/* Each step on screen: its words, the headline at the same place on every step, and its rows,
          faces or notification preview in the middle of the band. */}
      {shownLayers.map((l) => {
        const s = STEPS[l.index];
        const b = l.live ? builtLive : built[s];
        const g = groupSets[l.slot];
        return (
          <React.Fragment key={s}>
            <View {...hidden(l.live)} style={[styles.content, { top: wordsTopOf(s), paddingHorizontal: gutter }]}>
              {wordsOf(b, s, l.live, g)}
            </View>
            {b.object ? (
              <Animated.View {...hidden(l.live)} style={[styles.content, { top: placeOf(s).contentTop, paddingHorizontal: contentPad(s) }, g[2]]}>
                {b.object}
              </Animated.View>
            ) : null}
          </React.Fragment>
        );
      })}

      {/* The actions at the foot, over the hills: a second action (words alone, on the sky) over the
          button, which sits at the safe area plus md. The button's glass never fades: its words change
          in place, and it dissolves on Start. */}
      <View style={[styles.footer, { height: footerH, paddingBottom: footerH - TOUCH_TARGET - control.button, paddingHorizontal: gutter }]}>
        <View style={styles.secondary}>
          {shownLayers.map((l) => {
            const sec = l.live ? secondary : built[STEPS[l.index]].secondary;
            return sec ? (
              <Animated.View key={STEPS[l.index]} {...hidden(l.live)} style={[styles.secondaryLayer, { opacity: sets[l.slot].op[2] }]}>
                <TextAction label={sec.label} onPress={l.live && pressSecondary ? pressSecondary : () => {}} color={tone.secondary} />
              </Animated.View>
            ) : null;
          })}
        </View>
        <SchemeOverride scheme="dark">
          <Button label={primary.label} onPress={pressPrimary} loading={primary.loading} shown={!ending} haptic="light" fullWidth />
        </SchemeOverride>
      </View>

      <EdgeSwipe
        enabled={showBack}
        top={chromeH}
        bottom={footerH}
        onBack={() => {
          tap('select');
          back();
        }}
      />

      <LocationSheet visible={citySheet} onClose={() => setCitySheet(false)} />
    </Animated.View>
  );
}

// The five prayers, the athan switch's (Sunrise, not a prayer, has its own).
const PRAYERS: PrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
// Between the reciters' faces, across and down.
const FACE_GAP = space.md;

// Below this the compass draws its lighter dial (the JavaScript one drops its fine ticks).
const QIBLA_COMPACT_BELOW = space.giant * 3;

const styles = StyleSheet.create({
  root: { zIndex: 100 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.xs },
  backSpace: { width: TOUCH_TARGET, height: TOUCH_TARGET },
  content: { position: 'absolute', left: 0, right: 0 },
  measure: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
  compass: { position: 'absolute' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  secondary: { height: TOUCH_TARGET },
  secondaryLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  skipSlot: { flex: 1, height: TOUCH_TARGET },
  skip: { position: 'absolute', top: 0, right: 0 },
  row: { flexDirection: 'row' },
  wrap: { flexWrap: 'wrap' },
  centred: { justifyContent: 'center' },
  play: { width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { width: space.xxxl, height: space.xxxl },
});
