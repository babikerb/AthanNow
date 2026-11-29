import { SymbolView } from 'expo-symbols';
import { ayahImageFile, ayahText } from 'quran-reader';
import React, { useMemo } from 'react';
import { Text as RNText, Share, View } from 'react-native';

import { getSurah } from '../../data/surahs';
import { Button as MenuButton } from '@expo/ui/swift-ui';
import { PressableScale } from '../../design/PressableScale';
import { NativeMenu } from '../NativeMenu';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import MORE from '../../data/ayahOfTheDay.json';
import { TOUCH_TARGET } from '../../design/IconButton';
import { arabicStyle, radius } from '../../theme/theme';
import { Caption, Card } from '../../design/Card';

// Short ayahs that speak to everyday life, each with its theme: worry, patience, family, money, anger,
// death, nature and more (131 in all).
const CHOSEN: [number, number, string][] = [
  [13, 28, 'worry and stress'],
  [94, 5, 'worry and stress'],
  [94, 6, 'worry and stress'],
  [65, 7, 'worry and stress'],
  [20, 46, 'worry and stress'],
  [3, 139, 'worry and stress'],
  [12, 86, 'worry and stress'],
  [39, 36, 'worry and stress'],
  [2, 153, 'patience'],
  [2, 155, 'patience'],
  [3, 200, 'patience'],
  [16, 127, 'patience'],
  [39, 10, 'patience'],
  [103, 3, 'patience'],
  [70, 5, 'patience'],
  [11, 115, 'patience'],
  [2, 45, 'patience'],
  [39, 53, 'hope'],
  [12, 87, 'hope'],
  [15, 56, 'hope'],
  [93, 3, 'hope'],
  [93, 5, 'hope'],
  [65, 3, 'hope'],
  [3, 160, 'hope'],
  [40, 60, 'hope'],
  [14, 7, 'gratitude'],
  [2, 152, 'gratitude'],
  [16, 18, 'gratitude'],
  [31, 12, 'gratitude'],
  [55, 13, 'gratitude'],
  [76, 3, 'gratitude'],
  [17, 23, 'parents and family'],
  [17, 24, 'parents and family'],
  [31, 14, 'parents and family'],
  [25, 74, 'parents and family'],
  [30, 21, 'parents and family'],
  [4, 1, 'parents and family'],
  [41, 34, 'kindness'],
  [25, 63, 'kindness'],
  [2, 83, 'kindness'],
  [16, 90, 'kindness'],
  [93, 9, 'kindness'],
  [93, 10, 'kindness'],
  [3, 134, 'kindness'],
  [5, 8, 'honesty and fairness'],
  [33, 70, 'honesty and fairness'],
  [17, 35, 'honesty and fairness'],
  [83, 1, 'honesty and fairness'],
  [2, 42, 'honesty and fairness'],
  [42, 37, 'anger and forgiving'],
  [24, 22, 'anger and forgiving'],
  [7, 199, 'anger and forgiving'],
  [42, 40, 'anger and forgiving'],
  [64, 14, 'anger and forgiving'],
  [9, 71, 'friendship'],
  [49, 10, 'friendship'],
  [43, 67, 'friendship'],
  [25, 28, 'friendship'],
  [2, 261, 'money and giving'],
  [2, 274, 'money and giving'],
  [3, 92, 'money and giving'],
  [64, 16, 'money and giving'],
  [17, 29, 'money and giving'],
  [57, 7, 'money and giving'],
  [2, 268, 'money and giving'],
  [53, 39, 'work and effort'],
  [29, 69, 'work and effort'],
  [62, 10, 'work and effort'],
  [67, 15, 'work and effort'],
  [94, 7, 'work and effort'],
  [20, 114, 'knowledge'],
  [96, 1, 'knowledge'],
  [58, 11, 'knowledge'],
  [39, 9, 'knowledge'],
  [35, 28, 'knowledge'],
  [17, 85, 'knowledge'],
  [3, 190, 'nature and creation'],
  [67, 3, 'nature and creation'],
  [16, 69, 'nature and creation'],
  [36, 40, 'nature and creation'],
  [88, 17, 'nature and creation'],
  [55, 19, 'nature and creation'],
  [3, 185, 'death and the hereafter'],
  [29, 57, 'death and the hereafter'],
  [62, 8, 'death and the hereafter'],
  [67, 2, 'death and the hereafter'],
  [89, 27, 'death and the hereafter'],
  [89, 28, 'death and the hereafter'],
  [99, 7, 'death and the hereafter'],
  [99, 8, 'death and the hereafter'],
  [3, 135, 'forgiveness and turning back'],
  [4, 110, 'forgiveness and turning back'],
  [11, 90, 'forgiveness and turning back'],
  [25, 70, 'forgiveness and turning back'],
  [2, 222, 'forgiveness and turning back'],
  [29, 45, 'prayer'],
  [20, 14, 'prayer'],
  [23, 1, 'prayer'],
  [23, 2, 'prayer'],
  [2, 238, 'prayer'],
  [11, 114, 'prayer'],
  [2, 186, 'dua'],
  [27, 62, 'dua'],
  [7, 55, 'dua'],
  [25, 77, 'dua'],
  [2, 201, 'dua'],
  [20, 25, 'dua'],
  [20, 26, 'dua'],
  [28, 24, 'dua'],
  [21, 87, 'dua'],
  [3, 159, 'trusting God'],
  [8, 2, 'trusting God'],
  [9, 51, 'trusting God'],
  [11, 6, 'trusting God'],
  [14, 12, 'trusting God'],
  [33, 3, 'trusting God'],
  [31, 18, 'humility'],
  [17, 37, 'humility'],
  [28, 83, 'humility'],
  [57, 23, 'humility'],
  [17, 53, 'speech'],
  [50, 18, 'speech'],
  [4, 148, 'speech'],
  [50, 16, 'being near to God'],
  [8, 24, 'being near to God'],
  [17, 82, 'the Quran itself'],
  [54, 17, 'the Quran itself'],
  [38, 29, 'the Quran itself'],
  [15, 9, 'the Quran itself'],
  [59, 21, 'the Quran itself'],
  [10, 57, 'the Quran itself']
];

