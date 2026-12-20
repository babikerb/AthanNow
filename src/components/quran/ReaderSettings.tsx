import { SymbolView } from 'expo-symbols';
import { QuranReader, type ReaderView } from 'quran-reader';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SFSymbol } from 'sf-symbols-typescript';

import { ListGroup, ListRow, SectionHeader } from '../../design/List';
import { smooth } from '../../design/motion';
import { Swatch } from '../../design/Swatch';
import { useTheme } from '../../design/theme';
import { Toggle } from '../../design/Toggle';
import { PAGE_PALETTES, type Display, type PageColour } from '../../quran/display';
import { TAJWEED_RULES } from '../../quran/tajweed';
import { palette, radius, space } from '../../theme/theme';
import { SheetHeader } from '../Sheet';

const LAYOUTS: { id: ReaderView; name: string; icon: SFSymbol }[] = [
  { id: 'mushaf', name: 'Page', icon: 'book.fill' },
  { id: 'translation', name: 'Ayah by ayah', icon: 'text.alignleft' },
  { id: 'words', name: 'Word by word', icon: 'character.book.closed.fill' },
];
export const PAGE_COLOURS: { id: PageColour; name: string }[] = [
  { id: 'system', name: 'System' },
  { id: 'white', name: 'White' },
  { id: 'cream', name: 'Cream' },
  { id: 'charcoal', name: 'Charcoal' },
  { id: 'midnight', name: 'Midnight' },
];

/** The page at the top: its opening lines, as tall as three of them need. */
const PREVIEW_HEIGHT = 136;
const FADE_MS = 160;
const nothing = () => {};

/**
 * The reader's settings, a page of their own over the reader (as the memory test is), made as the
 * Settings screen is. The page being read is at the top, in miniature, so a colour or tajweed shows on it
 * as it's chosen; the way back is at the left.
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
}) {
  const t = useTheme();
  // The guide's colours as the page draws them: the light palette or the dark one.
  const pageDark = display.pageColor === 'system' ? t.scheme === 'dark' : PAGE_PALETTES[display.pageColor].dark;
  const set = (patch: Parameters<Display['set']>[0]) => {
    smooth();
    display.set(patch);
  };
  const insets = useSafeAreaInsets();
  // In and out through the app's own ground: it fades over the reader, the settings are there under it,
  // and it fades away (the glass buttons themselves never fade).
  const [shown, setShown] = useState(false);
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
        requestAnimationFrame(() => fade(0, () => setUp(false)));
      });
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!up) return null;
  // Dividers start under the titles, past the icon tiles.
  const inset = t.spacing.lg + space.xxxl - space.xxs + t.spacing.md;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 30 }]} accessibilityViewIsModal>
    {shown ? (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <SheetHeader title="Reading settings" onBack={onClose} backLabel="Back to the page" top={insets.top + t.spacing.sm} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.xs, paddingBottom: insets.bottom + t.spacing.xxl }}>
        {/* The page itself, as it will look, then its colour. Only the mushaf's page changes. */}
        <ListGroup>
          <View pointerEvents="none" accessibilityElementsHidden style={{ height: PREVIEW_HEIGHT, backgroundColor: colors.bg, overflow: 'hidden' }}>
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
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: t.spacing.lg, paddingVertical: t.spacing.lg, paddingHorizontal: t.spacing.sm }}>
            {PAGE_COLOURS.map((c) => (
              <View key={c.id} style={{ width: '33%', flexDirection: 'row' }}>
                <Swatch
                  name={c.name}
                  fill={c.id === 'system' ? t.c.bg : PAGE_PALETTES[c.id].bg}
                  ink={c.id === 'system' ? t.c.text : PAGE_PALETTES[c.id].text}
                  chosen={display.pageColor === c.id}
                  onChoose={() => display.set({ pageColor: c.id })}
                />
              </View>
            ))}
          </View>
        </ListGroup>

        <SectionHeader title="Layout" />
        <ListGroup dividerInset={inset}>
          {LAYOUTS.map((l) => {
            const chosen = display.view === l.id;
            return (
              <ListRow
                key={l.id}
                icon={l.icon}
                tile={palette.tiles.green}
                title={l.name}
                selected={chosen}
                accessory={chosen ? <SymbolView name="checkmark" size={16} weight="semibold" tintColor={t.c.accentText} /> : <></>}
                onPress={() => !chosen && set({ view: l.id })}
              />
            );
          })}
          {display.view === 'words' ? (
            <ListRow icon="textformat.abc" tile={palette.tiles.grey} title="Transliteration" accessory={<Toggle label="Transliteration" value={display.translit} onValueChange={(v) => display.set({ translit: v })} />} />
          ) : null}
        </ListGroup>

        <SectionHeader title="Reading" />
        <ListGroup dividerInset={inset}>
          <ListRow icon="paintpalette.fill" tile={palette.tiles.violet} title="Tajweed colours" accessory={<Toggle label="Tajweed colours" value={display.tajweed} onValueChange={(v) => set({ tajweed: v })} />} />
          <ListRow icon="sun.max.fill" tile={palette.tiles.amber} title="Keep screen on" accessory={<Toggle label="Keep the screen on while reading" value={display.keepAwake} onValueChange={(v) => display.set({ keepAwake: v })} />} />
          <ListRow icon="iphone.radiowaves.left.and.right" tile={palette.tiles.red} title="Mistake vibration" accessory={<Toggle label="Vibrate on mistakes" value={display.mistakeHaptics} onValueChange={(v) => display.set({ mistakeHaptics: v })} />} />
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
                tile={palette.tiles.red}
                title={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
                destructive={bookmarked}
                accessory={<></>}
                onPress={onBookmark}
              />
              {onBookmarks ? <ListRow icon="books.vertical.fill" tile={palette.tiles.blue} title="All bookmarks" onPress={onBookmarks} /> : null}
            </ListGroup>
          </>
        ) : null}
      </ScrollView>
    </View>
    ) : null}
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: cover }]} />
    </View>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const ReaderSettings = React.memo(ReaderSettingsBody);
