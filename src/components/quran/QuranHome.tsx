import { SymbolView } from "expo-symbols";
import { hasSearchBar, pageImageFile, SearchBar } from "quran-reader";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, Text as RNText, useWindowDimensions, View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

import { getSurah, SURAHS, type Surah } from "../../data/surahs";
import { surahForPage } from "../../data/surahPages";
import { Caption, Card } from "../../design/Card";
import { EmptyState } from "../../design/EmptyState";
import { ListGroup, ListRow } from "../../design/List";
import { PressableScale } from "../../design/PressableScale";
import { ScreenHeader, useHeaderScroll, type HeaderAction } from "../../design/ScreenHeader";
import { SegmentedControl } from "../../design/SegmentedControl";
import { Text } from "../../design/Text";
import { FadeIn, Skeleton, SkeletonGroup } from "../../design/Skeleton";
import { useTheme } from "../../design/theme";
import { glyph } from "../../design/tokens";
import { type Bookmark } from "../../hooks/useBookmarks";
import { BookmarkList, bookmarkTitle, NoBookmarks } from "../BookmarkSheet";
import { useTabBarClearance } from "../../hooks/useTabBarHeight";
import { LARGE_TITLE_LIST_END, LargeTitleScroll, NATIVE_LARGE_TITLES } from "../../navigation/TabStack";
import { firstAyahOnPage, pageForAyah, surahsOnPage } from "../../quran/pageLayout";
import type { QuranProgress } from "../../quran/useQuranProgress";
import { useRecitation } from "../../recitation/RecitationProvider";
import { arabicStyle, radius, space, TOUCH_TARGET, type as typeScale } from "../../theme/theme";
import { ScrollFade } from "../../design/ScrollFade";
import { JUZ_START } from "../../utils/mushaf";
import { GoalRings } from "./GoalRings";

/** The surah and juz numbers' column: wide enough for "114", right-aligned against the title. */
const NUMBER_COLUMN = space.xxl;

type Tab = "surah" | "juz" | "bookmarks";

/** Where a juz begins: its page and its first ayah. */
const JUZ = JUZ_START.map((page, i) => ({ juz: i + 1, page, first: firstAyahOnPage(page) }));

/**
 * The Quran tab's home, as a Quran app's index: the title with the goal, where you left off, then
 * every surah (or every juz, or your bookmarks) in a list, with the system's search bar over it to
 * narrow it down, or to search the ayahs. Tap one to read it.
 */
