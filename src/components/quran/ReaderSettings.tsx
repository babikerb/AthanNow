import { SymbolView } from 'expo-symbols';
import { QuranReader, type ReaderView } from 'quran-reader';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SFSymbol } from 'sf-symbols-typescript';

import { ListGroup, ListRow, SectionHeader } from '../../design/List';
import { smooth } from '../../design/motion';
import { ScreenHeader, useHeaderScroll } from '../../design/ScreenHeader';
import { useTheme } from '../../design/theme';
import { Toggle } from '../../design/Toggle';
import { PAGE_PALETTES, type Display } from '../../quran/display';
import { TAJWEED_RULES } from '../../quran/tajweed';
import { radius, space } from '../../theme/theme';
import { Sheet } from '../Sheet';
import { PageColourPicker } from './PageColourPicker';

const LAYOUTS: { id: ReaderView; name: string; icon: SFSymbol }[] = [
  { id: 'mushaf', name: 'Page', icon: 'book.fill' },
  { id: 'translation', name: 'Ayah by ayah', icon: 'text.alignleft' },
  { id: 'words', name: 'Word by word', icon: 'character.book.closed.fill' },
];

/** The page at the top: its first three lines, the box as tall as they need at its width (the reader
 *  spaces a line about twice the page's text size, which is its width over 21.2 ems; 10 above). */
const previewHeight = (width: number) => Math.round(10 + 3 * ((width - 28) / 21.2) * 2);
const FADE_MS = 160;
const nothing = () => {};

/**
 * The reader's settings, a page of their own over the reader (as the memory test is), made as the
 * Settings screen is: its header (the title at the left, the way back as a round glass button at the
 * right, where the settings button was), its gutters, groups under headers, rows led by their quiet
 * glyphs, a choice shown as its value and made in a sheet. The page being read is at the top, in
 * miniature, so a colour or tajweed shows on it as it's chosen.
 */
