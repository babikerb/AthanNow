import { SymbolView } from 'expo-symbols';
import React from 'react';
import { Alert, ScrollView, type StyleProp, View, type ViewStyle } from 'react-native';

import { getSurah } from '../data/surahs';
import { SwipeList } from '../design/SwipeList';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { Bookmark, bookmarkColor, savedWhen } from '../hooks/useBookmarks';
import { Palette } from '../theme/colors';
import { space } from '../theme/theme';
import { juzForPage } from '../utils/mushaf';
import { Sheet } from './Sheet';
import { ScrollFade, useScrollFadeRoom } from '../design/ScrollFade';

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

const bookmarkKey = (b: Bookmark) => `${b.page ?? 0}:${b.surahId}:${b.ayah}`;

/**
 * Bookmarks as a list: each the ribbon in its colour, the page, its surah and juz and when it was
 * saved; tapped, it opens the page. Swiped left, it comes off, or is named.
 */
export function BookmarkList({ bookmarks, onOpen, onRemove, onRename }: { bookmarks: Bookmark[]; onOpen: (b: Bookmark) => void; onRemove: (b: Bookmark) => void; onRename?: (b: Bookmark, name: string) => void }) {
  const find = (key: string) => bookmarks.find((b) => bookmarkKey(b) === key);
  return (
    <SwipeList
      deleteLabel="Remove"
      rows={bookmarks.map((b) => {
        const when = savedWhen(b);
        const saved = when === 'Today' || when === 'Yesterday' ? when.toLowerCase() : when;
        return {
          key: bookmarkKey(b),
          title: bookmarkTitle(b),
          subtitle: `${bookmarkWhere(b)}, saved ${saved}`,
          icon: 'bookmark.fill' as const,
          iconColor: bookmarkColor(b),
          onPress: () => onOpen(b),
          more: onRename ? [{ label: b.name ? 'Rename' : 'Name', icon: 'pencil' as const, onPress: () => askBookmarkName(b, (name) => onRename(b, name)) }] : undefined,
        };
      })}
      onDelete={(key) => {
        const b = find(key);
        if (b) onRemove(b);
      }}
    />
  );
}

/** The glyph an empty list shows over its words: one size, one quiet colour, everywhere. */
export const EMPTY_GLYPH_SIZE = space.xxl + space.xs;

/** No bookmarks yet: the ribbon, and how to save one. */
export function NoBookmarks({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ alignItems: 'center', gap: t.spacing.sm }, style]}>
      <SymbolView name="bookmark.fill" size={EMPTY_GLYPH_SIZE} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
      <Text variant="headline">No bookmarks yet</Text>
      <Text variant="subhead" color="textSecondary" style={{ textAlign: 'center' }}>
        Tap the bookmark on a page to save your place.
      </Text>
    </View>
  );
}

/** Your bookmarks, most recent first, each opening its page. */
function BookmarkSheetBody({ visible, onClose, bookmarks, onSelect, onRemove, onRename }: BookmarkSheetProps) {
  const t = useTheme();
  const fadeRoom = useScrollFadeRoom();
  return (
    <Sheet visible={visible} onClose={onClose} title="Bookmarks" subtitle={bookmarks.length ? `${bookmarks.length} saved` : undefined}>
      {bookmarks.length === 0 ? (
        <NoBookmarks style={{ paddingTop: t.spacing.xxxl, paddingHorizontal: t.spacing.xxxl }} />
      ) : (
        <>
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.xl, paddingBottom: fadeRoom }}>
          <BookmarkList
            bookmarks={bookmarks}
            onOpen={(b) => {
              onClose();
              onSelect(b);
            }}
            onRemove={onRemove}
            onRename={onRename}
          />
        </ScrollView>
        <ScrollFade />
        </>
      )}
    </Sheet>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const BookmarkSheet = React.memo(BookmarkSheetBody);
