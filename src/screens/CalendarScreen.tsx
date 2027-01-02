import { useIsFocused } from '@react-navigation/native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLocation } from '../context/LocationContext';
import { useSettings } from '../context/SettingsContext';
import { Button } from '../design/Button';
import { haptic } from '../design/haptics';
import { IconButton } from '../design/IconButton';
import { GlassCapsule } from '../design/ScreenHeader';
import { SkeletonLines } from '../design/Skeleton';
import { Text, type TextColor } from '../design/Text';
import { useTheme } from '../design/theme';
import type { TypeVariant } from '../design/tokens';
import { useStatusBarOverride } from '../hooks/useStatusBar';
import { useTabBarHeight } from '../hooks/useTabBarHeight';
import { buildMonthTable, CELL_PAD, DATE_HEADS, HEAD_PAD, layoutMonthTable, TABLE_PRAYERS, widestTimes, type MonthRow, type MonthTable } from '../utils/monthTable';
import { smooth } from '../design/motion';
import { formatClock, formatClockShort, localDayAnchor, ordinal } from '../utils/time';
import { radius, space, TOUCH_TARGET } from '../theme/theme';
import { ScrollFade } from '../design/ScrollFade';
import { LocationSheet } from '../components/LocationSheet';

/** A row is never shorter than this, like a printed sheet's; the table scrolls when the month doesn't fit. */
const MIN_ROW = space.xxxl - space.xxs;
/** Nor taller than this when the month fits with room to spare: the table stays one compact sheet. */
const MAX_ROW = space.xxxl + space.xxs;
/** The air a row gives its one line, top and bottom together. */
const ROW_AIR = space.md;
/** Below this height the header drops its small print and sets the Hijri months on one line. */
const COMPACT_HEIGHT = 700;
/** Dynamic Type in the table stops here, so a month still fits. */
const TABLE_SCALE = 1.2;
/** Past this text size the table gives way to a list, a day to a row, so nothing is capped. */
const LIST_SCALE = 1.35;

/** The month's prayer times: a page pushed over the Athan screen (opened from today's date there). */
export interface CalendarHandle {
  /** This month, with today in view. */
  today: () => void;
}

/**
 * A monthly prayer timetable, like the printed ones in a masjid: one grid, hairlines between every row and
 * every column, a line per day (the Hijri day, the weekday "Thu", the day of the month, then the six
 * times) under a filled header row that stays put while the days scroll. The band above carries the
 * Gregorian month large, its arrows beside it, and the Hijri months under it; the first day of a new Hijri
 * month is in the accent. The Sunrise column is tinted top to bottom (it isn't a prayer), and today's row
 * is tinted more strongly, in the accent. Rows are compact, sharing the height between a floor and a
 * ceiling, and below the floor the table scrolls. In a sheet (`inSheet`), the sheet carries the title and Today.
 */
