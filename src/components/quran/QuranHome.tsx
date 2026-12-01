import { SymbolView } from "expo-symbols";
import { QuranReader } from "quran-reader";
import React, { useEffect, useRef, useState } from "react";
import { Animated, AppState, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getSurah } from "../../data/surahs";
import { pageForSurah, surahForPage } from "../../data/surahPages";
import { PressableScale } from "../../design/PressableScale";
import { Text } from "../../design/Text";
import { useTheme } from "../../design/theme";
import { bookmarkColor, type Bookmark } from "../../hooks/useBookmarks";
import { useTabBarHeight } from "../../hooks/useTabBarHeight";
import { firstAyahOnPage, pageForAyah, surahsOnPage } from "../../quran/pageLayout";
import type { QuranProgress } from "../../quran/useQuranProgress";
import { useRecitation, useRecitationWord } from "../../recitation/RecitationProvider";
import { AyahOfTheDay } from "./AyahOfTheDay";
import { GoalRings } from "./GoalRings";
import { Button } from "../../design/Button";
import { ListGroup } from "../../design/List";
import { arabicStyle, radius, space } from '../../theme/theme';
import { Caption, Card } from '../../design/Card';

const NO_PAGES: number[] = [];

/** Hadith on reciting and listening to the Quran, shown in turn on the home. */
const HADITH: { text: string; source: string }[] = [
  {
    text: "The person who recites the Qur’an and masters it by heart will be with the noble righteous scribes in Heaven.",
    source: "Sahih al-Bukhari 4937",
  },
  {
    text: "The person who exerts himself to learn the Qur’an by heart and recites it with great difficulty will have a double reward.",
    source: "Sahih al-Bukhari 4937",
  },
  {
    text: "Whoever recites a verse will have a light on the Day of Resurrection.",
    source: "Musnad Ahmad 8494",
  },
  {
    text: "Whoever listens to a verse from the Book of Allah Almighty will have a multiplied reward.",
    source: "Musnad Ahmad 8494",
  },
];
const HADITH_MS = 6000;
// The longest hadith sets the card's height.
const LONGEST = HADITH.reduce((best, h, i) => (h.text.length > HADITH[best].text.length ? i : best), 0);

/**
 * The Quran tab's home: the title with goals at its right, a hadith on reciting and listening, and
 * where you left off (the page, and one tap back to it), then bookmarks.
 */
