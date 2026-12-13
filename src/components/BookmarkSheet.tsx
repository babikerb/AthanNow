import { Button as MenuButton } from '@expo/ui/swift-ui';
import { SymbolView } from 'expo-symbols';
import React from 'react';
import { ScrollView, View } from 'react-native';

import { getSurah } from '../data/surahs';
import { ListGroup } from '../design/List';
import { PressableScale } from '../design/PressableScale';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { Bookmark, bookmarkColor, savedWhen } from '../hooks/useBookmarks';
import { Palette } from '../theme/colors';
import { space, TOUCH_TARGET } from '../theme/theme';
import { NativeMenu } from './NativeMenu';
import { Sheet } from './Sheet';

interface BookmarkSheetProps {
  visible: boolean;
  onClose: () => void;
  bookmarks: Bookmark[];
  onSelect: (bookmark: Bookmark) => void;
  onRemove: (bookmark: Bookmark) => void;
  /** Unused: the sheet is in the app's colours, as every sheet. Kept for the older reader. */
  palette?: Palette;
}

/** Where a bookmark is, as the app writes an ayah: "Al-Baqarah 2:38". */
export function bookmarkTitle(b: Bookmark): string {
  return `${getSurah(b.surahId)?.transliteration ?? b.surahName} ${b.surahId}:${b.ayah}`;
}

/**
 * One bookmark, as a list row: the ribbon, the ayah, its page and when it was saved; tapped, it opens
 * on the ayah. At the right, a menu to take it off.
 */
export function BookmarkRow({ bookmark: b, onOpen, onRemove }: { bookmark: Bookmark; onOpen: () => void; onRemove: () => void }) {
  const t = useTheme();
  const when = savedWhen(b);
  const saved = when === 'Today' || when === 'Yesterday' ? when.toLowerCase() : when;
  const title = bookmarkTitle(b);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <PressableScale scaleTo={1} haptic="select" onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${title}, page ${b.page ?? ''}, saved ${saved}`} accessibilityHint="Opens it on its page" style={{ flex: 1 }}>
        {({ pressed }) => (
          <View style={{ minHeight: TOUCH_TARGET + space.sm, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingLeft: t.spacing.lg, paddingVertical: space.sm, backgroundColor: pressed ? t.c.surface2 : 'transparent' }}>
            <SymbolView name="bookmark.fill" size={17} tintColor={bookmarkColor(b)} style={{ width: space.xxl, height: space.xxl }} />
            <View style={{ flex: 1 }}>
              <Text variant="body" numberOfLines={1}>
                {title}
              </Text>
              <Text variant="footnote" color="textSecondary" numberOfLines={1}>
                {b.page ? `Page ${b.page}, saved ${saved}` : `Saved ${saved}`}
              </Text>
            </View>
          </View>
        )}
      </PressableScale>
      <NativeMenu width={TOUCH_TARGET} height={TOUCH_TARGET} colorScheme={t.scheme} items={<MenuButton label="Remove bookmark" systemImage="bookmark.slash" role="destructive" onPress={onRemove} />} style={{ marginRight: space.xs }}>
        <View style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={`More for ${title}`}>
          <SymbolView name="ellipsis" size={17} weight="semibold" tintColor={t.c.glyphQuiet} style={{ width: space.xl, height: space.xl }} />
        </View>
      </NativeMenu>
    </View>
  );
}

/** Your bookmarks, most recent first, each opening on its ayah. */
export function BookmarkSheet({ visible, onClose, bookmarks, onSelect, onRemove }: BookmarkSheetProps) {
  const t = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title="Bookmarks" subtitle={bookmarks.length ? `${bookmarks.length} saved` : undefined}>
      {bookmarks.length === 0 ? (
        <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingTop: t.spacing.xxxl, paddingHorizontal: t.spacing.xxxl }}>
          <SymbolView name="bookmark" size={28} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
          <Text variant="headline">No bookmarks yet</Text>
          <Text variant="subhead" color="textSecondary" style={{ textAlign: 'center' }}>
            Tap the bookmark on a page, or hold an ayah, to save your place.
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.huge }}>
          <ListGroup dividerInset={t.spacing.lg + space.xxl + t.spacing.md}>
            {bookmarks.map((b) => (
              <BookmarkRow
                key={`${b.surahId}:${b.ayah}`}
                bookmark={b}
                onOpen={() => {
                  onClose();
                  onSelect(b);
                }}
                onRemove={() => onRemove(b)}
              />
            ))}
          </ListGroup>
        </ScrollView>
      )}
    </Sheet>
  );
}
