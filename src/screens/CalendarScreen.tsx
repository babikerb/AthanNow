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
import { buildMonthTable, DATE_COLUMN_PAD, DATE_HEADS, HIJRI_COLUMN_PAD, layoutMonthTable, TABLE_PRAYERS, widestTimes, type MonthRow, type MonthTable } from '../utils/monthTable';
import { smooth } from '../design/motion';
import { formatClock, formatClockShort, localDayAnchor, ordinal } from '../utils/time';
import { radius, space, TOUCH_TARGET } from '../theme/theme';
import { ScrollFade } from '../design/ScrollFade';
import { LocationSheet } from '../components/LocationSheet';

/** A row is never shorter than this, so the month reads with air; the table scrolls when it must. */
const MIN_ROW = space.xxxl;
/** The air a row gives its one line, top and bottom together: a row is about 50 points at the default size. */
const ROW_AIR = space.xxl + space.xs;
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
 * A monthly prayer timetable, like the printed ones in a masjid: the whole month on one screen, one
 * line per day (the date, "Fri 1", the Hijri date, "Raj 23", then the six times, each in its column)
 * under a header that stays put, every label centred or aligned exactly as its column's content. The
 * header band carries the Gregorian month large, its arrows beside it, and the Hijri months under it. Today
 * is tinted, the prayer in its time today sits in a quiet box (as on Home), and the first day of each Hijri
 * month is in the accent. Fridays are tinted and a hairline separates each day from the next. Rows share
 * the height down to a floor that keeps them apart, and below it the table scrolls. In a sheet
 * (`inSheet`), the sheet carries the title and Today.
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
  // The minute, so today's boxed cell moves on as each prayer comes in while the sheet is open.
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
  // One grid: every time column is sized to its widest time this month in the body size (figures are
  // tabular) with clear air either side, the smaller caption headers centred over them. The date's cell
  // holds the weekday and the day's number, then the Hijri date ("Raj 23"). Where that doesn't fit the
  // width, the whole table steps down together, never one cell.
  const grid = useMemo(() => {
    const value = t.type('body');
    // The times and the date's number sit on one line each, in the headline's tighter leading.
    const line = t.type('headline');
    const head = t.type('caption');
    // The weekday and the Hijri date, quieter and smaller than the times (caption2's size, set regular).
    const small = t.type('caption2');
    const times = widestTimes(rows.map((r) => TABLE_PRAYERS.map((p) => (r.times[p.id] ? formatClockShort(r.times[p.id]!, use24Hour, tz) : undefined))));
    const hijriLines = [...new Set(rows.map((r) => r.hijriLine))];
    const hijriShortLines = [...new Set(rows.map((r) => r.hijriLineShort))];
    const layout = layoutMonthTable(
      width,
      gutter,
      { value: value.fontSize! * scale, head: head.fontSize! * scale, small: small.fontSize! * scale, smallTracking: Number(small.letterSpacing ?? 0) * scale },
      rows.length ? { times, hijriLines, hijriShortLines } : {},
    );
    const lineOf = (size: number, v: typeof value) => (size * v.lineHeight!) / v.fontSize!;
    return {
      ...layout,
      // Set sizes, not scaled again by Dynamic Type: the scale is already in them.
      valueText: { fontSize: layout.value, lineHeight: lineOf(layout.value, line) },
      headText: { fontSize: layout.head, lineHeight: lineOf(layout.head, head), letterSpacing: 0 },
      // In their own leading: every cell is centred on the row's centre line.
      smallText: { fontSize: layout.small, lineHeight: lineOf(layout.small, small), letterSpacing: layout.smallTracking },
    };
  }, [t, scale, width, gutter, rows, use24Hour, tz]);

  const monthTitle = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const place = location.city;

  // Fit: the table's space, less the occasions under it and the bottom inset, shared by the rows.
  const [tableH, setTableH] = useState(0);
  const [footerH, setFooterH] = useState(0);
  const bottomPad = (inSheet ? insets.bottom : tabBarHeight) + t.spacing.sm;
  const fit = useMemo(() => {
    const n = Math.max(rows.length, 1);
    const per = tableH > 0 ? (tableH - footerH - bottomPad) / n : 0;
    // The rows share the height down to a floor that holds the one line with air, and scroll below it.
    const floor = Math.max(MIN_ROW, grid.valueText.lineHeight + ROW_AIR);
    if (per >= floor) return { rowH: Math.min(per, Math.max(floor, TOUCH_TARGET)), scrolls: false };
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

  const renderRow = (r: MonthRow) => {
    // Today reads in the accent alone: every row is set in the same weights, so no glyph on today's row
    // is wider than the same glyph above or below it, and each column stays level.
    const ink: TextColor = r.isToday ? 'accentText' : r.isPast ? 'textTertiary' : 'text';
    const quiet: TextColor = r.isToday ? 'accentText' : r.isPast ? 'textTertiary' : 'textSecondary';
    const label = rowSentence(r, use24Hour, tz);
    const currentId = currentPrayerId(r);
    // Fridays carry a quiet tint (Jumuah), and a hairline separates each day from the one above.
    const friday = r.weekdayIndex === 5;
    return (
      <View
        key={r.day}
        accessible
        accessibilityLabel={label}
        style={[
          styles.row,
          { height: fit.rowH, paddingHorizontal: gutter },
          r.isToday ? { backgroundColor: c.accentSoft } : friday ? { backgroundColor: c.surface1 } : null,
        ]}
      >
        {/* The day's hairline drawn over the row's top edge, inset to the gutter, not as a border, so it never nudges the row's content. */}
        {r.day > 1 ? <View style={[styles.rowLine, { left: gutter, right: gutter, backgroundColor: c.hairline }]} /> : null}
        {/* One line, as a masjid's printed timetable. The date is one cell: the weekday short and quiet at
            its left, the day's number at its right, so weekdays line up on the left and numbers on the
            right. Then the Hijri date ("Raj 23", a new Hijri month's first in the accent), left-aligned.
            Every cell sits on the row's centre line. Today is all in the accent. */}
        <View style={[styles.cell, styles.dateCell, { width: grid.date, paddingRight: DATE_COLUMN_PAD }]}>
          <Text variant="caption2" color={quiet} {...cellText} style={[grid.smallText, styles.regular]}>
            {r.weekday}
          </Text>
          <Text variant="body" color={ink} {...cellText} style={[grid.valueText, styles.tabular, styles.dateNumber]}>
            {r.day}
          </Text>
        </View>
        <Text variant="caption2" color={r.hijriMonthStart || r.isToday ? 'accentText' : quiet} {...cellText} style={[grid.smallText, styles.cell, styles.tabular, styles.regular, { width: grid.hijri, paddingRight: HIJRI_COLUMN_PAD }]}>
          {grid.hijriFull ? r.hijriLine : r.hijriLineShort}
        </Text>
        {TABLE_PRAYERS.map((p, i) => {
          const time = r.times[p.id];
          // Today's prayer in its time sits in a quiet box, as on Home.
          const boxed = p.id === currentId;
          const color: TextColor = p.id === 'sunrise' && !boxed ? (r.isPast ? 'textTertiary' : 'textSecondary') : ink;
          return (
            <View key={p.id} style={[styles.cell, styles.timeCell, { width: grid.columns[i] }]}>
              {/* The box sits behind the time, bleeding a little into the gap either side, so the time
                  itself is laid out exactly as on every other row. */}
              {boxed ? <View style={[styles.currentBox, { backgroundColor: c.surface3 }]} /> : null}
              <Text variant="body" color={color} {...cellText} adjustsFontSizeToFit minimumFontScale={0.85} style={[grid.valueText, styles.center, styles.tabular]}>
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
        style={[styles.band, styles.inline, { marginHorizontal: gutter, backgroundColor: c.surface2, paddingVertical: bandPad, paddingHorizontal: bandSide, gap: t.spacing.xs }]}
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
          {/* Column header, fixed above the days. */}
          <View
            style={[styles.row, styles.headRow, { marginTop: compact ? t.spacing.sm : t.spacing.md, marginHorizontal: gutter, borderBottomColor: c.hairline }]}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            {/* Every label in one style, a step smaller than the times, over its column in the same width and
                aligned as its content: "Date" and "Hijri" at the left, the prayers' full names centred. A
                long name may reach past its column into a short neighbour's spare room, still centred. */}
            <Text variant="caption" color="textSecondary" {...cellText} style={[grid.headText, styles.cell, { width: grid.date, paddingRight: DATE_COLUMN_PAD }]}>
              {DATE_HEADS[0]}
            </Text>
            <Text variant="caption" color="textSecondary" {...cellText} style={[grid.headText, styles.cell, { width: grid.hijri, paddingRight: HIJRI_COLUMN_PAD }]}>
              {DATE_HEADS[1]}
            </Text>
            {TABLE_PRAYERS.map((p, i) => (
              <View key={p.id} style={[styles.cell, { width: grid.columns[i] }]}>
                <Text variant="caption" color="textSecondary" {...cellText} style={[grid.headText, styles.center, styles.headOverhang]}>
                  {grid.labels[i]}
                </Text>
              </View>
            ))}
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
                  <View style={{ paddingHorizontal: gutter, paddingTop: t.spacing.md, gap: t.spacing.xs }}>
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

/**
 * Today's prayer in its time: the one before the next. After Isha it's Isha; before Fajr it's last
 * night's Isha, which isn't in today's row, so none (as Home's box).
 */
function currentPrayerId(r: MonthRow): string | undefined {
  if (!r.isToday) return undefined;
  if (!r.nextId) return TABLE_PRAYERS[TABLE_PRAYERS.length - 1]?.id;
  const i = TABLE_PRAYERS.findIndex((p) => p.id === r.nextId);
  return i > 0 ? TABLE_PRAYERS[i - 1].id : undefined;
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
  headRow: { paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  cell: { minWidth: 0 },
  dateCell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dateNumber: { fontWeight: '600', textAlign: 'right' },
  // Room either side for a centred header wider than its column; symmetric, so it stays centred.
  headOverhang: { marginHorizontal: -space.md },
  regular: { fontWeight: '400' },
  timeCell: { alignSelf: 'stretch', alignItems: 'stretch', justifyContent: 'center' },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  listTime: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: space.md },
  // Today's prayer in its time, in a quiet box behind it: it bleeds into the column gap, and never moves the time.
  currentBox: { position: 'absolute', top: space.xxs, bottom: space.xxs, left: -space.xxs, right: -space.xxs, borderRadius: radius.xs, borderCurve: 'continuous' },
  notice: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  rowLine: { position: 'absolute', top: 0, height: StyleSheet.hairlineWidth },
});
