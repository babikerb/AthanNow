import { SymbolView } from "expo-symbols";
import { hasSearchBar, pageImageFile, SearchBar } from "quran-reader";
import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Animated, Image, Text as RNText, useWindowDimensions, View } from "react-native";

import { SURAH_JUZ } from "../../data/surahJuz";
import { getSurah, SURAHS, type Surah } from "../../data/surahs";
import { surahForPage } from "../../data/surahPages";
import { Caption, Card } from "../../design/Card";
import { ListGroup, SectionHeader } from "../../design/List";
import { PressableScale } from "../../design/PressableScale";
import { ScreenHeader, useHeaderScroll, type HeaderAction } from "../../design/ScreenHeader";
import { SegmentedControl } from "../../design/SegmentedControl";
import { Text } from "../../design/Text";
import { useTheme } from "../../design/theme";
import { bookmarkColor, type Bookmark } from "../../hooks/useBookmarks";
import { useTabBarHeight } from "../../hooks/useTabBarHeight";
import { firstAyahOnPage, pageForAyah, surahsOnPage } from "../../quran/pageLayout";
import type { QuranProgress } from "../../quran/useQuranProgress";
import { useRecitation } from "../../recitation/RecitationProvider";
import { arabicStyle, radius, space, TOUCH_TARGET } from "../../theme/theme";
import { JUZ_START } from "../../utils/mushaf";
import { useAyahOfTheDay } from "./AyahOfTheDay";
import { GoalRings } from "./GoalRings";

type Tab = "surah" | "juz" | "bookmarks";

/** Where a juz begins: its page and its first ayah. */
const JUZ = JUZ_START.map((page, i) => ({ juz: i + 1, page, first: firstAyahOnPage(page) }));

/**
 * The Quran tab's home, as a Quran app's index: the title with the goal, where you left off, then
 * every surah (or every juz, or your bookmarks) in a list, with the system's search bar over it to
 * narrow it down, or to search the ayahs. Tap one to read it.
 */
