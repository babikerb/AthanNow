import { SymbolView } from 'expo-symbols';
import type { ReaderView } from 'quran-reader';
import React from 'react';
import { ScrollView, View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { ListGroup, ListRow, SectionHeader } from '../../design/List';
import { smooth } from '../../design/motion';
import { Swatch } from '../../design/Swatch';
import { useTheme } from '../../design/theme';
import { Toggle } from '../../design/Toggle';
import { PAGE_PALETTES, type Display, type PageColour } from '../../quran/display';
import { TAJWEED_RULES } from '../../quran/tajweed';
import { palette, radius, space } from '../../theme/theme';
import { Sheet } from '../Sheet';

const LAYOUTS: { id: ReaderView; name: string; icon: SFSymbol }[] = [
  { id: 'mushaf', name: 'Page', icon: 'book.fill' },
  { id: 'translation', name: 'Ayah by ayah', icon: 'text.alignleft' },
  { id: 'words', name: 'Word by word', icon: 'character.book.closed.fill' },
];
export const PAGE_COLOURS: { id: PageColour; name: string }[] = [
  { id: 'system', name: 'App' },
  { id: 'white', name: 'White' },
  { id: 'cream', name: 'Cream' },
  { id: 'charcoal', name: 'Charcoal' },
  { id: 'midnight', name: 'Midnight' },
];

/**
 * The reader's settings, made as the Settings screen is: icon tiles on grouped cards under small
 * headers. It opens at half height, the page still in view above it, so a page colour or layout shows
 * as it's chosen.
 */
function ReaderSettingsSheetBody({
  open,
  onClose,
  display,
  bookmarked,
  onBookmark,
  onBookmarks,
}: {
  open: boolean;
  onClose: () => void;
  display: Display;
  /** This page is bookmarked. */
  bookmarked?: boolean;
  /** Bookmarks this page, or removes its bookmark. */
  onBookmark?: () => void;
  /** Opens the list of bookmarks (once this sheet has gone). */
  onBookmarks?: () => void;
}) {
  const t = useTheme();
  // The guide's colours as the page draws them: the light palette or the dark one.
  const pageDark = display.pageColor === 'system' ? t.scheme === 'dark' : PAGE_PALETTES[display.pageColor].dark;
  const set = (patch: Parameters<Display['set']>[0]) => {
    smooth();
    display.set(patch);
  };
  // Dividers start under the titles, past the icon tiles.
  const inset = t.spacing.lg + space.xxxl - space.xxs + t.spacing.md;
  return (
    <Sheet visible={open} onClose={onClose} title="Reading settings">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.huge }}>
        {/* The page's colour, shown as itself. Only the mushaf's page changes. */}
        <ListGroup>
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
          <ListRow icon="sun.max.fill" tile={palette.tiles.amber} title="Keep the screen on" accessory={<Toggle label="Keep the screen on while reading" value={display.keepAwake} onValueChange={(v) => display.set({ keepAwake: v })} />} />
          <ListRow icon="iphone.radiowaves.left.and.right" tile={palette.tiles.red} title="Vibrate on mistakes" accessory={<Toggle label="Vibrate on mistakes" value={display.mistakeHaptics} onValueChange={(v) => display.set({ mistakeHaptics: v })} />} />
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
                    <View style={{ width: space.md, height: space.md, borderRadius: radius.pill, overflow: 'hidden', flexDirection: 'row' }}>
                      {r.shades.map((s) => (
                        <View key={s.light} style={{ flex: 1, backgroundColor: pageDark ? s.dark : s.light }} />
                      ))}
                    </View>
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
    </Sheet>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const ReaderSettingsSheet = React.memo(ReaderSettingsSheetBody);
