import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ATHAN_VOICES, athanVoice, DEFAULT_ATHAN_VOICE } from '../config/athanVoices';
import { useLocation } from '../context/LocationContext';
import { useOnboarding } from '../context/OnboardingContext';
import { AsrMadhab, useSettings } from '../context/SettingsContext';
import { Button } from '../design/Button';
import { haptic } from '../design/haptics';
import { PressableScale } from '../design/PressableScale';
import { Text } from '../design/Text';
import { SchemeOverride, useTheme } from '../design/theme';
import { resolvePalette } from '../design/tokens';
import { distanceKm } from '../hooks/useLocation';
import { useQibla } from '../hooks/useQibla';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import { loadReciterPictures, useReciterPictures } from '../recitation/reciterPictures';
import { DEFAULT_RECITER, getReciter, RECITERS } from '../recitation/reciters';
import { arabicStyle, control, palette, space, TOUCH_TARGET, type as typeScale, type TypeVariant } from '../theme/theme';
import { playAthanPreview, stopAthanPreview } from '../utils/athanPreview';
import { calcMethodForCountry } from '../utils/calcMethodDefaults';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../utils/notifications';
import { getPrayerTimes } from '../utils/prayerEngine';
import { formatClock, localDayAnchor } from '../utils/time';
import { formatDistance } from '../utils/units';
import { LocationSheet } from './LocationSheet';
import { BackButton, ChoiceRow, EdgeSwipe, NAME_SCALE, ReciterTile, TextAction } from './onboarding/Chrome';
import { playFatihah, preloadFatihahs, stopFatihah, type FatihahEvent } from './onboarding/fatihahPreview';
import {
  compassUnder,
  composeGroup,
  faceSide,
  facingQibla,
  homeArc,
  isCompact,
  KAABA,
  layoutOf,
  nextIndex,
  periodNow,
  prevIndex,
  rowsOf,
  rowSizes,
  shortName,
  STEP_ARC,
  STEP_SKY,
  STEPS,
  sunArc,
  type Flow,
  type Step,
} from './onboarding/logic';
import { OnboardingSky } from './onboarding/OnboardingSky';
import { SwapLine } from './onboarding/SwapLine';
import { NotificationPreview, notificationPreviewHeight } from './onboarding/NotificationPreview';
import { useReciterChoice } from './onboarding/useReciterChoice';
import { ReciterPicture } from './quran/ReciterPicture';
import { hasNativeCompass, QiblaCompass, qiblaInk, skyFace, type CompassStatus } from './qibla/QiblaCompass';
import type { ScenePeriod } from './SkyScene';
import { useHomeSky } from './sky/homeSky';
import { moonPhase } from './sky/moon';
import { SCENES, SKY_TONES, SKY_TONES_STRONG } from './sky/palettes';
import { arcPoint, HILLS_UNITS } from './sky/SkyIllustration';

/**
 * First-run setup as one day passing over Home's own sky, which stays mounted throughout: Fajr on the
 * welcome, then sunrise, midday, Asr, Maghrib, after sunset and the night, and last the sky Home is
 * showing now, so the hand-off to Home has no cut. Every answer is written straight through the
 * settings, location and recitation contexts, so it takes effect at once and can be changed later.
 *
 *  1 Welcome  2 What brings you here (the steps after follow from it)  3 Where you are (location, on
 *  tap; with the compass for finding the Qibla)  4 Asr time (praying on time)  5 Athan (the iOS
 *  prompt, on tap; hearing the athan)  6 Sound (with notifications on)  7 Reciter (reading the Quran;
 *  a tap plays them reciting Al-Fatihah)  8 Bismillah, on Home's own sky, and into the app.
 *
 * Three layouts. Statement (the welcome and the last word): the words alone, a little above the
 * middle, the sky over them as the stage. Instrument: the title at the top, the compass in the open
 * sky. Choice: the title and its rows, tiles or faces as one group, centred a little high between the
 * top bar and the button. The sun or moon takes the open sky the group leaves (composeGroup), so no
 * step is crammed at the top or heavy on the hills. The optional steps have a Skip that keeps
 * the usual choice. The whole flow is one fixed screen: nothing scrolls, and every block's room is
 * worked out from the type sizes before a step mounts.
 */

