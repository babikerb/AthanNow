import { SymbolView } from 'expo-symbols';
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { Button } from './Button';
import { Text } from './Text';
import { useTheme } from './theme';
import { glyph } from './tokens';

export interface EmptyStateProps {
  /** One SF Symbol over the words, in the same quiet colour and size everywhere. */
  glyph?: SFSymbol;
  title?: string;
  /** A line under the title: what to do next. */
  line?: string;
  /** A way on (try again, or the first step). */
  action?: { label: string; onPress: () => void };
  /** Fills the space it's in and centres itself (a whole screen). */
  fill?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The one look for a list with nothing in it, or a screen that couldn't load: a glyph, a title, a
 * line, and an optional action, centred. Every empty and error state in the app uses it.
 */
export function EmptyState({ glyph: name, title, line, action, fill, style }: EmptyStateProps) {
  const t = useTheme();
  return (
    <View
      style={[
        { alignItems: 'center', gap: t.spacing.sm, paddingHorizontal: t.spacing.xxl },
        fill && { flex: 1, justifyContent: 'center' },
        style,
      ]}
    >
      {name ? <SymbolView name={name} size={glyph.state} tintColor={t.c.textSecondary} style={{ width: t.spacing.xxxl, height: t.spacing.xxxl }} /> : null}
      {title ? (
        <Text variant="headline" header style={{ textAlign: 'center' }}>
          {title}
        </Text>
      ) : null}
      {line ? (
        <Text variant="subhead" color="textSecondary" style={{ textAlign: 'center' }}>
          {line}
        </Text>
      ) : null}
      {action ? <Button label={action.label} variant="secondary" compact onPress={action.onPress} style={{ alignSelf: 'center', marginTop: t.spacing.sm }} /> : null}
    </View>
  );
}

/** What went wrong, with a way to try again: an EmptyState with the error's glyph by default. */
export function ErrorState({ glyph: name = 'exclamationmark.triangle.fill', onRetry, retryLabel = 'Try again', ...rest }: Omit<EmptyStateProps, 'action'> & { onRetry?: () => void; retryLabel?: string }) {
  return <EmptyState glyph={name} action={onRetry ? { label: retryLabel, onPress: onRetry } : undefined} {...rest} />;
}
