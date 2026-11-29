import AsyncStorage from '@react-native-async-storage/async-storage';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, SectionList, StyleSheet, Text as RNText, View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { getSurah, SURAHS, type Surah } from '../data/surahs';
import { pageForSurah, TOTAL_PAGES } from '../data/surahPages';
import { PressableScale } from '../design/PressableScale';
import { SegmentedControl } from '../design/SegmentedControl';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import type { Palette } from '../theme/colors';
import { bookmarkColor, type Bookmark } from '../hooks/useBookmarks';
import { firstAyahOnPage, pageForAyah } from '../quran/pageLayout';
import { JUZ_START } from '../utils/mushaf';
import { normalizeArabic, searchAyat, searchMeaning, warmSearchIndex, type AyahHit } from '../utils/quran';
import { Sheet, SheetSearchField } from './Sheet';
import { arabicStyle, space } from '../theme/theme';
import { Caption } from '../design/Card';

interface SurahPickerSheetProps {
  /** The contents (surahs, juz, bookmarks), or search across everything. */
  mode: 'contents' | 'search';
  visible: boolean;
  onClose: () => void;
  currentSurahId: number;
  onSelect: (surahId: number) => void;
  /** Jump to a specific "surah:ayah" reference (e.g. "2:286"). */
  onSelectVerse?: (verseKey: string) => void;
  /** Jump to a 1-based mushaf page number. */
  onSelectPage?: (page: number) => void;
  /** The page being read: its surah and juz are marked, and the lists open on them. */
  currentPage?: number;
  /** The reader's bookmarks, for their tab. */
  bookmarks?: Bookmark[];
  onSelectBookmark?: (b: Bookmark) => void;
  /** @deprecated The sheet follows the app's colours. */
  palette?: Palette;
}

type Tab = 'surah' | 'juz' | 'bookmarks';
const RECENT_KEY = 'athannow.quran.recentSearches.v1';
const RECENT_MAX = 8;
// More than this many ayahs and the list says so; the words are better narrowed.
const AYAH_LIMIT = 300;

/** English with the words searched for in the accent. */
function Highlighted({ text, words, color, numberOfLines }: { text: string; words: string[]; color: string; numberOfLines?: number }) {
  const t = useTheme();
  if (!words.length) return <Text variant="subhead" color="textSecondary" numberOfLines={numberOfLines}>{text}</Text>;
  const re = new RegExp(`(\\b(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})[a-z']*)`, 'gi');
  const parts = text.split(re);
  return (
    <Text variant="subhead" color="textSecondary" numberOfLines={numberOfLines}>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <Text key={i} variant="subhead" style={{ color, fontWeight: '600' }}>
            {p}
          </Text>
        ) : (
          p
        ),
      )}
    </Text>
  );
}

/** Arabic with the words that hold what was typed in the accent (compared without marks). */
function HighlightedArabic({ text, words, color, ink, numberOfLines }: { text: string; words: string[]; color: string; ink: string; numberOfLines?: number }) {
  const tokens = text.split(' ');
  return (
    <RNText numberOfLines={numberOfLines} style={{ ...arabicStyle('small'), color: ink, textAlign: 'right', writingDirection: 'rtl' }}>
      {tokens.map((w, i) => {
        const hit = words.length > 0 && words.some((q) => normalizeArabic(w).includes(q));
        return (
          <RNText key={i} style={hit ? { color } : undefined}>
            {i ? ' ' : ''}
            {w}
          </RNText>
        );
      })}
    </RNText>
  );
}
const ROW = 64;
const JUZ = JUZ_START.map((page, i) => ({ juz: i + 1, page, start: firstAyahOnPage(page) }));

/** A surah's or juz's number, plain; the one being read in the accent. */
function NumberMark({ n, active }: { n: number; active: boolean }) {
  const t = useTheme();
  return (
    <View style={{ width: 36, alignItems: 'center' }}>
      <Text variant="subhead" maxFontSizeMultiplier={1.2} style={{ fontWeight: '600', fontVariant: ['tabular-nums'], color: active ? t.c.accentText : t.c.textSecondary }}>
        {n}
      </Text>
    </View>
  );
}

type Jump = { key: string; icon: SFSymbol; title: string; subtitle: string; go: () => void };
type Row = { kind: 'jump'; jump: Jump } | { kind: 'surah'; surah: Surah } | { kind: 'ayah'; hit: AyahHit };

