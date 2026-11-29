import { SymbolView } from 'expo-symbols';
import { ayahImageFile, ayahText } from 'quran-reader';
import React, { useMemo } from 'react';
import { ActionSheetIOS, Share, StyleSheet, Text as RNText, View } from 'react-native';

import { getSurah } from '../../data/surahs';
import { Button } from '../../design/Button';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { TOUCH_TARGET } from '../../design/IconButton';
import { arabicStyle, radius } from '../../theme/theme';
import { Caption, Card } from '../../design/Card';

// Every ayah chosen by hand to stand on its own and speak to a day: comfort, hope, patience,
// gratitude, mercy, character, duas, Allah's nearness and the purpose of life. Where it is a prophet's
// words (Yaqub's grief, Musa's dua), it is one anyone can say as their own. Nothing that needs the
// passage around it (a law, a story's step, words to a particular people).
const AYAHS: [number, number][] = [
  // Comfort in hardship
  [13, 28], [94, 5], [94, 6], [2, 286], [39, 36], [3, 139], [12, 86], [9, 51], [64, 11], [2, 156],
  // Patience
  [2, 153], [2, 155], [2, 45], [3, 200], [16, 127], [70, 5], [11, 115], [39, 10], [42, 43],
  // Hope and mercy
  [39, 53], [15, 56], [93, 3], [93, 4], [93, 5], [40, 60], [2, 186], [4, 110], [71, 10], [7, 56],
  // Trust and provision
  [65, 3], [3, 160], [11, 6], [29, 60], [8, 2], [33, 3], [25, 58],
  // Gratitude
  [14, 7], [2, 152], [16, 18], [14, 34], [55, 13],
  // Remembrance and prayer
  [33, 41], [33, 42], [29, 45], [20, 14], [7, 205], [62, 10], [73, 8],
  // Character
  [41, 34], [25, 63], [16, 90], [3, 134], [17, 53], [31, 18], [31, 19], [2, 263], [24, 22], [7, 199], [49, 10], [49, 13], [61, 2],
  // Family
  [17, 23], [17, 24], [31, 14], [30, 21], [25, 74],
  // Duas
  [2, 201], [3, 8], [7, 23], [14, 40], [14, 41], [20, 25], [20, 114], [23, 118], [59, 10],
  // Allah, and His nearness
  [50, 16], [57, 4], [2, 255], [112, 1], [59, 22], [6, 103], [24, 35], [42, 11],
  // The Quran
  [17, 82], [54, 17], [38, 29], [59, 21], [10, 57], [17, 9],
  // Purpose, this life and the next
  [51, 56], [6, 162], [67, 2], [23, 115], [3, 185], [29, 64], [87, 17], [18, 46], [59, 18], [99, 7], [99, 8], [53, 39], [16, 97], [89, 27], [89, 28], [3, 133],
  // Change and striving
  [13, 11], [29, 69], [94, 7], [94, 8], [47, 7], [64, 16], [2, 261], [3, 92],
  // Creation
  [3, 190], [30, 22], [67, 3], [55, 26], [55, 27],
];

/** A fixed shuffle of the list (a seeded Fisher-Yates): the days run through every ayah, in an order
 *  that feels random and moves between themes, before any comes round again. */
const ORDER = (() => {
  const order = AYAHS.map((_, i) => i);
  let seed = 20260101;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
})();

function todaysAyah(): [number, number] {
  const now = new Date();
  const day = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 0, 1)) / 86_400_000);
  return AYAHS[ORDER[((day % ORDER.length) + ORDER.length) % ORDER.length]];
}

/** One ayah for the day: the Arabic, its meaning, where it's from, and a quick share. Tap to open it. */
export function AyahOfTheDay({ dark, onOpenAyah }: { dark: boolean; onOpenAyah: (surah: number, ayah: number) => void }) {
  const t = useTheme();
  const [surahId, ayah] = useMemo(todaysAyah, []);
  const surah = getSurah(surahId)!;
  const { arabic, translation } = useMemo(() => ayahText(surahId, ayah), [surahId, ayah]);
  if (!arabic) return null;
  const title = surah.transliteration;

  const message = `${title} ${surahId}:${ayah}

${arabic}

“${translation}”

Shared from AthanNow: Prayer Times
Get it for free on the App Store`;
  const share = () => {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['As image', 'As text', 'Cancel'], cancelButtonIndex: 2, userInterfaceStyle: t.scheme },
      async (i) => {
        if (i === 2) return;
        const url = i === 0 ? await ayahImageFile({ surah: surahId, ayah, title, colors: { bg: t.c.bg, text: t.c.text, accent: t.c.accent }, dark }) : null;
        // A moment for the action sheet to finish closing before the share sheet opens.
        setTimeout(() => Share.share(url ? { url } : { message }).catch(() => {}), 350);
      },
    );
  };


  // As the app's other cards: its caption, the ayah (Arabic set right, as on the page), its meaning,
  // then where it's from and Share. Tap it to read it in its place in the mushaf.
  return (
    <Card feature padded={false} style={{ marginTop: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: t.spacing.xs }}>
      <Caption>Ayah of the day</Caption>
      <PressableScale scaleTo={0.99} onPress={() => onOpenAyah(surahId, ayah)} accessibilityRole="button" accessibilityLabel={`${title} ${surahId}:${ayah}: ${translation}`} accessibilityHint="Opens it in the mushaf">
        <RNText style={{ ...arabicStyle('ayah'), color: t.c.text, textAlign: 'right', writingDirection: 'rtl', marginTop: t.spacing.xs }}>
          {arabic}
        </RNText>
        <Text variant="subhead" color="textSecondary" style={{ marginTop: t.spacing.sm }}>
          {translation}
        </Text>
      </PressableScale>
      <Text variant="footnote" style={{ fontWeight: '600', marginTop: t.spacing.sm }}>
        {title} {surahId}:{ayah}
      </Text>
      {/* Share, a row of its own: plain React Native, so it always sits where the card puts it. It asks
          as image or as text, then opens the share sheet with it. */}
      <Button label="Share" variant="secondary" fullWidth onPress={share} style={{ marginTop: t.spacing.md, marginBottom: t.spacing.sm }} />
    </Card>
  );
}