function QuranHomeBody({
  dark,
  lastPage,
  started,
  ready = true,
  progress,
  bookmarks,
  onOpenBookmark,
  onRemoveBookmark,
  onRenameBookmark,
  onContinue,
  onOpenPage,
  onOpenSurah,
  onSearch,
  onOpenGoals,
  pageColors,
}: {
  /** The mushaf's page colour and ink, for the Continue row's little page. */
  pageColors: { bg: string; text: string; dark: boolean };
  dark: boolean;
  lastPage: number;
  /** False until the reader has first been opened: the row then offers to start, from Al-Fatihah. */
  started: boolean;
  /** False until the last page read is known: the Continue row waits, as a skeleton, rather than show page 1 first. */
  ready?: boolean;
  progress: QuranProgress;
  bookmarks: Bookmark[];
  /** Opens a bookmark's page. */
  onOpenBookmark: (b: Bookmark) => void;
  onRemoveBookmark: (b: Bookmark) => void;
  onRenameBookmark: (b: Bookmark, name: string) => void;
  onContinue: () => void;
  onOpenPage: (page: number) => void;
  onOpenSurah: (surah: number) => void;
  /** The whole Quran's search (ayahs, words, references), opened with what was typed. */
  onSearch: (query: string) => void;
  onOpenGoals: () => void;
}) {
  const t = useTheme();
  const tabBarClear = useTabBarClearance();
  const { onScroll, scrolled } = useHeaderScroll();
  const { width } = useWindowDimensions();
  const gutter = width <= 375 ? t.spacing.lg : t.spacing.xl;
  const [tab, setTab] = useState<Tab>("surah");
  const goal = progress.goal;
  // What's typed in the search bar narrows the list in place.
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed.trim());
  const surahs = useMemo(() => (query ? SURAHS.filter((s) => surahMatches(s, query)) : SURAHS), [query]);
  const juzs = useMemo(() => (query ? JUZ.filter((j) => juzMatches(j, query)) : JUZ), [query]);
  const marked = useMemo(() => (query ? bookmarks.filter((b) => fold(`${b.surahName} ${b.name ?? ''} ${bookmarkTitle(b)}`).includes(fold(query)) || String(b.page) === query) : bookmarks), [bookmarks, query]);
  const [clearNonce, setClearNonce] = useState(0);
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const searchBar = useRef<SearchBarCommands>(null);
  const searchAyahs = (text = query) => {
    onSearch(text);
    setClearNonce((n) => n + 1);
    searchBar.current?.clearText();
    searchBar.current?.blur();
    setTyped("");
  };
  const searchAyahsRef = useRef(searchAyahs);
  searchAyahsRef.current = searchAyahs;

  // Under the native large title (NATIVE_LARGE_TITLES): the system's search bar under the title,
  // narrowing the list as it's typed in, or searching every ayah on Search; the goal is a row under
  // where you left off (GoalRow), not a bar item: a React view in the bar came out as an empty glass
  // capsule with the ring drawn astray by the status bar. With the flag off, ScreenHeader (the goal
  // among its actions) and the in-list search bar below.
  const bookmarksTab = tab === "bookmarks";
  useLayoutEffect(() => {
    if (!NATIVE_LARGE_TITLES) return;
    navigation.setOptions({
      headerSearchBarOptions: {
        ref: searchBar,
        placeholder: bookmarksTab ? "Search bookmarks" : "Search the Quran",
        // Under the large title, as in Settings, Mail and Notes: it scrolls away with the list (so no
        // row ever shows through it) and comes back when the list is pulled down.
        placement: "stacked",
        hideWhenScrolling: true,
        obscureBackground: false,
        autoCapitalize: "none",
        // The field in the cards' own surface, as the Settings app's matches its groups, in both
        // schemes; the caret and Cancel in the accent, the words in the text colour. iOS has no option
        // for the magnifier (hintTextColor and headerIconColor are Android's): tab-bar-scroll keeps it
        // in the system's secondary label colour.
        barTintColor: t.c.surface1,
        tintColor: t.c.accentText,
        textColor: t.c.text,
        onChangeText: (e) => setTyped(e.nativeEvent.text),
        onCancelButtonPress: () => setTyped(""),
        onSearchButtonPress: (e) => {
          const text = e.nativeEvent.text.trim();
          if (!bookmarksTab && text) searchAyahsRef.current(text);
        },
      },
    });
  }, [navigation, bookmarksTab, t.c.accentText, t.c.text, t.c.surface1]);

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      {/* The title stays put on its own ground, the goal at its end as a floating glass button (today's
          ring in it); a hairline comes in under it once the list runs beneath. */}
      {NATIVE_LARGE_TITLES ? null : (
      <ScreenHeader
        title="Quran"
        scrolled={scrolled}
        actions={[
          ...(hasSearchBar ? [] : [{ icon: "magnifyingglass", label: "Search the Quran", onPress: () => onSearch("") } as HeaderAction]),
          goal
            ? {
                content: <GoalRings progress={[progress.fraction]} size={space.xl + space.xxs} stroke={glyph.ringStroke} dark={dark} />,
                label: "Goal",
                hint: `${progress.done ? "Done today" : `${progress.readToday} of ${goal.pages} pages today`}. Opens your goal`,
                onPress: onOpenGoals,
              }
            : { icon: "target", label: "Goal", hint: "Sets a reading goal", onPress: onOpenGoals },
        ]}
      />
      )}

      {/* With the native large title, the list is the screen's first view with the system's insets, so
          the title collapses with it; nothing is pinned over it (the search is in the bar). */}
      <LargeTitleScroll>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        stickyHeaderIndices={NATIVE_LARGE_TITLES ? undefined : [1]}
        contentContainerStyle={{ paddingBottom: NATIVE_LARGE_TITLES ? LARGE_TITLE_LIST_END : tabBarClear }}
        contentInsetAdjustmentBehavior={NATIVE_LARGE_TITLES ? "automatic" : "never"}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ paddingHorizontal: gutter, paddingTop: t.spacing.sm }}>
          <ContinueRow pageColors={pageColors} lastPage={lastPage} started={started} ready={ready} onContinue={onContinue} onOpenPage={onOpenPage} />
          {NATIVE_LARGE_TITLES ? <GoalRow progress={progress} dark={dark} onOpenGoals={onOpenGoals} /> : null}
        </View>

        {/* Stays at the top as the list scrolls under it: which list (surahs, juz or bookmarks), then the
            system's search bar for it (its minimal style has its own margins, so it's lined up with the
            gutter by taking them back). A group's worth of air above keeps it apart from where you left off. */}
        <View style={{ paddingHorizontal: gutter, paddingTop: t.spacing.xl, paddingBottom: hasSearchBar && !NATIVE_LARGE_TITLES ? 0 : t.spacing.sm, backgroundColor: t.c.bg }}>
          <SegmentedControl<Tab>
            options={[
              { value: "surah", label: "Surah" },
              { value: "juz", label: "Juz" },
              { value: "bookmarks", label: "Bookmarks" },
            ]}
            value={tab}
            onChange={setTab}
          />
          {hasSearchBar && !NATIVE_LARGE_TITLES ? (
            <SearchBar
              placeholder={tab === "bookmarks" ? "Search bookmarks" : "Search the Quran"}
              tint={t.c.accentText}
              clearNonce={clearNonce}
              onChangeText={setTyped}
              onSubmit={(text) => tab !== "bookmarks" && text.trim() && searchAyahs()}
              style={{ height: TOUCH_TARGET + space.md, marginHorizontal: -space.sm, marginTop: t.spacing.xs }}
            />
          ) : null}
        </View>

        <View style={{ paddingHorizontal: gutter, paddingTop: t.spacing.sm, gap: t.spacing.xl }}>
          {query && tab !== "bookmarks" ? (
            <ListGroup>
              <ListRow icon="text.magnifyingglass" title={`Search ayahs for “${query}”`} onPress={() => searchAyahs()} />
            </ListGroup>
          ) : null}
          {/* All three lists stay built, the one chosen shown: switching is instant, with nothing to
              lay out (114 surahs) at the moment of the tap. */}
          <View style={{ display: tab === "surah" ? "flex" : "none" }}>
            {surahs.length ? (
            <ListGroup dividerInset={t.spacing.lg + NUMBER_COLUMN + t.spacing.md}>
              {surahs.map((s) => (
                <SurahRow key={s.id} surah={s} onOpen={onOpenSurah} />
              ))}
            </ListGroup>
            ) : (
              <NoMatch what="surah" query={query} />
            )}
          </View>
          <View style={{ display: tab === "juz" ? "flex" : "none" }}>
            {juzs.length ? (
            <ListGroup dividerInset={t.spacing.lg + NUMBER_COLUMN + t.spacing.md}>
              {juzs.map((j) => (
                <IndexRow
                  key={j.juz}
                  number={j.juz}
                  title={`Juz ${j.juz}`}
                  subtitle={j.first ? getSurah(j.first.surah)?.transliteration : undefined}
                  value={`Page ${j.page}`}
                  onPress={() => onOpenPage(j.page)}
                />
              ))}
            </ListGroup>
            ) : (
              <NoMatch what="juz" query={query} />
            )}
          </View>
          <View style={{ display: tab === "bookmarks" ? "flex" : "none" }}>
          {marked.length ? (
            <BookmarkList bookmarks={marked} onOpen={onOpenBookmark} onRemove={onRemoveBookmark} onRename={onRenameBookmark} />
          ) : query ? (
            <NoMatch what="bookmark" query={query} />
          ) : (
            <NoBookmarks style={{ paddingVertical: t.spacing.xxxl, paddingHorizontal: t.spacing.xl }} />
          )}
          </View>
        </View>
      </Animated.ScrollView>
      </LargeTitleScroll>
      {/* The list fades out under the floating tab bar rather than running behind it. */}
      <ScrollFade over="tabBar" />
    </View>
  );
}

