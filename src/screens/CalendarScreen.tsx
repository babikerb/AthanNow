import { useIsFocused } from '@react-navigation/native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLocation } from '../context/LocationContext';
import { useSettings } from '../context/SettingsContext';
import { haptic } from '../design/haptics';
import { IconButton } from '../design/IconButton';
import { GlassCapsule } from '../design/ScreenHeader';
import { Text } from '../design/Text';
import { useTheme } from '../design/theme';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import { useTabBarHeight } from '../hooks/useTabBarHeight';
import { importantDateFor } from '../utils/islamicDates';
import { hijriParts } from '../utils/hijri';
import { getPrayerTimes } from '../utils/prayerEngine';
import { smooth } from '../design/motion';
import { formatClock, formatClockShort, formatDayHeading, localDayAnchor, ordinal } from '../utils/time';
import { radius, space, TOUCH_TARGET } from '../theme/theme';
import { ScrollFade } from '../design/ScrollFade';

const COLUMNS: { id: string; label: string }[] = [
  { id: 'fajr', label: 'Fajr' },
  { id: 'sunrise', label: 'Sunrise' },
  { id: 'dhuhr', label: 'Dhuhr' },
  { id: 'asr', label: 'Asr' },
  { id: 'maghrib', label: 'Maghrib' },
  { id: 'isha', label: 'Isha' },
];
const ROW_H = 54;
const DATE_COL = 62;

interface DayRow {
  date: Date;
  isToday: boolean;
  weekday: string;
  hijriDay: number;
  hijriMonth: string;
  hijriShort: string;
  occasion: string | null;
  times: Record<string, Date | undefined>;
  /** Today only: the prayer whose time it is (none overnight before Fajr, as on Home). */
  currentId?: string;
}

/**
 * A monthly prayer timetable, like the printed ones in a masjid: one row per day with the date and
 * Hijri day, then the six times in columns under a header that stays put. Today is highlighted and
 * the prayer whose time it is sits in a soft box, as on Home; Islamic occasions are marked and listed
 * under the table.
 */
/** The month's prayer times: a page pushed over the Athan screen (opened from today's date there). */
export interface CalendarHandle {
  /** This month, scrolled to today. */
  today: () => void;
}

