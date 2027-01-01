import { SymbolView } from 'expo-symbols';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { Glass, GLASS_FORM_MS } from './Glass';
import { fire } from './haptics';
import { PressableScale } from './PressableScale';
import { controlTokens, radiiTokens as radius, typeTokens } from './tokens.generated';
import { Text, type TextColor } from './Text';
import { useTheme } from './theme';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: SFSymbol;
  /** Something drawn in the icon's place (a small progress ring), when a symbol won't say it. */
  leading?: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  accessibilityHint?: string;
  /** Smaller words and less room at the sides: buttons sharing a narrow row (a toast's choices). */
  compact?: boolean;
  /** Off, the button's glass dissolves and its words fade (for a button that comes and goes). */
  shown?: boolean;
  style?: StyleProp<ViewStyle>;
  /** A tap felt on press. iOS buttons don't buzz, so none unless a flow asks for one. */
  haptic?: 'none' | 'light' | 'select';
  /** Off, the words keep their size rather than shrinking to fit: for a short word in a popover, where
   *  a shrink-to-fit label can be measured taller than it is and stretch what holds it. */
  fit?: boolean;
  /** A plain filled capsule, no glass: for a modal or a card over another surface, where the system
   *  glass isn't drawn and only the words would show. */
  solid?: boolean;
}

export function Button({ label, onPress, variant = 'primary', icon, leading, loading, disabled, fullWidth, accessibilityHint, compact, shown = true, style, haptic = 'none', fit = true, solid = false }: ButtonProps) {
  const t = useTheme();
  const inactive = disabled || loading;
  const fg: TextColor = variant === 'primary' ? 'onAccent' : variant === 'destructive' ? 'danger' : variant === 'ghost' ? 'accentText' : 'text';
  // The words fade with the glass forming or dissolving round them (inside the glass, so the glass
  // itself never fades).
  const words = useRef(new Animated.Value(shown ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(words, { toValue: shown ? 1 : 0, duration: GLASS_FORM_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [shown, words]);
  const content = (
    <Animated.View style={{ opacity: words, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: t.spacing.sm, flexShrink: 1 }}>
      {leading && !loading ? leading : icon && !loading ? <SymbolView name={icon} size={typeTokens.scale.headline.size} tintColor={t.c[fg]} /> : null}
      <Text variant={compact ? 'subhead' : 'headline'} color={inactive && !loading ? 'textTertiary' : fg} numberOfLines={1} adjustsFontSizeToFit={fit} minimumFontScale={0.8} maxFontSizeMultiplier={1.6} style={{ opacity: loading ? 0 : 1, textAlign: 'center', flexShrink: 1, fontWeight: compact ? '600' : undefined }}>
        {label}
      </Text>
      {loading ? <ActivityIndicator color={t.c[fg]} style={StyleSheet.absoluteFill} /> : null}
    </Animated.View>
  );
  const inner = { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: t.spacing.sm, paddingHorizontal: compact ? t.spacing.md : t.spacing.xl } as const;

  // A plain filled capsule in the accent, where glass can't be drawn.
  if (solid && variant !== 'ghost') {
    return (
      <PressableScale
        onPress={onPress}
        disabled={inactive}
        haptic={haptic}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: !!inactive, busy: !!loading }}
        style={[{ alignSelf: fullWidth ? 'stretch' : 'flex-start' }, style]}
      >
        {({ pressed }) => (
          <View
            style={[
              inner,
              {
                minHeight: compact ? controlTokens.touch : controlTokens.button,
                borderRadius: radius.pill,
                borderCurve: 'continuous',
                backgroundColor: variant === 'primary' ? t.c.accent : t.c.surface2,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            {content}
          </View>
        )}
      </PressableScale>
    );
  }

  // A word alone, no surface: the quiet action beside another.
  if (variant === 'ghost') {
    return (
      <PressableScale
        onPress={onPress}
        disabled={inactive}
        haptic={haptic}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: !!inactive, busy: !!loading }}
        style={[{ alignSelf: fullWidth ? undefined : 'flex-start', width: fullWidth ? '100%' : undefined }, style]}
      >
        {({ pressed }) => <View style={[inner, { minHeight: controlTokens.touch, opacity: pressed ? 0.6 : 1 }]}>{content}</View>}
      </PressableScale>
    );
  }

  // The app's buttons are the system's glass, as the reader's: a capsule, the main action tinted in
  // the accent, the others clear. The glass is outermost and answers the touch itself.
  return (
    <Glass
      shown={shown}
      interactive={!inactive}
      tint={variant === 'primary' && !inactive ? t.c.accent : undefined}
      style={[
        { minHeight: variant === 'primary' ? controlTokens.button : controlTokens.touch, borderRadius: radius.pill, borderCurve: 'continuous', overflow: 'hidden', alignSelf: fullWidth ? 'stretch' : 'flex-start' },
        style,
      ]}
    >
      <Pressable
        onPress={() => {
          fire(haptic);
          onPress?.();
        }}
        disabled={inactive}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: !!inactive, busy: !!loading }}
        style={[inner, { flex: 1, minHeight: variant === 'primary' ? controlTokens.button : controlTokens.touch }]}
      >
        {content}
      </Pressable>
    </Glass>
  );
}
