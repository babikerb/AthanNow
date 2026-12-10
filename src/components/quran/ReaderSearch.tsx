import { QuranSearch } from 'quran-reader';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../design/theme';
import { useQuranSearch, type QuranSearchOptions } from './useQuranSearch';

/** Where the search button is on screen, so the field can grow out of it. */
export type SearchOrigin = { x: number; y: number; width: number; height: number };

/**
 * Search in the reader, over the page rather than in a sheet, drawn and animated by SwiftUI
 * (`QuranSearchView` in its overlay mode): the round search button stretches into a field across its
 * row, rises to the top where the title was with the keyboard, and the results show under it in the
 * system's own list on a rounded panel, as the contents and reciters menus are. The results are
 * worked out here (`useQuranSearch`).
 */
export function ReaderSearch({
  origin,
  sideInset = 0,
  ...options
}: Omit<QuranSearchOptions, 'active'> & { origin: SearchOrigin | null; sideInset?: number }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { put, content, setQuery, select, clearRecent } = useQuranSearch({ ...options, active: origin != null });
  if (!origin) return null;
  return (
    <QuranSearch
      style={StyleSheet.absoluteFill}
      overlay={{ origin, topInset: insets.top, bottomInset: insets.bottom, sideInset: Math.max(sideInset, t.spacing.md) }}
      content={content}
      placeholder="Ayah, surah, word"
      query={put.text}
      queryNonce={put.nonce}
      colors={{ bg: t.c.bg, text: t.c.text, secondary: t.c.textSecondary, accent: t.c.accentText }}
      dark={t.scheme === 'dark'}
      onQuery={setQuery}
      onSelect={select}
      onClear={clearRecent}
      onClose={options.onClose}
    />
  );
}
