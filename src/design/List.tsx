import { DatePicker, Host } from '@expo/ui/swift-ui';
import { labelsHidden } from '@expo/ui/swift-ui/modifiers';
import { SymbolView } from 'expo-symbols';
import React from 'react';
import { ActivityIndicator, useWindowDimensions, View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { Divider } from './Divider';
import { PressableScale } from './PressableScale';
import { Text } from './Text';
import { useTheme } from './theme';
import { Toggle } from './Toggle';
import { palette, radius, space, TOUCH_TARGET, type } from '../theme/theme';

/** From this text size up, a row's value goes under its title (and wraps) rather than being cut short. */
const STACK_FONT_SCALE = 1.5;

/** An icon tile's side: a little under the row's text height and padding, as the Settings app's. */
const TILE = space.xxxl - space.xxs;

/**
 * Section label above an inset-grouped list, as the Settings app's: footnote capitals in the
 * secondary ink, on the rows' leading edge, with a group's worth of air (32 pt) above it so the
 * groups read apart. `first` is the one straight under a title or a sheet's header: less above it.
 * The words are given in sentence case (VoiceOver reads them so); only the drawing is in capitals.
 */
export function SectionHeader({ title, action, onAction, first }: { title: string; action?: string; onAction?: () => void; first?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: t.spacing.lg, paddingTop: first ? t.spacing.md : t.spacing.xxxl, paddingBottom: t.spacing.sm }}>
      <Text variant="footnote" color="textSecondary" header style={{ textTransform: 'uppercase' }}>
        {title}
      </Text>
      {action ? (
        <PressableScale onPress={onAction} hitSlop={12} accessibilityRole="button" accessibilityLabel={action}>
          <Text variant="footnote" color="accentText">
            {action}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

/** iOS inset-grouped container: surface1, the card's 20 pt corners (as every grouped surface in the app), no outline, hairline separators between rows. */
export function ListGroup({ children, footer, dividerInset }: { children: React.ReactNode; footer?: string; dividerInset?: number }) {
  const t = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View>
      <View
        style={{
          backgroundColor: t.c.surface1,
          borderRadius: t.radii.card,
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
        // A group's footer, as the Settings app's: footnote in the secondary ink, on the rows' edge.
        <Text variant="footnote" color="textSecondary" style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm }}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  /** A third line under the subtitle, quieter still (a test round's result under its ayahs). */
  detail?: string;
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
  /** Selection state for picker rows: the chosen row's title in the accent, semibold (no check). A
   *  picker row (selected given, true or false) chooses in place, so it has no chevron. */
  selected?: boolean;
  /** Working on it (finding the current location): a spinner at the end, and VoiceOver hears busy. */
  busy?: boolean;
  /** Disclosure state for rows that expand in place. */
  expanded?: boolean;
  accessibilityHint?: string;
  /** VoiceOver's actions on the row (swipe up or down), for a control inside it it can't reach alone. */
  accessibilityActions?: { name: string; label: string }[];
  onAccessibilityAction?: (name: string) => void;
}

/** 44pt minimum row: optional leading SF Symbol, title/subtitle, value and chevron. */
export function ListRow({ title, subtitle, detail, icon, tile, leading, value, accessory: given, onPress, destructive, selected, expanded, busy, accessibilityHint, accessibilityActions, onAccessibilityAction }: ListRowProps) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const accessory = busy ? <ActivityIndicator color={t.c.textTertiary} /> : given;
  // At the largest text sizes the value sits under the title, left-aligned and wrapping.
  const stack = !!value && !accessory && fontScale >= STACK_FONT_SCALE;
  // A switch at the end: VoiceOver reads the row as the switch alone, its title as the switch's label
  // and its line under as the hint, rather than the words and then the switch again.
  // (Known as a Toggle, or as anything shaped like one: a value and its onValueChange.)
  const toggle =
    React.isValidElement<React.ComponentProps<typeof Toggle>>(accessory) &&
    (accessory.type === Toggle || (typeof accessory.props.value === 'boolean' && typeof accessory.props.onValueChange === 'function'))
      ? accessory
      : null;
  const end = toggle ? React.cloneElement(toggle, { label: toggle.props.label || title, hint: toggle.props.hint ?? subtitle }) : accessory;
  const body = (pressed: boolean) => (
    <View
      style={{
        minHeight: TOUCH_TARGET,
        paddingHorizontal: t.spacing.lg,
        paddingVertical: space.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.spacing.md,
        backgroundColor: pressed ? t.c.surface2 : 'transparent',
      }}
    >
      {toggle && leading ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{leading}</View> : leading}
      {icon && tile ? (
        <View style={{ width: TILE, height: TILE, borderRadius: radius.sm, borderCurve: 'continuous', backgroundColor: tile, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name={icon} size={type.scale.body.size} weight="medium" tintColor={palette.tiles.glyph} style={{ width: space.xl, height: space.xl }} />
        </View>
      ) : icon ? <SymbolView name={icon} size={type.scale.title3.size} type="hierarchical" tintColor={destructive ? t.c.danger : t.c.textSecondary} style={{ width: space.xxl, height: space.xxl }} /> : null}
      {/* With a value beside it, the title keeps its words whole and the value gives way (shortened at
          its end), as the Settings app's rows do. */}
      <View
        style={value && !accessory && !stack ? { flexShrink: 0, maxWidth: '65%' } : { flex: 1 }}
        accessibilityElementsHidden={!!toggle}
        importantForAccessibility={toggle ? 'no-hide-descendants' : 'auto'}
      >
        <Text variant="body" color={destructive ? 'danger' : selected ? 'accentText' : 'text'} style={selected ? { fontWeight: '600' } : undefined}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" color="textSecondary" style={{ marginTop: space.xxs }}>
            {subtitle}
          </Text>
        ) : null}
        {detail ? (
          <Text variant="footnote" color="textTertiary">
            {detail}
          </Text>
        ) : null}
        {stack ? (
          <Text variant="body" color="textSecondary">
            {value}
          </Text>
        ) : null}
      </View>
      {end ?? (
        <>
          {value && !stack ? (
            <Text variant="body" color="textSecondary" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
              {value}
            </Text>
          ) : null}
          {onPress && selected === undefined ? <SymbolView name="chevron.right" size={type.scale.footnote.size} weight="semibold" tintColor={t.c.glyphQuiet} /> : null}
        </>
      )}
    </View>
  );
  if (!onPress) return <View accessible={!accessory}>{body(false)}</View>;
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={1}
      // A row that goes somewhere is quiet, as the system's lists are; a choice in a picker ticks.
      haptic={selected !== undefined ? 'select' : 'none'}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected, expanded, busy }}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction ? (e) => onAccessibilityAction(e.nativeEvent.actionName) : undefined}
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
    <View style={{ minHeight: TOUCH_TARGET, paddingHorizontal: t.spacing.lg, paddingVertical: space.sm, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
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