/** Folds a name for matching: no case, accents, hyphens, apostrophes or a leading "al". */
function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['‘’`ʿʾ\-\s]/g, '')
    .replace(/^(adh|ash|al|an|ar|as|at|ad|az)(?=[a-z]{3})/, '')
    .replace(/h$/, '');
}

const FOLDED = SURAHS.map((s) => ({ surah: s, name: fold(s.transliteration), meaning: s.translation.toLowerCase() }));

/** Surahs matching the query: by number, name (however it's spelled), meaning or Arabic name. */
function matchSurahs(query: string): Surah[] {
  const q = query.trim();
  if (!q) return SURAHS;
  if (/^\d{1,3}$/.test(q)) {
    const s = getSurah(Number(q));
    return s ? [s] : [];
  }
  const f = fold(q);
  const lower = q.toLowerCase();
  const scored = FOLDED.map(({ surah, name, meaning }) => {
    let score = 0;
    if (f && name.startsWith(f)) score = 3;
    else if (f && name.includes(f)) score = 2;
    else if (meaning.includes(lower) || surah.arabicName.includes(q)) score = 1;
    return { surah, score };
  }).filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score || a.surah.id - b.surah.id);
  return scored.map((x) => x.surah);
}

/**
 * Go to: one search for everything. Type a surah (any spelling: "baqara", "yasin", "kahf"), a
 * reference ("2:255", "2 255", "baqarah 255"), a page ("page 50", or any number past 114), a juz
 * ("juz 30"), or words, in English ("mercy", "patience") or Arabic. Results come as quick jumps,
 * then surahs, then ayahs.
 */