/** The month's prayer times. In a sheet (`inSheet`), the sheet carries the title and Today. */
const CalendarScreen = React.forwardRef<CalendarHandle, { onBack?: () => void; inSheet?: boolean }>(function CalendarScreen({ onBack, inSheet }, ref) {
  const t = useTheme();
  const c = t.c;
  const { location } = useLocation();
  const { calcMethod, asrMadhab, use24Hour } = useSettings();
  const tabBarHeight = useTabBarHeight();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const gutter = width <= 375 ? t.spacing.lg : t.spacing.xl;
  // One size for every column header, small enough that the longest names (Sunrise, Maghrib) fit
  // their column without truncating.
  const colW = (width - gutter * 2 - DATE_COL) / COLUMNS.length;
  const headerSize = Math.min(12, Math.floor((colW / 4.7) * 10) / 10);
  const headerStyle = { fontSize: headerSize, lineHeight: Math.round(headerSize * 1.3), letterSpacing: 0 };
  // Over the Athan screen's sky while it shows; the sky's own style returns when it goes.
  // Only while the Athan tab is the one showing, so other tabs keep their own.
  const focused = useIsFocused();
  useStatusBarOverride(focused && !inSheet, t.scheme === 'dark' ? 'light' : 'dark');

  const tz = location.timezone;
  const today = localDayAnchor(new Date(), tz);
  const todayKey = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
  const [monthOffset, setMonthOffset] = useState(0);
  // The minute, so today's box moves on to the next prayer while the sheet is open.
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setMinute(Math.floor(Date.now() / 60000));
      timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
    };
    timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
    return () => clearTimeout(timer);
  }, []);
  const first = useMemo(() => new Date(today.getFullYear(), today.getMonth() + monthOffset, 1, 12), [todayKey, monthOffset]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo<DayRow[]>(() => {
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const now = Date.now();
    return Array.from({ length: days }, (_, i) => {
      // Midday local components for the location's calendar day; adhan reads the components.
      const date = new Date(first.getFullYear(), first.getMonth(), i + 1, 12);
      const pt = getPrayerTimes(location, date, calcMethod, asrMadhab);
      const times = Object.fromEntries(pt.listRows.map((r) => [r.id, r.time as Date]));
      const isToday = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` === todayKey;
      const h = hijriParts(date);
      // Home's rule: the prayer whose time it is is the last one already in; before Fajr there is none.
      const current = isToday ? [...COLUMNS].reverse().find((col) => (times[col.id]?.getTime() ?? Infinity) <= now)?.id : undefined;
      return {
        date,
        isToday,
        weekday: date.toLocaleDateString('en-US', { weekday: 'short' }),
        hijriDay: h.day,
        hijriMonth: h.month,
        hijriShort: h.short,
        occasion: importantDateFor(date),
        times,
        currentId: current,
      };
    });
  }, [first, location, calcMethod, asrMadhab, todayKey, minute]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthTitle = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const hijriRange = useMemo(() => {
    const a = hijriParts(rows[0].date);
    const b = hijriParts(rows[rows.length - 1].date);
    return a.month === b.month ? `${a.month} ${a.year}` : a.year === b.year ? `${a.month} to ${b.month} ${b.year}` : `${a.month} ${a.year} to ${b.month} ${b.year}`;
  }, [rows]);
  const occasions = rows.filter((r) => r.occasion);

  // Opens on today (two rows down from the top so the days before it show too), every time the tab
  // is opened. The jump happens as soon as today's row has laid out.
  const scrollRef = useRef<ScrollView>(null);
  const todayY = useRef<number | null>(null);
  const pendingTodayJump = useRef(true);
  const scrollToToday = useCallback((animated: boolean) => {
    if (todayY.current == null) {
      pendingTodayJump.current = true;
      return;
    }
    pendingTodayJump.current = false;
    scrollRef.current?.scrollTo({ y: Math.max(0, todayY.current - ROW_H * 2), animated });
  }, []);
  const onTodayLayout = (y: number) => {
    todayY.current = y;
    if (pendingTodayJump.current) scrollToToday(false);
  };
  useEffect(() => {
    if (monthOffset !== 0) scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [monthOffset]);

  const goMonth = (d: number) => {
    haptic.select();
    todayY.current = null;
    // The new month's days cross-fade in, not a hard swap.
    smooth();
    setMonthOffset((m) => m + d);
  };

  const goToday = () => {
    haptic.select();
    if (monthOffset !== 0) {
      pendingTodayJump.current = true;
      smooth();
      setMonthOffset(0);
    } else scrollToToday(true);
  };
  React.useImperativeHandle(ref, () => ({ today: goToday }));

  return (
    <View style={[styles.container, { backgroundColor: c.bg }]}>
      {/* Title and the one action (in a sheet, the sheet's header has them). */}
      {inSheet ? null : <View style={[styles.titleBar, { paddingTop: insets.top + t.spacing.sm, paddingHorizontal: gutter }]}>
        <View style={[styles.flexShrink, { flexDirection: 'row', alignItems: 'center' }]}>
          {onBack ? (
            <View style={{ marginLeft: -t.spacing.md }}>
              <IconButton name="chevron.left" label="Back" onPress={onBack} />
            </View>
          ) : null}
          <Text variant="title1" header maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.flexShrink}>
            Calendar
          </Text>
        </View>
        <GlassCapsule text="Today" hint="Shows this month and scrolls to today" onPress={goToday} />
      </View>}

      {/* Month switcher. */}
      <View style={[styles.monthBar, { paddingHorizontal: gutter - space.md }]}>
        <View style={styles.chevron}>
          <IconButton name="chevron.left" label="Previous month" onPress={() => goMonth(-1)} />
        </View>
        <View style={styles.monthTitle} accessible accessibilityRole="header" accessibilityLabel={`${monthTitle}, ${hijriRange}`}>
          <Text variant="headline">{monthTitle}</Text>
          <Text variant="footnote" color="textSecondary" numberOfLines={1}>
            {hijriRange}
          </Text>
        </View>
        <View style={styles.chevron}>
          <IconButton name="chevron.right" label="Next month" onPress={() => goMonth(1)} />
        </View>
      </View>

      {/* Column header, fixed above the scrolling days. */}
      <View style={[styles.row, styles.headerRow, { paddingHorizontal: gutter, borderBottomColor: c.hairline }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text variant="caption2" color="textSecondary" allowFontScaling={false} style={[styles.dateCol, headerStyle]}>
          Date
        </Text>
        {COLUMNS.map((col) => (
          <Text key={col.id} variant="caption2" color="textSecondary" numberOfLines={1} allowFontScaling={false} style={[styles.timeCol, styles.timeText, headerStyle]}>
            {col.label}
          </Text>
        ))}
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ paddingBottom: (inSheet ? insets.bottom : tabBarHeight) + t.spacing.xl }}
        showsVerticalScrollIndicator={false}
      >
        {rows.map((r) => {
          const label = `${formatDayHeading(r.date)}, ${r.hijriDay} ${r.hijriMonth}${r.occasion ? `, ${r.occasion}` : ''}. ${COLUMNS.map(
            (col) => `${col.label} ${r.times[col.id] ? formatClock(r.times[col.id]!, use24Hour, tz) : 'unavailable'}${col.id === r.currentId ? ', current prayer' : ''}`,
          ).join(', ')}`;
          // Days already gone recede in the tertiary ink, so today and what's ahead stand out.
          const past = !r.isToday && r.date < today;
          return (
            <View
              key={r.date.toDateString()}
              accessible
              accessibilityLabel={r.isToday ? `Today, ${label}` : label}
              onLayout={r.isToday ? (e) => onTodayLayout(e.nativeEvent.layout.y) : undefined}
              style={[
                styles.row,
                { minHeight: ROW_H, paddingHorizontal: gutter, borderBottomColor: c.hairline },
                r.isToday && { backgroundColor: c.surface2 },
              ]}
            >
              {/* Two lines: the day (its date bold), then the Hijri date. */}
              <View style={styles.dateCol}>
                <View style={styles.dateLine}>
                  <Text variant="headline" color={past ? 'textTertiary' : 'text'} maxFontSizeMultiplier={1.2} style={styles.tabular}>
                    {r.date.getDate()}
                  </Text>
                  <Text variant="caption2" color={past ? 'textTertiary' : 'textSecondary'} maxFontSizeMultiplier={1.2}>
                    {r.weekday}
                  </Text>
                  {r.occasion && <View style={[styles.occasionDot, { backgroundColor: c.info }]} />}
                </View>
                <Text variant="caption2" color="textTertiary" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {r.hijriShort} {r.hijriDay}
                </Text>
              </View>
              {COLUMNS.map((col) => {
                const time = r.times[col.id];
                const current = col.id === r.currentId;
                return (
                  <View key={col.id} style={styles.timeCol}>
                    <View style={current ? [styles.currentTime, { backgroundColor: c.surface3 }] : undefined}>
                      <Text
                        variant="footnote"
                        color={past ? 'textTertiary' : col.id === 'sunrise' ? 'textSecondary' : 'text'}
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.2}
                        style={[styles.timeText, styles.tabular]}
                      >
                        {time ? formatClockShort(time, use24Hour, tz) : ''}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })}

        {occasions.length > 0 && (
          <View style={{ paddingHorizontal: gutter, paddingTop: t.spacing.xxl, gap: t.spacing.sm }}>
            <Text variant="footnote" color="textSecondary" header>
              This month
            </Text>
            {occasions.map((r) => (
              <View key={r.date.toDateString()} style={styles.occasionRow}>
                <View style={[styles.occasionDot, { backgroundColor: c.info }]} />
                <Text variant="subhead" style={styles.flexShrink}>
                  {r.occasion}
                </Text>
                <Text variant="subhead" color="textSecondary">
                  {r.date.toLocaleDateString('en-US', { month: 'long' })} {ordinal(r.date.getDate())}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <ScrollFade over={inSheet ? 'home' : 'tabBar'} />
    </View>
  );
});

export default CalendarScreen;

const styles = StyleSheet.create({
  container: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  titleBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: space.sm },
  monthBar: { flexDirection: 'row', alignItems: 'center', paddingBottom: space.sm },
  chevron: { width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { flex: 1, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  headerRow: { paddingVertical: space.sm },
  dateCol: { width: DATE_COL },
  dateLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.xs },
  timeCol: { flex: 1, alignItems: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  timeText: { textAlign: 'center' },
  // The soft box around the prayer whose time it is, as on Home: no accent.
  currentTime: { paddingVertical: space.xs, paddingHorizontal: space.xs, borderRadius: radius.control, borderCurve: 'continuous' },
  occasionDot: { width: 6, height: 6, borderRadius: radius.pill, alignSelf: 'center' },
  occasionRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