// How far each kind of text grows with Dynamic Type.
const SCALE = { headline: 1.15, body: 1.2, footnote: 1.3 };
// The sky's own crossfade between steps (shorter than Home's slow one: a step is a moment).
const SKY_FADE_MS = 700;
// The sun gliding to the chosen Asr time.
const ASR_GLIDE_MS = 520;
// The welcome's moon drifting up once (about 6 points: a hundredth of its arc near the horizon).
const WELCOME_DRIFT_MS = 1200;
const WELCOME_DRIFT_ARC = 0.01;
// The words leaving: together, quickly, a little up (down going back).
const LEAVE_MS = 140;
const LEAVE_BY = space.sm;
// The words arriving: from a little below (above going back), one after another.
const ARRIVE_FROM = space.md;
const ARRIVE_STAGGER = 60;
// The tiles and faces after them, one after another.
const ITEM_STAGGER = 45;
const ITEM_FROM = space.lg;
// Under Reduce Motion the words only crossfade.
const REDUCED_OUT_MS = 100;
const REDUCED_IN_MS = 200;
// Bismillah: the words go, then the whole layer fades away over Home's own sky.
const BISMILLAH_FADE_MS = 600;
// Before there's a place, the compass waits dimmed.
const COMPASS_DIM = 0.4;
// Where the compass draws, as shares of its square down from its top (both dials are laid out the
// same in a 324 point square): its topmost mark, the notch over the ring (at about 0.057), and its
// lowest, the Kaaba's badge riding the ring (about 0.91). Each with a little to spare.
const NOTCH_AT = 0.05;
const DIAL_BOTTOM = 0.92;
// Never two haptics closer than this.
const HAPTIC_GAP_MS = 300;
// The reciters' faces: four to a row at most, in rows of three, four and three, never smaller than
// they were at five to a row, nor bigger than this.
const RECITER_COLS = 4;
const FACE_MIN = space.huge + space.sm;
const FACE_MAX = space.giant + space.xxl;
// The welcome's greeting under its headline, in the mushaf's face.
const GREETING = 'السلام عليكم';
// The reciter whose Al-Fatihah is on its way or being heard.
type Preview = { id: string; state: 'loading' | 'playing' } | null;

type Notif = 'unknown' | 'undetermined' | 'asking' | 'granted' | 'denied';

