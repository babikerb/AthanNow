import { QuranSearch } from 'quran-reader';
import React from 'react';
import { Modal } from 'react-native';

import { useTheme } from '../design/theme';
import type { Bookmark } from '../hooks/useBookmarks';
import type { Palette } from '../theme/colors';
import { useQuranSearch } from './quran/useQuranSearch';

interface SurahPickerSheetProps {
  /** Only search is shown here now: the contents are the reader title's menu (ContentsItems). */
  mode: 'contents' | 'search';
  visible: boolean;
  /** Put in the search field as it opens (what was typed on the Quran tab). */
  initialQuery?: string;
  onClose: () => void;
  currentSurahId: number;
  onSelect: (surahId: number) => void;
  /** Jump to a specific "surah:ayah" reference (e.g. "2:286"). */
  onSelectVerse?: (verseKey: string) => void;
  /** Jump to a 1-based mushaf page number. */
  onSelectPage?: (page: number) => void;
  currentPage?: number;
  bookmarks?: Bookmark[];
  onSelectBookmark?: (b: Bookmark) => void;
  /** @deprecated The sheet follows the app's colours. */
  palette?: Palette;
}

/**
 * Search: the system's own card sheet, holding iOS's search (a large title, the search bar active as it
 * opens, the results in a plain native list). Type a surah (any spelling: "baqara", "yasin", "kahf"), a
 * reference ("2:255", "2 255", "baqarah 255"), a page ("page 50", or any number past 114), a juz
 * ("juz 30"), or words, in English ("mercy", "patience") or Arabic. Results come as quick jumps, then
 * surahs, then ayahs.
 */
export const SurahPickerSheet = React.memo(function SurahPickerSheet({ visible, initialQuery, onClose, currentSurahId, onSelect, onSelectVerse, onSelectPage }: SurahPickerSheetProps) {
  const t = useTheme();
  const { put, content, setQuery, select, clearRecent } = useQuranSearch({ active: visible, initialQuery, onClose, currentSurahId, onSelect, onSelectVerse, onSelectPage });

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <QuranSearch
        content={content}
        placeholder="Ayah, surah, word"
        query={put.text}
        queryNonce={put.nonce}
        colors={{ bg: t.c.bg, text: t.c.text, secondary: t.c.textSecondary, accent: t.c.accentText }}
        dark={t.scheme === 'dark'}
        onQuery={setQuery}
        onSelect={select}
        onClear={clearRecent}
        onClose={onClose}
      />
    </Modal>
  );
});
