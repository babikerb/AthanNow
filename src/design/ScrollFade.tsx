import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EdgeFade } from '../components/quran/EdgeFade';
import { useTabBarHeight } from '../hooks/useTabBarHeight';
import { fade } from '../theme/theme';
import { useTheme } from './theme';

/**
 * The fade every scrolling list in the app ends in, as the Quran tab's: the page's ground, solid
 * over what sits at the bottom edge (the floating tab bar, or the home indicator in a sheet), then
 * clearing over the last of the list. Functional only: the list runs out softly rather than being
 * cut by the bar. Put it after the scroll view, in the same container.
 *
 *   over="tabBar"  a tab's screen, under the floating tab bar
 *   over="home"    a sheet or full-screen page, over the home indicator (the default)
 */
export function ScrollFade({ over = 'home', color }: { over?: 'tabBar' | 'home'; color?: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();
  const solid = over === 'tabBar' ? tabBarHeight : insets.bottom;
  return <EdgeFade edge="bottom" color={color ?? t.c.bg} height={solid + fade.edge} solid={solid} />;
}

/** Room at the end of a list with a ScrollFade over home, so its last row comes clear of the fade. */
export function useScrollFadeRoom() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return insets.bottom + fade.edge + t.spacing.lg;
}
