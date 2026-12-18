import { DatePicker, Host } from '@expo/ui/swift-ui';
import { labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { SymbolView } from 'expo-symbols';
import React from 'react';
import { View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { Divider } from './Divider';
import { PressableScale } from './PressableScale';
import { Text } from './Text';
import { useTheme } from './theme';
import { palette, radius, space } from '../theme/theme';

/** An icon tile's side: a little under the row's text height and padding, as the Settings app's. */
const TILE = space.xxxl - space.xxs;

/** Section label above an inset-grouped list, with optional trailing action text. */
export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.xxl, paddingBottom: t.spacing.sm }}>
      <Text variant="footnote" color="textSecondary" header>
        {title}
      </Text>
      {action ? (
        <PressableScale onPress={onAction} haptic="select" hitSlop={12} accessibilityRole="button" accessibilityLabel={action}>
          <Text variant="footnote" color="textSecondary">
            {action}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

/** iOS inset-grouped container: surface1, 12pt corners, no outline, hairline separators between rows. */
export function ListGroup({ children, footer, dividerInset }: { children: React.ReactNode; footer?: string; dividerInset?: number }) {
  const t = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View>
      <View
        style={{
          backgroundColor: t.c.surface1,
          borderRadius: t.radii.control,
          borderCurve: 'continuous',
          overflow: 'hidden',
        }}
      >
        {items.map((child, i) => (
          <React.Fragment key={i}>
            {i > 0 ? <Divider inset={dividerInset ?? t.spacing.lg} /> : null}
            {child}
          </React.Fragment>
        ))}
      </View>
      {footer ? (
        <Text variant="caption" color="textSecondary" style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm }}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  icon?: SFSymbol;
  /** The icon on a solid tile of this colour, white on top (the Settings app's rows). */
  tile?: string;
  /** Before the title, in place of an icon (a picture). */
  leading?: React.ReactNode;
  /** Right-aligned value text (e.g. the current setting). */
  value?: string;
  /** Replaces the value/chevron, e.g. a Toggle. */
  accessory?: React.ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  /** Selection state for picker rows (announced by VoiceOver; the visible mark is the accessory). */
  selected?: boolean;
  /** Disclosure state for rows that expand in place. */
  expanded?: boolean;
  accessibilityHint?: string;
}

/** 44pt minimum row: optional leading SF Symbol, title/subtitle, value and chevron. */
export function ListRow({ title, subtitle, icon, tile, leading, value, accessory, onPress, destructive, selected, expanded, accessibilityHint }: ListRowProps) {
  const t = useTheme();
  const body = (pressed: boolean) => (
    <View
      style={{
        minHeight: 44,
        paddingHorizontal: t.spacing.lg,
        paddingVertical: space.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.spacing.md,
        backgroundColor: pressed ? t.c.surface2 : 'transparent',
      }}
    >
      {leading}
      {icon && tile ? (
        <View style={{ width: TILE, height: TILE, borderRadius: radius.sm, borderCurve: 'continuous', backgroundColor: tile, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name={icon} size={17} weight="medium" tintColor={palette.tiles.glyph} style={{ width: space.xl, height: space.xl }} />
        </View>
      ) : icon ? <SymbolView name={icon} size={20} type="hierarchical" tintColor={destructive ? t.c.danger : t.c.textSecondary} style={{ width: 24, height: 24 }} /> : null}
      {/* With a value beside it, the title keeps its words whole and the value gives way (shortened at
          its end), as the Settings app's rows do. */}
      <View style={value && !accessory ? { flexShrink: 0, maxWidth: '65%' } : { flex: 1 }}>
        <Text variant="body" color={destructive ? 'danger' : 'text'}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" color="textSecondary">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {accessory ?? (
        <>
          {value ? (
            <Text variant="body" color="textSecondary" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
              {value}
            </Text>
          ) : null}
          {onPress ? <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={t.c.glyphQuiet} /> : null}
        </>
      )}
    </View>
  );
  if (!onPress) return <View accessible={!accessory}>{body(false)}</View>;
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={1}
      haptic="select"
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected, expanded }}
    >
      {({ pressed }) => body(pressed)}
    </PressableScale>
  );
}

/**
 * A row with a time to pick: its title as every other row's, the system's compact time picker at the
 * right, sized to itself so the row keeps its height and its dividers.
 */
export function TimeRow({ title, value, onChange }: { title: string; value: Date; onChange: (date: Date) => void }) {
  const t = useTheme();
  return (
    <View style={{ minHeight: 44, paddingHorizontal: t.spacing.lg, paddingVertical: space.sm, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
      <Text variant="body" style={{ flex: 1 }}>
        {title}
      </Text>
      {/* The picker's height held from the first frame, before SwiftUI reports it: the row never grows. */}
      <Host matchContents colorScheme={t.scheme} style={{ minHeight: space.xxxl + space.xs }}>
        <DatePicker title={title} selection={value} displayedComponents={['hourAndMinute']} onDateChange={onChange} modifiers={[labelsHidden()]} />
      </Host>
    </View>
  );
}
