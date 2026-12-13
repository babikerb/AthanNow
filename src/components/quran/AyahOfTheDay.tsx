import { ayahImageFile, ayahText } from 'quran-reader';
import React, { useMemo } from 'react';
import { ActionSheetIOS, ScrollView, Share, Text as RNText } from 'react-native';

import { getSurah } from '../../data/surahs';
import { ListGroup, ListRow } from '../../design/List';
import { Text } from '../../design/Text';
import { arabicStyle } from '../../theme/theme';
import { Sheet } from '../Sheet';
import { useTheme } from '../../design/theme';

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
  // More comfort
  [2, 214], [3, 173], [9, 40], [12, 87], [20, 46], [26, 62], [65, 7], [2, 216], [4, 28], [6, 17], [10, 107], [57, 22], [57, 23], [3, 140], [29, 2], [94, 1], [93, 6], [93, 7], [93, 8], [28, 24], [21, 83], [21, 87], [21, 88], [9, 129], [2, 157],
  // More patience
  [3, 186], [16, 96], [40, 55], [46, 35], [52, 48], [103, 2], [103, 3], [76, 12], [13, 22], [8, 46], [2, 250],
  // More mercy and forgiveness
  [6, 54], [7, 156], [12, 64], [4, 147], [4, 27], [25, 70], [11, 90], [42, 25], [2, 222], [20, 82], [6, 12], [15, 49], [2, 218], [9, 104], [3, 135], [3, 136], [8, 33], [11, 3], [11, 52], [71, 11], [71, 12], [110, 3], [47, 19], [4, 106],
  // More trust
  [3, 159], [14, 12], [11, 56], [12, 67], [65, 2], [65, 4], [3, 122], [33, 48], [67, 15], [51, 58], [51, 22], [35, 2], [6, 59], [11, 88], [40, 44], [8, 49],
  // More gratitude
  [16, 114], [31, 12], [27, 40], [34, 13], [16, 53], [2, 172], [39, 66], [46, 15],
  // More remembrance and prayer
  [3, 191], [20, 130], [50, 39], [17, 78], [2, 238], [11, 114], [4, 103], [63, 9], [24, 37], [7, 180], [17, 110], [15, 98], [15, 99], [76, 25], [76, 26], [33, 56], [8, 45], [23, 1], [23, 2],
  // More character
  [4, 36], [4, 135], [5, 8], [17, 36], [17, 37], [23, 96], [24, 30], [25, 72], [28, 77], [42, 40], [42, 37], [49, 11], [49, 12], [2, 83], [3, 104], [3, 110], [4, 58], [4, 86], [5, 2], [16, 125], [16, 126], [20, 44], [31, 17], [60, 8], [64, 14], [90, 17], [2, 195], [9, 119], [33, 70], [33, 71], [61, 3], [25, 67], [17, 29], [41, 33], [2, 44],
  // More family
  [4, 1], [17, 26], [66, 6], [31, 13], [31, 15], [31, 16], [19, 47],
  // More duas
  [1, 6], [2, 127], [2, 128], [2, 285], [3, 16], [3, 26], [3, 38], [3, 53], [3, 147], [3, 192], [3, 193], [3, 194], [7, 126], [7, 151], [10, 85], [10, 86], [11, 47], [12, 101], [17, 80], [18, 10], [20, 26], [20, 27], [20, 28], [21, 89], [23, 29], [23, 97], [23, 98], [23, 109], [25, 65], [26, 83], [26, 84], [26, 85], [26, 87], [27, 19], [28, 16], [28, 21], [37, 100], [40, 7], [40, 8], [60, 4], [60, 5], [66, 8], [66, 11], [71, 28], [18, 24],
  // More of Allah
  [2, 115], [2, 163], [2, 256], [3, 27], [3, 18], [6, 102], [13, 8], [20, 8], [28, 88], [35, 15], [36, 82], [36, 83], [39, 62], [40, 65], [42, 19], [55, 29], [57, 1], [57, 2], [57, 3], [59, 23], [59, 24], [64, 4], [67, 1], [67, 13], [67, 14], [112, 2], [112, 3], [112, 4], [87, 1], [96, 1], [96, 5], [6, 18], [2, 107],
  // More of the Quran
  [2, 2], [2, 185], [4, 82], [12, 2], [15, 9], [16, 89], [17, 88], [20, 2], [39, 23], [47, 24], [56, 77], [56, 78], [56, 79], [73, 4], [25, 32], [41, 44],
  // More on this life and the next
  [2, 281], [3, 14], [6, 32], [10, 62], [10, 63], [10, 64], [18, 110], [20, 124], [21, 35], [21, 47], [28, 60], [28, 83], [31, 33], [35, 5], [40, 39], [42, 20], [43, 67], [47, 36], [57, 20], [57, 21], [62, 8], [63, 10], [64, 15], [74, 38], [79, 40], [79, 41], [80, 34], [82, 6], [84, 6], [102, 1], [102, 8], [17, 19], [87, 16],
  // More striving
  [2, 148], [9, 105], [29, 6], [47, 31], [8, 53], [92, 5], [92, 6], [92, 7], [2, 110], [17, 84], [53, 40],
  // More signs in creation
  [10, 5], [10, 6], [13, 3], [21, 30], [21, 33], [24, 41], [27, 88], [30, 20], [36, 38], [36, 39], [36, 40], [41, 53], [45, 13], [51, 20], [51, 21], [51, 47], [55, 19], [55, 20], [67, 19], [88, 17], [6, 99], [16, 79],
  // Charity
  [2, 262], [2, 271], [2, 274], [57, 7], [57, 11], [9, 103], [30, 39], [34, 39], [76, 8], [76, 9],
  // Knowledge
  [35, 28], [39, 9], [58, 11], [2, 269], [16, 43], [96, 4],
  // The Prophet
  [21, 107], [33, 21], [68, 4], [9, 128], [3, 164],
  // Paradise
  [3, 15], [9, 72], [13, 23], [13, 24], [18, 107], [32, 17], [36, 58], [56, 25], [56, 26], [89, 29], [89, 30], [98, 8], [10, 9], [10, 10], [76, 20],
  // Taqwa
  [2, 197], [3, 102], [8, 29], [3, 76],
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