const CalendarScreen = React.forwardRef<CalendarHandle, { onBack?: () => void; inSheet?: boolean }>(function CalendarScreen({ onBack, inSheet }, ref) {
  const t = useTheme();
  const c = t.c;
  const { location, hasRestored } = useLocation();
  const { calcMethod, asrMadhab, use24Hour } = useSettings();
  const tabBarHeight = useTabBarHeight();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const gutter = width <= 375 ? t.spacing.lg : t.spacing.xl;
  // The table (and the band over it) runs nearer the edges than the text, so the month fits a 375 point phone.
  const tableGutter = width <= 375 ? t.spacing.sm : t.spacing.md;
  const compact = height < COMPACT_HEIGHT;
  // At the accessibility text sizes, a list of days rather than a table.
  const asList = fontScale > LIST_SCALE;
  const [sheet, setSheet] = useState(false);
  const todayY = useRef<number | null>(null);
  const scale = Math.min(Math.max(fontScale, 1), TABLE_SCALE);
  // Over the Athan screen's sky while it shows; only while the Athan tab is the one showing.
  const focused = useIsFocused();
  useStatusBarOverride(focused && !inSheet, t.scheme === 'dark' ? 'light' : 'dark');

  const tz = location.timezone;
  const today = localDayAnchor(new Date(), tz);
  const todayKey = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
  const [monthOffset, setMonthOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  // The minute, so today's next prayer (read by VoiceOver) moves on as each prayer comes in while the sheet is open.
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

  const hasPlace = Number.isFinite(location.latitude) && Number.isFinite(location.longitude);
  const result = useMemo<{ table: MonthTable } | { error: true } | null>(() => {
    if (!hasPlace) return null;
    try {
      return { table: buildMonthTable({ coords: location, year: first.getFullYear(), month: first.getMonth(), calcMethod, asrMadhab, today }) };
    } catch {
      return { error: true };
    }
  }, [first, location, calcMethod, asrMadhab, todayKey, minute, retry, hasPlace]); // eslint-disable-line react-hooks/exhaustive-deps
  const table = result && 'table' in result ? result.table : null;
  const rows = table?.rows ?? [];
  const occasions = rows.filter((r) => r.occasion);
  // One grid: every column sized to the widest thing it holds or its header (figures are tabular), with a
  // cell's air either side. Where that doesn't fit the width, the headers get smaller first, then the
  // whole table steps down together, never one cell.
  const grid = useMemo(() => {
    const value = t.type('body');
    // The times and the days sit on one line each, in the headline's tighter leading.
    const line = t.type('headline');
    const head = t.type('caption');
    // The weekday, quieter and a step smaller than the times (footnote's size).
    const small = t.type('footnote');
    const times = widestTimes(rows.map((r) => TABLE_PRAYERS.map((p) => (r.times[p.id] ? formatClockShort(r.times[p.id]!, use24Hour, tz) : undefined))));
    const layout = layoutMonthTable(
      width,
      tableGutter,
      { value: value.fontSize! * scale, head: head.fontSize! * scale, small: small.fontSize! * scale, smallTracking: Number(small.letterSpacing ?? 0) * scale },
      rows.length ? { times } : {},
    );
    const lineOf = (size: number, v: typeof value) => (size * v.lineHeight!) / v.fontSize!;
    return {
      ...layout,
      // Set sizes, not scaled again by Dynamic Type: the scale is already in them.
      valueText: { fontSize: layout.value, lineHeight: lineOf(layout.value, line) },
      headText: { fontSize: layout.head, lineHeight: lineOf(layout.head, head), letterSpacing: 0 },
      smallText: { fontSize: layout.small, lineHeight: lineOf(layout.small, small), letterSpacing: layout.smallTracking },
    };
  }, [t, scale, width, tableGutter, rows, use24Hour, tz]);

  const monthTitle = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const place = location.city;

  // Fit: the table's space, less the occasions under it and the bottom inset, shared by the rows.
  const [tableH, setTableH] = useState(0);
  const [footerH, setFooterH] = useState(0);
  const bottomPad = (inSheet ? insets.bottom : tabBarHeight) + t.spacing.sm;
  const fit = useMemo(() => {
    const n = Math.max(rows.length, 1);
    const per = tableH > 0 ? (tableH - footerH - bottomPad) / n : 0;
    // The rows share the height between a floor that holds the one line with air and a ceiling that
    // keeps the sheet compact, and scroll below the floor.
    const floor = Math.max(MIN_ROW, grid.valueText.lineHeight + ROW_AIR);
    if (per >= floor) return { rowH: Math.min(per, Math.max(floor, MAX_ROW)), scrolls: false };
    return { rowH: floor, scrolls: true };
  }, [rows.length, tableH, footerH, bottomPad, grid]);

  // When it scrolls, a little more room at the foot so the table's end also stops on a row's edge:
  // the first row showing is never cut in half under the column header.
  const overhang = fit.scrolls && tableH > 0 ? (rows.length * fit.rowH + footerH + bottomPad - tableH) % fit.rowH : 0;
  const alignPad = overhang > 0.5 ? fit.rowH - overhang : 0;
  const scrollRef = useRef<ScrollView>(null);
  const contentH = useRef(0);
  const scrollToToday = (animated: boolean) => {
    if (asList) {
      if (todayY.current != null) scrollRef.current?.scrollTo({ y: todayY.current, animated });
      return;
    }
    if (!fit.scrolls || !table || table.todayIndex < 0) return;
    scrollRef.current?.scrollTo({ y: todayOffset(table.todayIndex, fit.rowH, contentH.current, tableH, bottomPad), animated });
  };
  // Opens with today in view, and a new month opens at its top.
  const pendingToday = useRef(true);
  useEffect(() => {
    if (!table || !fit.scrolls) return;
    if (monthOffset === 0 && pendingToday.current) {
      // The rows may not be laid out yet; onContentSizeChange finishes the job once they are.
      if (contentH.current > (table.todayIndex + 1) * fit.rowH) {
        pendingToday.current = false;
        scrollToToday(false);
      }
    } else if (monthOffset !== 0) scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [monthOffset, fit.scrolls, fit.rowH, table?.todayIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  const goMonth = (d: number) => {
    haptic.select();
    // The new month's days cross-fade in, not a hard swap.
    smooth();
    todayY.current = null;
    if (asList) scrollRef.current?.scrollTo({ y: 0, animated: false });
    setMonthOffset((m) => m + d);
  };
  const goToday = () => {
    haptic.select();
    if (monthOffset !== 0) {
      pendingToday.current = true;
      todayY.current = null;
      smooth();
      setMonthOffset(0);
    } else scrollToToday(true);
  };
  React.useImperativeHandle(ref, () => ({ today: goToday }));

  // The band's arrows sit on the middle of its text block, so they're as far in from its sides as the
  // block leaves them from its top and bottom.
  // Worked out from the type scale rather than measured, so the arrows are in place from the first frame.
  const lineOf = (v: TypeVariant, cap: number) => t.type(v).lineHeight! * Math.min(Math.max(fontScale, 1), cap);
  const bandBlockH =
    lineOf(compact ? 'title3' : 'title2', 1.3) +
    (table ? (compact ? 0 : t.spacing.xxs) + lineOf('footnote', 1.2) : 0) +
    (!compact && place ? t.spacing.xxs + lineOf('caption', 1.2) : 0);
  const bandPad = compact ? t.spacing.sm : t.spacing.md;
  const bandSide = bandPad + Math.max(0, (bandBlockH - TOUCH_TARGET) / 2);
  const cellText = { allowFontScaling: false, numberOfLines: 1 } as const;
  const headerA11y = table ? `${monthTitle}, ${table.hijriEnglish}${place ? `, ${place}` : ''}` : monthTitle;

  // Every cell carries the grid line at its right, the first also the table's left edge, drawn inside
  // the cell's width so nothing shifts.
  const gridLine = { borderColor: c.hairline };
  const renderRow = (r: MonthRow) => {
    // Today reads in the accent alone: every row is set in the same weights, so each column stays level.
    const ink: TextColor = r.isToday ? 'accentText' : r.isPast ? 'textTertiary' : 'text';
    const quiet: TextColor = r.isToday ? 'accentText' : r.isPast ? 'textTertiary' : 'textSecondary';
    return (
      <View
        key={r.day}
        accessible
        accessibilityLabel={rowSentence(r, use24Hour, tz)}
        style={[styles.row, styles.gridRow, gridLine, { height: fit.rowH, marginHorizontal: tableGutter }, r.isToday ? { backgroundColor: c.accentSoft } : null]}
      >
        {/* Today's tint, doubled, so it reads over the Sunrise column's. */}
        {r.isToday ? <View style={[StyleSheet.absoluteFill, { backgroundColor: c.accentSoft }]} /> : null}
        {/* The Hijri day: a new Hijri month's first day in the accent, the month named in the band above. */}
        <View style={[styles.cell, styles.firstCell, gridLine, { width: grid.hijri }]}>
          <Text variant="body" color={r.hijriMonthStart ? 'accentText' : quiet} {...cellText} style={[grid.valueText, styles.center, styles.tabular, r.hijriMonthStart ? styles.semibold : null]}>
            {r.hijriDay}
          </Text>
        </View>
        <View style={[styles.cell, gridLine, { width: grid.weekday }]}>
          <Text variant="footnote" color={quiet} {...cellText} style={[grid.smallText, styles.center]}>
            {r.weekday}
          </Text>
        </View>
        <View style={[styles.cell, gridLine, { width: grid.date }]}>
          <Text variant="body" color={ink} {...cellText} style={[grid.valueText, styles.center, styles.tabular, styles.semibold]}>
            {r.day}
          </Text>
        </View>
        {TABLE_PRAYERS.map((p, i) => {
          const time = r.times[p.id];
          const sunrise = p.id === 'sunrise';
          return (
            <View key={p.id} style={[styles.cell, gridLine, { width: grid.columns[i] }, sunrise ? { backgroundColor: c.accentSoft } : null]}>
              <Text variant="body" color={sunrise && !r.isToday ? quiet : ink} {...cellText} adjustsFontSizeToFit minimumFontScale={0.85} style={[grid.valueText, styles.center, styles.tabular]}>
                {time ? formatClockShort(time, use24Hour, tz) : ''}
              </Text>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: c.bg }]}>
      {/* Title and the one action (in a sheet, the sheet's header has them). */}
      {inSheet ? null : (
        <View style={[styles.titleBar, { paddingTop: insets.top + t.spacing.sm, paddingHorizontal: gutter }]}>
          <View style={[styles.flexShrink, styles.inline]}>
            {onBack ? (
              <View style={{ marginLeft: -t.spacing.md }}>
                <IconButton name="chevron.left" label="Back" onPress={onBack} />
              </View>
            ) : null}
            <Text variant="title1" header maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.flexShrink}>
              Calendar
            </Text>
          </View>
          <GlassCapsule text="Today" hint="Shows this month with today in view" onPress={goToday} />
        </View>
      )}

      {/* The header band: the month, then the Hijri months it spans and the place, each on its own line,
          centred; the arrows beside the whole block, centred on it, as far in from the band's sides as
          from its top and bottom. */}
      <View
        style={[styles.band, styles.inline, { marginHorizontal: tableGutter, backgroundColor: c.surface2, paddingVertical: bandPad, paddingHorizontal: bandSide, gap: t.spacing.xs }]}
      >
        <IconButton name="chevron.left" label="Previous month" onPress={() => goMonth(-1)} />
        <View style={[styles.bandTitle, { gap: compact ? 0 : t.spacing.xxs }]}>
          <View accessible accessibilityRole="header" accessibilityLabel={headerA11y}>
            <Text variant={compact ? 'title3' : 'title2'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3} style={styles.center}>
              {monthTitle}
            </Text>
          </View>
          <View style={[styles.bandLines, { gap: t.spacing.xxs }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {table ? (
              <Text variant="footnote" color="textSecondary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.2} style={styles.center}>
                {table.hijriEnglish}
              </Text>
            ) : null}
            {!compact && place ? (
              <Text variant="caption" color="textTertiary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2} style={styles.center}>
                {place}
              </Text>
            ) : null}
          </View>
        </View>
        <IconButton name="chevron.right" label="Next month" onPress={() => goMonth(1)} />
      </View>

      {!hasRestored ? (
        <View style={{ padding: gutter, gap: t.spacing.md }} accessibilityLabel="Loading this month's times">
          <SkeletonLines lines={8} />
        </View>
      ) : !result ? (
        <Notice gutter={gutter} text="No city set" action={<Button label="Choose city" variant="secondary" onPress={() => setSheet(true)} />} />
      ) : !table ? (
        <Notice gutter={gutter} text="Couldn't load this month" action={<Button label="Try again" variant="secondary" onPress={() => setRetry((n) => n + 1)} />} />
      ) : asList ? (
        // At the accessibility sizes: a day to a row, in full words, nothing capped.
        <View style={styles.flex}>
          <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: t.spacing.md, paddingBottom: bottomPad }}>
            {rows.map((r) => {
              const muted: TextColor = r.isPast ? 'textTertiary' : 'textSecondary';
              return (
                <View
                  key={r.day}
                  accessible
                  accessibilityLabel={rowSentence(r, use24Hour, tz)}
                  onLayout={r.isToday ? (e) => {
                    const first = todayY.current == null;
                    todayY.current = e.nativeEvent.layout.y;
                    if (first && monthOffset === 0) scrollRef.current?.scrollTo({ y: todayY.current, animated: false });
                  } : undefined}
                  style={[
                    { paddingHorizontal: gutter, paddingVertical: t.spacing.md, gap: t.spacing.xs },
                    r.isToday ? { backgroundColor: c.accentSoft } : null,
                    r.day > 1 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.hairline } : null,
                  ]}
                >
                  {/* The date, its Hijri day under it, then each prayer as a name and its time. */}
                  <Text variant="headline" color={r.isToday ? 'accentText' : r.isPast ? 'textTertiary' : 'text'}>
                    {`${r.weekdayLong} ${r.day} ${r.date.toLocaleDateString('en-US', { month: 'long' })}`}
                  </Text>
                  <Text variant="subhead" color={muted}>
                    {`${r.hijriDay} ${r.hijriMonth}`}
                    {r.occasion ? <Text variant="subhead" color={r.isPast ? 'textTertiary' : 'accentText'}>{`  ${r.occasion}`}</Text> : null}
                  </Text>
                  {TABLE_PRAYERS.map((p) => {
                    const time = r.times[p.id];
                    return (
                      <View key={p.id} style={styles.listTime}>
                        <Text variant="body" color={muted}>
                          {p.label}
                        </Text>
                        <Text variant="body" color={r.isPast ? 'textTertiary' : 'text'} style={styles.tabular}>
                          {time ? formatClock(time, use24Hour, tz) : ''}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : (
        <>
          {/* The column header, pinned above the days as they scroll: a filled band in the same grid. */}
          <View
            style={[styles.row, styles.headRow, gridLine, { marginTop: compact ? t.spacing.sm : t.spacing.md, marginHorizontal: tableGutter, backgroundColor: c.surface2 }]}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            {[...DATE_HEADS, ...grid.labels].map((label, i) => {
              const width = i === 0 ? grid.hijri : i === 1 ? grid.weekday : i === 2 ? grid.date : grid.columns[i - DATE_HEADS.length];
              const sunrise = TABLE_PRAYERS[i - DATE_HEADS.length]?.id === 'sunrise';
              return (
                <View key={label} style={[styles.cell, styles.headCell, i === 0 ? styles.firstCell : null, gridLine, { width }, sunrise ? { backgroundColor: c.accentSoft } : null]}>
                  <Text variant="caption" color="textSecondary" {...cellText} adjustsFontSizeToFit minimumFontScale={0.9} style={[grid.headText, styles.center, styles.semibold]}>
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.flex} onLayout={(e) => setTableH(e.nativeEvent.layout.height)}>
            <ScrollView ref={scrollRef} scrollEnabled={fit.scrolls} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: bottomPad + alignPad }}
              onContentSizeChange={(_, h) => {
                contentH.current = h;
                if (monthOffset === 0 && pendingToday.current && fit.scrolls && table && h > (table.todayIndex + 1) * fit.rowH) {
                  pendingToday.current = false;
                  scrollToToday(false);
                }
              }}
            >
              {tableH > 0 ? rows.map(renderRow) : null}
              <View onLayout={(e) => setFooterH(e.nativeEvent.layout.height)}>
                {occasions.length > 0 ? (
                  <View style={{ paddingHorizontal: tableGutter, paddingTop: t.spacing.md, gap: t.spacing.xs }}>
                    {occasions.map((r) => (
                      <View key={r.day} style={[styles.inline, { gap: t.spacing.sm }]}>
                        <Text variant="footnote" numberOfLines={1} style={styles.flexShrink}>
                          {r.occasion}
                        </Text>
                        <Text variant="footnote" color="textSecondary">
                          {r.date.toLocaleDateString('en-US', { month: 'long' })} {ordinal(r.day)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            </ScrollView>
            {fit.scrolls ? <ScrollFade over={inSheet ? 'home' : 'tabBar'} /> : null}
          </View>
        </>
      )}
      <LocationSheet visible={sheet} onClose={() => setSheet(false)} />
    </View>
  );
});

export default CalendarScreen;

function Notice({ gutter, text, action }: { gutter: number; text: string; action?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.notice, { paddingHorizontal: gutter, gap: t.spacing.lg }]}>
      <Text variant="subhead" color="textSecondary" style={styles.center}>
        {text}
      </Text>
      {action}
    </View>
  );
}

/**
 * Where the table scrolls to show today: two days above it, so it's the third row, with the rows
 * starting on a row's edge (none half under the column header). Near the month's end, as far as it
 * goes (the foot's padding keeps that on a row's edge too), today still whole above `bottomPad`.
 */
export function todayOffset(todayIndex: number, rowH: number, contentH: number, viewH: number, bottomPad: number): number {
  const max = Math.max(0, contentH - viewH);
  const y = Math.min(Math.max(0, (todayIndex - 2) * rowH), max);
  const snapped = Math.floor(y / rowH + 1e-6) * rowH;
  return (todayIndex + 1) * rowH - snapped <= viewH - bottomPad ? snapped : y;
}

/** A day in words: "Wednesday 13 January, 5 Shaban" and "Fajr 6:22 AM, Sunrise 7:58 AM, ...". */
function rowParts(r: MonthRow, use24Hour: boolean, tz?: string): { day: string; times: string } {
  const day = `${r.weekdayLong} ${r.day} ${r.date.toLocaleDateString('en-US', { month: 'long' })}, ${r.hijriDay} ${r.hijriMonth}${r.occasion ? `, ${r.occasion}` : ''}`;
  const times = TABLE_PRAYERS.map((p) => {
    const time = r.times[p.id];
    return `${p.label} ${time ? formatClock(time, use24Hour, tz) : 'unavailable'}${p.id === r.nextId ? ', next prayer' : ''}`;
  }).join(', ');
  return { day, times };
}

/** What VoiceOver reads for a day: "Today, Wednesday 13 January, 5 Shaban. Fajr 6:22 AM, ...". */
function rowSentence(r: MonthRow, use24Hour: boolean, tz?: string): string {
  const { day, times } = rowParts(r, use24Hour, tz);
  return `${r.isToday ? 'Today, ' : ''}${day}. ${times}.`;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  inline: { flexDirection: 'row', alignItems: 'center' },
  titleBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: space.sm },
  band: { borderRadius: radius.card, borderCurve: 'continuous' },
  bandTitle: { flex: 1, minWidth: 0, alignItems: 'stretch', justifyContent: 'center' },
  bandLines: { alignItems: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center' },
  gridRow: { borderBottomWidth: StyleSheet.hairlineWidth },
  headRow: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  // Every cell: its content centred, the grid line at its right, the cell's air either side.
  cell: { minWidth: 0, alignSelf: 'stretch', justifyContent: 'center', paddingHorizontal: CELL_PAD, borderRightWidth: StyleSheet.hairlineWidth },
  firstCell: { borderLeftWidth: StyleSheet.hairlineWidth },
  headCell: { paddingHorizontal: HEAD_PAD, paddingVertical: space.xs },
  semibold: { fontWeight: '600' },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  listTime: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: space.md },
  notice: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