// With them, ayahs from across the Quran picked by scripts/build-ayah-of-the-day.py: short, standing
// on their own, speaking to people, each matched to a theme by its meaning.
const AYAHS: [number, number, string][] = (() => {
  const seen = new Set(CHOSEN.map(([s, a]) => `${s}:${a}`));
  return [...CHOSEN, ...(MORE as [number, number, string][]).filter(([s, a]) => !seen.has(`${s}:${a}`))];
})();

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

function todaysAyah(): [number, number, string] {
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

  // Through React Native's share sheet: the card as an image file, or the words. The image falls
  // back to the words where the card can't be drawn.
  const message = `${title} ${surahId}:${ayah}\n\n${arabic}\n\n“${translation}”\n\nShared from AthanNow, free on the App Store`;
  const share = async (asImage: boolean) => {
    const url = asImage ? await ayahImageFile({ surah: surahId, ayah, title, colors: { bg: t.c.bg, text: t.c.text, accent: t.c.accent }, dark }) : null;
    Share.share(url ? { url } : { message }).catch(() => {});
  };

  return (
    <Card feature padded={false} style={{ marginTop: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: t.spacing.sm }}>
      <Caption>
        Ayah of the day
      </Caption>
      <PressableScale scaleTo={0.99} onPress={() => onOpenAyah(surahId, ayah)} accessibilityRole="button" accessibilityLabel={`${title} ${surahId}:${ayah}: ${translation}`} accessibilityHint="Opens it in the mushaf">
        <RNText style={{ ...arabicStyle('ayah'), color: t.c.text, textAlign: 'right', writingDirection: 'rtl', marginTop: t.spacing.sm }}>
          {arabic}
        </RNText>
        <Text variant="subhead" color="textSecondary" style={{ marginTop: t.spacing.sm }}>
          {translation}
        </Text>
      </PressableScale>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: t.spacing.sm }}>
        <Text variant="footnote" style={{ fontWeight: '600' }}>
          {title} {surahId}:{ayah}
        </Text>
        {/* Share, a pill: as the image card or as text. The choice is acted on once the menu has
            closed, so the share sheet has somewhere to open. */}
        <NativeMenu
          width={112}
          height={TOUCH_TARGET}
          colorScheme={t.scheme}
          items={
            <>
              <MenuButton label="As image" systemImage="photo" onPress={() => setTimeout(() => share(true), 350)} />
              <MenuButton label="As text" systemImage="text.quote" onPress={() => setTimeout(() => share(false), 350)} />
            </>
          }
        >
          <View style={{ width: 112, height: TOUCH_TARGET, alignItems: 'flex-end', justifyContent: 'center' }} accessibilityLabel="Share this ayah" accessibilityRole="button">
            <View style={{ height: 36, flexDirection: 'row', alignItems: 'center', gap: t.spacing.xs, paddingHorizontal: t.spacing.md, borderRadius: radius.pill, backgroundColor: t.c.surface2 }}>
              <SymbolView name="square.and.arrow.up" size={15} weight="semibold" tintColor={t.c.text} style={{ width: 18, height: 18 }} />
              <Text variant="subhead" style={{ fontWeight: '600' }}>
                Share
              </Text>
            </View>
          </View>
        </NativeMenu>
      </View>
    </Card>
  );
}