export const SurahPickerSheet = React.memo(function SurahPickerSheet({ mode, visible, onClose, currentSurahId, onSelect, onSelectVerse, onSelectPage, currentPage, bookmarks, onSelectBookmark }: SurahPickerSheetProps) {
  const t = useTheme();
  const [query, setQuery] = useState('');
  const q = query.trim();
  const isArabic = /[؀-ۿ]/.test(q);

  const [tab, setTab] = useState<Tab>('surah');
  // The surah or juz being read, scrolled to a third of the way down once the list is laid out.
  const surahList = useRef<FlatList<Surah>>(null);
  const juzList = useRef<FlatList<(typeof JUZ)[number]>>(null);
  useEffect(() => {
    if (!visible) setQuery('');
  }, [visible]);

  // Searches that led somewhere, newest first; and the Quran loaded as search opens, so the first
  // words typed find ayahs at once.
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!visible || mode !== 'search') return;
    warmSearchIndex();
    AsyncStorage.getItem(RECENT_KEY)
      .then((raw) => setRecent(raw ? (JSON.parse(raw) as string[]) : []))
      .catch(() => {});
  }, [visible, mode]);
  const remember = (text: string) => {
    const v = text.trim();
    if (!v || mode !== 'search') return;
    setRecent((r) => {
      const next = [v, ...r.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, RECENT_MAX);
      AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };
  const clearRecent = () => {
    setRecent([]);
    AsyncStorage.removeItem(RECENT_KEY).catch(() => {});
  };
  const currentJuz = currentPage ? JUZ.filter((j) => j.page <= currentPage).length : 0;

  // The sheet closes first, then the reader goes there: whatever happens on the way, the sheet is
  // never left open.
  const close = (then: () => void) => {
    if (q) remember(q);
    onClose();
    setTimeout(() => {
      try {
        then();
      } catch {
        // stays where it was
      }
    }, 0);
  };

  // Quick jumps: a reference, a page, a juz.
  const jumps = useMemo<Jump[]>(() => {
    const out: Jump[] = [];
    const lower = q.toLowerCase();
    // "2:255", "2.255", "2 255"
    let ref = lower.match(/^(\d{1,3})\s*[:. ]\s*(\d{1,3})$/);
    let surahId = ref ? Number(ref[1]) : 0;
    let ayah = ref ? Number(ref[2]) : 0;
    // "baqarah 255", "al-kahf 10"
    if (!ref) {
      const named = lower.match(/^([a-z'‘’\- ]{3,}?)\s*[: ]\s*(\d{1,3})$/);
      if (named) {
        const s = matchSurahs(named[1])[0];
        if (s) {
          surahId = s.id;
          ayah = Number(named[2]);
          ref = named;
        }
      }
    }
    const s = surahId ? getSurah(surahId) : undefined;
    if (ref && s && ayah >= 1 && ayah <= s.totalVerses && onSelectVerse) {
      out.push({ key: 'verse', icon: 'text.book.closed', title: `${s.transliteration} ${s.id}:${ayah}`, subtitle: 'Go to this ayah', go: () => close(() => onSelectVerse(`${s.id}:${ayah}`)) });
    }
    const labelled = lower.match(/^(?:page|pg|p)\s*(\d{1,3})$/);
    // A number alone is a page, a surah and a juz at once, each offered.
    const plain = /^\d{1,3}$/.test(lower) ? Number(lower) : 0;
    const page = labelled ? Number(labelled[1]) : plain;
    if (page >= 1 && page <= TOTAL_PAGES && onSelectPage) {
      const on = getSurah(firstAyahOnPage(page)?.surah ?? 0);
      out.push({ key: 'page', icon: 'book.pages', title: `Page ${page}`, subtitle: on ? on.transliteration : 'Go to this page', go: () => close(() => onSelectPage(page)) });
    }
    const juz = lower.match(/^(?:juz|juzz|jz|j|para)\s*(\d{1,2})$/);
    const j = juz ? Number(juz[1]) : plain;
    if (j >= 1 && j <= 30 && onSelectPage) {
      out.push({ key: 'juz', icon: 'square.stack', title: `Juz ${j}`, subtitle: `From page ${JUZ_START[j - 1]}`, go: () => close(() => onSelectPage(JUZ_START[j - 1])) });
    }
    return out;
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const surahs = useMemo(() => (jumps.some((x) => x.key === 'verse') ? [] : matchSurahs(q)), [q, jumps]);

  // Ayahs: Arabic text, or English meaning; alongside surah matches, not instead of them.
  const wantsAyahs = !jumps.length && (isArabic ? q.length >= 2 : /[a-z]/i.test(q) && q.replace(/[^a-z]/gi, '').length >= 3);
  const [hits, setHits] = useState<AyahHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!wantsAyahs) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const timer = setTimeout(() => {
      (isArabic ? searchAyat(q, AYAH_LIMIT) : searchMeaning(q, AYAH_LIMIT))
        .then((h) => !cancelled && setHits(h))
        .catch(() => !cancelled && (setHits([]), setFailed(true)))
        .finally(() => !cancelled && setSearching(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, wantsAyahs, isArabic]);

  const sections = useMemo(() => {
    const out: { title: string; data: Row[] }[] = [];
    // Each kind of result in a group of its own, counted: an ayah, a page, surahs, a juz, ayahs.
    const jump = (key: string, title: string) => {
      const found = jumps.filter((x) => x.key === key);
      if (found.length) out.push({ title, data: found.map((x) => ({ kind: 'jump' as const, jump: x })) });
    };
    jump('verse', '1 Ayah');
    jump('page', '1 Page');
    if (q && surahs.length) out.push({ title: surahs.length === 1 ? '1 Surah' : `${surahs.length} Surahs`, data: surahs.map((surah) => ({ kind: 'surah' as const, surah })) });
    jump('juz', '1 Juz');
    if (wantsAyahs && hits.length) out.push({ title: hits.length >= AYAH_LIMIT ? `The first ${AYAH_LIMIT} ayahs` : hits.length === 1 ? '1 Ayah' : `${hits.length} Ayahs`, data: hits.map((hit) => ({ kind: 'ayah' as const, hit })) });
    return out;
  }, [jumps, surahs, hits, wantsAyahs, q]);

  const nothing = !!q && !sections.length && !searching;
  const markEn = useMemo(() => (isArabic ? [] : q.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter((w) => w.length >= 2)), [q, isArabic]);
  const markAr = useMemo(() => (isArabic ? normalizeArabic(q).split(' ').filter(Boolean) : []), [q, isArabic]);

  // A surah: its number in a star, its name and kind and length, its Arabic name and page.
  const surahRow = (s: Surah) => {
    const current = s.id === currentSurahId;
    return (
      <PressableScale scaleTo={0.99} onPress={() => close(() => onSelect(s.id))} accessibilityRole="button" accessibilityLabel={`${s.id}, ${s.transliteration}, ${s.translation}, ${s.type === 'meccan' ? 'Meccan' : 'Medinan'}, ${s.totalVerses} ayahs, page ${pageForSurah(s.id)}`} accessibilityState={{ selected: current }}>
        <View style={{ height: ROW, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, backgroundColor: current ? t.c.accentSoft : 'transparent' }}>
          <NumberMark n={s.id} active={current} />
          <View style={{ flex: 1 }}>
            <Text variant="body" style={{ fontWeight: '600' }} numberOfLines={1}>
              {s.transliteration}
            </Text>
            <Text variant="footnote" color="textSecondary" numberOfLines={1}>
              {s.type === 'meccan' ? 'Meccan' : 'Medinan'}, {s.totalVerses} ayahs
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <RNText style={{ ...arabicStyle('name'), color: t.c.text }}>{s.arabicName}</RNText>
            <Text variant="caption" color="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>
              Page {pageForSurah(s.id)}
            </Text>
          </View>
        </View>
      </PressableScale>
    );
  };

  const juzRow = (j: (typeof JUZ)[number]) => {
    const current = j.juz === currentJuz;
    const s = j.start ? getSurah(j.start.surah) : undefined;
    return (
      <PressableScale scaleTo={0.99} onPress={() => close(() => onSelectPage?.(j.page))} accessibilityRole="button" accessibilityLabel={`Juz ${j.juz}, from ${s?.transliteration} ${j.start?.surah}:${j.start?.ayah}, page ${j.page}`} accessibilityState={{ selected: current }}>
        <View style={{ height: ROW, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, backgroundColor: current ? t.c.accentSoft : 'transparent' }}>
          <NumberMark n={j.juz} active={current} />
          <View style={{ flex: 1 }}>
            <Text variant="body" style={{ fontWeight: '600' }}>
              Juz {j.juz}
            </Text>
            <Text variant="footnote" color="textSecondary" numberOfLines={1}>
              {s ? `From ${s.transliteration} ${j.start!.surah}:${j.start!.ayah}` : ''}
            </Text>
          </View>
          <Text variant="footnote" color="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>
            Page {j.page}
          </Text>
        </View>
      </PressableScale>
    );
  };

  const bookmarkRow = (b: Bookmark) => (
    <PressableScale scaleTo={0.99} onPress={() => close(() => onSelectBookmark?.(b))} accessibilityRole="button" accessibilityLabel={`${b.surahName}, page ${b.page ?? ''}`}>
      <View style={{ height: ROW, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg }}>
        <View style={{ width: 36, alignItems: 'center' }}>
          <SymbolView name="bookmark.fill" size={18} tintColor={bookmarkColor(b)} style={{ width: 22, height: 22 }} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="body" style={{ fontWeight: '600' }} numberOfLines={1}>
            {b.surahName}
          </Text>
          <Text variant="footnote" color="textSecondary">
            {b.page ? `Page ${b.page}` : `Ayah ${b.ayah}`}
          </Text>
        </View>
      </View>
    </PressableScale>
  );

  const row = (item: Row) => {
    if (item.kind === 'jump') {
      const { jump } = item;
      return (
        <PressableScale scaleTo={1} onPress={jump.go} accessibilityRole="button" accessibilityLabel={`${jump.title}, ${jump.subtitle}`}>
          {({ pressed }) => (
            <View style={{ minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, backgroundColor: pressed ? t.c.surface2 : 'transparent' }}>
              <View style={{ width: 36, alignItems: 'center' }}>
                <SymbolView name={jump.icon} size={19} tintColor={t.c.accentText} style={{ width: 24, height: 24 }} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="body" style={{ fontWeight: '600' }}>
                  {jump.title}
                </Text>
                <Text variant="footnote" color="textSecondary">
                  {jump.subtitle}
                </Text>
              </View>
              <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={t.c.glyphQuiet} />
            </View>
          )}
        </PressableScale>
      );
    }
    if (item.kind === 'surah') return surahRow(item.surah);
    const h = item.hit;
    return (
      <PressableScale scaleTo={1} onPress={() => close(() => onSelectVerse?.(h.key))} accessibilityRole="button" accessibilityLabel={`${h.surahName} ${h.key}${h.translation ? `, ${h.translation}` : ''}`}>
        {({ pressed }) => (
          <View style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md, gap: t.spacing.sm, backgroundColor: pressed ? t.c.surface2 : 'transparent' }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.spacing.md }}>
              <Text variant="footnote" style={{ fontWeight: '600', color: t.c.accentText }} numberOfLines={1}>
                {h.surahName} {h.key}
              </Text>
              <Text variant="caption" color="textSecondary" style={{ fontVariant: ['tabular-nums'] }}>
                Page {pageForAyah(h.surahId, h.ayah)}
              </Text>
            </View>
            <HighlightedArabic text={h.text} words={markAr} color={t.c.accentText} ink={t.c.text} numberOfLines={isArabic ? 4 : 2} />
            {h.translation ? <Highlighted text={h.translation} words={markEn} color={t.c.text} numberOfLines={isArabic ? 2 : 4} /> : null}
          </View>
        )}
      </PressableScale>
    );
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={mode === 'search' ? 'Search' : 'Contents'} size="large">
      {mode === 'search' ? (
        <SheetSearchField
          placeholder="Surahs, ayahs, pages, juz or words"
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          autoFocus
          accessibilityLabel="Search the Quran"
        />
      ) : null}
      {mode === 'search' && !q ? (
        // Nothing typed yet: recent searches, then what search can find.
        <SectionList
          sections={[]}
          renderItem={() => null}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: t.spacing.xxxl * 2 }}
          ListHeaderComponent={
            <View>
              {recent.length ? (
                <View style={{ marginBottom: t.spacing.xl }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: t.spacing.xl, paddingRight: t.spacing.sm }}>
                    <Caption header>Recent</Caption>
                    <PressableScale haptic="select" onPress={clearRecent} accessibilityRole="button" accessibilityLabel="Clear recent searches" style={{ minHeight: 44, minWidth: 44, paddingHorizontal: t.spacing.sm, alignItems: 'center', justifyContent: 'center' }}>
                      <Text variant="footnote" color="textSecondary">
                        Clear
                      </Text>
                    </PressableScale>
                  </View>
                  {recent.map((r, i) => (
                    <PressableScale key={r} scaleTo={1} haptic="select" onPress={() => setQuery(r)} accessibilityRole="button" accessibilityLabel={`Search for ${r}`}>
                      {({ pressed }) => (
                        <View style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, backgroundColor: pressed ? t.c.surface2 : 'transparent', borderTopWidth: i ? StyleSheet.hairlineWidth : 0, borderTopColor: t.c.hairline }}>
                          <View style={{ width: 36, alignItems: 'center' }}>
                            <SymbolView name="clock.arrow.circlepath" size={16} tintColor={t.c.textSecondary} style={{ width: 22, height: 22 }} />
                          </View>
                          <Text variant="body" numberOfLines={1} style={[{ flex: 1 }, /[؀-ۿ]/.test(r) ? { ...arabicStyle('small'), textAlign: 'left' } : null]}>
                            {r}
                          </Text>
                          <SymbolView name="arrow.up.left" size={13} tintColor={t.c.glyphQuiet} />
                        </View>
                      )}
                    </PressableScale>
                  ))}
                </View>
              ) : null}
              <Caption header style={{ paddingHorizontal: t.spacing.xl, marginBottom: t.spacing.md }}>
                Search for
              </Caption>
              <View style={{ paddingHorizontal: t.spacing.xl, gap: t.spacing.lg }}>
                {[
                  ['text.book.closed', 'A surah', 'Al-Kahf, kahf, yasin, or its number'],
                  ['number', 'An ayah', '2:255, or baqarah 255'],
                  ['book.pages', 'A page or juz', 'page 50, juz 30'],
                  ['character.book.closed', 'Words in Arabic', 'الرحمن, صبر, without the marks'],
                  ['magnifyingglass', 'Words in the meaning', 'mercy, patience, gardens'],
                ].map(([icon, title, hint]) => (
                  <View key={title} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
                    <SymbolView name={icon as SFSymbol} size={17} tintColor={t.c.textSecondary} style={{ width: 24, height: 24 }} />
                    <View style={{ flex: 1 }}>
                      <Text variant="body" style={{ fontWeight: '600' }}>
                        {title}
                      </Text>
                      <Text variant="footnote" color="textSecondary">
                        {hint}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          }
        />
      ) : mode === 'contents' ? (
        // With nothing typed: the contents, by surah, by juz, or the bookmarks.
        <>
          <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm }}>
            <SegmentedControl<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: 'surah', label: 'Surah' },
                { value: 'juz', label: 'Juz' },
                ...(bookmarks ? [{ value: 'bookmarks' as Tab, label: 'Bookmarks' }] : []),
              ]}
            />
          </View>
          {tab === 'surah' ? (
            <FlatList
              key="surah"
              data={SURAHS}
              keyExtractor={(x) => String(x.id)}
              renderItem={({ item }) => surahRow(item)}
              getItemLayout={(_, i) => ({ length: ROW, offset: ROW * i, index: i })}
              ref={surahList}
              onLayout={() => surahList.current?.scrollToIndex({ index: Math.max(0, currentSurahId - 1), viewPosition: 0.3, animated: false })}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={{ paddingBottom: t.spacing.xxxl * 2 }}
              initialNumToRender={14}
              windowSize={7}
            />
          ) : tab === 'juz' ? (
            <FlatList
              key="juz"
              data={JUZ}
              keyExtractor={(x) => String(x.juz)}
              renderItem={({ item }) => juzRow(item)}
              getItemLayout={(_, i) => ({ length: ROW, offset: ROW * i, index: i })}
              ref={juzList}
              onLayout={() => currentJuz && juzList.current?.scrollToIndex({ index: currentJuz - 1, viewPosition: 0.3, animated: false })}
              contentContainerStyle={{ paddingBottom: t.spacing.xxxl * 2 }}
            />
          ) : bookmarks && bookmarks.length ? (
            <FlatList
              key="bookmarks"
              data={bookmarks}
              keyExtractor={(b) => `${b.page ?? 0}:${b.surahId}:${b.ayah}:${b.createdAt}`}
              renderItem={({ item }) => bookmarkRow(item)}
              contentContainerStyle={{ paddingBottom: t.spacing.xxxl * 2 }}
            />
          ) : (
            <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingTop: t.spacing.xxl, paddingHorizontal: t.spacing.xl }}>
              <SymbolView name="bookmark" size={26} tintColor={t.c.glyphQuiet} />
              <Text variant="headline">No bookmarks yet</Text>
              <Text variant="subhead" color="textSecondary" style={{ textAlign: 'center' }}>
                Bookmark a page from the reader's menu, or hold an ayah.
              </Text>
            </View>
          )}
        </>
      ) : null}
      {mode === 'contents' || !q ? null : nothing ? (
        <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingTop: t.spacing.xxl, paddingHorizontal: t.spacing.xl }}>
          <SymbolView name={failed ? 'wifi.slash' : 'magnifyingglass'} size={26} tintColor={t.c.glyphQuiet} />
          <Text variant="headline" style={{ textAlign: 'center' }}>
            {failed ? 'Search needs a connection the first time' : 'Nothing found'}
          </Text>
          <Text variant="subhead" color="textSecondary" style={{ textAlign: 'center' }}>
            {failed ? 'Ayah search downloads the Quran once, then works offline.' : 'Try a surah name, a reference like 2:255, a page, or another word.'}
          </Text>
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(r) => (r.kind === 'jump' ? r.jump.key : r.kind === 'surah' ? `s${r.surah.id}` : `a${r.hit.key}`)}
          // Each group on the raised surface with rounded ends, hairlines between its rows.
          renderItem={({ item, index, section }) => (
            <View
              style={{
                marginHorizontal: t.spacing.lg,
                backgroundColor: t.c.surface1,
                overflow: 'hidden',
                borderTopLeftRadius: index === 0 ? t.radii.control : 0,
                borderTopRightRadius: index === 0 ? t.radii.control : 0,
                borderBottomLeftRadius: index === section.data.length - 1 ? t.radii.control : 0,
                borderBottomRightRadius: index === section.data.length - 1 ? t.radii.control : 0,
                borderCurve: 'continuous',
              }}
            >
              {row(item)}
            </View>
          )}
          ItemSeparatorComponent={() => (
            <View style={{ marginHorizontal: t.spacing.lg, backgroundColor: t.c.surface1 }}>
              <View style={{ height: StyleSheet.hairlineWidth, marginLeft: t.spacing.lg, backgroundColor: t.c.hairline }} />
            </View>
          )}
          renderSectionHeader={({ section }) => (
            <View style={{ backgroundColor: t.c.bg, paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.xl, paddingBottom: t.spacing.sm }}>
              <Text variant="headline" header>
                {section.title}
              </Text>
            </View>
          )}
          ListFooterComponent={
            searching ? (
              <View style={{ paddingVertical: t.spacing.xl }}>
                <ActivityIndicator color={t.c.textSecondary} />
              </View>
            ) : null
          }
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: t.spacing.xxxl * 2 }}
          initialNumToRender={16}
          windowSize={9}
        />
      )}
    </Sheet>
  );
});
