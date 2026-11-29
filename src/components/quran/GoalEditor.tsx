import { DatePicker, Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';

import { SURAHS } from '../../data/surahs';
import { TOTAL_PAGES } from '../../data/surahPages';
import { Button } from '../../design/Button';
import { Caption, Card } from '../../design/Card';
import { ListGroup, ListRow } from '../../design/List';
import { SegmentedControl } from '../../design/SegmentedControl';
import { Text } from '../../design/Text';
import { Toggle } from '../../design/Toggle';
import { useTheme } from '../../design/theme';
import { dayKey, fromKey, goalTitle, surahPages, type Goal, type GoalSchedule, type GoalTarget, type NewGoal } from '../../quran/goals';
import { radius } from '../../theme/theme';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../../utils/notifications';
import { TapTarget } from '../recitation/TapTarget';
import { Sheet, SheetIconButton } from '../Sheet';

type What = GoalTarget['kind'];
type When = GoalSchedule['kind'];

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function inDays(n: number): Date {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
}

function atTime(hour: number, minute: number): Date {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: t.spacing.xxl, gap: t.spacing.sm }}>
      <Caption header style={{ paddingHorizontal: t.spacing.lg }}>
        {title}
      </Caption>
      {children}
    </View>
  );
}

/**
 * A goal made from its parts: what to read (pages, juz, a surah, the whole Quran), when (every day,
 * on chosen days, by a date, or in your own time), and an optional reminder. Given a goal, it
 * changes that one.
 */