/**
 * Today's reading goal, in a row under where you left off (with the native large title, where the bar
 * has no room for it): today's ring, how far along, and a tap to open the goal; or a row to set one.
 */
function GoalRow({ progress, dark, onOpenGoals }: { progress: QuranProgress; dark: boolean; onOpenGoals: () => void }) {
  const t = useTheme();
  const goal = progress.goal;
  return (
    <View style={{ marginTop: t.spacing.sm }}>
    <ListGroup>
      {goal ? (
        <ListRow
          leading={<GoalRings progress={[progress.fraction]} size={space.xxl} stroke={glyph.ringStroke} dark={dark} />}
          title="Today's goal"
          value={progress.done ? "Done" : `${progress.readToday} of ${goal.pages} ${goal.pages === 1 ? "page" : "pages"}`}
          accessibilityHint="Opens your goal"
          onPress={onOpenGoals}
        />
      ) : (
        <ListRow icon="target" title="Set a reading goal" onPress={onOpenGoals} />
      )}
    </ListGroup>
    </View>
  );
}

/** Letters alone, in lower case, so "Al-Baqarah", "al baqarah" and "albaqarah" are the same. */
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, "");

/** A surah by its number, its name in any spelling close to ours, its meaning, or its Arabic name. */
function surahMatches(s: Surah, query: string): boolean {
  if (/^\d+$/.test(query)) return String(s.id) === query;
  const q = fold(query);
  if (!q) return false;
  const name = fold(s.transliteration);
  return name.includes(q) || name.replace(/^a[ln]/, "").startsWith(q) || fold(s.translation).includes(q) || fold(s.arabicName).includes(q);
}

