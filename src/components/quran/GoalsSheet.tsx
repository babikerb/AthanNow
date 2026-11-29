import { Button as MenuButton } from '@expo/ui/swift-ui';
import { SymbolView } from 'expo-symbols';
import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useSettings } from '../../context/SettingsContext';
import { Button } from '../../design/Button';
import { Caption } from '../../design/Card';
import { ListGroup } from '../../design/List';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { reminderClock, todayHeadline, todaySummary, type Goal, type GoalStatus } from '../../quran/goals';
import type { QuranProgress } from '../../quran/useQuranProgress';
import { radius, space } from '../../theme/theme';
import { NativeMenu } from '../NativeMenu';
import { Sheet, SheetIconButton } from '../Sheet';
import { GoalEditor } from './GoalEditor';
import { GoalRings, ringColors } from './GoalRings';

/** One goal in a list: its mark (a ring's colour, or a check once done), what it is, how it stands. */
function GoalRow({
  status,
  color,
  onOpen,
  onEdit,
  onRemove,
  onTick,
  onFinish,
}: {
  status: GoalStatus;
  color?: string;
  onOpen: () => void;
  onEdit: () => void;
  onRemove: () => void;
  /** Ticks it done today (or, for one in your own time, finished). */
  onTick: () => void;
  /** Ticks it finished (goals in all), or unticks. */
  onFinish?: () => void;
}) {
  const t = useTheme();
  const { use24Hour } = useSettings();
  const reminder = status.goal.reminder;
  const detail = reminder ? `${status.detail}. Reminder at ${reminderClock(reminder, use24Hour)}` : status.detail;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <PressableScale
        scaleTo={1}
        haptic="select"
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${status.title}, ${detail}`}
        accessibilityHint="Opens it in the reader"
        style={{ flex: 1 }}
      >
        {({ pressed }) => (
          <View style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: t.spacing.md, paddingLeft: t.spacing.lg, backgroundColor: pressed ? t.c.surface2 : 'transparent' }}>
            {/* The tick: only the reader marks a goal done. */}
            <PressableScale
              haptic="success"
              onPress={onTick}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: status.done }}
              accessibilityLabel={status.done ? 'Done. Tap to untick' : 'Tick as done'}
              hitSlop={10}
            >
              {status.done ? (
                <SymbolView name="checkmark.circle.fill" size={26} tintColor={color ?? t.c.accent} style={{ width: 28, height: 28 }} />
              ) : (
                <View style={{ width: 24, height: 24, margin: space.xxs, borderRadius: radius.pill, borderWidth: 2, borderColor: color ?? t.c.glyphQuiet }} />
              )}
            </PressableScale>
            <View style={{ flex: 1 }}>
              <Text variant="body" numberOfLines={1} style={{ fontWeight: '600' }}>
                {status.title}
              </Text>
              <Text variant="footnote" color="textSecondary" numberOfLines={2}>
                {detail}
              </Text>
            </View>
          </View>
        )}
      </PressableScale>
      <NativeMenu
        width={44}
        height={44}
        colorScheme={t.scheme}
        items={
          <>
            <MenuButton label="Open in the reader" systemImage="book" onPress={onOpen} />
            {onFinish ? (
              <MenuButton label={status.goal.finished ? 'Not finished yet' : 'Mark as finished'} systemImage="flag.checkered" onPress={onFinish} />
            ) : null}
            <MenuButton label="Edit" systemImage="pencil" onPress={onEdit} />
            <MenuButton label="Remove" systemImage="trash" role="destructive" onPress={onRemove} />
          </>
        }
      >
        <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={`Options for ${status.title}`}>
          <SymbolView name="ellipsis" size={15} tintColor={t.c.textSecondary} style={{ width: 20, height: 20 }} />
        </View>
      </NativeMenu>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: t.spacing.xxl, gap: t.spacing.sm }}>
      <Caption header style={{ paddingHorizontal: t.spacing.lg }}>
        {title}
      </Caption>
      <ListGroup dividerInset={t.spacing.lg + 26 + t.spacing.md}>{children}</ListGroup>
    </View>
  );
}

/**
 * Reading goals: today's rings, then each goal with how it stands and its reminder. With none yet,
 * a few words and a button to set one; nothing opens by itself.
 */
export function GoalsSheet({ visible, onClose, progress, dark, onOpenGoal }: { visible: boolean; onClose: () => void; progress: QuranProgress; dark: boolean; onOpenGoal: (goal: Goal) => void }) {
  const t = useTheme();
  const today = progress.statuses.filter((s) => s.today);
  const later = progress.statuses.filter((s) => !s.today);
  const colors = ringColors(dark);
  // The editor: closed, a new goal, or one being changed.
  const [editing, setEditing] = useState<Goal | 'new' | null>(null);
  const empty = !progress.goals.length;

  const row = (s: GoalStatus, color?: string) => (
    <GoalRow
      key={s.goal.id}
      status={s}
      color={color}
      onOpen={() => onOpenGoal(s.goal)}
      onEdit={() => setEditing(s.goal)}
      onRemove={() => progress.removeGoal(s.goal.id)}
      onTick={() =>
        s.goal.schedule.kind === 'open' || s.goal.finished ? progress.setFinished(s.goal.id, !s.goal.finished) : progress.toggleToday(s.goal.id)
      }
      onFinish={s.goal.schedule.kind === 'by' ? () => progress.setFinished(s.goal.id, !s.goal.finished) : undefined}
    />
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Goals"
      headerRight={empty ? undefined : <SheetIconButton name="plus" label="New goal" tint="accent" onPress={() => setEditing('new')} />}
    >
      <View style={{ flex: 1 }}>
        {empty ? (
          <ScrollView contentContainerStyle={{ alignItems: 'center', paddingHorizontal: t.spacing.xxxl, paddingTop: t.spacing.md, paddingBottom: t.spacing.huge, gap: t.spacing.md }}>
            <SymbolView name="book.closed" size={34} tintColor={t.c.glyphQuiet} style={{ width: 40, height: 40 }} />
            <Text variant="title3" header style={{ textAlign: 'center' }}>
              No goals yet
            </Text>
            <Text variant="subhead" color="textSecondary" style={{ textAlign: 'center' }}>
              Choose what to read and when, a few pages a day or the whole Quran by a date, with a reminder at a time that suits you.
            </Text>
            <Button label="Set a goal" icon="plus" onPress={() => setEditing('new')} style={{ marginTop: t.spacing.md, alignSelf: 'stretch' }} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.xl, paddingBottom: t.spacing.xxxl * 2 }}>
            <Text variant="title2" header style={{ marginTop: t.spacing.xs }}>
              {todayHeadline(progress.statuses)}
            </Text>
            <Text variant="subhead" color="textSecondary" style={{ marginTop: t.spacing.xs }}>
              {todaySummary(progress.statuses)}
            </Text>

            {today.length ? (
              <View style={{ alignItems: 'center', marginTop: t.spacing.xxl }}>
                <GoalRings progress={today.map((s) => s.progress)} size={184} dark={dark} />
              </View>
            ) : null}

            {today.length ? <Section title="Today">{today.map((s, i) => row(s, i < 4 ? colors[i] : undefined))}</Section> : null}
            {later.length ? <Section title="Other goals">{later.map((s) => row(s))}</Section> : null}
          </ScrollView>
        )}
        <GoalEditor
          visible={editing !== null}
          goal={editing === 'new' ? undefined : (editing ?? undefined)}
          onClose={() => setEditing(null)}
          onSave={(g) => (editing && editing !== 'new' ? progress.updateGoal(editing.id, g) : progress.addGoal(g))}
          onRemove={editing && editing !== 'new' ? () => progress.removeGoal(editing.id) : undefined}
        />
      </View>
    </Sheet>
  );
}
