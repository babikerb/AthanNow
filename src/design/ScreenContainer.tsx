import React from 'react';
import { Animated, RefreshControl, ScrollView, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTabBarClearance, useTabBarHeight } from '../hooks/useTabBarHeight';
import { LARGE_TITLE_LIST_END, LargeTitleScroll, NATIVE_LARGE_TITLES } from '../navigation/TabStack';
import { ScreenHeader, useHeaderScroll, type HeaderAction } from './ScreenHeader';
import { ScrollFade } from './ScrollFade';
import { Text } from './Text';
import { useTheme } from './theme';

export interface ScreenContainerProps {
  /** Large title (iOS large-title style). Omit for screens that draw their own header. */
  title?: string;
  subtitle?: string;
  /** Trailing header slot, e.g. an IconButton. */
  right?: React.ReactNode;
  /** With `sticky`: the header's actions, as floating glass buttons (see ScreenHeader). */
  actions?: HeaderAction[];
  /** Scrolls with pull-to-refresh when onRefresh is given. Default true. */
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Keep the title row fixed at the top while the content scrolls (like Calendar). */
  sticky?: boolean;
  /**
   * Under the tab stack's native large title (navigation/TabStack), when NATIVE_LARGE_TITLES is on: no
   * header of its own, and the system insets the list under the bar so the title collapses as it
   * scrolls. With the flag off, the screen falls back to its own header (title, sticky) as before.
   */
  nativeHeader?: boolean;
  /** Reserve space for the tab bar at the bottom. Default true. */
  tabBarInset?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/** Screen shell: ink background, safe areas, 20pt gutters, optional large title, keyboard-aware scrolling. */
export function ScreenContainer({ title, subtitle, right, actions, scroll = true, sticky, nativeHeader, refreshing, onRefresh, tabBarInset = true, contentStyle, children }: ScreenContainerProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarClear = useTabBarClearance();
  const tabBarHeight = useTabBarHeight();
  const { width } = useWindowDimensions();
  const gutter = width <= 375 ? t.spacing.lg : t.spacing.xl; // 16 on SE-width, 20 otherwise
  const bottom = tabBarInset ? tabBarClear : insets.bottom + t.spacing.xxl;
  const header_ = useHeaderScroll();
  // The content fades into the page's ground as it runs under the floating tab bar (or the home
  // indicator), the same fade as the Quran tab's, and the scroll bar stops above the bar.
  const fade = <ScrollFade over={tabBarInset ? 'tabBar' : 'home'} />;
  const indicator = tabBarInset ? { bottom: tabBarHeight } : undefined;

  const header =
    title || right ? (
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingTop: t.spacing.lg, paddingBottom: t.spacing.md }}>
        <View style={{ flex: 1 }}>
          {title ? (
            <Text variant="title1" header numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {title}
            </Text>
          ) : null}
          {subtitle ? (
            <Text variant="subhead" color="textSecondary" style={{ marginTop: t.spacing.xs }}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
      </View>
    ) : null;

  const pad = { paddingTop: insets.top, paddingHorizontal: gutter };
  if (!scroll) {
    return (
      <View style={[{ flex: 1, backgroundColor: t.c.bg }, pad, { paddingBottom: bottom }, contentStyle]}>
        {header}
        {children}
      </View>
    );
  }
  if (nativeHeader && NATIVE_LARGE_TITLES) {
    // The ScrollView is the screen's first view (no header, no wrapper but the bar's link), with the
    // system's insets and no top padding of its own: the large title sits above it and collapses with it.
    // The system's insets already clear the tab bar at the foot (and the scroll bar), so only a little
    // room is added there, not the tab bar's clearance again.
    return (
      <View style={{ flex: 1, backgroundColor: t.c.bg }}>
        <LargeTitleScroll>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[{ paddingHorizontal: gutter, paddingBottom: LARGE_TITLE_LIST_END }, contentStyle]}
            contentInsetAdjustmentBehavior="automatic"
            automaticallyAdjustKeyboardInsets
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.c.textSecondary} /> : undefined}
          >
            {children}
          </ScrollView>
        </LargeTitleScroll>
        {fade}
      </View>
    );
  }
  if (sticky) {
    return (
      <View style={{ flex: 1, backgroundColor: t.c.bg }}>
        <ScreenHeader title={title ?? ''} actions={actions} scrolled={header_.scrolled} />
        <Animated.ScrollView
          style={{ flex: 1 }}
          onScroll={header_.onScroll}
          scrollEventThrottle={16}
          scrollIndicatorInsets={indicator}
          contentContainerStyle={[{ paddingHorizontal: gutter, paddingBottom: bottom }, contentStyle]}
          contentInsetAdjustmentBehavior="never"
          // No bounce when it all fits on the screen (unless it can be pulled to refresh).
          alwaysBounceVertical={!!onRefresh}
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.c.textSecondary} /> : undefined}
        >
          {children}
        </Animated.ScrollView>
        {fade}
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: t.c.bg }}>
      <ScrollView
        style={{ flex: 1, backgroundColor: t.c.bg }}
        scrollIndicatorInsets={indicator}
        contentContainerStyle={[pad, { paddingBottom: bottom }, contentStyle]}
        contentInsetAdjustmentBehavior="never"
        alwaysBounceVertical={!!onRefresh}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.c.textSecondary} /> : undefined}
      >
        {header}
        {children}
      </ScrollView>
      {fade}
    </View>
  );
}
