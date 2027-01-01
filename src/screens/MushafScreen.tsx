import {
  Button as MenuButton,
  Divider as MenuDivider,
} from "@expo/ui/swift-ui";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
} from "@react-navigation/native";
import { setStatusBarHidden } from "expo-status-bar";
import { applyStatusBarStyle } from "../hooks/useStatusBar";

// Screen orientation, where the build has it (it came with 4.0.0 build 26): only the reader turns.
const Orientation: typeof import("expo-screen-orientation") | null = (() => {
  try {
    return require("expo-screen-orientation");
  } catch {
    return null;
  }
})();
import { SymbolView } from "expo-symbols";
import { drawsFlowHead, QuranReader, type ReaderAction, type WordRef } from "quran-reader";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  LayoutAnimation,
  Linking,
  Pressable,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BookmarkSheet } from "../components/BookmarkSheet";
import { GoalsSheet } from "../components/quran/GoalsSheet";
import { MeaningSheet } from "../components/quran/MeaningSheet";
import { QuranHome } from "../components/quran/QuranHome";
import { SurahPickerSheet } from "../components/SurahPickerSheet";
import { listenForOpenAyah, listenForOpenGoals, listenForOpenInQuran, listenForTest } from "../navigation/openAyah";
import { NativeMenu } from "../components/NativeMenu";
import { ChoiceBar } from "../components/quran/ChoiceBar";
import { ContentsItems } from "../components/quran/ContentsMenu";
import { LAYOUTS, ReadingModeItems } from "../components/quran/ReadingModeMenu";
import { CondensedPlayer, PagePlayer } from "../components/quran/PagePlayer";
import { loadReciterPictures } from "../recitation/reciterPictures";
import { ReciterSheet } from "../components/quran/ReciterSheet";
import { TapTarget } from "../components/recitation/TapTarget";
import { IconButton } from "../design/IconButton";
import { Glass, GLASS_FORM_MS, GlassButton, GlassFade, GlassPresence } from '../design/Glass';
import { ReaderTheme, readerPalette } from "../theme/ReaderTheme";
import { EdgeFade } from "../components/quran/EdgeFade";
import { getSurah, SURAHS } from "../data/surahs";
import { pageForSurah, surahForPage, TOTAL_PAGES } from "../data/surahPages";
import { haptic } from "../design/haptics";
import { PressableScale } from "../design/PressableScale";
import { Text } from "../design/Text";
import { useTheme } from "../design/theme";
import { PAGE_PALETTES, useDisplaySettings, type Display, type PagePalette } from "../quran/display";
import { ReaderSettings } from "../components/quran/ReaderSettings";
import { PageColourPrompt } from "../components/quran/PageColourPrompt";
import { ReciteSpotlight, type MicSpot } from "../components/quran/ReciteSpotlight";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import {
  Bookmark,
  BOOKMARK_COLORS,
  bookmarkColor,
  BookmarkColor,
  useBookmarks,
} from "../hooks/useBookmarks";
import { setImmersive } from "../navigation/immersive";
import {
  firstAyahOnPage,
  pageForAyah,
  pageForWord,
  surahsOnPage,
  type AyahRef,
} from "../quran/pageLayout";
import { useQuranProgress } from "../quran/useQuranProgress";
import {
  useRecitation,
  useRecitationWord,
} from "../recitation/RecitationProvider";
import { NATIVE_LARGE_TITLES, RECITATION_ENABLED } from "../config/features";
import { hasListeningOrb, ListeningOrb } from "recitation-mic";
import { canFollow, useFollowAlong, type FollowPhase, type FollowView } from "../recitation/follow/useFollowAlong";
import { MIC_STOPPED } from "../recitation/follow/followEvents";
import { downloadAmount, modelDownloaded, modelReady, prepareModelInBackground } from "../recitation/follow/model";
import { darkPalette, lightPalette } from "../theme/colors";
import { juzForPage } from "../utils/mushaf";
import { RangeTestSheet } from "../components/quran/RangeTestSheet";
import { RangeTestSession } from "../components/quran/RangeTestSession";
import type { TestRange } from "../quran/ranges";
import { useEvent } from "../hooks/useEvent";
import { colors, control, fade, motion, palette, radius, space, TOUCH_TARGET } from '../theme/theme';

const LAST_PAGE_KEY = "athannow.quran.lastpage.v1";
const LAST_COLOR_KEY = "athannow.quran.lastcolor.v1";
// The reader's own light or dark page, separate from the app's appearance. Unset follows iOS.
const DARK_KEY = "athannow.quran.reader.dark.v1";

const TITLES = SURAHS.map((s) => s.transliteration);
// The page is as large as it can be, laid out as printed: a running header just under the top edge
// (the surahs, the juz) and the page number at the foot, the page between. Tapping it brings the
// top bar and the player over it; tap again for the page alone.
// The top bar shown over the page: its round glass buttons, just below the status bar.
const TOP_BAR = space.xs + control.roundLarge;
const HEAD = 26;
const FOOT = 34;
const PAGE_GAP = space.xs;
/** The listening capsule's height (ListeningOrbView frames itself 52 points tall, as the round buttons
 *  beside it): set on its view too, so it centres in the row instead of hanging from the top. */
const ORB_HEIGHT = control.roundLarge;
/** The capsule draws one ring in the page's ink: it takes no colours of its own. */
const ORB_COLORS: string[] = [];
/** A row narrower than this (a small phone, or Display Zoom) has its longest choice in fewer words. */
const NARROW_ROW = 330;

/**
 * The Quran tab: the mushaf set word by word (modules/quran-reader), pinch to zoom from the printed
 * page into large flowing text. While a recitation plays, the words recited so far turn indigo and
 * the word being recited sits under glass. Press and hold a word for its native menu.
 */
export default function MushafScreen() {
  const display = useDisplaySettings();
  return <Reader display={display} />;
}