/** A juz by its number, or by the surah it begins in. */
function juzMatches(j: (typeof JUZ)[number], query: string): boolean {
  const q = fold(query.replace(/^juz\s*/i, ""));
  if (/^\d+$/.test(q)) return String(j.juz) === q;
  const s = j.first ? getSurah(j.first.surah) : undefined;
  return !!s && !!q && fold(s.transliteration).includes(q);
}

/** Nothing in the list matches what's typed. */
function NoMatch({ what, query }: { what: string; query: string }) {
  const t = useTheme();
  // A number past the last one: how many there are, rather than a name it isn't.
  const n = Number(fold(query.replace(/^juz\s*/i, "")));
  const count = /^\d+$/.test(fold(query.replace(/^juz\s*/i, ""))) && (what === "surah" ? n > 114 || n < 1 : what === "juz" ? n > 30 || n < 1 : false);
  return (
    <EmptyState
      glyph="magnifyingglass"
      title={count ? (what === "surah" ? "Surahs go up to 114" : "Juz go up to 30") : `No ${what} called “${query}”`}
      style={{ paddingVertical: t.spacing.xxl }}
    />
  );
}

/** The number before a row's title, as a quiet figure in a fixed column so the titles line up. */
function RowNumber({ n }: { n: number }) {
  return (
    <Text variant="subhead" color="textTertiary" maxFontSizeMultiplier={1.3} style={{ minWidth: NUMBER_COLUMN, textAlign: "right", fontVariant: ["tabular-nums"] }}>
      {n}
    </Text>
  );
}

/** One surah, as every list row in the app is laid out: its number, its name over its meaning and
 *  how many ayahs, and its name in Arabic at the end. */
// Given the opener itself (the same function each time), not a new one per row: a row redraws only
// when its own surah changes.
const SurahRow = React.memo(function SurahRow({ surah, onOpen }: { surah: Surah; onOpen: (id: number) => void }) {
  const t = useTheme();
  return (
    <ListRow
      leading={<RowNumber n={surah.id} />}
      title={surah.transliteration}
      subtitle={`${surah.translation}, ${surah.totalVerses} ayahs`}
      accessory={
        <RNText style={{ ...arabicStyle("name"), color: t.c.text }} maxFontSizeMultiplier={1.4} accessible={false}>
          {surah.arabicName}
        </RNText>
      }
      onPress={() => onOpen(surah.id)}
    />
  );
});

/** A juz: its number, the surah it begins in, and its page. */
function IndexRow({ number, title, subtitle, value, onPress }: { number: number; title: string; subtitle?: string; value: string; onPress: () => void }) {
  return <ListRow leading={<RowNumber n={number} />} title={title} subtitle={subtitle} value={value} onPress={onPress} />;
}

/**
 * Where you left off, in a row: the page as a little picture, the surahs on it and where it is; tap to
 * go back to it. While a recitation plays it is Listening now, the page being recited.
 */
