import { useIsFocused } from '@react-navigation/native';
import { QuranSearch } from 'quran-reader';
import React from 'react';
import { View } from 'react-native';

import { useQuranSearch } from '../components/quran/useQuranSearch';
import { useTheme } from '../design/theme';
import { navigateToTab } from '../navigation/navigationRef';
import { requestOpenInQuran } from '../navigation/openAyah';

/**
 * The Search tab: the whole Quran's search, set apart at the tab bar's end as iOS sets Search apart.
 * The field is active as the tab opens (the keyboard up), recent searches under it before anything is
 * typed; a surah, an ayah or a page picked opens in the Quran tab.
 */
export default function SearchScreen() {
  const t = useTheme();
  const focused = useIsFocused();
  const open = (to: Parameters<typeof requestOpenInQuran>[0]) => {
    requestOpenInQuran(to);
    navigateToTab('Quran');
  };
  const { put, content, setQuery, select, clearRecent } = useQuranSearch({
    active: focused,
    onClose: () => {},
    currentSurahId: 0,
    onSelect: (surah) => open({ surah }),
    onSelectVerse: (verse) => open({ verse }),
    onSelectPage: (page) => open({ page }),
  });

  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      {focused ? (
        <QuranSearch
          content={content}
          placeholder="Ayah, surah, word"
          query={put.text}
          queryNonce={put.nonce}
          colors={{ bg: t.c.bg, text: t.c.text, secondary: t.c.textSecondary, accent: t.c.accentText }}
          dark={t.scheme === 'dark'}
          closable={false}
          onQuery={setQuery}
          onSelect={select}
          onClear={clearRecent}
          onClose={() => {}}
        />
      ) : null}
    </View>
  );
}