function Reader({ display }: { display: Display }) {
  const [displayOpen, setDisplayOpen] = useState(false);
  // Pinched into flowing text (the page layout only; the others always flow).
  const [zoomed, setZoomed] = useState(false);
  // How far up the foot (the player and the row over it) reaches: the zoomed text's fade is solid to
  // there, as a list's is to the tab bar.
  const [footHeight, setFootHeight] = useState(0);
  const zoomedRef = useRef(false);
  zoomedRef.current = zoomed;
  const t = useTheme();
  // The mushaf follows the app's appearance and accent, like every other tab.
  const appDark = t.scheme === "dark";
  // The top bar and player keep the app's look; the page has its own colour, if one is chosen.
  const dark = appDark;
  const pagePalette: PagePalette =
    display.pageColor === "system"
      ? // In dark, the reader's own grey page rather than the app's violet.
        { bg: readerPalette(t.c, appDark).bg, text: t.c.text, accent: t.c.accent, recited: t.c.success, dark: appDark }
      : PAGE_PALETTES[display.pageColor];
  // The mic (and its stop) is a red button, as a recorder's is: glass tinted in the app's own muted
  // red for a light or dark page, with the glyph colour made to be read on it.
  const { danger: micRed, onDanger: onMicRed } = colors[pagePalette.dark ? "dark" : "light"];
  const pageBg = pagePalette.bg;
  // The reader's quieter text (the running head, the page number, the capsule's subtitle): a share of
  // the page's ink, checked to read on every page (design/tokens.json palette.reader.ink); full ink in
  // high contrast.
  const inkSecondary = t.highContrast ? 1 : palette.reader.ink.secondary;
  const inkTertiary = t.highContrast ? 1 : palette.reader.ink.tertiary;
  const r = useRecitation();
  // Following the reader's own recitation from the microphone.
  const follow = useFollowAlong({ vibrateOnMistakes: display.mistakeHaptics });
  const listening = follow.phase.kind === "listening" || follow.phase.kind === "preparing" || follow.phase.kind === "downloading";
  const insets = useSafeAreaInsets();
  const { bookmarks, bookmarkForPage, bookmarksOnPage, setPageBookmark, renameBookmark, clearPage } =
    useBookmarks();

  const [page, setPage] = useState(1);
  const [target, setTarget] = useState({ page: 1, nonce: 0 });
  const [restored, setRestored] = useState(false);
  // Whether the reader has ever been opened (a new install, or after Reset all data, it hasn't):
  // until then the home offers to start reading rather than to continue.
  const [hasRead, setHasRead] = useState(false);
  const [lastColor, setLastColor] = useState<BookmarkColor>("red");
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [goalsOpen, setGoalsOpen] = useState(false);
  const progress = useQuranProgress();
  // The tab is its home (Continue, goals). The mushaf is a page of its own pushed over it, with the
  // tab bar hidden until the reader goes back.
  const [reading, setReading] = useState(false);
  const [testing, setTesting] = useState<TestRange | null>(null);
  // A test on a range (surahs, juz or pages): first what to be tested on, a screen of its own.
  const [rangeOpen, setRangeOpen] = useState(false);
  // The range picker or the test up, over the reader.
  const testScreen = !!testing || rangeOpen;
  // Opened to point out an ayah: the page and its bars, without the player, until it's used.
  const [playerAway, setPlayerAway] = useState(false);
  // The foot bar's height, for what floats above it.
  const [footH, setFootH] = useState(0);
  const readingRef = useRef(false);
  // A test opened from elsewhere (Explore) can be set before this tab has focus: kept for its focus.
  const testingRef = useRef(false);
  readingRef.current = reading;
  // The first time the mushaf opens, its page colour is offered once, a moment after it is up.
  const [askColour, setAskColour] = useState(false);
  useEffect(() => {
    if (!reading || !display.ready || display.pageColorAsked) return;
    const id = setTimeout(() => setAskColour(true), 700);
    return () => clearTimeout(id);
  }, [reading, display.ready, display.pageColorAsked]);
  // Closing: the spotlight on the mic waits until the sheet has gone.
  const [colourClosing, setColourClosing] = useState(false);
  const doneAskingColour = useCallback(() => {
    setAskColour(false);
    setColourClosing(true);
    display.set({ pageColorAsked: true });
  }, [display.set]); // eslint-disable-line react-hooks/exhaustive-deps
  const colourClosed = useCallback(() => setColourClosing(false), []);
  useEffect(() => {
    if (!colourClosing) return;
    // Should the sheet never say it has gone.
    const id = setTimeout(() => setColourClosing(false), 1500);
    return () => clearTimeout(id);
  }, [colourClosing]);
  const { width, height: screenHeight } = useWindowDimensions();
  const landscape = width > screenHeight;
  // 0 with the reader on screen, 1 with it faded out.
  const push = useRef(new Animated.Value(1)).current;
  // Tapping the page focuses it: the tab bar's already away, so the top bar widens and the player
  // becomes a small capsule (and back). The page stays put.
  const [hiddenWanted, setHidden] = useState(false);
  // With a screen reader on, the bars never hide: hidden, they'd leave no way through the reader's
  // controls, only out of it.
  const [screenReader, setScreenReader] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled().then((on) => alive && setScreenReader(on)).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", setScreenReader);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  const hidden = hiddenWanted && !screenReader;
  // The bars fade away and back in place (0 shown, 1 away): what they hold fades, and the glass itself
  // forms and dissolves with the system's own animation (glass drawn below full opacity can come up
  // without its glass, so it is never faded).
  const chrome = useRef(new Animated.Value(0)).current;
  const barsOpacity = useMemo(() => chrome.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), [chrome]);
  const pageOpacity = useMemo(() => push.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), [push]);
  // The page fading in: the bars wait for it (glass never drawn while its page is still fading).
  const fadingIn = useRef(false);
  // The bars' glass is only made once the page is fully in: glass first drawn inside a view below full
  // opacity (the page fading in) can come up flat, without its glass, and stay so.
  const [barsIn, setBarsIn] = useState(false);
  // Made with no glass, then formed a frame later; dissolved as the reader closes.
  const [barsFormed, setBarsFormed] = useState(false);
  const barsPresence = useMemo(() => ({ shown: barsFormed && !hidden, opacity: barsOpacity }), [barsFormed, hidden, barsOpacity]);
  // The mic or the bookmark opened out along their row: what else is in the row goes while one is.
  const [rowOpen, setRowOpen] = useState<"mic" | "mark" | null>(null);
  const micOpened = useRef(new Animated.Value(0)).current;
  const markOpened = useRef(new Animated.Value(0)).current;
  const row = useMemo(() => {
    const without = (v: Animated.Value) => v.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
    const besideMic = Animated.multiply(barsOpacity, without(micOpened));
    return { besideMic, besideMark: Animated.multiply(barsOpacity, without(markOpened)), between: Animated.multiply(besideMic, without(markOpened)) };
  }, [barsOpacity, micOpened, markOpened]);
  const barsShown = barsPresence.shown;
  const markPresence = useMemo(() => ({ shown: barsShown && rowOpen !== "mic", opacity: row.besideMic }), [barsShown, rowOpen, row]);
  const micPresence = useMemo(() => ({ shown: barsShown && rowOpen !== "mark", opacity: row.besideMark }), [barsShown, rowOpen, row]);
  const betweenPresence = useMemo(() => ({ shown: barsShown && !rowOpen, opacity: row.between }), [barsShown, rowOpen, row]);
  useEffect(() => {
    if (hidden || !reading) setRowOpen(null);
  }, [hidden, reading]);
  // Once, after the page colour (or on the next open for those who chose it before): the mic in a
  // spotlight, saying the tests hear with AI. The bars are brought back first, then the mic measured.
  const micRow = useRef<View>(null);
  const [micSpot, setMicSpot] = useState<MicSpot | null>(null);
  const spotWanted = RECITATION_ENABLED && canFollow && reading && display.ready && display.pageColorAsked && !display.aiNoteSeen && !askColour && !colourClosing && !listening && !testScreen;
  /** The mic's centre in the window: the row's right end (the mic is its last round button). */
  const measureMic = useCallback(() => {
    micRow.current?.measureInWindow((x, y, w, h) => {
      if (!(w > 0 && h > 0)) return;
      const next = { x: x + w - control.roundLarge / 2, y: y + h / 2, size: control.roundLarge };
      setMicSpot((prev) => (prev && Math.abs(prev.x - next.x) < 1 && Math.abs(prev.y - next.y) < 1 ? prev : next));
    });
  }, []);
  useEffect(() => {
    if (!spotWanted || micSpot) return;
    let measure: ReturnType<typeof setTimeout> | undefined;
    const id = setTimeout(() => {
      setHidden(false);
      setRowOpen(null);
      // Once the bars and the player have formed and settled.
      measure = setTimeout(measureMic, GLASS_FORM_MS + motion.duration.emphasis);
    }, 700);
    return () => {
      clearTimeout(id);
      if (measure) clearTimeout(measure);
    };
  }, [spotWanted, micSpot, measureMic]);
  // The foot changed under the tip (the player grew or went, the screen turned): measured again, so the
  // cutout and the pointer stay on the mic.
  const spotShown = !!micSpot;
  useEffect(() => {
    if (!spotShown) return;
    const id = setTimeout(measureMic, motion.duration.standard);
    return () => clearTimeout(id);
  }, [spotShown, footHeight, width, screenHeight, measureMic]);
  const doneMicSpot = useCallback(() => {
    setMicSpot(null);
    display.set({ aiNoteSeen: true });
  }, [display.set]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (fadingIn.current) return;
    Animated.timing(chrome, {
      toValue: hidden ? 1 : 0,
      duration: GLASS_FORM_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [hidden, chrome]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      AsyncStorage.getItem(LAST_PAGE_KEY),
      AsyncStorage.getItem(LAST_COLOR_KEY),
    ])
      .then(([pageRaw, colorRaw]) => {
        if (cancelled) return;
        const n = Number(pageRaw);
        if (Number.isFinite(n) && n >= 1 && n <= TOTAL_PAGES) {
          setHasRead(true);
          setPage(n);
          setTarget({ page: n, nonce: 1 });
        }
        if (colorRaw && colorRaw in BOOKMARK_COLORS)
          setLastColor(colorRaw as BookmarkColor);
      })
      .catch(() => {})
      .finally(() => !cancelled && setRestored(true));
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (restored && hasRead)
      AsyncStorage.setItem(LAST_PAGE_KEY, String(page)).catch(() => {});
  }, [page, restored, hasRead]);

  const openReader = useCallback(() => {
    if (readingRef.current) return;
    readingRef.current = true;
    setHasRead(true);
    setReading(true);
    setHidden(false);
    setBarsFormed(false);
    setImmersive(true);
    push.setValue(1);
    // The page fades in with its bars away, then they come in: glass never fades in from nothing.
    chrome.setValue(1);
    fadingIn.current = true;
    Animated.timing(push, {
      toValue: 0,
      duration: t.reduceMotion ? 120 : 240,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start(() => {
      fadingIn.current = false;
      setBarsIn(true);
      // A frame for the bars to be made with no glass, then it forms and they fade in.
      requestAnimationFrame(() => {
        if (!readingRef.current) return;
        setBarsFormed(true);
        Animated.timing(chrome, { toValue: 0, duration: GLASS_FORM_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
      });
    });
  }, [push, chrome, t.reduceMotion]);

  const closeReader = useCallback(() => {
    if (!readingRef.current) return;
    // Leaving the page leaves reciting too: the microphone goes off with it.
    void follow.stop();
    setPlayerAway(false);
    setImmersive(false);
    setBarsFormed(false);
    Animated.parallel([
      Animated.timing(chrome, { toValue: 1, duration: t.reduceMotion ? 0 : 160, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(push, { toValue: 1, duration: t.reduceMotion ? 120 : 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => {
      setHidden(false);
      readingRef.current = false;
      setBarsIn(false);
      setReading(false);
    });
  }, [push, chrome, t.reduceMotion]);

  const jumpTo = useCallback(
    (p: number) => {
      setPage(p);
      setTarget((x) => ({ page: p, nonce: x.nonce + 1 }));
      openReader();
    },
    [openReader],
  );
  /** A jump the reader chose: the index, a bookmark, the page strip. */
  // After a jump, the reader's page reports are ignored for a moment: in the flowing layouts the
  // pages around it settle their heights first, and the in-between pages would twitch the strip.
  // An ayah opened from elsewhere (the Ayah of the day): its page, with the ayah pointed out.
  const [flash, setFlash] = useState<{ key: number; nonce: number } | null>(null);
  const openAyah = useCallback(
    (surahId: number, ayah: number) => {
      setDisplayOpen(false);
      jumpTo(pageForAyah(surahId, ayah));
      // The page with its bars, but the player left out until asked for.
      setPlayerAway(true);
      setFlash((f) => ({ key: surahId * 1000 + ayah, nonce: (f?.nonce ?? 0) + 1 }));
    },
    [jumpTo],
  );
  const leapAt = useRef(0);
  const leapTo = useCallback(
    (p: number) => {
      leapAt.current = Date.now();
      jumpTo(p);
    },
    [jumpTo],
  );
  // A page turned during that moment isn't lost: the last one reported is kept and taken as soon as
  // the moment is over, so every turn counts for Continue reading however briefly the page was open.
  const heldPage = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onReaderPage = useCallback((p: number) => {
    if (heldPage.current) clearTimeout(heldPage.current);
    heldPage.current = null;
    const wait = 900 - (Date.now() - leapAt.current);
    if (wait > 0) {
      heldPage.current = setTimeout(() => {
        heldPage.current = null;
        setPage(p);
      }, wait);
      return;
    }
    setPage(p);
  }, []);
  useEffect(() => () => {
    if (heldPage.current) clearTimeout(heldPage.current);
  }, []);

  // Tapping the Quran tab while reading goes back to its home.
  const navigation = useNavigation();
  const focused = useIsFocused();
  // The speech model made ready in the background as soon as the Quran tab is opened (downloaded the
  // first time, then loaded), so reciting or a test starts at once, with nothing to wait on.
  useEffect(() => {
    if (RECITATION_ENABLED && canFollow && focused) prepareModelInBackground();
  }, [focused]);
  useEffect(() => {
    // The tab press is the tab navigator's event: this screen is the first of the tab's own stack.
    const tabs = (navigation.getParent() ?? navigation) as unknown as {
      addListener: (e: string, f: () => void) => () => void;
    };
    const off = tabs.addListener("tabPress", () => {
      if (focused) closeReader();
    });
    return off;
  }, [navigation, focused, closeReader]);

  // The mushaf and the test are drawn over this screen, full screen, over its own header too. Neither is
  // a pushed screen, so there's no back swipe to close them or to fight the reader's page turns: their
  // own close is the way out.
  // Under the native large title (NATIVE_LARGE_TITLES) the stack's bar, its title and search, goes while
  // either is open, so nothing stands over the page. With the flag off the bar is always hidden.
  const overlaid = reading || testScreen;
  useLayoutEffect(() => {
    if (!NATIVE_LARGE_TITLES) return;
    navigation.setOptions({ headerShown: !overlaid } as object);
  }, [navigation, overlaid]);

  // The screen stays on while the mushaf is open (if chosen), and sleeps as usual elsewhere.
  useEffect(() => {
    if (!reading || !focused || !display.keepAwake) return;
    activateKeepAwakeAsync("quran-reader").catch(() => {});
    return () => {
      deactivateKeepAwake("quran-reader");
    };
  }, [reading, focused, display.keepAwake]);

  // The tab bar is hidden while the mushaf is open, and back when leaving the tab.
  useFocusEffect(
    useCallback(() => {
      setStatusBarHidden(false, "none");
      setImmersive(readingRef.current || testingRef.current);
      return () => {
        setImmersive(false);
      };
    }, []),
  );
  // In the reader the status bar sits over the page itself (its head floats as glass), so its text
  // follows the page colour; on the Quran home, the app's light or dark.
  useEffect(() => {
    if (focused) applyStatusBarStyle((reading && !testScreen && !displayOpen ? pagePalette.dark : appDark) ? "light" : "dark");
  }, [focused, appDark, reading, pagePalette.dark, testScreen, displayOpen]);
  // Only the open mushaf turns to landscape; everywhere else stays upright.
  useEffect(() => {
    if (!Orientation) return;
    const free = focused && reading;
    (free ? Orientation.unlockAsync() : Orientation.lockAsync(Orientation.OrientationLock.PORTRAIT_UP)).catch(() => {});
  }, [focused, reading]);
  // With the page alone, the status bar goes too, as on a printed page.
  useEffect(() => {
    setStatusBarHidden(focused && reading && hidden && !testScreen && !displayOpen, "fade");
  }, [focused, reading, hidden, testScreen, displayOpen]);

  // ---- Playback on the page ----
  const playingPage = r.surahId
    ? pageForAyah(r.surahId, r.ayahIndex + 1)
    : undefined;
  const [from, setFrom] = useState<WordRef | null>(null);
  // While a recitation plays the reader stays with it: pressing play, or the recitation moving on
  // to an ayah on another page, brings the reader back to the page being recited.
  const pageRef = useRef(page);
  pageRef.current = page;
  // The reader is never pulled back to the recitation. Reading along on the recited page, it turns
  // with the recitation onto the next; anywhere else, the player offers a way back.
  const lastPlayingPage = useRef<number | undefined>(undefined);
  useEffect(() => {
    const before = lastPlayingPage.current;
    lastPlayingPage.current = playingPage;
    if (!reading || !r.isPlaying || !playingPage || !before || playingPage === before) return;
    if (pageRef.current === before) jumpTo(playingPage);
  }, [playingPage]); // eslint-disable-line react-hooks/exhaustive-deps
  // Following the mic, the same: reciting on past the foot of the page (an ayah running over onto the
  // back of the page, or the next ayah) turns to the page the word being recited is on.
  const followed = follow.view?.current;
  const followPage = followed && listening ? pageForWord(followed.surah, followed.ayah, followed.word) : undefined;
  const lastFollowPage = useRef<number | undefined>(undefined);
  useEffect(() => {
    const before = lastFollowPage.current;
    lastFollowPage.current = followPage;
    if (!reading || !followPage || !before || followPage === before) return;
    // Zoomed in, and in Ayah by ayah and Word by word, the reader scrolls with the word itself: a
    // turn from here too would pull it back to the top of the page.
    if (display.view !== "mushaf" || zoomedRef.current) return;
    if (pageRef.current === before) jumpTo(followPage);
  }, [followPage]); // eslint-disable-line react-hooks/exhaustive-deps
  const offRecitation = !!playingPage && playingPage !== page;
  // Turning to landscape, or back to the printed page from zoomed or flowing text, during a recitation
  // (a reciter's, or the reader's own followed) goes to the page being recited, as zooming in does.
  useEffect(() => {
    if (!reading) return;
    if (!landscape && (display.view !== "mushaf" || zoomed)) return;
    const target = r.isPlaying ? playingPage : listening ? followPage : undefined;
    if (target && target !== pageRef.current) jumpTo(target);
  }, [landscape, display.view, zoomed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!r.surahId) setFrom(null);
  }, [r.surahId]);
  // A surah heard to its last ayah counts as read today.
  useEffect(() => {
    const s = r.surahId ? getSurah(r.surahId) : undefined;
    if (s && r.isPlaying && r.ayahIndex >= s.totalVerses - 1)
      progress.markHeard(s.id);
  }, [r.surahId, r.ayahIndex, r.isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps

  const playFrom = useCallback(
    (ref: AyahRef, onPage: number) => {
      // No haptic here: the player's play button gives its own; the ayah menu's gives one below.
      setFrom({ surah: ref.surah, ayah: ref.ayah, word: 1 });
      r.playSurah(ref.surah, ref.ayah - 1);
    },
    [r],
  );
  const playPage = useCallback(() => {
    const first = firstAyahOnPage(pageRef.current);
    if (!first) return;
    if (r.repeat === "ayah") r.setRepeat("off");
    playFrom(first, pageRef.current);
  }, [playFrom, r]);

  // The mic: follow the reader's recitation from the top of the page, or stop listening. From
  // memory, the page is blank and each word shows as it's recited.
  const [fromMemory, setFromMemory] = useState(false);
  const startFollow = (memory: boolean) => {
    haptic.light();
    const first = firstAyahOnPage(pageRef.current);
    if (!first) return;
    if (r.isPlaying) r.pause();
    setFromMemory(memory);
    // A fresh start, as the first time: the last recitation's marks and place go first.
    follow.clear();
    // On a page with more than one surah, the reciter may begin in any of them. Begun on another page
    // altogether (on Al-Ikhlas, reciting Maryam): the reader goes to the page they're reciting and
    // follows from there.
    const elsewhere = (at: { surah: number; ayah: number }) => {
      const page = pageForAyah(at.surah, at.ayah);
      if (!page || page === pageRef.current) return;
      leapTo(page);
      void follow.begin(at.surah, at.ayah, memory, Math.max(at.surah, ...surahsOnPage(page)), { onElsewhere: elsewhere });
    };
    void follow.begin(first.surah, first.ayah, memory, Math.max(first.surah, ...surahsOnPage(pageRef.current)), { onElsewhere: elsewhere });
  };
  const toggleFollow = () => {
    if (!listening) return startFollow(true);
    haptic.light();
    void follow.stop();
  };
  const followNote = followLabel(follow.phase, follow.view);
  // Reciting from memory, the first time: while the model that listens downloads and loads, the page
  // stays blank (nothing to read before the microphone can hear), the wait said in the middle of it.
  const modelWait = fromMemory && !follow.view && (follow.phase.kind === "downloading" || (follow.phase.kind === "preparing" && !modelReady()));
  const blankFrom = modelWait ? firstAyahOnPage(page) : null;
  const blankView: FollowView | null = useMemo(
    () => (blankFrom ? { surah: blankFrom.surah, current: { surah: blankFrom.surah, ayah: blankFrom.ayah, word: -1 }, from: { surah: blankFrom.surah, ayah: blankFrom.ayah, word: 1 }, marks: [], mistakes: 0, slips: [], id: "" } : null),
    [blankFrom?.surah, blankFrom?.ayah], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const openRangeTest = () => {
    if (r.isPlaying) r.pause();
    void follow.stop();
    setRangeOpen(true);
  };
  const onFollowNote = () => {
    if (follow.phase.kind === "denied") Linking.openSettings().catch(() => {});
    else if (follow.phase.kind === "error") toggleFollow();
    else if (!listening) follow.clear();
  };
  // The reciter starting to play (the player, or Play from here) ends reciting yourself: one voice at a time.
  useEffect(() => {
    if (r.isPlaying && listening) {
      void follow.stop();
    }
  }, [r.isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the page for the Quran home stops listening.
  useEffect(() => {
    if (!reading) void follow.stop();
  }, [reading]); // eslint-disable-line react-hooks/exhaustive-deps
  // A recitation over, its marks stay to be looked over, and go without a button of their own: at a tap
  // on the page (see onTap), on turning to a page it didn't reach, on leaving the reader, or once a
  // reciter plays.
  const marksShown = !!follow.view && !listening;
  useEffect(() => {
    if (marksShown && (!reading || r.isPlaying)) follow.clear();
  }, [marksShown, reading, r.isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const { from: began, current: reached } = follow.view ?? {};
    if (!marksShown || !began || !reached) return;
    if (page < pageForWord(began.surah, began.ayah, began.word) || page > pageForWord(reached.surah, reached.ayah, reached.word)) follow.clear();
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Bookmarks ----
  /** Bookmarks a page, as a ribbon laid in it: the page's first ayah is kept to name where it is. */
  const markPage = useCallback(
    (onPage: number) => {
      haptic.success();
      AsyncStorage.setItem(LAST_COLOR_KEY, lastColor).catch(() => {});
      const first = firstAyahOnPage(onPage);
      const surahId = first?.surah ?? surahForPage(onPage);
      setPageBookmark({ page: onPage, surahId, ayah: first?.ayah ?? 1, surahName: getSurah(surahId)?.transliteration ?? "" }, lastColor);
    },
    [lastColor, setPageBookmark],
  );
  const togglePage = useCallback(
    (onPage: number) => {
      if (bookmarksOnPage(onPage).length) {
        haptic.light();
        clearPage(onPage);
      } else markPage(onPage);
    },
    [bookmarksOnPage, clearPage, markPage],
  );
  const bookmarkedPages = useMemo(
    () => bookmarks.map((b) => b.page).filter((p): p is number => p != null),
    [bookmarks],
  );
  const pageMark = bookmarkForPage(page);

  // ---- Meaning: the held ayah's explanation, its passage tinted on the page ----
  const [meaningAyah, setMeaningAyah] = useState<AyahRef | null>(null);
  const [focus, setFocus] = useState<{ from: number; to: number } | null>(null);
  const onPassage = useCallback(
    (first: AyahRef, last: AyahRef) => {
      setFocus({
        from: first.surah * 1000 + first.ayah,
        to: last.surah * 1000 + last.ayah,
      });
      // Reading on to a passage on another page turns the page to it.
      const p = pageForAyah(first.surah, first.ayah);
      if (p !== pageRef.current) jumpTo(p);
    },
    [jumpTo],
  );
  const closeMeaning = useCallback(() => {
    setMeaningAyah(null);
    setFocus(null);
  }, []);

  const onAction = useCallback(
    (action: ReaderAction, surah: number, ayah: number, onPage: number) => {
      // Picks from the system's menu: it gives its own feedback, so none of ours here.
      if (action === "meaning") {
        setMeaningAyah({ surah, ayah });
      } else if (action === "play") {
        if (r.repeat === "ayah") r.setRepeat("off");
        playFrom({ surah, ayah }, onPage);
      } else if (action === "repeat") {
        r.setRepeat("ayah");
        playFrom({ surah, ayah }, onPage);
      } else if (action === "recite") {
        // Following the reader's recitation from this ayah.
        if (r.isPlaying) r.pause();
        setFromMemory(true);
        follow.clear();
        void follow.begin(surah, ayah, true, Math.max(surah, ...surahsOnPage(onPage)));
      } else if (action === "bookmark") {
        markPage(onPage);
      } else if (action === "unbookmark") {
        clearPage(onPage);
      }
    },
    [r, playFrom, markPage, clearPage, follow],
  );

  // A page that ends one surah and begins another is named for the one that begins.
  const surah = getSurah(
    surahsOnPage(page).slice(-1)[0] ?? surahForPage(page),
  )!;
  const juz = juzForPage(page);
  // The page fills the space between the top bar and the player, an equal gap from each. It keeps
  // that place when the controls hide.
  // The status bar is hidden with the page alone; its height still clears the island.
  const topInset = Math.max(insets.top - 6, 12) + HEAD + PAGE_GAP;
  // Clear of the notch and rounded corners at the sides in landscape.
  const sideInset = Math.max(insets.left, insets.right);
  // The row over the player, from gutter to gutter.
  const rowWidth = width - 2 * Math.max(sideInset, t.spacing.md);
  const gutter = Math.max(t.spacing.md, sideInset);
  const bottomInset = Math.max(insets.bottom - 6, 6) + FOOT + PAGE_GAP;
  // The printed page draws its own running head and number (they turn with it), and so do the scrolling
  // layouts; builds before drawsFlowHead have those drawn here.
  const pageDrawsOwn = drawsFlowHead || (display.view === "mushaf" && !zoomed);
  // The foot's height once laid out (it changes with the player), until then about the condensed one.
  const footSolid = footHeight > 0 ? footHeight : insets.bottom + 128;

  const pageMenu = (
    <>
      <MenuButton
        label="Reading settings"
        onPress={() => setDisplayOpen(true)}
      />
      <MenuDivider />
      {pageMark ? (
        <MenuButton
          label="Remove bookmark"
          role="destructive"
          onPress={() => togglePage(page)}
        />
      ) : (
        <MenuButton
          label="Bookmark this page"
          onPress={() => markPage(page)}
        />
      )}
      <MenuButton
        label="All bookmarks"
        onPress={() => setBookmarksOpen(true)}
      />
    </>
  );
  // Every surah on the page, as the mushaf's running head names them: "Al-Isra' and Al-Kahf", or
  // "Al-Ikhlas, Al-Falaq and An-Nas". Shown at the top whether the page is alone or not.
  const names = surahsOnPage(page)
    .map((id) => getSurah(id)?.transliteration)
    .filter((n): n is string => !!n);
  const runningHead = !names.length
    ? surah.transliteration
    : names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const pageTitle = runningHead;

  // Where a search or a bookmark leads. The callbacks stay the same between renders, so the sheets
  // don't redraw while a recitation plays.
  const onSelectSurah = useCallback((id: number) => leapTo(pageForSurah(id)), [leapTo]);
  const onSelectVerse = useCallback(
    (key: string) => {
      const [s, a] = key.split(":").map(Number);
      leapTo(pageForAyah(s, a));
      setFlash((f) => ({ key: s * 1000 + a, nonce: (f?.nonce ?? 0) + 1 }));
    },
    [leapTo],
  );
  // The Quran tab's own search, from its home.
  const [homeSearchOpen, setHomeSearchOpen] = useState(false);
  const [homeQuery, setHomeQuery] = useState("");
  // An ayah asked for from elsewhere (the Ayah of the day on Home) opens here, pointed out on its page.
  useEffect(() => listenForOpenAyah(({ surah: s, ayah: a }) => openAyah(s, a)), [openAyah]);
  // What was picked in the Search tab opens here.
  useEffect(
    () => listenForOpenInQuran((to) => ("page" in to ? leapTo(to.page) : "verse" in to ? onSelectVerse(to.verse) : onSelectSurah(to.surah))),
    [leapTo, onSelectVerse, onSelectSurah],
  );
  // The goal's reminders open the goal, to tick off the day's pages.
  useEffect(() => listenForOpenGoals(() => setGoalsOpen(true)), []);
  // A test asked for from Explore (a recitation's page): straight in, no sheet first.
  useEffect(() => listenForTest((range) => setTesting(range)), []);
  // A bookmark opens its page.
  const onSelectBookmark = useCallback((b: Bookmark) => leapTo(b.page ?? pageForAyah(b.surahId, b.ayah)), [leapTo]);
  const removeMark = useCallback((b: Bookmark) => (b.page ? clearPage(b.page) : undefined), [clearPage]);

  // What the sheets and the Quran home are given, the same from render to render: the reader
  // redraws many times a second while a recitation is followed, and they don't need to with it.
  const closeBookmarks = useEvent(() => setBookmarksOpen(false));
  const closeHomeSearch = useEvent(() => setHomeSearchOpen(false));
  const closeGoals = useEvent(() => setGoalsOpen(false));
  const [recitersOpen, setRecitersOpen] = useState(false);
  // Their pictures got ahead of time, so they're there as the reader opens.
  useEffect(() => void loadReciterPictures(), []);
  const openReciters = useEvent(() => setRecitersOpen(true));
  const closeReciters = useEvent(() => setRecitersOpen(false));
  const openGoals = useEvent(() => setGoalsOpen(true));
  const continueReading = useEvent(() => jumpTo(page));
  const searchFromHome = useEvent((q: string) => {
    setHomeQuery(q);
    setHomeSearchOpen(true);
  });
  const homeColors = useMemo(() => ({ bg: pagePalette.bg, text: pagePalette.text, dark: pagePalette.dark }), [pagePalette.bg, pagePalette.text, pagePalette.dark]);
  const readerColors = useMemo(() => ({ bg: pagePalette.bg, text: pagePalette.text, accent: pagePalette.accent, recited: pagePalette.recited }), [pagePalette.bg, pagePalette.text, pagePalette.accent, pagePalette.recited]);
  const closeDisplay = useEvent(() => setDisplayOpen(false));
  const bookmarkThisPage = useEvent(() => togglePage(page));
  // What opens once the screen before it has gone, one at a time: the bookmarks after Reading
  // settings, a test after its sheet.
  const afterDisplay = useRef(false);
  const displayToBookmarks = useEvent(() => {
    afterDisplay.current = true;
    setDisplayOpen(false);
  });
  const displayClosed = useEvent(() => {
    if (!afterDisplay.current) return;
    afterDisplay.current = false;
    setBookmarksOpen(true);
  });
  const closeRange = useEvent(() => setRangeOpen(false));
  // Start: the test takes the picker's place at once.
  const startRange = useEvent((range: TestRange) => {
    setTesting(range);
    setRangeOpen(false);
  });
  const closeTest = useEvent(() => setTesting(null));
  // From the results: back to the picker for another range.
  const changeTestRange = useEvent(() => {
    setTesting(null);
    setRangeOpen(true);
  });
  // The test is a screen of its own over the tab, as the reader is: the tab bar goes while it's open,
  // and comes back after it unless the reader is open under it.
  useEffect(() => {
    testingRef.current = testScreen;
    if (!focused) return;
    setImmersive(testScreen || readingRef.current);
    if (testScreen) setStatusBarHidden(false, "fade");
  }, [testScreen, focused]);

  const sheets = (
    <>
      <BookmarkSheet
        visible={bookmarksOpen}
        onClose={closeBookmarks}
        bookmarks={bookmarks}
        onSelect={onSelectBookmark}
        onRemove={removeMark}
        onRename={renameBookmark}
        palette={dark ? (reading ? { ...darkPalette, background: palette.reader.dark.bg, surface: palette.reader.dark.surface1, surfaceElevated: palette.reader.dark.surface2 } : darkPalette) : lightPalette}
      />
      <SurahPickerSheet
        mode="search"
        visible={homeSearchOpen}
        initialQuery={homeQuery}
        onClose={closeHomeSearch}
        currentSurahId={surah.id}
        onSelect={onSelectSurah}
        onSelectVerse={onSelectVerse}
        onSelectPage={leapTo}
      />
      <ReciterSheet visible={recitersOpen} onClose={closeReciters} />
      <GoalsSheet
        visible={goalsOpen}
        onClose={closeGoals}
        progress={progress}
        dark={appDark}
      />
    </>
  );

  return (
    <View style={{ flex: 1 }}>
      {/* Its own layer: what stands above the list inside it stays under the reader. */}
      <View
        style={{ flex: 1, zIndex: 0 }}
        collapsable={false}
        // Under the reader, the home is out of VoiceOver's reach: only the page is read.
        accessibilityElementsHidden={reading}
        importantForAccessibility={reading ? "no-hide-descendants" : "auto"}
      >
      <QuranHome
        pageColors={homeColors}
        dark={appDark}
        lastPage={page}
        started={!restored || hasRead}
        ready={restored}
        progress={progress}
        bookmarks={bookmarks}
        onOpenBookmark={onSelectBookmark}
        onRemoveBookmark={removeMark}
        onRenameBookmark={renameBookmark}
        onContinue={continueReading}
        onOpenPage={jumpTo}
        onOpenSurah={onSelectSurah}
        onSearch={searchFromHome}
        onOpenGoals={openGoals}
      />
      </View>
      {reading ? (
        <ReaderTheme>
          {(
              <Animated.View
                accessibilityViewIsModal
                onAccessibilityEscape={closeReader}
                style={[
                  StyleSheet.absoluteFill,
                  {
                    // Over the whole of the tab, its header too (which stands above its own list).
                    zIndex: 10,
                    backgroundColor: pageBg,
                    opacity: pageOpacity,
                  },
                ]}
              >
                {restored ? (
                  <ReaderSurface
                    dark={pagePalette.dark}
                    page={target.page}
                    nonce={target.nonce}
                    from={from}
                    followed={follow.view ?? blankView}
                    hideAhead={fromMemory && listening}
                    ended={!!follow.view && !listening}
                    follow={follow.view ? listening : !!playingPage && r.isPlaying && playingPage === page}
                    topInset={topInset}
                    bottomInset={bottomInset}
                    sideInset={sideInset}
                    chromeShown={!hidden}
                    bookmarkedPages={bookmarkedPages}
                    focus={focus}
                    flash={flash}
                    display={display}
                    onZoomChange={setZoomed}
                    colors={readerColors}
                    onPageChange={onReaderPage}
                    onTap={() => {
                      // After a recitation, the first tap puts the page back to normal.
                      // (Stopped before a word was said there's nothing to put back: the tap does as usual.)
                      if (marksShown) {
                        const said = (follow.view?.current?.word ?? 0) > 0;
                        follow.clear();
                        if (said) return;
                      }
                      // No fade on the controls: glass drawn while fading in (below full opacity) can
                      // come up without its glass.
                      setHidden((h) => !h);
                      setPlayerAway(false);
                    }}
                    onAction={onAction}
                  />
                ) : null}
                {modelWait ? (
                  // The model that listens, the first time: front and centre on the blank page.
                  <View pointerEvents="none" accessible accessibilityLiveRegion="polite" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", paddingHorizontal: t.spacing.xxl, gap: t.spacing.xs }]}>
                    <Text variant="title3" style={{ color: pagePalette.text, textAlign: "center" }}>
                      {follow.phase.kind === "downloading" ? "Downloading the recitation model" : "Loading"}
                    </Text>
                    {follow.phase.kind === "downloading" ? (
                      <Text variant="subhead" style={{ color: pagePalette.text, opacity: inkSecondary, fontVariant: ["tabular-nums"] }}>
                        {downloadAmount(follow.phase.progress)}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {/* Flowing text fades out under the bars instead of running behind them. */}
                {(display.view !== "mushaf" || zoomed) && !landscape ? (
                  <>
                    {/* In landscape the page's own head and number scroll with it: a soft fade at each edge.
                        With the bars hidden, the running head and the page number sit on solid page colour,
                        so the text never shows through behind them. */}
                    {/* Deep behind the bars, shallow without them: one fades into the other with the bars.
                        Each as the Quran tab's and Settings' ScrollFade: the page's ground solid over
                        what sits at the edge (the bar, the player), then clearing over fade.edge. */}
                    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: barsOpacity }]}>
                      <EdgeFade edge="top" color={pageBg} height={insets.top + TOP_BAR + fade.edge} solid={insets.top + TOP_BAR} />
                      <EdgeFade edge="bottom" color={pageBg} height={footSolid + fade.edge} solid={footSolid} />
                    </Animated.View>
                    {pageDrawsOwn ? null : (
                      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: chrome }]}>
                        <EdgeFade edge="top" color={pageBg} height={topInset + fade.edge} solid={topInset} />
                        <EdgeFade edge="bottom" color={pageBg} height={bottomInset + fade.edge} solid={bottomInset} />
                      </Animated.View>
                    )}
                  </>
                ) : null}

                {landscape || pageDrawsOwn ? null : (
                  // Flowing text alone: its running head, come in as the bars go. (The printed page
                  // draws its own, so it turns with the page.) The surahs on the page, and the juz.
                  <Animated.View
                    pointerEvents="none"
                    accessibilityElementsHidden={!hidden}
                    importantForAccessibility={hidden ? "auto" : "no-hide-descendants"}
                    style={{
                      opacity: chrome,
                      position: "absolute",
                      top: Math.max(insets.top - 6, 12),
                      left: gutter,
                      right: gutter,
                      height: HEAD,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: t.spacing.md,
                    }}
                    accessible
                    accessibilityLabel={`${runningHead}, Juz ${juz}, page ${page}`}
                  >
                    <Text variant="footnote" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1, fontWeight: "500", color: pagePalette.text, opacity: inkTertiary }}>
                      {runningHead}
                    </Text>
                    <Text variant="footnote" maxFontSizeMultiplier={1.2} style={{ fontWeight: "500", color: pagePalette.text, opacity: inkTertiary }}>
                      Juz {juz}
                    </Text>
                  </Animated.View>
                )}
                {barsIn ? (
                <GlassPresence value={barsPresence}>
                <View
                  pointerEvents={hidden ? "none" : "box-none"}
                  accessibilityElementsHidden={hidden}
                  importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
                  style={StyleSheet.absoluteFill}
                >
                <ReaderTheme scheme={pagePalette.dark ? "dark" : "light"}>
                {/* The head, as the foot: glass floating over the page. A round button back, the surahs
                    on the page with their juz and page on a glass capsule (tap for the contents), and a
                    round button for Reading settings. */}
                <View
                  pointerEvents="box-none"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    paddingTop: insets.top + t.spacing.xxs,
                    paddingHorizontal: Math.max(sideInset, t.spacing.md),
                    flexDirection: "row",
                    alignItems: "center",
                    gap: t.spacing.sm,
                  }}
                >
                  <View>
                  <GlassButton onPress={closeReader} label={"Quran home"} style={{ width: control.roundLarge, height: control.roundLarge, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" }}>
                      <SymbolView name="chevron.backward" size={space.lg + space.xxs} weight="semibold" tintColor={pagePalette.text} style={{ width: space.xxl, height: space.xxl }} />
                  </GlassButton>
                  </View>
                  {/* The contents: the system's pull-down menu from the title, as the reciters are. */}
                  <Glass interactive style={{ flex: 1, height: control.roundLarge, borderRadius: radius.pill, overflow: "hidden" }}>
                    <GlassFade>
                    <NativeMenu
                      height={control.roundLarge}
                      colorScheme={pagePalette.dark ? "dark" : "light"}
                      items={
                        <ContentsItems
                          currentSurahId={surah.id}
                          currentPage={page}
                          bookmarks={bookmarks}
                          onSelect={onSelectSurah}
                          onSelectPage={leapTo}
                          onSelectBookmark={onSelectBookmark}
                        />
                      }
                    >
                      <View style={{ flex: 1, height: control.roundLarge, paddingHorizontal: t.spacing.lg, alignItems: "center", justifyContent: "center" }} accessible accessibilityRole="button" accessibilityLabel={`${pageTitle}, Juz ${juz}, page ${page}`} accessibilityHint="Opens the contents">
                        <Text variant="headline" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3}>
                          {pageTitle}
                        </Text>
                        <View style={{ flexDirection: "row", gap: t.spacing.sm }}>
                          <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontVariant: ["tabular-nums"], color: pagePalette.text, opacity: inkSecondary }}>
                            Juz {juz}
                          </Text>
                          <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontVariant: ["tabular-nums"], color: pagePalette.text, opacity: inkSecondary }}>
                            Page {page}
                          </Text>
                        </View>
                      </View>
                    </NativeMenu>
                    </GlassFade>
                  </Glass>
                  <GlassButton onPress={() => setDisplayOpen(true)} label="Reading settings" style={{ width: control.roundLarge, height: control.roundLarge, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" }}>
                    <SymbolView name="gearshape.fill" size={space.lg + space.xxs} weight="semibold" tintColor={pagePalette.text} style={{ width: space.xxl, height: space.xxl }} />
                  </GlassButton>
                </View>
                </ReaderTheme>
                </View>
                </GlassPresence>
                ) : null}

                <ReaderTheme scheme={pagePalette.dark ? "dark" : "light"}>
                {/* A touch anywhere else closes the mic's or the bookmark's choices. */}
                {rowOpen ? <Pressable onPressIn={() => setRowOpen(null)} accessible={false} style={StyleSheet.absoluteFill} /> : null}
                {/* The foot: the player as a card of glass floating over the page, and under it round
                    glass buttons, the page's options and, away from the recitation, the way back. */}
                {barsIn ? (
                <GlassPresence value={barsPresence}>
                <View
                    pointerEvents={hidden ? "none" : "box-none"}
                    accessibilityElementsHidden={hidden}
                    importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
                    onLayout={(e) => {
                      const h = Math.round(e.nativeEvent.layout.height);
                      setFootHeight((prev) => (prev === h ? prev : h));
                    }}
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      bottom: 0,
                      paddingBottom: insets.bottom + t.spacing.xs,
                      paddingHorizontal: Math.max(sideInset, t.spacing.md),
                      gap: t.spacing.sm,
                    }}
                  >
                    {rowOpen ? <Pressable onPressIn={() => setRowOpen(null)} accessible={false} style={[StyleSheet.absoluteFill, { zIndex: 1 }]} /> : null}
                    {/* Above the player, one row: the page's settings and search, round, at either end;
                        between them, away from the page being recited, the way back to it. */}
                    <View ref={micRow} collapsable={false} pointerEvents="box-none" style={{ zIndex: 2, flexDirection: "row", alignItems: "center", gap: t.spacing.sm }}>
                      {/* While listening: the glass capsule, stop at its start, the note over colour that
                          moves with the voice. Otherwise the mic, balancing the search button. */}
                      {RECITATION_ENABLED && listening && hasListeningOrb ? (
                        // The system draws this capsule itself, so it can only fade as a whole.
                        <GlassFade style={{ flex: 1 }}>
                          <ListeningOrb style={{ height: ORB_HEIGHT }} label={followNote ?? "Listening"} ink={pagePalette.text} accent={micRed} orb={ORB_COLORS} dark={pagePalette.dark} onStop={toggleFollow} />
                        </GlassFade>
                      ) : null}
                      {/* At the left: the bookmark, which opens out: this page's on or off, or all of them. */}
                      {RECITATION_ENABLED && listening && hasListeningOrb ? null : (
                        <GlassPresence value={markPresence}>
                          <ChoiceBar
                            side="left"
                            icon={pageMark ? "bookmark.fill" : "bookmark"}
                            iconColor={pageMark ? bookmarkColor(pageMark) : undefined}
                            label={pageMark ? `Bookmarks, page ${page} bookmarked` : "Bookmarks"}
                            hint="Bookmark this page, or see your bookmarks"
                            open={rowOpen === "mark"}
                            onOpenChange={(open) => setRowOpen(open ? "mark" : null)}
                            opened={markOpened}
                            width={rowWidth}
                            ink={pagePalette.text}
                            choices={[
                              pageMark
                                ? { label: "Remove bookmark", hint: `Takes the bookmark off page ${page}`, onPress: () => togglePage(page) }
                                : { label: rowWidth < NARROW_ROW ? "Bookmark page" : "Bookmark this page", hint: `Saves your place at page ${page}`, onPress: () => togglePage(page) },
                              { label: "All bookmarks", hint: "Opens all your bookmarks", onPress: () => setBookmarksOpen(true) },
                            ]}
                          />
                        </GlassPresence>
                      )}
                      {/* Beside it, the reading mode in one tap: the system's menu from a round glass
                          button, the same size and glass as the bookmark. The glass is drawn alone (as
                          the bookmark's and the mic's are) and the menu laid over it, never inside it:
                          a SwiftUI host inside the glass let a stale picture show through. It goes while
                          either end is open. */}
                      {RECITATION_ENABLED && listening && hasListeningOrb ? null : (
                        <GlassPresence value={betweenPresence}>
                          <View style={{ width: control.roundLarge, height: control.roundLarge }}>
                            <Glass interactive style={[StyleSheet.absoluteFill, { borderRadius: radius.pill, overflow: "hidden" }]} />
                            <GlassFade style={StyleSheet.absoluteFill}>
                              <NativeMenu
                                width={control.roundLarge}
                                height={control.roundLarge}
                                colorScheme={pagePalette.dark ? "dark" : "light"}
                                items={<ReadingModeItems display={display} />}
                              >
                                <View
                                  pointerEvents={rowOpen ? "none" : "auto"}
                                  style={{ width: control.roundLarge, height: control.roundLarge, alignItems: "center", justifyContent: "center" }}
                                  accessible
                                  accessibilityRole="button"
                                  accessibilityLabel="Reading mode"
                                  accessibilityValue={{ text: LAYOUTS.find((l) => l.id === display.view)?.name }}
                                >
                                  <SymbolView name="character.book.closed" size={space.lg + space.xxs} weight="semibold" tintColor={pagePalette.text} style={{ width: space.xxl, height: space.xxl }} />
                                </View>
                              </NativeMenu>
                            </GlassFade>
                          </View>
                        </GlassPresence>
                      )}
                      <GlassPresence value={betweenPresence}>
                      {RECITATION_ENABLED && listening && hasListeningOrb ? null : (
                      <View pointerEvents="box-none" style={{ flex: 1, alignItems: "center" }}>
                        {followNote ? (
                          // Never wider than the room between the bookmark and the mic.
                          <GlassButton onPress={onFollowNote} label={followNote} hint={marksShown ? "Takes the marks off the page. Tapping the page does too." : undefined} style={{ maxWidth: "100%", height: TOUCH_TARGET, borderRadius: radius.pill, paddingHorizontal: t.spacing.md, alignItems: "center", justifyContent: "center" }}>
                            <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.6} style={{ fontWeight: "600" }}>
                              {followNote}
                            </Text>
                          </GlassButton>
                        ) : null}
                        {!followNote && offRecitation && !playerAway ? (
                          <GlassButton onPress={() => playingPage && jumpTo(playingPage)} label={`Back to the recitation, page ${playingPage}`} style={{ maxWidth: "100%", height: TOUCH_TARGET, borderRadius: radius.pill, paddingHorizontal: t.spacing.lg, alignItems: "center", justifyContent: "center" }}>
                              <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.6} style={{ fontWeight: "600" }}>
                                Back to the recitation
                              </Text>
                          </GlassButton>
                        ) : null}
                      </View>
                      )}
                      </GlassPresence>
                      {/* At the right: the mic (it opens out: this page or a range); while reciting
                          from memory, peek instead: a tap shows the next word, holding the rest of its ayah. */}
                      {listening && fromMemory ? (
                        <GlassButton
                          onPress={() => follow.peek("word")}
                          onLongPress={() => follow.peek("ayah")}
                          label="Peek at the next word"
                          hint="Hold to see the rest of the ayah"
                          longPressLabel="Peek at the rest of the ayah"
                          style={{ width: control.roundLarge, height: control.roundLarge, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" }}
                        >
                          <SymbolView name="eye.fill" size={space.lg + space.xxs} weight="semibold" tintColor={pagePalette.text} style={{ width: space.xxl, height: space.xxl }} />
                        </GlassButton>
                      ) : RECITATION_ENABLED && listening && hasListeningOrb ? null : RECITATION_ENABLED && canFollow && listening ? (
                        <GlassButton onPress={toggleFollow} label="Stop listening" tint={micRed} style={{ width: control.roundLarge, height: control.roundLarge, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" }}>
                          <SymbolView name="stop.fill" size={space.lg + space.xxs} weight="semibold" tintColor={onMicRed} style={{ width: space.xxl, height: space.xxl }} />
                        </GlassButton>
                      ) : RECITATION_ENABLED && canFollow ? (
                        // Reciting is a test from memory: on this page, or on a range a round at a time.
                        <GlassPresence value={micPresence}>
                          <ChoiceBar
                            side="right"
                            icon="mic.fill"
                            label="Recite"
                            hint="Test yourself on this page or a range"
                            open={rowOpen === "mic"}
                            onOpenChange={(open) => setRowOpen(open ? "mic" : null)}
                            opened={micOpened}
                            width={rowWidth}
                            tint={micRed}
                            ink={onMicRed}
                            choices={[
                              { label: "Test this page", hint: "Recite it from memory, each word shown as you say it", onPress: () => startFollow(true) },
                              { label: "Test a range", hint: "Choose surahs, juz or pages", onPress: openRangeTest },
                            ]}
                          />
                        </GlassPresence>
                      ) : (
                        <View style={{ width: control.roundLarge, height: control.roundLarge }} />
                      )}
                    </View>
                    {__DEV__ && follow.debug && listening ? (
                      // Development builds only: what the follower hears, to tune it on a phone.
                      <Text variant="caption" numberOfLines={3} style={{ color: pagePalette.text, textAlign: "center" }}>
                        {`level ${follow.debug.level.toFixed(4)} (quiet < ${follow.debug.quiet})  mic ${follow.debug.seconds.toFixed(0)}s  heard ${follow.debug.hearings}x ${follow.debug.ms}ms  word ${follow.debug.cursor}
${follow.debug.heard || "(nothing yet)"}`}
                      </Text>
                    ) : null}
                    {/* Nothing playing: the player condensed to one line, the width of the screen so the
                        reciter's name shows in full. */}
                    {!playerAway && !r.surahId ? (
                      <Glass interactive style={{ borderRadius: radius.pill, overflow: "hidden" }}>
                        <GlassFade><CondensedPlayer onPlayPage={playPage} onChooseReciter={openReciters} /></GlassFade>
                      </Glass>
                    ) : null}
                    {/* The full player while a recitation is on. */}
                    {!playerAway && r.surahId ? (
                      <Glass style={{ borderRadius: t.radii.feature, borderCurve: "continuous", paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: t.spacing.sm }}>
                        <GlassFade><PagePlayer onPlayPage={playPage} onChooseReciter={openReciters} /></GlassFade>
                      </Glass>
                    ) : null}
                </View>
                </GlassPresence>
                ) : null}
                {landscape || pageDrawsOwn ? null : (
                  // Flowing text alone: its number at the foot: on the right of odd pages
                  // (Al-Fatihah) and the left of even ones (Al-Baqarah), as the pages of a book face.
                  <Animated.View
                    pointerEvents="none"
                    accessibilityElementsHidden={!hidden}
                    importantForAccessibility={hidden ? "auto" : "no-hide-descendants"}
                    style={{
                      opacity: chrome,
                      position: "absolute",
                      left: 0,
                      right: 0,
                      bottom: Math.max(insets.bottom - 6, 6),
                      height: FOOT,
                      alignItems: page % 2 === 1 ? "flex-end" : "flex-start",
                      justifyContent: "center",
                      paddingHorizontal: gutter,
                    }}
                  >
                    {/* Plain, as the printed page draws its own number. */}
                    <Text variant="footnote" maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ fontWeight: "600", fontVariant: ["tabular-nums"], color: pagePalette.text, opacity: inkSecondary }}>
                      {page}
                    </Text>
                  </Animated.View>
                )}

                </ReaderTheme>

              </Animated.View>
          )}
        </ReaderTheme>
      ) : null}
      {/* Over the reader, its sheets are in its grey too; over the home, in the app's own colours. */}
      <ReaderTheme enabled={reading}>
      {sheets}
      <MeaningSheet
        ayah={meaningAyah}
        onClose={closeMeaning}
        onPassage={onPassage}
      />
      <ReaderSettings
        open={displayOpen}
        onClose={closeDisplay}
        display={display}
        page={page}
        colors={readerColors}
        bookmarked={!!pageMark}
        onBookmark={bookmarkThisPage}
        onBookmarks={displayToBookmarks}
        onClosed={displayClosed}
      />
      <PageColourPrompt visible={askColour} display={display} onDone={doneAskingColour} onClosed={colourClosed} />
      <ReciteSpotlight spot={micSpot} ink={pagePalette.text} dark={pagePalette.dark} onDone={doneMicSpot} />
      <RangeTestSheet
        visible={rangeOpen}
        onClose={closeRange}
        onStart={startRange}
        currentSurah={surah?.id}
      />
      <RangeTestSession range={testing} onClose={closeTest} onChangeRange={changeTestRange} />
      </ReaderTheme>
    </View>
  );
}

/** What the note beside the mic says while following along, or after; null for nothing. */
function followLabel(phase: FollowPhase, view: FollowView | null): string | null {
  // Short enough for the listening capsule whole: it shows that it hears by its moving lights, so
  // the words only say what to know.
  const n = view?.mistakes ?? 0;
  const toCheck = n === 1 ? "1 mistake" : `${n} mistakes`;
  switch (phase.kind) {
    // The first time, the model that listens is downloaded once: how much of it, as data.
    case "downloading":
      return downloadAmount(phase.progress);
    case "preparing":
      return "Loading";
    case "listening":
      return n ? toCheck : "Listening";
    case "denied":
      return "Turn on the mic in Settings";
    case "error":
      // The microphone stopped on its own mid-recitation (and a restart didn't bring it back).
      if (phase.message === MIC_STOPPED) return MIC_STOPPED;
      // Failing before the listener was ever set up is almost always being offline.
      return modelDownloaded() ? "Couldn't listen. Tap to try again" : "Listening needs the internet once";
    default:
      return n ? toCheck : null;
  }
}

/** The native reader, kept apart so the word-by-word progress re-renders only it. */
function ReaderSurface(props: {
  followed?: FollowView | null;
  /** Reciting from memory: the words not yet recited are blank. */
  hideAhead?: boolean;
  /** Following has stopped, its marks kept to look over. */
  ended?: boolean;
  chromeShown?: boolean;
  dark: boolean;
  page: number;
  nonce: number;
  from: WordRef | null;
  follow: boolean;
  topInset: number;
  sideInset: number;
  bottomInset: number;
  bookmarkedPages: number[];
  flash?: { key: number; nonce: number } | null;
  focus: { from: number; to: number } | null;
  display: Display;
  onZoomChange: (zoomed: boolean) => void;
  colors: { bg: string; text: string; accent: string; recited: string };
  onPageChange: (page: number) => void;
  onTap: () => void;
  onAction: (
    action: ReaderAction,
    surah: number,
    ayah: number,
    page: number,
  ) => void;
}) {
  const t = useTheme();
  const r = useRecitation();
  const { word } = useRecitationWord();
  // The word being recited. While it isn't known (the recording still loading, or a recitation
  // paused from an earlier session), it stays on the last word recited in this ayah, or the ayah's
  // first: one highlight, where it left off.
  const last = useRef({ key: "", word: 0 });
  const key = `${r.surahId}:${r.ayahIndex}`;
  let shown = word;
  if (word > 0) last.current = { key, word };
  else
    shown = last.current.key === key ? last.current.word : 1;
  const followed = props.followed ?? null;
  const current: WordRef | null = followed
    ? followed.current
    : r.surahId
      ? { surah: r.surahId, ayah: r.ayahIndex + 1, word: shown }
      : null;
  // The recited run starts where play began, or earlier if the recitation has gone back before it.
  const order = (w: WordRef) => w.surah * 1_000_000 + w.ayah * 1000 + w.word;
  const from = followed
    ? followed.from
    : current && props.from && order(props.from) <= order(current)
      ? props.from
      : current
        ? { ...current, word: 1 }
        : null;
  // The native sheets the reader shows, on its grey in dark (not the app's violet).
  const sheetGround = readerPalette(t.c, t.scheme === "dark");
  return (
    <QuranReader
      style={{ flex: 1 }}
      page={props.page}
      pageNonce={props.nonce}
      dark={props.dark}
      current={current}
      from={from}
      marks={followed?.marks}
      hideAhead={!!followed && !!props.hideAhead}
      // From memory, no highlight on the word reached (nor a tag where it began): the last word shown
      // is the last one said. `ended` is what the native page goes without its lozenge for.
      thread={!!followed && !props.hideAhead}
      ended={!!followed && (!!props.ended || !!props.hideAhead)}
      bismillahSurah={!followed && r.inBismillah && r.surahId ? r.surahId : 0}
      follow={props.follow}
      topInset={props.topInset}
      sideInset={props.sideInset}
      chromeShown={props.chromeShown}
      bottomInset={props.bottomInset}
      surahTitles={TITLES}
      bookmarkedPages={props.bookmarkedPages}
      canRecite={RECITATION_ENABLED && canFollow}
      focusFrom={props.focus?.from ?? 0}
      focusTo={props.focus?.to ?? 0}
      flashAyah={props.flash?.key ?? 0}
      flashNonce={props.flash?.nonce ?? 0}
      view={props.display.view}
      backgroundHex={props.colors.bg}
      inkHex={props.colors.text}
      accentHex={props.colors.accent}
      recitedHex={props.colors.recited}
      sheetColors={[sheetGround.bg, sheetGround.surface1, sheetGround.surface2, t.c.text, t.c.textSecondary, t.c.glyphQuiet, t.c.hairline].join(",")}
      textScale={props.display.textScale}
      showTranslit={props.display.translit}
      tajweed={props.display.tajweed}
      onTextScale={(scale) => props.display.set({ textScale: scale })}
      onZoomChange={props.onZoomChange}
      onPageChange={props.onPageChange}
      onTap={props.onTap}
      onAction={props.onAction}
    />
  );
}