export function todaysAyah(): [number, number] {
  return ayahForDate(new Date());
}

/** The ayah of a given day (the notifications book the coming week's ahead). */
export function ayahForDate(now: Date): [number, number] {
  const day = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 0, 1)) / 86_400_000);
  return AYAHS[ORDER[((day % ORDER.length) + ORDER.length) % ORDER.length]];
}

/** Today's ayah: where it is, the Arabic and its meaning, and a share that asks as image or as text. */
export function useAyahOfTheDay(dark: boolean) {
  const t = useTheme();
  const [surahId, ayah] = useMemo(todaysAyah, []);
  const surah = getSurah(surahId)!;
  const { arabic, translation } = useMemo(() => ayahText(surahId, ayah), [surahId, ayah]);
  const title = surah.transliteration;
  const message = `${title} ${surahId}:${ayah}

${arabic}

“${translation}”

Shared from MyDeen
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
  return { surahId, ayah, title, arabic, translation, share };
}

/**
 * The ayah of the day in full, in a sheet as the app's others are: where it's from under the title, the
 * Arabic (set right, as on the page), its meaning, then Read it in its place in the mushaf, and Share.
 */
export function AyahOfTheDaySheet({ visible, onClose, dark, onRead }: { visible: boolean; onClose: () => void; dark: boolean; onRead: (surah: number, ayah: number) => void }) {
  const t = useTheme();
  const a = useAyahOfTheDay(dark);
  return (
    <Sheet visible={visible} onClose={onClose} title="Ayah of the day" subtitle={`${a.title} ${a.surahId}:${a.ayah}`}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.xl, paddingBottom: t.spacing.huge, gap: t.spacing.lg }}>
        <RNText style={{ ...arabicStyle('ayahLarge'), color: t.c.text, textAlign: 'right', writingDirection: 'rtl' }}>{a.arabic}</RNText>
        <Text variant="body" color="textSecondary">
          {a.translation}
        </Text>
        <ListGroup>
          <ListRow
            title="Read in the mushaf"
            icon="book"
            accessibilityHint="Opens it on its page in the Quran tab"
            onPress={() => {
              onClose();
              setTimeout(() => onRead(a.surahId, a.ayah), 250);
            }}
          />
          <ListRow title="Share" icon="square.and.arrow.up" accessibilityHint="As an image or as text" onPress={a.share} />
        </ListGroup>
      </ScrollView>
    </Sheet>
  );
}