export function QuranHome({
  dark,
  lastPage,
  started,
  progress,
  bookmarks,
  onContinue,
  onOpenPage,
  onOpenAyah,
  onOpenGoals,
  pageColors,
}: {
  /** The mushaf's page colour and ink, for the Continue card's little page. */
  pageColors: { bg: string; text: string; dark: boolean };
  dark: boolean;
  lastPage: number;
  /** False until the reader has first been opened: the card then offers to start, from Al-Fatihah. */
  started: boolean;
  progress: QuranProgress;
  bookmarks: Bookmark[];
  onContinue: () => void;
  onOpenPage: (page: number) => void;
  /** Opens an ayah in the mushaf, pointed out on its page. */
  onOpenAyah: (surah: number, ayah: number) => void;
  onOpenGoals: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const tabBar = useTabBarHeight();
  const { width } = useWindowDimensions();
  const gutter = width <= 375 ? t.spacing.lg : t.spacing.xl;
  const today = progress.statuses.filter((s) => s.today);
  const open = today.filter((s) => !s.done).length;
  const friday = new Date().getDay() === 5;
  const kahfGoal = progress.statuses.find(
    (s) => s.goal.target.kind === "surah" && s.goal.target.surah === 18,
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      {/* The title and its one action, as on Calendar and Settings. */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: t.spacing.md,
          paddingTop: insets.top + t.spacing.sm,
          paddingBottom: t.spacing.sm,
          paddingHorizontal: gutter,
          backgroundColor: t.c.bg,
        }}
      >
        <Text
          variant="title1"
          header
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
        >
          Quran
        </Text>
        {/* Goals: a secondary button, today's rings in its icon's place. */}
        <View style={{ flexDirection: "row", gap: t.spacing.sm }}>
          <Button
            label="Goals"
            variant="secondary"
            leading={today.length ? <GoalRings progress={today.map((s) => s.progress)} size={20} stroke={3} dark={dark} /> : undefined}
            accessibilityHint={progress.goals.length ? `${open ? `${open} to go today` : "All done today"}. Opens your reading goals` : "Opens your reading goals"}
            onPress={onOpenGoals}
          />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: gutter,
          paddingTop: t.spacing.xs,
          paddingBottom: tabBar + t.spacing.lg,
        }}
        contentInsetAdjustmentBehavior="never"
      >
        <HadithCard />

        <ContinueCard width={width - gutter * 2} pageColors={pageColors} lastPage={lastPage} started={started} onContinue={onContinue} onOpenPage={onOpenPage} />

        <AyahOfTheDay dark={dark} onOpenAyah={onOpenAyah} />

        {friday && !(kahfGoal && kahfGoal.done) ? (
          <PressableScale
            scaleTo={0.99}
            onPress={() => onOpenPage(293)}
            accessibilityRole="button"
            accessibilityLabel="It's Friday. Read Al-Kahf"
            style={{ marginTop: t.spacing.md }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: t.spacing.md,
                borderRadius: t.radii.card,
                borderCurve: "continuous",
                backgroundColor: t.c.surface1,
                paddingHorizontal: t.spacing.lg,
                paddingVertical: t.spacing.sm,
              }}
            >
              <View style={{ flex: 1 }}>
                <Caption>
                  It’s Friday
                </Caption>
                <Text variant="headline">Al-Kahf</Text>
              </View>
              <Text
                style={{ ...arabicStyle('ayah'), color: t.c.text }}
              >
                الكهف
              </Text>
            </View>
          </PressableScale>
        ) : null}

        {bookmarks.length ? (
          <View style={{ marginTop: t.spacing.xl, gap: t.spacing.sm }}>
            <Caption header style={{ paddingHorizontal: t.spacing.lg }}>
              Bookmarks
            </Caption>
            <ListGroup dividerInset={t.spacing.lg + 10 + t.spacing.md}>
              {bookmarks.slice(0, 12).map((b) => (
                <PressableScale
                  key={`${b.page}-${b.createdAt}`}
                  scaleTo={1}
                  haptic="select"
                  onPress={() => b.page && onOpenPage(b.page)}
                  accessibilityRole="button"
                  accessibilityLabel={`${b.surahName}, page ${b.page}`}
                >
                  {({ pressed }) => (
                    <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: t.spacing.md, paddingHorizontal: t.spacing.lg, backgroundColor: pressed ? t.c.surface2 : "transparent" }}>
                      <View style={{ width: 10, height: 10, borderRadius: radius.pill, backgroundColor: bookmarkColor(b) }} />
                      <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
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
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

/**
 * Where you left off: the last page read, and one tap back to it. While a recitation is playing it
 * becomes Listening now: the page being recited (still, not tracked word by word), a way back to it, and pause.
 */
function ContinueCard({ width, pageColors, lastPage, started, onContinue, onOpenPage }: { width: number; pageColors: { bg: string; text: string; dark: boolean }; lastPage: number; started: boolean; onContinue: () => void; onOpenPage: (page: number) => void }) {
  const t = useTheme();
  const r = useRecitation();
  const listening = !!r.surahId && r.isPlaying;
  // Nothing read yet: the card offers the Quran from its first page.
  const fresh = !started && !listening;
  const page = listening ? pageForAyah(r.surahId!, r.ayahIndex + 1) : fresh ? 1 : lastPage;
  const surah = getSurah(listening ? r.surahId! : (surahsOnPage(page)[0] ?? surahForPage(page)))!;
  // Every surah on the page, in order, as its preview shows them (Al-Layl, Ad-Duha and Ash-Sharh).
  const onPage = listening ? [surah] : surahsOnPage(page).map((id) => getSurah(id)!).filter(Boolean);
  const names = onPage.length > 1 ? `${onPage.slice(0, -1).map((x) => x.transliteration).join(", ")} and ${onPage[onPage.length - 1].transliteration}` : surah.transliteration;
  const ayah = listening ? r.ayahIndex + 1 : (firstAyahOnPage(page)?.ayah ?? 1);
  const open = () => (listening || fresh ? onOpenPage(page) : onContinue());
  // The page being recited, as it stands: no word lit as it goes (that's the reader's to show).
  const current = null;

  // Every size set outright (the native page inside reports no size of its own to lean on).
  const pad = t.spacing.lg;
  const bookW = 96;
  const bookH = 136;
  const textW = width - pad * 2 - bookW - t.spacing.lg - 6;

  // The page as a book to pick up: the printed page itself, small, in the mushaf's own colour, a
  // spine down its right edge (it opens right to left), and the leaves behind it showing at the
  // other edges, each a step darker, so it reads as a volume rather than a flat picture.
  const book = (
    <View style={{ width: bookW + 6, height: bookH + 4 }} importantForAccessibility="no-hide-descendants">
      {[2, 1].map((n) => (
        <View
          key={n}
          style={{
            position: "absolute",
            left: n * 3,
            top: n * 2,
            width: bookW,
            height: bookH,
            borderRadius: radius.sm,
            borderCurve: "continuous",
            backgroundColor: pageColors.bg,
            opacity: n === 2 ? 0.45 : 0.7,
          }}
        />
      ))}
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: bookW, height: bookH, borderRadius: radius.sm, borderCurve: "continuous", overflow: "hidden", backgroundColor: pageColors.bg }}>
        <QuranReader
          style={{ width: bookW, height: bookH }}
          preview
          thumbnail
          backgroundHex={pageColors.bg}
          inkHex={pageColors.text}
          accentHex={t.c.accent}
          recitedHex={t.c.info}
          page={page}
          pageNonce={page}
          dark={pageColors.dark}
          current={null}
          bismillahSurah={0}
          follow={false}
          topInset={0}
          bottomInset={0}
          surahTitles={[]}
          bookmarkedPages={NO_PAGES}
          onPageChange={() => {}}
          onTap={() => {}}
          onAction={() => {}}
        />
        {/* The spine: the binding's fold, darker at the edge. */}
        <View style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 5, backgroundColor: pageColors.text, opacity: 0.16 }} />
        <View style={{ position: "absolute", right: 5, top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: pageColors.text, opacity: 0.22 }} />
      </View>
    </View>
  );

  return (
    <PressableScale
      scaleTo={0.99}
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={listening ? `Back to the recitation, ${surah.transliteration}, ayah ${ayah}` : fresh ? "Start reading from Al-Fatihah" : `Continue reading ${names}, page ${page}`}
      style={{ marginTop: t.spacing.md, width }}
    >
      <View style={{ width, flexDirection: "row", alignItems: "center", gap: t.spacing.lg, padding: pad, borderRadius: t.radii.feature, borderCurve: "continuous", backgroundColor: t.c.surface1 }}>
        {book}
        <View style={{ width: textW, alignItems: "flex-start", gap: space.xxs }}>
          <Caption>{listening ? "Listening now" : fresh ? "Start reading" : "Continue reading"}</Caption>
          <Text variant="headline" numberOfLines={2}>
            {names}
          </Text>
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {listening ? `Ayah ${ayah}, ${r.reciter.name}` : fresh ? "The Opening, page 1" : `Ayah ${ayah}, page ${page}`}
          </Text>
          <Button label={listening ? "Listen" : fresh ? "Start" : "Continue"} variant="secondary" onPress={open} style={{ marginTop: t.spacing.sm }} />
        </View>
      </View>
    </PressableScale>
  );
}

/** One hadith at a time, fading to the next every few seconds. Still under Reduce Motion. */
function HadithCard() {
  const t = useTheme();
  const [index, setIndex] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;

  // Turns every few seconds while the app is in front. Leaving the app stops it, and coming back
  // shows the card whole: a fade iOS paused halfway would otherwise leave it blank or doubled.
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      const on = state === "active";
      if (on) {
        fade.stopAnimation();
        fade.setValue(1);
      }
      setActive(on);
    });
    return () => sub.remove();
  }, [fade]);
  useEffect(() => {
    if (t.reduceMotion || !active) return;
    const id = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: true }).start(({ finished }) => {
        setIndex((n) => (n + 1) % HADITH.length);
        Animated.timing(fade, { toValue: 1, duration: 320, useNativeDriver: true }).start();
        if (!finished) fade.setValue(1);
      });
    }, HADITH_MS);
    return () => clearInterval(id);
  }, [t.reduceMotion, fade, active]);

  const h = HADITH[index];
  return (
    <Card
      feature
      padded={false}
      accessible
      accessibilityLabel={`The Prophet said: ${h.text} ${h.source}`}
      style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md }}
    >
      <Caption>
        The Prophet ﷺ said
      </Caption>
      {/* Every hadith is laid out in the same place, the longest setting the card's height, so the
          card never changes size as they turn; only the current one shows, centred between the
          heading and its source, which keeps to the card's foot. */}
      <View style={{ marginVertical: t.spacing.sm }}>
        {/* The longest, unseen, holds the card's height; only the current one is drawn over it (one
            animated view, so no earlier hadith can be left showing beneath it). */}
        <Text variant="body" style={{ lineHeight: 22, fontWeight: "600", opacity: 0 }} importantForAccessibility="no">
          “{HADITH[LONGEST].text}”
        </Text>
        <Animated.View key={index} importantForAccessibility="no" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, justifyContent: "center", opacity: fade }}>
          <Text variant="body" style={{ lineHeight: 22, fontWeight: "600" }}>
            “{h.text}”
          </Text>
        </Animated.View>
      </View>
      <Animated.View style={{ opacity: fade }} importantForAccessibility="no">
        <Text variant="footnote" color="textSecondary" numberOfLines={1}>
          {h.source}
        </Text>
      </Animated.View>
    </Card>
  );
}
