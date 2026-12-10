import { DatePicker, Host, Stepper } from '@expo/ui/swift-ui';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';

import { ListGroup, ListRow, SectionHeader } from '../../design/List';
import { Text } from '../../design/Text';
import { Toggle } from '../../design/Toggle';
import { useTheme } from '../../design/theme';
import { dayKey, GOAL_CHOICES, khatmLabel, pagesLabel } from '../../quran/goals';
import type { QuranProgress } from '../../quran/useQuranProgress';
import { space } from '../../theme/theme';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../../utils/notifications';
import { Sheet } from '../Sheet';
import { GoalRings } from './GoalRings';

/**
 * The goal, simply: how many pages a day, with today's ring and streak, and a reminder if wanted.
 * Pages count only when marked: Mark as read on a page in the mushaf, or counted here by hand for
 * pages read elsewhere.
 */
export function GoalsSheet({ visible, onClose, progress, dark }: { visible: boolean; onClose: () => void; progress: QuranProgress; dark: boolean }) {
  const t = useTheme();
  const { goal, setGoal, readToday, fraction, done, streak, countRead } = progress;
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (visible && goal?.reminder) getNotificationPermissionState().then((p) => setBlocked(p.status !== 'granted')).catch(() => {});
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (pages: number) => setGoal(goal ? { ...goal, pages } : { pages, startedOn: dayKey() });

  const turnReminder = async (on: boolean) => {
    if (!goal) return;
    setGoal({ ...goal, reminder: on ? (goal.reminder ?? { hour: 20, minute: 0 }) : undefined });
    if (!on) return setBlocked(false);
    try {
      const now = await getNotificationPermissionState();
      const p = now.status === 'granted' || !now.canAskAgain ? now : await requestNotificationPermissionState();
      setBlocked(p.status !== 'granted');
    } catch {
      setBlocked(true);
    }
  };

  const reminderAt = useMemo(() => {
    const d = new Date();
    d.setHours(goal?.reminder?.hour ?? 20, goal?.reminder?.minute ?? 0, 0, 0);
    return d;
  }, [goal?.reminder?.hour, goal?.reminder?.minute]);

  const headline = !goal ? 'Read a little every day' : done ? 'Done for today' : `${Math.max(0, goal.pages - readToday)} ${goal.pages - readToday === 1 ? 'page' : 'pages'} to go`;
  const detail = !goal
    ? 'Pick how much. Mark each page as read in the mushaf.'
    : `${Math.min(readToday, goal.pages)} of ${goal.pages} ${goal.pages === 1 ? 'page' : 'pages'} today${streak > 1 ? `. ${streak} days in a row` : ''}`;

  return (
    <Sheet visible={visible} onClose={onClose} title="Goal" size="large">
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.xl, paddingBottom: space.huge }}>
        <View style={{ alignItems: 'center', gap: t.spacing.sm, paddingTop: t.spacing.md, paddingBottom: t.spacing.lg }}>
          {goal ? (
            <GoalRings progress={[fraction]} size={space.giant * 2} dark={dark} />
          ) : (
            <SymbolView name="book.pages" size={40} tintColor={t.c.textSecondary} style={{ width: space.giant, height: space.giant }} />
          )}
          <Text variant="title2" header style={{ textAlign: 'center', marginTop: t.spacing.sm }}>
            {headline}
          </Text>
          <Text variant="subhead" color="textSecondary" style={{ textAlign: 'center' }}>
            {detail}
          </Text>
        </View>

        {goal ? (
          <>
            <SectionHeader title="Today" />
            <ListGroup footer="Mark pages as read in the mushaf, or count pages read elsewhere here.">
              <View style={{ minHeight: 44, paddingHorizontal: t.spacing.lg, justifyContent: 'center' }}>
                <Host matchContents={{ vertical: true }} colorScheme={t.scheme} style={{ minHeight: 44 }}>
                  <Stepper
                    label={`${readToday} ${readToday === 1 ? 'page' : 'pages'} read`}
                    value={readToday}
                    min={0}
                    max={604}
                    onValueChange={(v) => {
                      if (v > readToday) countRead(1);
                      else if (v < readToday) countRead(-1);
                    }}
                  />
                </Host>
              </View>
            </ListGroup>
          </>
        ) : null}

        <SectionHeader title="Each day" />
        <ListGroup>
          {GOAL_CHOICES.map((p) => (
            <ListRow
              key={p}
              title={pagesLabel(p)}
              subtitle={khatmLabel(p)}
              selected={goal?.pages === p}
              onPress={() => choose(p)}
              accessory={goal?.pages === p ? <SymbolView name="checkmark" size={16} weight="semibold" tintColor={t.c.accent} style={{ width: space.xl, height: space.xl }} /> : <View />}
            />
          ))}
        </ListGroup>

        {goal ? (
          <>
            <SectionHeader title="Reminder" />
            <ListGroup footer={blocked ? 'Notifications are off for MyDeen. Turn them on in Settings to get this reminder.' : 'Not sent on a day you’ve already read.'}>
              <ListRow title="Remind me" accessory={<Toggle label="Remind me" value={!!goal.reminder} onValueChange={turnReminder} />} />
              {goal.reminder ? (
                <View style={{ minHeight: 44, paddingHorizontal: t.spacing.lg, justifyContent: 'center' }}>
                  <Host matchContents={{ vertical: true }} colorScheme={t.scheme} style={{ minHeight: 44 }}>
                    <DatePicker
                      title="Time"
                      selection={reminderAt}
                      displayedComponents={['hourAndMinute']}
                      onDateChange={(d) => setGoal({ ...goal, reminder: { hour: d.getHours(), minute: d.getMinutes() } })}
                    />
                  </Host>
                </View>
              ) : null}
              {goal.reminder && blocked ? <ListRow title="Open Settings" onPress={() => Linking.openSettings().catch(() => {})} /> : null}
            </ListGroup>

            <View style={{ marginTop: t.spacing.xxl }}>
              <ListGroup>
                <ListRow title="Turn off the goal" destructive onPress={() => setGoal(null)} />
              </ListGroup>
            </View>
          </>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