function ReaderSettingsBody({
  open,
  onClose,
  display,
  page,
  colors,
  bookmarked,
  onBookmark,
  onBookmarks,
  onClosed,
}: {
  open: boolean;
  onClose: () => void;
  display: Display;
  /** The page being read, shown at the top in its colours. */
  page: number;
  colors: { bg: string; text: string; accent: string; recited: string };
  /** This page is bookmarked. */
  bookmarked?: boolean;
  /** Bookmarks this page, or removes its bookmark. */
  onBookmark?: () => void;
  /** Opens the list of bookmarks (once these settings have gone). */
  onBookmarks?: () => void;
  /** Once it has faded away entirely. */
  onClosed?: () => void;
}) {
  const t = useTheme();
  // The guide's colours as the page draws them: the light palette or the dark one.
  const pageDark = display.pageColor === 'system' ? t.scheme === 'dark' : PAGE_PALETTES[display.pageColor].dark;
  const set = (patch: Parameters<Display['set']>[0]) => {
    smooth();
    display.set(patch);
  };
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // The Settings screen's gutters: 16 on the narrowest phones, 20 otherwise.
  const gutter = width <= 375 ? t.spacing.lg : t.spacing.xl;
  const header = useHeaderScroll();
  const [layoutOpen, setLayoutOpen] = useState(false);
  const layout = LAYOUTS.find((l) => l.id === display.view) ?? LAYOUTS[0];
  const check = <SymbolView name="checkmark" size={space.lg} weight="semibold" tintColor={t.c.accentText} />;
  // In and out through the app's own ground: it fades over the reader, the settings are there under it,
  // and it fades away (the glass buttons themselves never fade).
  const [shown, setShown] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(0);
  const [up, setUp] = useState(false);
  const cover = useRef(new Animated.Value(0)).current;
  const fade = useCallback(
    (toValue: number, then?: () => void) =>
      Animated.timing(cover, { toValue, duration: t.reduceMotion ? 0 : FADE_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(({ finished }) => finished && then?.()),
    [cover, t.reduceMotion],
  );
  useEffect(() => {
    if (open) {
      setUp(true);
      // A frame for the cover to be there before it fades in.
      requestAnimationFrame(() =>
        fade(1, () => {
          setShown(true);
          requestAnimationFrame(() => fade(0));
        }),
      );
    } else if (up) {
      fade(1, () => {
        setShown(false);
        requestAnimationFrame(() =>
          fade(0, () => {
            setUp(false);
            onClosed?.();
          }),
        );
      });
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!up) return null;
  // Dividers start under the titles, past the glyphs, as in Settings.
  const inset = t.spacing.lg + space.xxl + t.spacing.md;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 30 }]} accessibilityViewIsModal onAccessibilityEscape={onClose}>
    {shown ? (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <ScreenHeader title="Reading settings" actions={[{ icon: 'xmark', label: 'Back to the page', onPress: onClose }]} scrolled={header.scrolled} />
      <Animated.ScrollView
        style={{ flex: 1 }}
        onScroll={header.onScroll}
        scrollEventThrottle={16}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: insets.bottom + t.spacing.xl }}
      >
        {/* The page itself, as it will look, then its colour. Only the mushaf's page changes. */}
        <SectionHeader title="Page" />
        <ListGroup>
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            onLayout={(e) => setPreviewWidth(Math.round(e.nativeEvent.layout.width))}
            style={{ height: previewWidth ? previewHeight(previewWidth) + t.spacing.md : 0, backgroundColor: colors.bg, overflow: 'hidden' }}
          >
            <QuranReader
              preview
              style={{ flex: 1 }}
              page={page}
              pageNonce={page}
              dark={pageDark}
              follow={false}
              topInset={0}
              bottomInset={0}
              surahTitles={[]}
              bookmarkedPages={[]}
              tajweed={display.tajweed}
              backgroundHex={colors.bg}
              inkHex={colors.text}
              accentHex={colors.accent}
              recitedHex={colors.recited}
              onPageChange={nothing}
              onTap={nothing}
              onAction={nothing}
            />
          </View>
          <PageColourPicker display={display} />
        </ListGroup>

        <SectionHeader title="Reading" />
        <ListGroup dividerInset={inset}>
          <ListRow icon={layout.icon} title="Layout" value={layout.name} onPress={() => setLayoutOpen(true)} />
          {display.view === 'words' ? (
            <ListRow icon="textformat.abc" title="Transliteration" accessory={<Toggle label="Transliteration" value={display.translit} onValueChange={(v) => display.set({ translit: v })} />} />
          ) : null}
          <ListRow icon="paintpalette.fill" title="Tajweed colours" accessory={<Toggle label="Tajweed colours" value={display.tajweed} onValueChange={(v) => set({ tajweed: v })} />} />
          <ListRow icon="sun.max.fill" title="Keep screen on" accessory={<Toggle label="Keep the screen on while reading" value={display.keepAwake} onValueChange={(v) => display.set({ keepAwake: v })} />} />
          <ListRow icon="iphone.radiowaves.left.and.right" title="Mistake vibration" accessory={<Toggle label="Vibrate on mistakes" value={display.mistakeHaptics} onValueChange={(v) => display.set({ mistakeHaptics: v })} />} />
        </ListGroup>

        {/* With the colours on, what each means, in a few words. */}
        {display.tajweed ? (
          <>
            <SectionHeader title="What the colours mean" />
            <ListGroup dividerInset={t.spacing.lg + space.md + t.spacing.md}>
              {TAJWEED_RULES.map((r) => (
                <ListRow
                  key={r.name}
                  leading={
                    <View style={{ width: space.md, height: space.md, borderRadius: radius.pill, backgroundColor: pageDark ? r.dark : r.light }} />
                  }
                  title={r.name}
                  subtitle={r.meaning}
                />
              ))}
            </ListGroup>
          </>
        ) : null}

        {onBookmark ? (
          <>
            <SectionHeader title="Bookmarks" />
            <ListGroup dividerInset={inset}>
              <ListRow
                icon={bookmarked ? 'bookmark.slash.fill' : 'bookmark.fill'}
                title={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
                destructive={bookmarked}
                accessory={<></>}
                onPress={onBookmark}
              />
              {onBookmarks ? <ListRow icon="books.vertical.fill" title="All bookmarks" onPress={onBookmarks} /> : null}
            </ListGroup>
          </>
        ) : null}
      </Animated.ScrollView>
      {/* The layouts, as Settings makes a choice: in a sheet, the chosen one ticked; it closes on a choice. */}
      <Sheet visible={layoutOpen} onClose={() => setLayoutOpen(false)} title="Layout" size="fit">
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: insets.bottom + t.spacing.xl }}>
          <ListGroup dividerInset={inset}>
            {LAYOUTS.map((l) => {
              const chosen = display.view === l.id;
              return (
                <ListRow
                  key={l.id}
                  icon={l.icon}
                  title={l.name}
                  selected={chosen}
                  accessory={chosen ? check : undefined}
                  onPress={() => {
                    if (!chosen) set({ view: l.id });
                    setLayoutOpen(false);
                  }}
                />
              );
            })}
          </ListGroup>
        </ScrollView>
      </Sheet>
    </View>
    ) : null}
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: cover }]} />
    </View>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const ReaderSettings = React.memo(ReaderSettingsBody);
