import { ayahImageFile, ayahText, canSharePassageImage, copyText, passageImageFile } from 'quran-reader';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Share, Text as RNText, View } from 'react-native';

import { getSurah } from '../../data/surahs';
import { hijriMonthDay } from '../../utils/islamicDates';
import { ListGroup, ListRow } from '../../design/List';
import { Text } from '../../design/Text';
import { arabicStyle } from '../../theme/theme';
import { Sheet } from '../Sheet';
import { useTheme } from '../../design/theme';
import { haptic } from '../../design/haptics';
import { navigateToTab } from '../../navigation/navigationRef';
import { requestOpenAyah } from '../../navigation/openAyah';

// The day's ayah is one ayah that is a whole sentence on its own (read from the translation's own
// sentences: the ayah before it ends its sentence, and so does it). Days of the Islamic year and
// Fridays have their own, in turn (see FRIDAYS). Left out: words spoken to the Prophet about his own task
// (Taha 20:2, "We have not sent down to you the Quran that you be distressed"), which don't speak to a
// reader's day.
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
  [3, 159], [14, 12], [11, 56], [65, 2], [65, 4], [3, 122], [33, 48], [67, 15], [51, 58], [51, 22], [35, 2], [6, 59], [11, 88], [40, 44], [8, 49],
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

/** A fixed shuffle of the list (a seeded Fisher-Yates): the days move between themes. */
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

/**
 * Days with a reading of their own, by the Hijri date (calculated, as the calendar's occasions) and
 * Friday: what the day is about, in the Quran's words.
 */
const OCCASIONS: { month: number; day: number | ((d: number) => boolean); at: [number, number]; label: string }[] = [
  { month: 1, day: 1, at: [59, 18], label: 'For the new year' },
  { month: 1, day: 10, at: [26, 62], label: 'For Ashura' },
  { month: 3, day: 12, at: [33, 21], label: 'On the Prophet' },
  { month: 7, day: 27, at: [17, 1], label: 'For the Night Journey' },
  { month: 9, day: 1, at: [2, 183], label: 'For Ramadan' },
  { month: 9, day: 2, at: [2, 185], label: 'For Ramadan' },
  { month: 9, day: (d) => d >= 21 && d % 2 === 1, at: [97, 1], label: 'For the last ten nights' },
  { month: 10, day: 1, at: [2, 185], label: 'For Eid al-Fitr' },
  { month: 12, day: 1, at: [89, 1], label: 'For the ten days' },
  { month: 12, day: 8, at: [22, 27], label: 'For the Hajj' },
  { month: 12, day: 9, at: [2, 198], label: 'For the Day of Arafah' },
  { month: 12, day: 10, at: [22, 37], label: 'For Eid al-Adha' },
];
/**
 * Fridays take turns through readings that fit the day, a different one each week: the call to the
 * Friday prayer, blessings on the Prophet, Al-Kahf (read on Fridays), remembrance.
 */
const FRIDAYS: [number, number][] = [
  [62, 9],
  [33, 56],
  [18, 10],
  [62, 10],
  [18, 46],
  [33, 41],
  [2, 152],
];

/** The day's reading: a surah, its first and last ayah, and the day it's for when it has one. */
export type DailyAyah = { surah: number; from: number; to: number; occasion?: string };

/** An ayah's translation ends its sentence (a full stop, a question or an exclamation, maybe closing a quote). */
const ends = (t: string) => /[.!?]["”’\])]*\s*$/.test(t.trim());
const english = (s: number, a: number) => ayahText(s, a).translation;
/** Spoken to the Prophet about his own task, not to a reader. */
const TO_THE_PROPHET = /\[O Muḥammad\]|O you who wraps|O you who covers|sent down to you|revealed to you|We have not sent you|Did We not expand/;
/** Opens partway through a thought: and those who, when, then I, if they. */
const OPENS_PARTWAY = /^(And |So |Then |But )?(\[[^\]]*\],? )?(those who|who |when |he |they |then |I |if they|none )/i;
/** A story told: who said what, to whom. */
const STORY = /\b(he|they|she) said\b|\[Remember\]|\[mention\]|\[Moses\]|\[Noah\]|hypocrites|\bmy sons?\b|O my father/i;
/** The reading of a given day (the notifications book the coming week's ahead). */
export function ayahForDate(now: Date): DailyAyah {
  const { month, day: hd } = hijriMonthDay(now);
  const special = OCCASIONS.find((o) => o.month === month && (typeof o.day === 'number' ? o.day === hd : o.day(hd)));
  const day = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 0, 1)) / 86_400_000);
  const friday = now.getDay() === 5 ? FRIDAYS[((Math.floor(day / 7) % FRIDAYS.length) + FRIDAYS.length) % FRIDAYS.length] : null;
  const pick = special?.at ?? friday;
  if (pick) return { surah: pick[0], from: pick[1], to: pick[1], occasion: special?.label };
  const list = readings();
  if (!list.length) return { surah: 1, from: 1, to: 7 };
  return list[((day % list.length) + list.length) % list.length];
}

/**
 * The ayahs in the order the days take them: each in the shuffled list kept when it stands alone,
 * isn't spoken to the Prophet or taken up with a law or a battle. Worked out once, the first time
 * it's asked for.
 */
