import { SymbolView, type SFSymbol } from 'expo-symbols';
import React, { useMemo, useRef } from 'react';
import { Animated, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, space, TOUCH_TARGET, type } from '../theme/theme';
import { GlassButton } from './Glass';
import { IconButton } from './IconButton';
import { Text } from './Text';
import { useTheme } from './theme';

export type HeaderAction = {
  /** Read by VoiceOver. */
  label: string;
  hint?: string;
  onPress: () => void;
} & (
  | { /** A round glass button with this symbol. */ icon: SFSymbol; text?: never; content?: never }
  | { /** A glass capsule with this word (and an optional symbol before it). */ text: string; icon?: SFSymbol; content?: never }
  | { /** A round glass button around this (the goal rings). */ content: React.ReactNode; icon?: never; text?: never }
);

/**
 * Every tab's header: the large title at the left and its actions at the right as floating glass
 * buttons, the same Liquid Glass as the tab bar (round for a symbol, a capsule for a word). A hairline
 * comes in under it once the content scrolls beneath (pass `scrolled` from useHeaderScroll).
 */
export function ScreenHeader({
  title,
  actions = [],
  scrolled,
  floating,
}: {
  title: string;
  actions?: HeaderAction[];
  scrolled?: Animated.AnimatedInterpolation<number>;
  /** Over full-screen content (Explore's cards): no ground of its own, so what's under it shows. */
  floating?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const gutter = width <= 375 ? t.spacing.lg : t.spacing.xl;
  return (
    <View style={{ paddingTop: insets.top + t.spacing.xs, paddingBottom: t.spacing.sm, paddingHorizontal: gutter, backgroundColor: floating ? undefined : t.c.bg, zIndex: 2 }} pointerEvents={floating ? 'box-none' : 'auto'}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, minHeight: TOUCH_TARGET }} pointerEvents={floating ? 'box-none' : 'auto'}>
        <Text variant="title1" header maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ flex: 1 }}>
          {title}
        </Text>
        {actions.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            {actions.map((a) => (
              <HeaderButton key={a.label} action={a} />
            ))}
          </View>
        ) : null}
      </View>
      {scrolled ? (
        <Animated.View
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: t.c.hairline, opacity: scrolled }}
        />
      ) : null}
    </View>
  );
}

function HeaderButton({ action }: { action: HeaderAction }) {
  if (action.icon && !action.text) return <IconButton name={action.icon} label={action.label} hint={action.hint} onPress={action.onPress} />;
  if (action.text) return <GlassCapsule text={action.text} icon={action.icon} label={action.label} hint={action.hint} onPress={action.onPress} />;
  return (
    <GlassButton onPress={action.onPress} label={action.label} hint={action.hint} style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, borderRadius: radius.pill }}>
      {action.content}
    </GlassButton>
  );
}

/** A word on a capsule of glass (and a symbol before it): the city, Today. Headers and sheets both use it. */
export function GlassCapsule({ text, icon, label, hint, onPress }: { text: string; icon?: SFSymbol; label?: string; hint?: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <GlassButton onPress={onPress} label={label ?? text} hint={hint} style={{ height: TOUCH_TARGET, borderRadius: radius.pill, paddingHorizontal: t.spacing.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        {icon ? <SymbolView name={icon} size={type.scale.subhead.size} weight="semibold" tintColor={t.c.text} style={{ width: space.lg, height: space.lg }} /> : null}
        <Text variant="subhead" numberOfLines={1} maxFontSizeMultiplier={1.6} style={{ fontWeight: '600', maxWidth: space.giant * 2 }}>
          {text}
        </Text>
      </View>
    </GlassButton>
  );
}

/**
 * The scroll position, for the header's hairline: give `onScroll` to an Animated.ScrollView (with
 * scrollEventThrottle 16) and `scrolled` to the ScreenHeader. Runs on the native driver.
 */
export function useHeaderScroll() {
  const y = useRef(new Animated.Value(0)).current;
  return useMemo(
    () => ({
      onScroll: Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true }),
      scrolled: y.interpolate({ inputRange: [0, space.sm], outputRange: [0, 1], extrapolate: 'clamp' }),
    }),
    [y],
  );
}