export function QuranHome({
  dark,
  lastPage,
  started,
  progress,
  bookmarks,
  onContinue,
  onOpenPage,
  onOpenSurah,
  onSearch,
  onOpenGoals,
  onOpenAyah,
  pageColors,
}: {
  /** The mushaf's page colour and ink, for the Continue row's little page. */
  pageColors: { bg: string; text: string; dark: boolean };
  dark: boolean;
  lastPage: number;
  /** False until the reader has first been opened: the row then offers to start, from Al-Fatihah. */
  started: boolean;
  progress: QuranProgress;
  bookmarks: Bookmark[];
  onContinue: () => void;
  onOpenPage: (page: number) => void;
  onOpenSurah: (surah: number) => void;
  /** The whole Quran's search (ayahs, words, references), opened with what was typed. */
  onSearch: (query: string) => void;
  onOpenGoals: () => void;
  /** Opens an ayah in its place in the mushaf. */
  onOpenAyah: (surah: number, ayah: number) => void;
}) {
  const t = useTheme();
  const tabBar = useTabBarHeight();
  const { onScroll, scrolled } = useHeaderScroll();
  const { width } = useWindowDimensions();
  const gutter = width <= 375 ? t.spacing.lg : t.spacing.xl;
  const [tab, setTab] = useState<Tab>("surah");
  const goal = progress.goal;
  // What's typed in the search bar narrows the list in place.
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed.trim());
  const [clearNonce, setClearNonce] = useState(0);
  const surahs = useMemo(() => (query ? SURAHS.filter((s) => surahMatches(s, query)) : SURAHS), [query]);
  const juzs = useMemo(() => (query ? JUZ.filter((j) => juzMatches(j, query)) : JUZ), [query]);
  const marked = useMemo(() => (query ? bookmarks.filter((b) => fold(b.surahName).includes(fold(query)) || String(b.page) === query) : bookmarks), [bookmarks, query]);
  const searchAyahs = () => {
    onSearch(query);
    setClearNonce((n) => n + 1);
  };
  // The surah last read, marked in the list.
  const reading = started ? surahForPage(lastPage) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      {/* The title, then the goal as a floating glass button (today's ring in it). */}
      <ScreenHeader
        title="Quran"
        scrolled={scrolled}
        actions={[
          ...(hasSearchBar ? [] : [{ icon: "magnifyingglass", label: "Search the Quran", onPress: () => onSearch("") } as HeaderAction]),
          goal
            ? {
                content: <GoalRings progress={[progress.fraction]} size={22} stroke={3} dark={dark} />,
                label: "Goal",
                hint: `${progress.done ? "Done today" : `${progress.readToday} of ${goal.pages} pages today`}. Opens your goal`,
                onPress: onOpenGoals,
              }
            : { icon: "target", label: "Goal", hint: "Sets a reading goal", onPress: onOpenGoals },
        ]}
      />

      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        stickyHeaderIndices={[1]}
        contentContainerStyle={{ paddingBottom: tabBar + t.spacing.lg }}
        contentInsetAdjustmentBehavior="never"
      >
        <View style={{ paddingHorizontal: gutter, paddingTop: t.spacing.xs, gap: t.spacing.md }}>
          <AyahOfTheDayCard dark={dark} onRead={onOpenAyah} />
          <ContinueRow pageColors={pageColors} lastPage={lastPage} started={started} onContinue={onContinue} onOpenPage={onOpenPage} />
        </View>

        {/* Stays at the top as the list scrolls under it: the tabs, then the system's search bar (its
            minimal style has its own margins, so it's lined up with the gutter by taking them back). */}
        <View style={{ paddingHorizontal: gutter, paddingTop: t.spacing.lg, paddingBottom: hasSearchBar ? 0 : t.spacing.sm, backgroundColor: t.c.bg }}>
          <SegmentedControl<Tab>
            options={[
              { value: "surah", label: "Surah" },
              { value: "juz", label: "Juz" },
              { value: "bookmarks", label: "Bookmarks" },
            ]}
            value={tab}
            onChange={setTab}
          />
          {hasSearchBar ? (
            <SearchBar
              placeholder={tab === "surah" ? "Surah, or words in an ayah" : tab === "juz" ? "Juz, or words in an ayah" : "Bookmarks"}
              tint={t.c.accentText}
              clearNonce={clearNonce}
              onChangeText={setTyped}
              onSubmit={(text) => tab !== "bookmarks" && text.trim() && searchAyahs()}
              style={{ height: TOUCH_TARGET + space.md, marginHorizontal: -space.sm, marginTop: t.spacing.xs }}
            />
          ) : null}
        </View>

        <View style={{ paddingHorizontal: gutter, paddingTop: t.spacing.xs, gap: t.spacing.md }}>
          {query && tab !== "bookmarks" ? (
            <ListGroup dividerInset={t.spacing.lg}>
              <PressableScale scaleTo={1} haptic="select" onPress={searchAyahs} accessibilityRole="button" accessibilityLabel={`Search every ayah for ${query}`}>
                {({ pressed }) => (
                  <View style={{ minHeight: TOUCH_TARGET + space.xs, flexDirection: "row", alignItems: "center", gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.sm, backgroundColor: pressed ? t.c.surface2 : "transparent" }}>
                    <SymbolView name="text.magnifyingglass" size={18} tintColor={t.c.accentText} style={{ width: space.xxxl, height: space.xl }} />
                    <Text variant="body" style={{ flex: 1 }}>
                      Search every ayah for “{query}”
                    </Text>
                  </View>
                )}
              </PressableScale>
            </ListGroup>
          ) : null}
          {tab === "surah" ? (
            surahs.length ? (
            // Under a header for each juz, the surahs that begin in it.
            <View>
              {byJuz(surahs).map(([juz, group]) => (
                <View key={juz}>
                  <SectionHeader title={`Juz ${juz}`} />
                  <ListGroup dividerInset={t.spacing.lg + space.xxxl + t.spacing.md}>
                    {group.map((s) => (
                      <SurahRow key={s.id} surah={s} current={s.id === reading} onPress={() => onOpenSurah(s.id)} />
                    ))}
                  </ListGroup>
                </View>
              ))}
            </View>
            ) : (
              <NoMatch what="surah" query={query} />
            )
          ) : tab === "juz" ? (
            juzs.length ? (
            <ListGroup dividerInset={t.spacing.lg + space.xxxl + t.spacing.md}>
              {juzs.map((j) => (
                <IndexRow
                  key={j.juz}
                  number={j.juz}
                  title={`Juz ${j.juz}`}
                  subtitle={j.first ? getSurah(j.first.surah)?.transliteration : undefined}
                  value={`Page ${j.page}`}
                  detail={j.first ? `Ayah ${j.first.ayah}` : undefined}
                  current={started && lastPage >= j.page && (j.juz === 30 || lastPage < JUZ_START[j.juz])}
                  onPress={() => onOpenPage(j.page)}
                />
              ))}
            </ListGroup>
            ) : (
              <NoMatch what="juz" query={query} />
            )
          ) : marked.length ? (
            <ListGroup dividerInset={t.spacing.lg + space.sm + t.spacing.md}>
              {marked.map((b) => (
                <PressableScale
                  key={`${b.page}-${b.createdAt}`}
                  scaleTo={1}
                  haptic="select"
                  onPress={() => onOpenPage(b.page ?? pageForAyah(b.surahId, b.ayah))}
                  accessibilityRole="button"
                  accessibilityLabel={`${b.surahName}, page ${b.page}`}
                >
                  {({ pressed }) => (
                    <View style={{ minHeight: TOUCH_TARGET + space.xs, flexDirection: "row", alignItems: "center", gap: t.spacing.md, paddingHorizontal: t.spacing.lg, backgroundColor: pressed ? t.c.surface2 : "transparent" }}>
                      <View style={{ width: space.sm, height: space.sm, borderRadius: radius.pill, backgroundColor: bookmarkColor(b) }} />
                      <Text variant="body" style={{ flex: 1 }}>
                        {b.surahName}
                      </Text>
                      <Text variant="body" color="textSecondary" style={{ fontVariant: ["tabular-nums"] }}>
                        Page {b.page}
                      </Text>
                    </View>
                  )}
                </PressableScale>
              ))}
            </ListGroup>
          ) : query ? (
            <NoMatch what="bookmark" query={query} />
          ) : (
            <View style={{ alignItems: "center", gap: t.spacing.sm, paddingVertical: t.spacing.xxxl, paddingHorizontal: t.spacing.xl }}>
              <SymbolView name="bookmark" size={28} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
              <Text variant="headline">No bookmarks yet</Text>
              <Text variant="subhead" color="textSecondary" style={{ textAlign: "center" }}>
                Tap the bookmark on a page to keep your place.
              </Text>
            </View>
          )}
        </View>
      </Animated.ScrollView>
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
  return (
    <View style={{ alignItems: "center", gap: t.spacing.sm, paddingVertical: t.spacing.xxl, paddingHorizontal: t.spacing.xl }}>
      <Text variant="headline" style={{ textAlign: "center" }}>
        No {what} called “{query}”
      </Text>
      {what !== "bookmark" ? (
        <Text variant="subhead" color="textSecondary" style={{ textAlign: "center" }}>
          Search every ayah for it above.
        </Text>
      ) : null}
    </View>
  );
}