const SECOND_VOICE = 'qassas';
// The schools under each Asr choice wrap rather than cut off.
const ASR_DETAIL_LINES = 2;
// Where a step's group sits between the top bar and the button: a choice with this share of the spare
// room above it (a little above true centre), a statement's words with their middle this far down.
const CHOICE_SPLIT = 0.45;
const STATEMENT_AT = 0.4;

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
  const { location, status, permission, hasRestored, refreshLocation } = useLocation();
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
  const noteWords = (s: Step, h: number) => setWordsSeen((m) => (Math.abs((m[s] ?? 0) - h) < 1 ? m : { ...m, [s]: Math.ceil(h) }));
  const [facing, setFacing] = useState(false);
  // Bismillah or Close pressed: the button's glass dissolves as the layer fades.
  const [ending, setEnding] = useState(false);

  // Three groups of words and controls: the headline, the line under it, the controls.
  const op = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const ty = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  // The tiles and faces, each coming in after the one before.
  const itemOp = useRef(RECITERS.map(() => new Animated.Value(1))).current;
  const itemTy = useRef(RECITERS.map(() => new Animated.Value(0))).current;
  // The compass is simply there with its step; it only fades as the step's words leave.
  const cOp = useRef(new Animated.Value(1)).current;
  // Leaving: the whole of onboarding fades away over Home, never cut.
  const leave = useRef(new Animated.Value(1)).current;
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

  // The styles, made once: the same animated nodes for the whole flow, so a re-render never swaps
  // one mid-entrance.
  const group = useMemo(() => [0, 1, 2].map((i) => (reduce ? { opacity: op[i] } : { opacity: op[i], transform: [{ translateY: ty[i] }] })), [reduce, op, ty]);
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
      op.forEach((v) => v.setValue(0));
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

  // ---- Layout, worked out from the type sizes once for the flow (never measured mid-entrance) ----
  const compact = isCompact(height, fontScale);
  const headVariant: TypeVariant = compact ? 'title1' : 'display';
  const lineVariant: TypeVariant = compact ? 'subhead' : 'body';
  const big = fontScale > SCALE.body;
  const headLines = big ? 3 : 2;
  const lineLines = big ? 3 : 2;
  const headGap = compact ? space.md : space.lg;
  const wordsH = headLines * lineOf(headVariant) * Math.min(fontScale, SCALE.headline) + headGap + lineLines * lineOf(lineVariant) * Math.min(fontScale, SCALE.body);
  const gutter = t.spacing.xxl;
  // The primary button, then the secondary's slot, kept even when empty so the button never moves.
  const footerH = insets.bottom + t.spacing.lg + control.round + space.xxs + TOUCH_TARGET;
  const sceneScale = width / 390;
  const hillsH = Math.round(HILLS_UNITS * sceneScale);
  const chromeH = insets.top + TOUCH_TARGET;
  const contentTop = chromeH + (compact ? t.spacing.sm : t.spacing.xl);
  const hillsTop = height - footerH - hillsH;
  const wordsBottom = contentTop + Math.max(wordsH, wordsSeen.qibla ?? 0);
  // The sun's band under the Qibla's words starts a clear gap below them.
  const openTop = wordsBottom + t.spacing.xl;
  const groundTop = height - footerH - space.sm;
  // The open sky a step's sun or moon needs, with a little room for the clouds around it.
  const bodyRoom = (p: ScenePeriod) => 2 * (SCENES[p].body.r * sceneScale + space.sm) + space.lg;
  // The welcome's greeting under its headline.
  const greetH = typeScale.arabic.ayah.line * Math.min(fontScale, SCALE.body) + space.xs;
  // A statement's words as they read: one line of headline and one under it (two each with large text).
  const statementLines = big ? 2 : 1;
  const statementWordsH = statementLines * (lineOf(headVariant) * Math.min(fontScale, SCALE.headline) + lineOf(lineVariant) * Math.min(fontScale, SCALE.body)) + headGap;
  const statementH = (s: Step) => Math.max(statementWordsH + (s === 'welcome' ? greetH : 0), wordsSeen[s] ?? 0);
  // The group between the top bar and the button: the words, then (`groupGap` under them) the rows,
  // tiles or faces; the sun or moon's slot is kept `skyGap` clear of it.
  const groupTop = chromeH + t.spacing.sm;
  const buttonTop = height - footerH;
  // Never less than xl between the words and what's under them, on any size.
  const groupGap = compact ? t.spacing.xl : t.spacing.xxl;
  const skyGap = t.spacing.lg;

  const rowFs = Math.min(fontScale, SCALE.body);
  const rowH = Math.max(TOUCH_TARGET, (lineOf('headline') + space.xxs + lineOf('footnote')) * rowFs + 2 * space.xs);
  // The Asr rows: the first one's schools may wrap to a second line.
  const asrH = 2 * rowH + (ASR_DETAIL_LINES - 1) * lineOf('footnote') * rowFs + space.xs;
  // The reciters: faces four to a row at most, in rows of 3, 4, 3, as big as the room under the moon's
  // slot and the words allows (down to the button's ground); names alone in two columns without the
  // pictures. The faces' grid runs a little wider than the words, and the names are short ("Shuraim"),
  // so each fits its column on one line.
  const gridW = width - 2 * space.lg;
  const colW = Math.floor(gridW / RECITER_COLS);
  const nameH = lineOf('footnote') * Math.min(fontScale, NAME_SCALE);
  const faceRows = rowSizes(RECITERS.length, RECITER_COLS);
  const tileExtra = 3 * space.xs + nameH;
  // The line under the reciters' title is one line at the default text size (a name, or the hint).
  const wordsHFor = (s: Step) => Math.max(s === 'reciter' && !big && fontScale <= 1 ? wordsH - (lineLines - 1) * lineOf(lineVariant) : wordsH, wordsSeen[s] ?? 0);
  const faceRoom = groundTop - groupTop - bodyRoom(STEP_SKY.reciter) - skyGap - wordsHFor('reciter') - groupGap;
  const face = faceSide({ room: faceRoom, rows: faceRows.length, rowGap: space.sm, extra: tileExtra, colW, inset: 2 * space.xs, min: FACE_MIN, max: FACE_MAX });
  const faceRowH = face + tileExtra;
  const nameRows = rowsOf(RECITERS.length, 2);
  const galleryH = faces ? faceRows.length * faceRowH + (faceRows.length - 1) * space.sm : nameRows * TOUCH_TARGET + (nameRows - 1) * space.xs;
  // The notification preview: both banners where they fit between the words and the setting sun, the
  // athan's alone where they don't (never over the words).
  const maghribBody = SCENES.maghrib.body;
  const maghribClear = (340 - HILLS_UNITS - (maghribBody.y - maghribBody.r)) * sceneScale;
  const athanRoom = hillsTop - maghribClear - space.md - groupTop;
  const bannerCount: 1 | 2 = wordsHFor('athan') + groupGap + notificationPreviewHeight(rowFs, 2) <= athanRoom ? 2 : 1;
  const previewH = notificationPreviewHeight(rowFs, bannerCount);
  const objectH = (s: Step) =>
    s === 'asr' ? asrH : s === 'sound' ? 3 * rowH + 2 * space.xs : s === 'athan' ? previewH : s === 'reciter' ? galleryH : 0;
  // The setting sun sits on the skyline: the notification preview stands clear above it (maghribClear).
  // Every step but the Qibla is one group (see composeGroup). A choice: the words and its rows, tiles
  // or faces, a little above the middle, ending above the hills where they fit (over them only with
  // large text or a short phone). The notification preview stands clear above the setting sun on the skyline,
  // whose place is fixed. A statement: the words alone, their middle 40% of the way down. The sun or
  // moon takes the open sky above the group, or under it when that's too low, or (the reciters on a
  // short phone) up into the top bar's band between Back and Skip.
  const groupFor = (s: Step) => {
    if (layoutOf(s) === 'statement') {
      const period = s === 'ready' ? homePeriod : STEP_SKY[s as Exclude<Step, 'ready'>];
      return composeGroup({ top: groupTop, bottom: buttonTop, floor: hillsTop - t.spacing.xxl, height: statementH(s), centre: STATEMENT_AT, body: bodyRoom(period), gap: skyGap, skyFloor: hillsTop });
    }
    const obj = objectH(s);
    const h = wordsHFor(s) + (obj ? groupGap + obj : 0);
    const athan = s === 'athan';
    const floor = athan ? hillsTop - maghribClear - space.md : groundTop;
    const body = athan ? 0 : bodyRoom(STEP_SKY[s as Exclude<Step, 'ready'>]);
    return composeGroup({ top: groupTop, bottom: buttonTop, floor, height: h, split: CHOICE_SPLIT, body, gap: skyGap, skyFloor: athan ? hillsTop - maghribClear : hillsTop, skyTop: insets.top });
  };
  const objectBottomFor = (s: Step) => (layoutOf(s) === 'choice' ? groupFor(s).bottom : groundTop);
  const objectBottom = objectBottomFor(STEPS[index]);
  // On Home's own sky the last words keep clear under where Home draws the sun or moon.
  const readyArc = homeSky?.arc ?? (sunrise && maghrib ? homeArc(now, sunrise, maghrib) : 0.2);
  const statementTop = (s: Step) => {
    const own = groupFor(s).top;
    const home = s === 'ready' ? homeSky?.zone : undefined;
    const at = home ? arcPoint(homePeriod, readyArc, width, home) : null;
    if (!at) return own;
    const clear = at.y + SCENES[homePeriod].body.r * sceneScale + skyGap;
    return Math.max(own, Math.min(clear, hillsTop - t.spacing.xxl - statementH(s)));
  };
  const wordsTop = layout === 'choice' ? groupFor(step).top : layout === 'statement' ? statementTop(step) : contentTop;
  // The instrument: a band of open sky for the sun under the words, then the compass. It's placed
  // from where the sky really draws the sun (its lowest point), with clear sky under it before the
  // notch, so the pointer never sits under the sun; the dial is as big as the rest of the sky allows
  // (its square's empty edges may run past the words' margins), shrinking on a short phone.
  const sunBand = compact ? space.xxxl : space.giant;
  const sunGap = compact ? space.xxxl : space.giant;
  const qiblaZone = { top: openTop, bottom: openTop + sunBand };
  const qiblaSun = arcPoint(STEP_SKY.qibla, STEP_ARC.qibla, width, qiblaZone);
  const sunBottom = (qiblaSun?.y ?? openTop) + SCENES[STEP_SKY.qibla].body.r * sceneScale;
  const dialAt = compassUnder({ bodyBottom: sunBottom, gap: sunGap, floor: hillsTop - space.sm, width, margin: space.xl, notchAt: NOTCH_AT, bottomAt: DIAL_BOTTOM });
  const side = dialAt.side;
  const compassTop = dialAt.top;

  const zoneFor = (s: Step) => {
    const z = (top: number, bottom: number) => ({ top, bottom: Math.max(top, bottom) });
    switch (layoutOf(s)) {
      // The last word is on Home's own sky, with Home's open sky (where Home publishes it ends).
      case 'statement':
        if (s === 'ready' && homeSky?.zone) return homeSky.zone;
        return groupFor(s).zone;
      case 'instrument':
        return z(qiblaZone.top, qiblaZone.bottom);
      case 'choice':
        return groupFor(s).zone;
    }
  };
  const skyStep = STEPS[skyIndex];
  const zoneTop = zoneFor(skyStep).top;
  const zoneBottom = zoneFor(skyStep).bottom;
  const zone = useMemo(() => ({ top: zoneTop, bottom: zoneBottom }), [zoneTop, zoneBottom]);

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

  if (!active) return null;

  // The words coming in: each group springs up a little (down going back) as it fades in, one after
  // another, with no wait before the first; then the tiles or faces, and the last screen's lines.
  const arrive = (d: number, to: Step, done?: () => void) => {
    op.forEach((v) => v.setValue(0));
    ty.forEach((v) => v.setValue(reduce ? 0 : ARRIVE_FROM * d));
    const one = (i: number) =>
      reduce
        ? Animated.timing(op[i], { toValue: 1, duration: REDUCED_IN_MS, useNativeDriver: true })
        : Animated.parallel([
            Animated.timing(op[i], { toValue: 1, duration: t.motion.duration.emphasis, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            Animated.spring(ty[i], { toValue: 0, ...t.motion.spring.gentle, useNativeDriver: true }),
          ]);
    Animated.stagger(reduce ? 0 : ARRIVE_STAGGER, [one(0), one(1), one(2)]).start(done);
    if (to === 'reciter') {
      itemOp.forEach((v) => v.setValue(0));
      itemTy.forEach((v) => v.setValue(reduce ? 0 : ITEM_FROM * d));
      const item = (i: number) => {
        const delay = reduce ? 0 : 2 * ARRIVE_STAGGER + i * ITEM_STAGGER;
        const fadeIn = Animated.timing(itemOp[i], { toValue: 1, delay, duration: reduce ? REDUCED_IN_MS : t.motion.duration.emphasis, easing: Easing.out(Easing.cubic), useNativeDriver: true });
        return reduce ? fadeIn : Animated.parallel([fadeIn, Animated.spring(itemTy[i], { toValue: 0, delay, ...t.motion.spring.gentle, useNativeDriver: true })]);
      };
      Animated.parallel(itemOp.map((_, i) => item(i))).start();
    }
  };

  const arrived = (_to: Step) => {
    busy.current = false;
    focusHeadline();
  };

  // The first words come in once the screen is laid out, with the moon drifting up once.
  const firstLayout = () => {
    if (entered.current) return;
    entered.current = true;
    busy.current = true;
    arrive(1, STEPS[0], () => arrived(STEPS[0]));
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
    if (STEPS[to] === 'reciter') setFaces(!!pictures);
    const d = to > index ? 1 : -1;
    // The sky moves in the same frame the words start to leave: never a blank sky. The new sky comes
    // in over the old, which keeps its own sun and clouds as it goes.
    setSkyIndex(to);
    const ease = Easing.in(Easing.cubic);
    const outs = op.map((v) => Animated.timing(v, { toValue: 0, duration: reduce ? REDUCED_OUT_MS : LEAVE_MS, easing: ease, useNativeDriver: true }));
    const lifts = reduce ? [] : ty.map((v) => Animated.timing(v, { toValue: -LEAVE_BY * d, duration: LEAVE_MS, easing: ease, useNativeDriver: true }));
    // Leaving the Qibla, the compass goes with the words; it never fades in.
    const compassOut = step === 'qibla' ? [Animated.timing(cOp, { toValue: 0, duration: reduce ? REDUCED_OUT_MS : LEAVE_MS, easing: ease, useNativeDriver: true })] : [];
    Animated.parallel([...outs, ...lifts, ...compassOut]).start(() => {
      // Full at once for the next time it shows.
      cOp.setValue(1);
      setIndex(to);
      arrive(d, STEPS[to], () => arrived(STEPS[to]));
    });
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

  // ---- The step ----
  // The headline and the line under it each crossfade between a step's few sentences in place.
  let heads: Record<string, string> = { only: '' };
  let head = 'only';
  let lines: Record<string, string> | null = null;
  let line = 'only';
  let tabular = false;
  let headlineLabel = '';
  let object: React.ReactNode = null;
  let primary: { label: string; onPress: () => void; loading?: boolean } = { label: 'Continue', onPress: next };
  let secondary: { label: string; onPress: () => void } | null = null;
  const openCity = () => setCitySheet(true);

  switch (step) {
    case 'welcome':
      heads = { only: 'As Salamu Alaykum.' };
      headlineLabel = 'As Salamu Alaykum.';
      lines = { only: 'Welcome to MyDeen.' };
      primary = { label: 'Get started', onPress: next };
      if (mode === 'replay') secondary = { label: 'Close', onPress: () => end(false) };
      break;

    case 'qibla': {
      heads = { find: 'Find the Qibla.', found: 'Mecca is that way.', near: "You're by the Kaaba." };
      head = byKaaba ? 'near' : located ? 'found' : 'find';
      headlineLabel = heads[head];
      if (byKaaba) {
        lines = { only: `${location.city}. Every way faces it.` };
      } else if (located) {
        lines = { from: `From ${location.city}, ${formatDistance(km, location.countryCode)}.`, facing: "You're facing the Qibla." };
        line = facing ? 'facing' : 'from';
        tabular = true;
      } else if (locationOff) {
        lines = { only: 'Location is off. Pick your city instead.' };
      } else if (status === 'error') {
        lines = { only: "We couldn't find you just now. Try again, or choose a city." };
      } else {
        lines = { only: 'We use your location for your prayer times and the way to Mecca.' };
      }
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
      heads = { only: 'When do you\npray Asr?' };
      headlineLabel = 'When do you pray Asr?';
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
      heads = { ask: 'Turn on\nnotifications.', on: 'Notifications\nare on.' };
      head = notif === 'granted' ? 'on' : 'ask';
      headlineLabel = head === 'on' ? 'Notifications are on.' : 'Turn on notifications.';
      lines = {
        ask: 'For the athan at each prayer, your Quran goal and the ayah of the day.',
        on: "You'll hear the athan at each prayer, with reminders for your Quran goal and the ayah of the day.",
        off: "They're off for now. You can turn them on in Settings.",
      };
      line = notif === 'denied' ? 'off' : notif === 'granted' ? 'on' : 'ask';
      // What they'll get, as lock screen banners: the next prayer's athan and the ayah of the day, at
      // the time it comes (half an hour after Fajr, as the notifications schedule it).
      const upcoming = (times?.listRows ?? []).filter((r) => r.id !== 'sunrise');
      const nextPrayer = upcoming.find((r) => r.time.getTime() > now.getTime()) ?? upcoming[0];
      const fajrAt = rowTime('fajr');
      object = (
        <NotificationPreview
          prayer={nextPrayer?.label ?? 'Asr'}
          ayahAt={fajrAt ? clock(new Date(fajrAt.getTime() + AYAH_AFTER_FAJR_MS)) : settings.use24Hour ? '06:00' : '6:00 AM'}
          count={bannerCount}
          tone={tone}
          veil={veil}
          fs={rowFs}
          maxScale={SCALE.body}
          ping={granted}
        />
      );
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

    case 'sound': {
      heads = { only: 'Choose\nyour athan.' };
      headlineLabel = 'Choose your athan.';
      lines = { tap: 'Tap one to hear it.', off: "Previews aren't available right now." };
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
            title="Notification only"
            detail="No sound"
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
              title={v.region ? `Athan from ${v.region}` : 'Athan'}
              detail={v.name}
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
      heads = { only: 'Choose\nyour reciter.' };
      headlineLabel = 'Choose your reciter.';
      // The line asks for a tap, then is the chosen voice, full name, changing as a face is tapped.
      lines = { tap: 'Tap one to hear Al-Fatihah.', off: "Previews aren't available right now.", ...Object.fromEntries(RECITERS.map((r) => [r.id, r.name])) };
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
        object = (
          <View accessibilityRole="radiogroup" style={{ gap: space.sm }}>
            {rows.map((row, r) => (
              <View key={r} style={[styles.row, styles.centred]}>
                {row.map(({ x, i }) => (
                  <Animated.View key={x.id} style={itemStyle[i]}>
                    <ReciterTile
                      name={shortName(x.name)}
                      label={x.name}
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
        );
      } else {
        const halfW = (width - 2 * gutter - space.sm) / 2;
        object = (
          <View accessibilityRole="radiogroup" style={[styles.row, styles.wrap, { columnGap: space.sm, rowGap: space.xs }]}>
            {RECITERS.map((x, i) => (
              <Animated.View key={x.id} style={itemStyle[i]}>
                <ReciterTile name={x.name} picture={null} selected={x.id === chosen} onPress={() => pick(x.id)} tone={tone} veil={veil} accent={accent} face={0} width={halfW} sound={soundOf(x.id)} />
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
      lines = { only: 'MyDeen is ready for you.' };
      primary = { label: 'Begin', onPress: () => end(true) };
      break;
  }

  // ---- The words ----
  const headMax = SCALE.headline;
  const lineMax = SCALE.body;
  const words = (
    <>
      <Animated.View style={group[0]}>
        <View ref={headRef} accessible accessibilityRole="header" accessibilityLabel={headlineLabel}>
          <SwapLine key={`${step}-head`} lines={heads} current={head} color={tone.text} variant={headVariant} maxFontSizeMultiplier={headMax} />
        </View>
        {step === 'welcome' ? (
          <Text
            variant="body"
            accessibilityLabel="As-salamu alaykum"
            maxFontSizeMultiplier={SCALE.body}
            style={[arabicStyle('ayah'), styles.greeting, { color: tone.secondary, marginTop: space.xs }]}
          >
            {GREETING}
          </Text>
        ) : null}
      </Animated.View>
      {lines ? (
        <Animated.View style={[group[1], { marginTop: headGap }]}>
          <SwapLine key={`${step}-line`} lines={lines} current={line} color={tone.secondary} variant={lineVariant} maxFontSizeMultiplier={lineMax} tabular={tabular} />
        </Animated.View>
      ) : null}
    </>
  );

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
          groundLift={footerH}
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
      {compassShown && side > 0 ? (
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
        {skip ? (
          <Animated.View style={group[0]}>
            <TextAction label="Skip" onPress={pressSkip} color={tone.secondary} hint="Keeps the usual choice and moves on" />
          </Animated.View>
        ) : null}
      </View>

      {/* The step's words: alone under the sky on a statement, at the head of the group otherwise. */}
      <View style={[styles.content, { top: wordsTop }, { paddingHorizontal: gutter }]} onLayout={(e) => noteWords(step, e.nativeEvent.layout.height)}>
        {words}
      </View>

      {/* Rows, tiles, faces and the notification preview, at the foot of the group. */}
      {object ? (
        <Animated.View style={[styles.content, { bottom: height - objectBottom, paddingHorizontal: step === 'reciter' && faces ? space.lg : gutter }, group[2]]}>{object}</Animated.View>
      ) : null}

      {/* The buttons on the ink ground under the skyline (always the dark theme's, as the ground is).
          The glass itself never fades: its words change in place, and it dissolves on Start. */}
      <View style={[styles.footer, { height: footerH, paddingBottom: insets.bottom + t.spacing.lg, paddingHorizontal: gutter }]}>
        <SchemeOverride scheme="dark">
          <Button label={primary.label} onPress={pressPrimary} loading={primary.loading} shown={!ending} haptic="light" fullWidth />
          <Animated.View style={[styles.secondary, group[2]]}>
            {secondary && pressSecondary ? <TextAction label={secondary.label} onPress={pressSecondary} color={t.c.textSecondary} /> : null}
          </Animated.View>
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

// The ayah of the day comes this long after Fajr (see rescheduleNotifications in utils/notifications).
const AYAH_AFTER_FAJR_MS = 30 * 60_000;

// Below this the compass draws its lighter dial (the JavaScript one drops its fine ticks).
const QIBLA_COMPACT_BELOW = space.giant * 3;

const styles = StyleSheet.create({
  root: { zIndex: 100 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.xs },
  backSpace: { width: TOUCH_TARGET, height: TOUCH_TARGET },
  content: { position: 'absolute', left: 0, right: 0 },
  compass: { position: 'absolute' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  secondary: { height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row' },
  wrap: { flexWrap: 'wrap' },
  centred: { justifyContent: 'center' },
  greeting: { textAlign: 'left' },
  play: { width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { width: space.xxxl, height: space.xxxl },
  flex: { flex: 1 },
});
