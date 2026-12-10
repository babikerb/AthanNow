import { Button, Menu, Picker, Section, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import React from 'react';

import { SURAHS } from '../../data/surahs';
import type { Bookmark } from '../../hooks/useBookmarks';
import { JUZ_START } from '../../utils/mushaf';

/**
 * The contents as the system's own pull-down menu, as the reciters are: the juz and the bookmarks in
 * menus of their own at the top, then every surah, the one being read ticked. Choosing one goes there.
 */
export function ContentsItems({
  currentSurahId,
  currentPage,
  bookmarks,
  onSelect,
  onSelectPage,
  onSelectBookmark,
}: {
  currentSurahId: number;
  currentPage: number;
  bookmarks?: Bookmark[];
  onSelect: (surahId: number) => void;
  onSelectPage: (page: number) => void;
  onSelectBookmark?: (b: Bookmark) => void;
}) {
  const juz = JUZ_START.filter((p) => p <= currentPage).length;
  return (
    <>
      <Section>
        <Menu label="Juz" systemImage="square.stack">
          <Picker selection={juz} onSelectionChange={(j: number) => j !== juz && onSelectPage(JUZ_START[j - 1])} modifiers={[pickerStyle('inline')]}>
            {JUZ_START.map((page, i) => (
              <SwiftText key={i} modifiers={[tag(i + 1)]}>
                {`Juz ${i + 1}, page ${page}`}
              </SwiftText>
            ))}
          </Picker>
        </Menu>
        {bookmarks && bookmarks.length && onSelectBookmark ? (
          <Menu label="Bookmarks" systemImage="bookmark">
            {bookmarks.map((b) => (
              <Button
                key={`${b.page ?? 0}:${b.surahId}:${b.ayah}:${b.createdAt}`}
                label={b.page ? `${b.surahName}, page ${b.page}` : `${b.surahName}, ayah ${b.ayah}`}
                systemImage="bookmark.fill"
                onPress={() => onSelectBookmark(b)}
              />
            ))}
          </Menu>
        ) : null}
      </Section>
      <Section title="Surah">
        <Picker selection={currentSurahId} onSelectionChange={(id: number) => id !== currentSurahId && onSelect(id)} modifiers={[pickerStyle('inline')]}>
          {SURAHS.map((s) => (
            <SwiftText key={s.id} modifiers={[tag(s.id)]}>
              {`${s.id}. ${s.transliteration}`}
            </SwiftText>
          ))}
        </Picker>
      </Section>
    </>
  );
}
