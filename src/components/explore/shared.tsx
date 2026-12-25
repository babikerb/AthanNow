/** What every Explore card has: its place on screen, whether it plays, and how it's being watched. */
import { SymbolView, type SFSymbol } from 'expo-symbols';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Button } from '../../design/Button';
import { PressableScale } from '../../design/PressableScale';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { control, space } from '../../theme/theme';
import type { Card } from '../../explore/cards';

export type CardProps<C extends Card = Card> = {
  card: C;
  /** On screen, with the tab in front and the app open: it plays. */
  active: boolean;
  /** On screen or next to it: made ready. */
  near: boolean;
  height: number;
  /** Room at the top (the header) and the bottom (the tab bar). */
  top: number;
  bottom: number;
  muted: boolean;
  onMute: () => void;
  saved: boolean;
  onSave: () => void;
  /** How much has been watched (0 to 1), and when it starts again from the top. */
  onProgress: (fraction: number) => void;
  onReplay: () => void;
};

/** A round action on the card's side: the glyph alone over the card, 44 points to tap. */
export function SideAction({ name, label, onPress, on }: { name: SFSymbol; label: string; onPress: () => void; on?: boolean }) {
  const t = useTheme();
  return (
    <PressableScale haptic="select" onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={on != null ? { selected: on } : undefined}>
      <View style={{ width: control.touch, height: control.touch, alignItems: 'center', justifyContent: 'center' }}>
        <SymbolView name={name} size={24} tintColor={on ? t.c.accent : t.c.text} style={{ width: space.xxl + space.xs, height: space.xxl + space.xs }} />
      </View>
    </PressableScale>
  );
}

/** How far through the card: a hairline across its foot. */
export function Progress({ fraction }: { fraction: number }) {
  const t = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no" style={{ height: space.xxs, borderRadius: space.xxs, backgroundColor: t.c.surface3, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%`, height: '100%', backgroundColor: t.c.text }} />
    </View>
  );
}

/** Loading, or what went wrong with a way to try again, in the card's middle. */
export function CardState({ error, onRetry }: { error?: string | null; onRetry?: () => void }) {
  const t = useTheme();
  if (!error) return <ActivityIndicator color={t.c.textSecondary} accessibilityLabel="Loading" />;
  return (
    <View style={{ alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.xxl }}>
      <SymbolView name="wifi.slash" size={28} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
      <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
        {error}
      </Text>
      {onRetry && <Button label="Try again" variant="secondary" compact onPress={onRetry} />}
    </View>
  );
}