let cached: DailyAyah[] | null = null;
function readings(): DailyAyah[] {
  if (cached) return cached;
  const out: DailyAyah[] = [];
  for (const i of ORDER) {
    const [s, a] = AYAHS[i];
    try {
      const text = english(s, a);
      if (!text.trim()) return [];
      // One ayah a day, and only one that is a whole sentence on its own: the ayah before it ends its
      // sentence, and so does this one.
      if (!ends(text) || (a > 1 && !ends(english(s, a - 1)))) continue;
      if (TO_THE_PROPHET.test(text) && !/[Ss]ay, "|My servants/.test(text)) continue;
      if (/divorc|waiting period|fight|kill|inherit|battle|enemy/i.test(text)) continue;
      // Nor one that opens partway (the middle of a list of who the believers are, a story's next
      // step), retells a story, or is too short to say anything alone.
      if (OPENS_PARTWAY.test(text) || STORY.test(text) || text.trim().length < 50) continue;
      out.push({ surah: s, from: a, to: a });
    } catch {
      // The text couldn't be read (no native reader): nothing kept, so it's tried again next time.
      return [];
    }
  }
  cached = out;
  return out;
}

/** Where a reading is, as people write it: 99:7 to 8. */
export function readingRef(r: DailyAyah): string {
  return r.to > r.from ? `${r.surah}:${r.from} to ${r.to}` : `${r.surah}:${r.from}`;
}

export function todaysAyah(): DailyAyah {
  return ayahForDate(new Date());
}

/** Today's ayah: where it is, the Arabic and its meaning, a copy of it as text and a share of it as the image card. */
export function useAyahOfTheDay(dark: boolean) {
  const t = useTheme();
  // Picked again when the date changes (the app can stay open past midnight for days).
  const [day, setDay] = useState(() => new Date().toDateString());
  useEffect(() => {
    const id = setInterval(() => setDay((d) => (d === new Date().toDateString() ? d : new Date().toDateString())), 60_000);
    return () => clearInterval(id);
  }, []);
  const reading = useMemo(todaysAyah, [day]); // eslint-disable-line react-hooks/exhaustive-deps
  const { surah: surahId, from: ayah, to } = reading;
  const surah = getSurah(surahId)!;
  const { arabic, translation } = useMemo(() => {
    const parts = Array.from({ length: to - ayah + 1 }, (_, k) => ayahText(surahId, ayah + k));
    return { arabic: parts.map((p) => p.arabic).join(' '), translation: parts.map((p) => p.translation).join(' ') };
  }, [surahId, ayah, to]);
  const title = surah.transliteration;
  const ref = readingRef(reading);
  const message = `${title} ${ref}

${arabic}

“${translation}”

Shared from MyDeen
Get it for free on the App Store`;
  /** The reading as text on the clipboard; false where this build can't. */
  const copy = () => copyText(message);
  /** The image card, of the whole passage when it's a few ayahs; text where this build can't draw it. */
  const shareImage = async () => {
    const colors = { bg: t.c.bg, text: t.c.text, accent: t.c.accent };
    const url = to > ayah
      ? await passageImageFile({ surah: surahId, from: ayah, to, title, colors, dark })
      : await ayahImageFile({ surah: surahId, ayah, title, colors, dark });
    Share.share(url ? { url } : { message }).catch(() => {});
  };
  return { surahId, ayah, to, ref, occasion: reading.occasion, title, arabic, translation, copy, shareImage, passage: to > ayah && !canSharePassageImage };
}

/**
 * The ayah of the day in full, in a sheet as the app's others are: where it's from under the title, the
 * Arabic (set right, as on the page), its meaning, then Copy and Share as image, as when an ayah is held.
 */
export function AyahOfTheDaySheet({ visible, onClose, dark }: { visible: boolean; onClose: () => void; dark: boolean }) {
  const t = useTheme();
  const a = useAyahOfTheDay(dark);
  const [copied, setCopied] = useState(false);
  // Read in the Quran: the sheet goes first, then the Quran tab opens on the ayah (not under a closing sheet).
  const readAfterClose = useRef(false);
  const onClosed = () => {
    if (!readAfterClose.current) return;
    readAfterClose.current = false;
    requestOpenAyah(a.surahId, a.ayah);
    navigateToTab('Quran');
  };
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(id);
  }, [copied]);
  useEffect(() => {
    if (!visible) setCopied(false);
  }, [visible]);
  return (
    // Opens as tall as the day's ayah needs: its Arabic, meaning and buttons, all in view.
    <Sheet size="fit" visible={visible} onClose={onClose} onClosed={onClosed} title="Ayah of the day" subtitle={a.occasion ? `${a.title} ${a.ref}, ${a.occasion.toLowerCase()}` : `${a.title} ${a.ref}`}>
      <View style={{ paddingHorizontal: t.spacing.xl, paddingTop: t.spacing.xs, paddingBottom: t.spacing.xxl, gap: t.spacing.lg }}>
        <RNText style={{ ...arabicStyle('ayahLarge'), color: t.c.text, textAlign: 'right', writingDirection: 'rtl' }}>{a.arabic}</RNText>
        <Text variant="body" color="textSecondary">
          {a.translation}
        </Text>
        <ListGroup>
          <ListRow
            title="Read in the Quran"
            icon="book.fill"
            accessibilityHint="Opens this ayah on its page in the Quran"
            onPress={() => {
              readAfterClose.current = true;
              onClose();
            }}
          />
          <ListRow
            title={copied ? 'Copied' : 'Copy'}
            icon={copied ? 'doc.on.clipboard.fill' : 'doc.on.doc.fill'}
            accessory={<></>}
            accessibilityHint="Copies the Arabic and its meaning"
            onPress={() => {
              if (a.copy()) {
                haptic.success();
                setCopied(true);
              } else {
                // A build without the clipboard: the share sheet has Copy.
                a.shareImage();
              }
            }}
          />
          <ListRow title={a.passage ? 'Share' : 'Share as image'} icon={a.passage ? 'square.and.arrow.up.fill' : 'photo.fill'} onPress={a.shareImage} />
        </ListGroup>
      </View>
    </Sheet>
  );
}
