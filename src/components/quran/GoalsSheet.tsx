import { Host, Stepper } from '@expo/ui/swift-ui';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';

import { ListGroup, ListRow, SectionHeader, TimeRow } from '../../design/List';
import { Text } from '../../design/Text';
import { Toggle } from '../../design/Toggle';
import { haptic } from '../../design/haptics';
import { useTheme } from '../../design/theme';
import { glyph } from '../../design/tokens';
import { dayKey, GOAL_CHOICES, khatmLabel, pagesLabel, withPages } from '../../quran/goals';
import type { QuranProgress } from '../../quran/useQuranProgress';
import { space, TOUCH_TARGET } from '../../theme/theme';
import { getNotificationPermissionState, requestNotificationPermissionState } from '../../utils/notifications';
import { Sheet, SHEET_GUTTER } from '../Sheet';
import { GoalRings } from './GoalRings';
import { ScrollFade, useScrollFadeRoom } from '../../design/ScrollFade';

/**
 * The goal, simply: how many pages a day, with today's ring beside the count, and a reminder if wanted.
 * Pages count when ticked off here: all of today's at once, or a page at a time. The reminders bring
 * the reader back to tick them off.
 */
function GoalsSheetBody({ visible, onClose, progress, dark }: { visible: boolean; onClose: () => void; progress: QuranProgress; dark: boolean }) {
  const t = useTheme();
  const fadeRoom = useScrollFadeRoom();
  const { goal, setGoal, readToday, fraction, done, countRead } = progress;
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (visible && goal?.reminder) getNotificationPermissionState().then((p) => setBlocked(p.status !== 'granted')).catch(() => {});
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Turning the goal off asks first.
  const confirmTurnOff = () =>
    Alert.alert('Turn off your goal?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: () => setGoal(null) },
    ]);

  const choose = (pages: number) => setGoal(goal ? withPages(goal, pages) : { pages, startedOn: dayKey() });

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
    ? 'Pick how much.'
    : `${Math.min(readToday, goal.pages)} of ${goal.pages} ${goal.pages === 1 ? 'page' : 'pages'} today`;

  return (
    <Sheet visible={visible} onClose={onClose} title="Goal" size="large">
      <ScrollView contentContainerStyle={{ paddingHorizontal: SHEET_GUTTER, paddingBottom: fadeRoom }}>
        {/* Today at a glance: the ring beside the count, as a line of the sheet rather than a scoreboard. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: t.spacing.sm }}>
          {goal ? (
            <GoalRings progress={[fraction]} size={space.huge} dark={dark} />
          ) : (
            <SymbolView name="book.pages" size={glyph.state} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
          )}
          <View style={{ flex: 1 }} accessible accessibilityRole="header" accessibilityLabel={`${headline}. ${detail}`}>
            <Text variant="title3">{headline}</Text>
            <Text variant="subhead" color="textSecondary" style={{ marginTop: t.spacing.xxs }}>
              {detail}
            </Text>
          </View>
        </View>

        {goal ? (
          <>
            <SectionHeader title="Today" />
            <ListGroup>
              {!done ? (
                <ListRow
                  title={`I read ${pagesLabel(goal.pages).toLowerCase()}`}
                  icon="book.fill"
                  accessibilityHint="Ticks off today"
                  onPress={() => {
                    for (let i = readToday; i < goal.pages; i++) countRead(1);
                    haptic.success();
                  }}
                />
              ) : null}
              <View style={{ minHeight: TOUCH_TARGET, paddingHorizontal: t.spacing.lg, justifyContent: 'center' }}>
                <Host matchContents={{ vertical: true }} colorScheme={t.scheme} style={{ minHeight: TOUCH_TARGET }}>
                  <Stepper
                    label={`${readToday} ${readToday === 1 ? 'page' : 'pages'} read`}
                    value={readToday}
                    min={0}
                    max={604}
                    onValueChange={(v) => {
                      if (v > readToday && v === goal.pages) haptic.success();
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
            />
          ))}
        </ListGroup>

        {goal ? (
          <>
            <SectionHeader title="Reminder" />
            <ListGroup>
              <ListRow title="Remind me" accessory={<Toggle label="Remind me" value={!!goal.reminder} onValueChange={turnReminder} />} />
              {goal.reminder ? (
                <TimeRow title="Time" value={reminderAt} onChange={(d) => setGoal({ ...goal, reminder: { hour: d.getHours(), minute: d.getMinutes() } })} />
              ) : null}
              {goal.reminder ? (
                <ListRow
                  title="Evening reminder"
                  subtitle="If today isn't ticked off yet"
                  accessory={<Toggle label="Evening reminder" value={goal.streakReminder !== false} onValueChange={(on) => setGoal({ ...goal, streakReminder: on })} />}
                />
              ) : null}
              {goal.reminder && blocked ? <ListRow title="Notifications are off" value="Settings" onPress={() => Linking.openSettings().catch(() => {})} /> : null}
            </ListGroup>

            <View style={{ marginTop: t.spacing.xxl }}>
              <ListGroup>
                <ListRow title="Turn off the goal" destructive onPress={confirmTurnOff} />
              </ListGroup>
            </View>
          </>
        ) : null}
      </ScrollView>
      <ScrollFade />
    </Sheet>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const GoalsSheet = React.memo(GoalsSheetBody);