export function GoalEditor({
  visible,
  goal: editing,
  onClose,
  onSave,
  onRemove,
}: {
  visible: boolean;
  goal?: Goal;
  onClose: () => void;
  onSave: (goal: NewGoal) => void;
  onRemove?: () => void;
}) {
  const t = useTheme();
  const [what, setWhat] = useState<What>('pages');
  const [count, setCount] = useState(2);
  const [surah, setSurah] = useState(67);
  const [when, setWhen] = useState<When>('daily');
  const [days, setDays] = useState<number[]>([5]);
  const [by, setBy] = useState<Date>(inDays(29));
  const [remind, setRemind] = useState(false);
  const [time, setTime] = useState<Date>(atTime(20, 0));
  const [blocked, setBlocked] = useState(false);

  // Filled from the goal being changed, or fresh, each time it opens.
  useEffect(() => {
    if (!visible) return;
    const g = editing;
    setWhat(g?.target.kind ?? 'pages');
    setCount(g && (g.target.kind === 'pages' || g.target.kind === 'juz') ? g.target.count : 2);
    setSurah(g?.target.kind === 'surah' ? g.target.surah : 67);
    setWhen(g?.schedule.kind ?? 'daily');
    setDays(g?.schedule.kind === 'days' ? g.schedule.days : [5]);
    setBy(g?.schedule.kind === 'by' ? fromKey(g.schedule.date) : inDays(29));
    setRemind(!!g?.reminder);
    setTime(g?.reminder ? atTime(g.reminder.hour, g.reminder.minute) : atTime(20, 0));
    setBlocked(false);
    if (g?.reminder) getNotificationPermissionState().then((p) => setBlocked(p.status !== 'granted')).catch(() => {});
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // The whole Quran is a goal in all: by a date or in your own time.
  useEffect(() => {
    if (what === 'quran' && (when === 'daily' || when === 'days')) setWhen('by');
  }, [what, when]);

  const max = what === 'juz' ? 30 : TOTAL_PAGES;
  const goal = useMemo<NewGoal>(() => {
    const target: GoalTarget = what === 'pages' ? { kind: 'pages', count } : what === 'juz' ? { kind: 'juz', count } : what === 'surah' ? { kind: 'surah', surah } : { kind: 'quran' };
    const schedule: GoalSchedule = when === 'days' ? { kind: 'days', days } : when === 'by' ? { kind: 'by', date: dayKey(by) } : { kind: when };
    return { target, schedule, reminder: remind ? { hour: time.getHours(), minute: time.getMinutes() } : undefined };
  }, [what, count, surah, when, days, by, remind, time]);

  const valid = when !== 'days' || days.length > 0;
  const pagesInAll = what === 'pages' ? count : what === 'juz' ? count * 20 : what === 'surah' ? surahPages(surah).length : TOTAL_PAGES;
  const daysLeft = Math.max(1, Math.round((fromKey(dayKey(by)).getTime() - fromKey(dayKey()).getTime()) / 86400000) + 1);
  const perDay = Math.ceil(pagesInAll / daysLeft);
  const explain =
    when === 'by'
      ? `About ${perDay} ${perDay === 1 ? 'page' : 'pages'} a day for ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}.`
      : when === 'open'
        ? 'No due days. Your progress builds as you read.'
        : when === 'days'
          ? days.length
            ? `Due on ${[...days].sort().map((d) => DAY_NAMES[d]).join(', ')}.`
            : 'Choose at least one day.'
          : 'Due every day.';
  const reminderNote = blocked
    ? 'Notifications are off for AthanNow. Turn them on in Settings to get this reminder.'
    : when === 'days'
      ? 'On the days it is due.'
      : 'Every day at this time.';

  const turnReminder = async (on: boolean) => {
    setRemind(on);
    if (!on) return setBlocked(false);
    try {
      const now = await getNotificationPermissionState();
      const p = now.status === 'granted' || !now.canAskAgain ? now : await requestNotificationPermissionState();
      setBlocked(p.status !== 'granted');
    } catch {
      setBlocked(true);
    }
  };

  const save = () => {
    onSave(goal);
    onClose();
  };

  return (
    <Sheet
      size="large"
      visible={visible}
      onClose={onClose}
      title={editing ? 'Edit goal' : 'New goal'}
      headerRight={<SheetIconButton name="checkmark" label={editing ? 'Save' : 'Add goal'} tint="accent" disabled={!valid} onPress={save} />}
    >
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.xl, paddingBottom: t.spacing.xxxl * 2 }}>
        <Text variant="title2" header style={{ marginTop: t.spacing.xs }}>
          {goalTitle(goal)}
        </Text>

        <Section title="Read">
          <Card style={{ gap: t.spacing.lg }}>
            <SegmentedControl<What>
              options={[
                { value: 'pages', label: 'Pages' },
                { value: 'juz', label: 'Juz' },
                { value: 'surah', label: 'Surah' },
                { value: 'quran', label: 'Quran' },
              ]}
              value={what}
              onChange={(v) => {
                setWhat(v);
                if (v === 'juz') setCount((c) => Math.min(c, 30));
              }}
            />
            {what === 'pages' || what === 'juz' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <TapTarget haptic="select" disabled={count <= 1} onPress={() => setCount((c) => Math.max(1, c - 1))} accessibilityRole="button" accessibilityLabel="Fewer" style={{ borderRadius: radius.pill, backgroundColor: t.c.surface2 }}>
                  <SymbolView name="minus" size={16} tintColor={count <= 1 ? t.c.glyphQuiet : t.c.text} />
                </TapTarget>
                <View accessible accessibilityRole="adjustable" accessibilityLabel={`${count} ${what === 'juz' ? 'juz' : count === 1 ? 'page' : 'pages'}`} style={{ alignItems: 'center' }}>
                  <Text variant="title1" style={{ fontVariant: ['tabular-nums'] }}>
                    {count}
                  </Text>
                  <Text variant="footnote" color="textSecondary">
                    {what === 'juz' ? 'juz' : count === 1 ? 'page' : 'pages'}
                  </Text>
                </View>
                <TapTarget haptic="select" disabled={count >= max} onPress={() => setCount((c) => Math.min(max, c + 1))} accessibilityRole="button" accessibilityLabel="More" style={{ borderRadius: radius.pill, backgroundColor: t.c.surface2 }}>
                  <SymbolView name="plus" size={16} tintColor={count >= max ? t.c.glyphQuiet : t.c.text} />
                </TapTarget>
              </View>
            ) : what === 'surah' ? (
              <Host matchContents={{ vertical: true }} colorScheme={t.scheme} style={{ minHeight: 44 }}>
                <Picker label="Surah" selection={surah} onSelectionChange={(v: number) => setSurah(v)} modifiers={[pickerStyle('menu')]}>
                  {SURAHS.map((s) => (
                    <SwiftText key={s.id} modifiers={[tag(s.id)]}>
                      {`${s.id}. ${s.transliteration}`}
                    </SwiftText>
                  ))}
                </Picker>
              </Host>
            ) : (
              <Text variant="subhead" color="textSecondary">
                All 604 pages, from Al-Fatihah to An-Nas.
              </Text>
            )}
          </Card>
        </Section>

        <Section title="When">
          <Card style={{ gap: t.spacing.lg }}>
            <SegmentedControl<When>
              options={
                what === 'quran'
                  ? [
                      { value: 'by', label: 'By a date' },
                      { value: 'open', label: 'Any time' },
                    ]
                  : [
                      { value: 'daily', label: 'Daily' },
                      { value: 'days', label: 'Some days' },
                      { value: 'by', label: 'By a date' },
                      { value: 'open', label: 'Any time' },
                    ]
              }
              value={when}
              onChange={setWhen}
            />
            {when === 'days' ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                {DAY_LETTERS.map((letter, d) => {
                  const on = days.includes(d);
                  return (
                    <TapTarget
                      key={d}
                      size={40}
                      haptic="select"
                      onPress={() => setDays((ds) => (on ? ds.filter((x) => x !== d) : [...ds, d]))}
                      accessibilityRole="button"
                      accessibilityLabel={DAY_NAMES[d]}
                      accessibilityState={{ selected: on }}
                      hitSlop={2}
                      style={{ borderRadius: radius.pill, backgroundColor: on ? t.c.accent : t.c.surface2 }}
                    >
                      <Text variant="subhead" style={{ fontWeight: '600', color: on ? t.c.onAccent : t.c.text }}>
                        {letter}
                      </Text>
                    </TapTarget>
                  );
                })}
              </View>
            ) : null}
            {when === 'by' ? (
              <Host matchContents={{ vertical: true }} colorScheme={t.scheme} style={{ minHeight: 44 }}>
                <DatePicker title="Finish by" selection={by} displayedComponents={['date']} range={{ start: inDays(1) }} onDateChange={setBy} />
              </Host>
            ) : null}
            <Text variant="footnote" color="textSecondary">
              {explain}
            </Text>
          </Card>
        </Section>

        <Section title="Reminder">
          <ListGroup footer={remind ? reminderNote : 'A gentle notification when it is time to read.'}>
            <ListRow title="Remind me" accessory={<Toggle label="Remind me" value={remind} onValueChange={turnReminder} />} />
            {remind ? (
              <View style={{ minHeight: 44, paddingHorizontal: t.spacing.lg, justifyContent: 'center' }}>
                <Host matchContents={{ vertical: true }} colorScheme={t.scheme} style={{ minHeight: 44 }}>
                  <DatePicker title="Time" selection={time} displayedComponents={['hourAndMinute']} onDateChange={setTime} />
                </Host>
              </View>
            ) : null}
            {remind && blocked ? <ListRow title="Open Settings" icon="gear" onPress={() => Linking.openSettings().catch(() => {})} /> : null}
          </ListGroup>
        </Section>

        <Button label={editing ? 'Save' : 'Add goal'} disabled={!valid} fullWidth onPress={save} style={{ marginTop: t.spacing.xxxl }} />
        {onRemove ? (
          <Button
            label="Remove goal"
            variant="ghost"
            fullWidth
            onPress={() => {
              onRemove();
              onClose();
            }}
            style={{ marginTop: t.spacing.sm }}
          />
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
