import { Button as MenuButton } from '@expo/ui/swift-ui';
import { SymbolView } from 'expo-symbols';
import React from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { getSurah } from '../data/surahs';
import { ListGroup } from '../design/List';
import { PressableScale } from '../design/PressableScale';
import { SwipeToDelete } from '../design/SwipeToDelete';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { Bookmark, bookmarkColor, savedWhen } from '../hooks/useBookmarks';
import { Palette } from '../theme/colors';
import { space, TOUCH_TARGET } from '../theme/theme';
import { juzForPage } from '../utils/mushaf';
import { NativeMenu } from './NativeMenu';
import { Sheet } from './Sheet';

interface BookmarkSheetProps {
  visible: boolean;
  onClose: () => void;
  bookmarks: Bookmark[];
  onSelect: (bookmark: Bookmark) => void;
  onRemove: (bookmark: Bookmark) => void;
  onRename?: (bookmark: Bookmark, name: string) => void;
  /** Unused: the sheet is in the app's colours, as every sheet. Kept for the older reader. */
  palette?: Palette;
}

/** A bookmark's title: its name, else where it is: "Page 7", or the surah for an older save without a page. */
export function bookmarkTitle(b: Bookmark): string {
  if (b.name) return b.name;
  return b.page ? `Page ${b.page}` : `${getSurah(b.surahId)?.transliteration ?? b.surahName} ${b.surahId}:${b.ayah}`;
}

/** What's on a bookmarked page: its surah (where the page begins) and juz; a named one, its page first. */
function bookmarkWhere(b: Bookmark): string {
  const name = getSurah(b.surahId)?.transliteration ?? b.surahName;
  if (!b.page) return name;
  return b.name ? `Page ${b.page}, ${name}` : `${name}, Juz ${juzForPage(b.page)}`;
}

/** The system's own prompt for a bookmark's name, filled with the one it has. */
export function askBookmarkName(b: Bookmark, onName: (name: string) => void) {
  Alert.prompt(
    b.name ? 'Rename bookmark' : 'Name bookmark',
    b.page ? `Page ${b.page}` : undefined,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Save', isPreferred: true, onPress: (text?: string) => onName((text ?? '').slice(0, 60)) },
    ],
    'plain-text',
    b.name ?? '',
  );
}

/**
 * One bookmark, as a list row: the ribbon, the page, its surah and juz and when it was saved; tapped,
 * it opens the page. Swiped left, it comes off; at the right, a menu to name it or take it off.
 */
export function BookmarkRow({ bookmark: b, onOpen, onRemove, onRename }: { bookmark: Bookmark; onOpen: () => void; onRemove: () => void; onRename?: (name: string) => void }) {
  const t = useTheme();
  const when = savedWhen(b);
  const saved = when === 'Today' || when === 'Yesterday' ? when.toLowerCase() : when;
  const title = bookmarkTitle(b);
  return (
    <SwipeToDelete onDelete={onRemove} label="Remove">
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <PressableScale scaleTo={1} haptic="select" onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${title}, ${bookmarkWhere(b)}, saved ${saved}`} accessibilityHint="Opens the page" style={{ flex: 1 }}>
        {({ pressed }) => (
          <View style={{ minHeight: TOUCH_TARGET + space.sm, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingLeft: t.spacing.lg, paddingVertical: space.sm, backgroundColor: pressed ? t.c.surface2 : 'transparent' }}>
            <SymbolView name="bookmark.fill" size={17} tintColor={bookmarkColor(b)} style={{ width: space.xxl, height: space.xxl }} />
            <View style={{ flex: 1 }}>
              <Text variant="body" numberOfLines={1}>
                {title}
              </Text>
              <Text variant="footnote" color="textSecondary" numberOfLines={1}>
                {`${bookmarkWhere(b)}, saved ${saved}`}
              </Text>
            </View>
          </View>
        )}
      </PressableScale>
      <NativeMenu width={TOUCH_TARGET} height={TOUCH_TARGET} colorScheme={t.scheme} items={
          <>
            {onRename ? <MenuButton label={b.name ? 'Rename' : 'Name'} systemImage="pencil" onPress={() => askBookmarkName(b, onRename)} /> : null}
            <MenuButton label="Remove bookmark" systemImage="bookmark.slash" role="destructive" onPress={onRemove} />
          </>
        } style={{ marginRight: space.xs }}>
        <View style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={`More for ${title}`}>
          <SymbolView name="ellipsis" size={17} weight="semibold" tintColor={t.c.glyphQuiet} style={{ width: space.xl, height: space.xl }} />
        </View>
      </NativeMenu>
    </View>
    </SwipeToDelete>
  );
}

/** Your bookmarks, most recent first, each opening its page. */
export function BookmarkSheet({ visible, onClose, bookmarks, onSelect, onRemove, onRename }: BookmarkSheetProps) {
  const t = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title="Bookmarks" subtitle={bookmarks.length ? `${bookmarks.length} saved` : undefined}>
      {bookmarks.length === 0 ? (
        <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingTop: t.spacing.xxxl, paddingHorizontal: t.spacing.xxxl }}>
          <SymbolView name="bookmark" size={28} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
          <Text variant="headline">No bookmarks yet</Text>
          <Text variant="subhead" color="textSecondary" style={{ textAlign: 'center' }}>
            Tap the bookmark on a page to save your place.
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.huge }}>
          <ListGroup dividerInset={t.spacing.lg + space.xxl + t.spacing.md}>
            {bookmarks.map((b) => (
              <BookmarkRow
                key={`${b.page ?? 0}:${b.surahId}:${b.ayah}`}
                bookmark={b}
                onOpen={() => {
                  onClose();
                  onSelect(b);
                }}
                onRemove={() => onRemove(b)}
                onRename={onRename ? (name) => onRename(b, name) : undefined}
              />
            ))}
          </ListGroup>
        </ScrollView>
      )}
    </Sheet>
  );
}
