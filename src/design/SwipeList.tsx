import { Button, HStack, Host, Image, List, Spacer, SwipeActions, Text as SwiftText, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  buttonStyle,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listStyle,
  padding,
  backgroundOverlay,
  scrollContentBackground,
  scrollDisabled,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import type { SFSymbol } from 'expo-symbols';
import React from 'react';
import { useWindowDimensions, View } from 'react-native';
import { radius, space, type } from '../theme/theme';
import { smooth } from './motion';
import { useTheme } from './theme';

export interface SwipeRow {
  key: string;
  title: string;
  subtitle?: string;
  /** Right-aligned value text. */
  value?: string;
  /** A leading SF Symbol, in its own colour if given. */
  icon?: SFSymbol;
  iconColor?: string;
  /** A checkmark at the end (the one chosen). */
  checked?: boolean;
  onPress?: () => void;
  /** More actions revealed by the swipe, after delete (a rename). */
  more?: { label: string; icon: SFSymbol; onPress: () => void }[];
}

/**
 * A group of rows that swipe left to delete, as Reminders and Mail do: the system's own list rows,
 * so the swipe works inside a sheet (a swipe made in JavaScript loses to the sheet's own drag). Looks
 * as ListGroup: the raised surface, 12 pt corners, hairlines between rows. A full swipe deletes.
 */
const MAX_SCALE = 1.6;
/** A row's height at the standard text size: one line, or a title with a line under it. */
const ROW_ONE_LINE = space.huge;
const ROW_TWO_LINES = space.huge + space.md;

export function SwipeList({ rows, onDelete, deleteLabel = 'Delete', corner = radius.control }: { rows: SwipeRow[]; onDelete: (key: string) => void; deleteLabel?: string; /** The group's corners, if not the list's 12 pt. */ corner?: number }) {
  const t = useTheme();
  // SwiftUI's fixed sizes don't follow Dynamic Type on their own: they grow with it here, held at
  // 1.6x so the rows still fit a sheet. The rows' heights grow with them.
  const { fontScale } = useWindowDimensions();
  const s = Math.min(fontScale, MAX_SCALE);
  const rowH = (r: SwipeRow) => Math.round((r.subtitle ? ROW_TWO_LINES : ROW_ONE_LINE) * s);
  const height = rows.reduce((n, r) => n + rowH(r), 0);
  if (!rows.length) return null;
  return (
    <View style={{ height, borderRadius: corner, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: t.c.surface1 }}>
      <Host style={{ flex: 1 }} colorScheme={t.scheme}>
        <List modifiers={[listStyle('plain'), scrollDisabled(true), scrollContentBackground('hidden')]}>
          {rows.map((r, i) => (
            <SwipeActions
              key={r.key}
              modifiers={[
                listRowInsets({ top: 0, leading: 0, bottom: 0, trailing: 0 }),
                listRowBackground(t.c.surface1),
                listRowSeparator(i === rows.length - 1 ? 'hidden' : 'visible', 'bottom'),
              ]}
            >
              <Button onPress={r.onPress} modifiers={[buttonStyle('plain'), accessibilityLabel(`${r.subtitle ? `${r.title}, ${r.subtitle}` : r.title}${r.checked ? ', selected' : ''}`)]}>
                <HStack spacing={space.md} modifiers={[padding({ horizontal: space.lg }), frame({ height: rowH(r), maxWidth: Infinity }), backgroundOverlay({ color: t.c.surface1 })]}>
                  {r.icon ? <Image systemName={r.icon} color={r.iconColor ?? t.c.textSecondary} size={type.scale.body.size * s} modifiers={[frame({ width: space.xxl * s })]} /> : null}
                  <VStack alignment="leading" spacing={space.xxs}>
                    <SwiftText modifiers={[font({ size: type.scale.body.size * s }), foregroundStyle(t.c.text), lineLimit(1)]}>{r.title}</SwiftText>
                    {r.subtitle ? (
                      <SwiftText modifiers={[font({ size: type.scale.footnote.size * s, weight: 'medium' }), foregroundStyle(t.c.textSecondary), lineLimit(1)]}>{r.subtitle}</SwiftText>
                    ) : null}
                  </VStack>
                  <Spacer />
                  {r.value ? <SwiftText modifiers={[font({ size: type.scale.body.size * s }), foregroundStyle(t.c.textSecondary), lineLimit(1)]}>{r.value}</SwiftText> : null}
                  {r.checked ? <Image systemName="checkmark" color={t.c.accentText} modifiers={[font({ size: space.lg * s, weight: 'semibold' })]} /> : null}
                </HStack>
              </Button>
              <SwipeActions.Actions edge="trailing">
                <Button label={deleteLabel} systemImage="trash.fill" role="destructive" modifiers={[tint(t.c.danger)]} onPress={() => {
                    // The rows under it close up, and the group shrinks with them, together.
                    smooth();
                    onDelete(r.key);
                  }} />
                {(r.more ?? []).map((m) => (
                  <Button key={m.label} label={m.label} systemImage={m.icon} onPress={m.onPress} />
                ))}
              </SwipeActions.Actions>
            </SwipeActions>
          ))}
        </List>
      </Host>
    </View>
  );
}