function ContinueRow({ pageColors, lastPage, started, ready, onContinue, onOpenPage }: { pageColors: { bg: string; text: string; dark: boolean }; lastPage: number; started: boolean; ready: boolean; onContinue: () => void; onOpenPage: (page: number) => void }) {
  const t = useTheme();
  const r = useRecitation();
  const listening = !!r.surahId && r.isPlaying;
  // Nothing read yet: the row offers the Quran from its first page.
  const fresh = !started && !listening;
  const page = listening ? pageForAyah(r.surahId!, r.ayahIndex + 1) : fresh ? 1 : lastPage;
  const surah = getSurah(listening ? r.surahId! : (surahsOnPage(page)[0] ?? surahForPage(page)))!;
  const onPage = listening ? [surah] : surahsOnPage(page).map((id) => getSurah(id)!).filter(Boolean);
  const names = onPage.length > 1 ? `${onPage.slice(0, -1).map((x) => x.transliteration).join(", ")} and ${onPage[onPage.length - 1].transliteration}` : surah.transliteration;
  const ayah = listening ? r.ayahIndex + 1 : (firstAyahOnPage(page)?.ayah ?? 1);
  const juz = JUZ_START.filter((p) => p <= page).length;
  const go = () => (listening || fresh ? onOpenPage(page) : onContinue());

  // The page as a still picture, drawn once by the reader into an image.
  const pageW = space.huge;
  const pageH = Math.round(pageW * 1.48);
  const [picture, setPicture] = useState<string | null>(null);
  // The picture fades in once it has decoded, not before.
  const [shownPicture, setShownPicture] = useState<string | null>(null);
  // If the picture can't be drawn, the page stays plain rather than pulsing forever.
  const [pictureFailed, setPictureFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setPicture(null);
    setPictureFailed(false);
    if (!ready) return;
    pageImageFile({ page, width: pageW * 2, height: pageH * 2, colors: { bg: pageColors.bg, text: pageColors.text, accent: t.c.accent }, dark: pageColors.dark })
      .then((uri) => alive && setPicture(uri))
      .catch(() => alive && setPictureFailed(true));
    return () => {
      alive = false;
    };
  }, [ready, page, pageW, pageH, pageColors.bg, pageColors.text, pageColors.dark, t.c.accent]);

  const caption = listening ? "Listening now" : fresh ? "Start reading" : "Continue reading";
  // Under the name, one line: the ayah and the page as two short labels (the juz is for VoiceOver only).
  const detail = `${fresh ? "" : `Ayah ${ayah}, `}Page ${page}, Juz ${juz}`;

  return (
    <PressableScale scaleTo={0.99} haptic="none" onPress={go} accessibilityRole="button" accessibilityLabel={`${caption}. ${names}. ${detail}`}>
      <Card feature padded={false} style={{ flexDirection: "row", alignItems: "center", gap: t.spacing.lg, paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.lg }}>
        <View style={{ width: pageW, height: pageH, borderRadius: radius.xs, borderCurve: "continuous", overflow: "hidden", backgroundColor: pageColors.bg, alignItems: "center", justifyContent: "center" }}>
          {/* The page's lines while its picture is drawn; the picture fades in over them. */}
          {pictureFailed ? null : (
            <SkeletonGroup label="Loading the page" style={{ position: "absolute", width: pageW, height: pageH, padding: t.spacing.xs, gap: t.spacing.xs, justifyContent: "center" }}>
              {Array.from({ length: 9 }, (_, i) => (
                <Skeleton key={i} on="surface2" height={t.spacing.xxs} width={i === 8 ? "55%" : "100%"} style={{ alignSelf: "flex-end" }} />
              ))}
            </SkeletonGroup>
          )}
          {picture ? (
            <FadeIn key={picture} when={shownPicture === picture} style={{ position: "absolute", width: pageW, height: pageH, backgroundColor: pageColors.bg }}>
              <Image source={{ uri: picture }} style={{ width: pageW, height: pageH }} onLoad={() => setShownPicture(picture)} />
            </FadeIn>
          ) : null}
        </View>
        {ready ? (
          <FadeIn style={{ flex: 1 }}>
            {/* Only while a recitation plays: otherwise the name leads, the card itself saying what it's for. */}
            {listening ? <Caption>{caption}</Caption> : null}
            {/* The name at title3, as Books heads what you're reading: the card's one strong line. */}
            <Text variant="title3" style={listening ? { marginTop: t.spacing.xs } : undefined}>
              {names}
            </Text>
            <View style={{ flexDirection: "row", gap: t.spacing.md, marginTop: t.spacing.xxs }}>
              {fresh ? null : (
                <Text variant="subhead" color="textSecondary" style={{ fontVariant: ["tabular-nums"] }}>
                  Ayah {ayah}
                </Text>
              )}
              <Text variant="subhead" color="textSecondary" style={{ fontVariant: ["tabular-nums"] }}>
                Page {page}
              </Text>
            </View>
          </FadeIn>
        ) : (
          <SkeletonGroup style={{ flex: 1, gap: t.spacing.sm }}>
            <Skeleton on="surface1" width="40%" height={t.spacing.sm} />
            <Skeleton on="surface1" width="65%" height={t.spacing.xl} />
            <Skeleton on="surface1" width="50%" height={t.spacing.md} />
          </SkeletonGroup>
        )}
        <SymbolView name="chevron.right" size={typeScale.scale.footnote.size} weight="semibold" tintColor={t.c.glyphQuiet} style={{ width: space.lg, height: space.lg }} />
      </Card>
    </PressableScale>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const QuranHome = React.memo(QuranHomeBody);