/** The surahs grouped by the juz each begins in, in order. */
function byJuz(list: Surah[]): [number, Surah[]][] {
  const groups: [number, Surah[]][] = [];
  for (const s of list) {
    const juz = SURAH_JUZ[s.id - 1]?.[0] ?? 1;
    const last = groups[groups.length - 1];
    if (last && last[0] === juz) last[1].push(s);
    else groups.push([juz, [s]]);
  }
  return groups;
}

/** One surah: its number, its name and meaning, and its name in Arabic over how many ayahs. The one
 *  being read is set in bold. */
const SurahRow = React.memo(function SurahRow({ surah, current, onPress }: { surah: Surah; current: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale
      scaleTo={1}
      haptic="select"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${surah.id}. ${surah.transliteration}, ${surah.translation}, ${surah.totalVerses} ayahs${current ? ", reading now" : ""}`}
    >
      {({ pressed }) => (
        <View style={{ minHeight: TOUCH_TARGET + space.md, flexDirection: "row", alignItems: "center", gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.sm, backgroundColor: pressed ? t.c.surface2 : "transparent" }}>
          <Text variant="subhead" color={current ? "text" : "textTertiary"} style={{ width: space.xxxl, fontVariant: ["tabular-nums"], fontWeight: current ? "600" : undefined }}>
            {surah.id}
          </Text>
          {/* Two lines that line up across: the name with the name in Arabic, the meaning with how many
              ayahs. */}
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: t.spacing.md }}>
              <Text variant={current ? "bodyEmph" : "body"} style={{ flexShrink: 1 }}>
                {surah.transliteration}
              </Text>
              <RNText style={{ ...arabicStyle("name"), color: t.c.text }} accessible={false}>
                {surah.arabicName}
              </RNText>
            </View>
            <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: t.spacing.md }}>
              <Text variant="footnote" color="textSecondary" style={{ flexShrink: 1 }}>
                {surah.translation}
              </Text>
              <Text variant="footnote" color="textSecondary" style={{ fontVariant: ["tabular-nums"] }}>
                {surah.totalVerses} ayahs
              </Text>
            </View>
          </View>
        </View>
      )}
    </PressableScale>
  );
});

/** A juz: its number and the surah it begins in, and its page over the ayah it begins at. */
function IndexRow({ number, title, subtitle, value, detail, current, onPress }: { number: number; title: string; subtitle?: string; value: string; detail?: string; current: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale scaleTo={1} haptic="select" onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}${subtitle ? `, from ${subtitle}` : ""}${detail ? ` ${detail.toLowerCase()}` : ""}, ${value}${current ? ", reading now" : ""}`}>
      {({ pressed }) => (
        <View style={{ minHeight: TOUCH_TARGET + space.md, flexDirection: "row", alignItems: "center", gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.sm, backgroundColor: pressed ? t.c.surface2 : "transparent" }}>
          <Text variant="subhead" color={current ? "text" : "textTertiary"} style={{ width: space.xxxl, fontVariant: ["tabular-nums"], fontWeight: current ? "600" : undefined }}>
            {number}
          </Text>
          <View style={{ flex: 1 }}>
            <Text variant={current ? "bodyEmph" : "body"}>
              {title}
            </Text>
            {subtitle ? (
              <Text variant="footnote" color="textSecondary">
                {subtitle}
              </Text>
            ) : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text variant="subhead" color="textSecondary" style={{ fontVariant: ["tabular-nums"] }}>
              {value}
            </Text>
            {detail ? (
              <Text variant="footnote" color="textTertiary" style={{ fontVariant: ["tabular-nums"] }}>
                {detail}
              </Text>
            ) : null}
          </View>
        </View>
      )}
    </PressableScale>
  );
}

/**
 * Where you left off, in a row: the page as a little picture, the surahs on it and where it is; tap to
 * go back to it. While a recitation plays it is Listening now, the page being recited.
 */
function ContinueRow({ pageColors, lastPage, started, onContinue, onOpenPage }: { pageColors: { bg: string; text: string; dark: boolean }; lastPage: number; started: boolean; onContinue: () => void; onOpenPage: (page: number) => void }) {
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
  useEffect(() => {
    let alive = true;
    setPicture(null);
    pageImageFile({ page, width: pageW * 2, height: pageH * 2, colors: { bg: pageColors.bg, text: pageColors.text, accent: t.c.accent }, dark: pageColors.dark })
      .then((uri) => alive && setPicture(uri))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [page, pageW, pageH, pageColors.bg, pageColors.text, pageColors.dark, t.c.accent]);

  const caption = listening ? "Listening now" : fresh ? "Start reading" : "Continue reading";
  // Under the name, the place in the surah; under that, the page and its juz.
  const line = fresh ? "The Opening" : `Ayah ${ayah}`;
  const detail = `${line}, page ${page}, juz ${juz}`;

  return (
    <PressableScale scaleTo={0.99} haptic="select" onPress={go} accessibilityRole="button" accessibilityLabel={`${caption}. ${names}. ${detail}`}>
      <Card feature padded={false} style={{ flexDirection: "row", alignItems: "center", gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md }}>
        <View style={{ width: pageW, height: pageH, borderRadius: radius.xs, borderCurve: "continuous", overflow: "hidden", backgroundColor: pageColors.bg, alignItems: "center", justifyContent: "center" }}>
          {picture ? <Image source={{ uri: picture }} style={{ width: pageW, height: pageH }} /> : <ActivityIndicator size="small" color={pageColors.text} />}
        </View>
        <View style={{ flex: 1 }}>
          <Caption>{caption}</Caption>
          <Text variant="title2" style={{ marginTop: t.spacing.xxs }}>
            {names}
          </Text>
          <Text variant="subhead" color="textSecondary">
            {line}
          </Text>
          <View style={{ flexDirection: "row", gap: t.spacing.md, marginTop: t.spacing.sm }}>
            <Text variant="footnote" color="textTertiary" style={{ fontVariant: ["tabular-nums"] }}>
              Page {page}
            </Text>
            <Text variant="footnote" color="textTertiary" style={{ fontVariant: ["tabular-nums"] }}>
              Juz {juz}
            </Text>
          </View>
        </View>
        <SymbolView name="chevron.right" size={14} weight="semibold" tintColor={t.c.glyphQuiet} style={{ width: space.lg, height: space.lg }} />
      </Card>
    </PressableScale>
  );
}

/**
 * Today's ayah in full, above where you left off: where it's from, the Arabic (set right, as on the
 * page), its meaning, then Read (in its place in the mushaf) and Share.
 */
function AyahOfTheDayCard({ dark, onRead }: { dark: boolean; onRead: (surah: number, ayah: number) => void }) {
  const t = useTheme();
  const a = useAyahOfTheDay(dark);
  const action = (label: string, icon: "book" | "square.and.arrow.up", onPress: () => void, hint: string) => (
    <PressableScale
      onPress={onPress}
      haptic="select"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={{ flexDirection: "row", alignItems: "center", gap: t.spacing.sm, minHeight: TOUCH_TARGET }}
    >
      <SymbolView name={icon} size={17} weight="semibold" tintColor={t.c.accentText} style={{ width: space.xl, height: space.xl }} />
      <Text variant="subhead" style={{ color: t.c.accentText, fontWeight: "600" }}>
        {label}
      </Text>
    </PressableScale>
  );
  return (
    <Card style={{ gap: t.spacing.md }}>
      <View accessible accessibilityRole="header" accessibilityLabel={`Ayah of the day, ${a.title} ${a.surahId}:${a.ayah}`} style={{ flexDirection: "row", justifyContent: "space-between", gap: t.spacing.md }}>
        <Caption>Ayah of the day</Caption>
        <Text variant="footnote" color="textTertiary" style={{ fontVariant: ["tabular-nums"] }}>
          {a.title} {a.surahId}:{a.ayah}
        </Text>
      </View>
      <RNText style={{ ...arabicStyle("ayah"), color: t.c.text, textAlign: "right", writingDirection: "rtl" }}>{a.arabic}</RNText>
      <Text variant="body" color="textSecondary">
        {a.translation}
      </Text>
      <View style={{ flexDirection: "row", gap: t.spacing.xxl, marginBottom: -t.spacing.sm }}>
        {action("Read", "book", () => onRead(a.surahId, a.ayah), "Opens it in the mushaf")}
        {action("Share", "square.and.arrow.up", a.share, "As an image or as text")}
      </View>
    </Card>
  );
}
