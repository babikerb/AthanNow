import { createNativeBottomTabNavigator } from '@bottom-tabs/react-navigation';
import { NavigationContainer } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useState } from 'react';
import { Appearance, DynamicColorIOS, InteractionManager, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// Keep the native splash (icon on its exact background color, see
// app.json's `expo-splash-screen` config) on screen until settings + fonts
// are actually ready, instead of letting it auto-hide the instant the first
// JS frame draws, which would otherwise reveal the neutral loading `View`
// below for a beat, a visible color swap right after the splash.
SplashScreen.preventAutoHideAsync();

// Providers
import { OnboardingProvider, useOnboarding } from './src/context/OnboardingContext';
import { LocationProvider } from './src/context/LocationContext';
import { SettingsProvider, useSettings } from './src/context/SettingsContext';
import { ThemeProvider } from './src/context/ThemeContext';
import { colorTokens } from './src/design/tokens.generated';
import { ThemeProvider as DesignThemeProvider, useTheme as useDesignTheme } from './src/design/theme';
// The one weight used, from its own path: the package's index would bundle all eighteen.
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { LaunchSplash, SPLASH_BG } from './src/components/LaunchSplash';
import { OnboardingHost } from './src/components/OnboardingHost';
import { navigateToTab, navigationRef } from './src/navigation/navigationRef';
import { tabStack } from './src/navigation/TabStack';
import { requestOpenAyah, requestOpenGoals } from './src/navigation/openAyah';

// Side-effect import: defines the background-refresh task at module scope so the
// headless JS runtime can find it.
import { registerBackgroundRefresh } from './src/utils/backgroundRefresh';
import { configureNotificationHandler } from './src/utils/notifications';

// Foreground notification presentation behavior (set once at startup).
configureNotificationHandler();

// Screens
import AthanTab from './src/screens/AthanScreen';
import QiblaTab from './src/screens/QiblaScreen';
import ExploreTab from './src/screens/ExploreScreen';
import { guarded } from './src/components/ErrorBoundary';
import { EXPLORE_ENABLED, RECITATION_ENABLED } from './src/config/features';
import MushafTab from './src/screens/MushafScreen';
import { RecitationProvider } from './src/recitation/RecitationProvider';
import { useImmersive } from './src/navigation/immersive';
import { SurahPickerSheet } from './src/components/SurahPickerSheet';
import { WhatsNewPrompt } from './src/components/WhatsNewSheet';
import { requestOpenInQuran, type QuranTarget } from './src/navigation/openAyah';
import SettingsTab from './src/screens/SettingsScreen';

// Each tab on its own: one that fails to draw says so, and the others carry on.
const AthanScreen = guarded(AthanTab, 'Home');
// Quran and Settings are lists, so each sits in its own native stack under the native large title that
// collapses as the list scrolls (navigation/TabStack). Home and Qibla are the sky, full screen with no
// bar; the mushaf is drawn over the Quran tab's own screen (its bar hidden while reading) and is never
// pushed, so no back swipe can close it or fight its page turns.
const MushafScreen = tabStack('Quran', 'Quran', guarded(MushafTab, 'Quran'), {
  // Never a back swipe on the Quran tab: the reader turns its pages with horizontal swipes.
  gestureEnabled: false,
  fullScreenGestureEnabled: false,
});
const QiblaScreen = guarded(QiblaTab, 'Qibla');
const ExploreScreen = guarded(ExploreTab, 'Explore');
const SettingsScreen = tabStack('Settings', 'Settings', guarded(SettingsTab, 'Settings'));
// The Search tab is never shown: a tap on it opens search over the screen you're on.
const NoScreen = () => null;
import { noteAppOpened } from './src/utils/review';

const Tab = createNativeBottomTabNavigator();

// Decision (BRAND.md section 5, UI_LOOP_STATE standing decisions): keep the fully native UITabBar
// (iOS 26 Liquid Glass, native haptics). The library's custom `tabBar` slot renders in normal layout flow with no
// hit-testing outside its bounds, so a floating bar over the sky would shrink every screen and lose the glass bar.
// Styling comes from design tokens: accent tint = the one active-state marker, secondary text for the rest. No
// tabBarStyle background on purpose: a solid colour would replace the translucent glass/blur with a flat bar.
// Filled SF Symbols, solid and simple at tab size: the house for Home (the day's prayers), the gear
// for settings, the magnifying glass for Search. Explore, the Quran and the Qibla have glyphs of their own, drawn to the symbols'
// weight (scripts/draw-tab-icons.py, scripts/draw-quran-tab.py, scripts/draw-kaaba.py).
const tabIcon = (name: 'house' | 'gearshape' | 'magnifyingglass', _focused: boolean) =>
  // The magnifying glass has no filled form; it's solid enough as it is.
  ({ sfSymbol: name === 'magnifyingglass' ? name : `${name}.fill` }) as never;

/**
 * A tap on the Ayah of the day notification opens that ayah in the Quran tab, also when the tap
 * launched the app (the navigator is ready only after it mounts, hence `ready`).
 */
function useOpenAyahFromNotification(ready: boolean) {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!ready || !response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data;
    if (data?.openGoals && RECITATION_ENABLED) {
      Notifications.clearLastNotificationResponse();
      requestOpenGoals();
      navigateToTab('Quran');
      return;
    }
    const open = data?.openAyah as { surah?: number; ayah?: number } | undefined;
    if (!open?.surah || !open.ayah || !RECITATION_ENABLED) return;
    Notifications.clearLastNotificationResponse();
    requestOpenAyah(open.surah, open.ayah);
    navigateToTab('Quran');
  }, [ready, response]);
}

/**
 * How many of the other tabs are built ahead: none while the launch plays, then one at a time once
 * it's done. Opened for the first time, a tab is already drawn rather than an empty screen while it's
 * built. Nothing in a tab runs (compass, speech model, status bar) until it's the one on screen.
 * Held while the setup is up, then picked up where it left off.
 */
function useTabsAhead(launched: boolean) {
  const [ahead, setAhead] = useState(0);
  useEffect(() => {
    if (!launched) return;
    const ids = [1, 2, 3, 4].map((n) => setTimeout(() => setAhead((a) => Math.max(a, n)), n * 400));
    return () => ids.forEach(clearTimeout);
  }, [launched]);
  return ahead;
}

// The tab bar's glass turns light or dark by itself, from what's under it, whatever the app's scheme:
// its tints are colours that resolve against the bar's own look, so the selected tab reads on both.
const TAB_ACTIVE = DynamicColorIOS({ light: colorTokens.light.accentText, dark: colorTokens.dark.accent });
const TAB_INACTIVE = DynamicColorIOS({ light: colorTokens.light.textSecondary, dark: colorTokens.dark.textSecondary });

function MainTabs({ launched }: { launched: boolean }) {
  const { c } = useDesignTheme();
  const immersive = useImmersive();
  const [navReady, setNavReady] = useState(false);
  // The tab on screen: the bar shrinks as Explore's feed scrolls, and only there.
  const [tab, setTab] = useState('Athan');
  useOpenAyahFromNotification(navReady);
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const openInQuran = useCallback((to: QuranTarget) => {
    requestOpenInQuran(to);
    navigateToTab('Quran');
  }, []);
  // Not while the setup plays over Home: building tabs under it is what makes it stutter.
  const { active: onboardingActive } = useOnboarding();
  const { onboardingComplete } = useSettings();
  const ahead = useTabsAhead(launched && !onboardingActive && onboardingComplete);
  // Work that can wait for the app to be open: on a first run that's once the setup is done.
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      // Registers the periodic background refresh (idempotent).
      registerBackgroundRefresh();
      // Counts the day for the rating prompt, which only comes after steady use (utils/review).
      noteAppOpened().catch(() => {});
    });
    return () => task.cancel();
  }, []);
  return (
    // The app's ground behind the tabs, so one still being built is never black.
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <NavigationContainer ref={navigationRef} onReady={() => setNavReady(true)} onStateChange={(state) => setTab(state?.routes[state.index ?? 0]?.name ?? '')}>
        <Tab.Navigator
          tabBarActiveTintColor={TAB_ACTIVE}
          tabBarInactiveTintColor={TAB_INACTIVE}
          tabBarHidden={immersive}
          minimizeBehavior={EXPLORE_ENABLED && tab === 'Explore' ? 'onScrollDown' : 'never'}
        >
        <Tab.Screen
          name="Athan"
          component={AthanScreen}
          options={{
            title: 'Home',
            tabBarIcon: ({ focused }: { focused: boolean }) => tabIcon('house', focused)
          } as any}
        />
        {EXPLORE_ENABLED && (
          <Tab.Screen
            name="Explore"
            component={ExploreScreen}
            options={{
              title: 'Explore',
              lazy: ahead < 1,
              tabBarIcon: () => require('./assets/explore-tab.png')
            } as any}
          />
        )}
        {RECITATION_ENABLED && (
          <Tab.Screen
            name="Quran"
            component={MushafScreen}
            options={{
              title: 'Quran',
              lazy: ahead < 2,
              // An open mushaf, drawn by scripts/draw-quran-tab.py to sit beside the Kaaba.
              tabBarIcon: () => require('./assets/quran-tab.png')
            } as any}
          />
        )}
        <Tab.Screen
          name="Qibla"
          component={QiblaScreen}
          options={{
            title: 'Qibla',
            lazy: ahead < 3,
            // The Kaaba, drawn by scripts/draw-kaaba.py; tinted by the tab bar as the symbols are.
            tabBarIcon: () => require('./assets/kaaba-tab.png')
          } as any}
        />
        <Tab.Screen
          name="Settings"
          component={SettingsScreen}
          options={{
            title: 'Settings',
            lazy: ahead < 4,
            // A tab like the others, last in the bar (the set-apart circle is Search's, by iOS's design).
            tabBarIcon: ({ focused }: { focused: boolean }) => tabIcon('gearshape', focused)
          } as any}
        />
        {RECITATION_ENABLED && (
          <Tab.Screen
            name="Search"
            component={NoScreen}
            listeners={{ tabPress: () => setSearchOpen(true) }}
            options={{
              title: 'Search',
              // Set apart at the bar's end in its own glass circle (iOS 26): what the search role is for.
              // It opens the Quran's search over the screen you're on, as the reader's search does,
              // rather than switching to a screen of its own.
              role: 'search',
              preventsDefault: true,
              tabBarIcon: ({ focused }: { focused: boolean }) => tabIcon('magnifyingglass', focused)
            } as any}
          />
        )}
        </Tab.Navigator>
      </NavigationContainer>
      {RECITATION_ENABLED ? (
        <SurahPickerSheet
          mode="search"
          visible={searchOpen}
          onClose={closeSearch}
          currentSurahId={0}
          onSelect={(surah) => openInQuran({ surah })}
          onSelectVerse={(verse) => openInQuran({ verse })}
          onSelectPage={(page) => openInQuran({ page })}
        />
      ) : null}
      {/* Once, over Home, after an update: this version's changes (src/whatsNew). */}
      <WhatsNewPrompt launched={launched} onHome={tab === 'Athan'} />
    </View>
  );
}

function Root() {
  const { ready, onboardingComplete } = useSettings();
  const [launched, setLaunched] = useState(false);
  const [fontsLoaded] = useFonts({
    // Display face (BRAND.md): static SemiBold, family name matches design/tokens.json.
    'Fraunces-SemiBold': Fraunces_600SemiBold,
  });

  const appReady = ready && fontsLoaded;
  // A first run draws only the setup, over its own sky: Home and the tabs are built once it's done
  // (the moment Begin is tapped, behind the setup's fade). Once built they stay, so a replay or a
  // reset plays over them.
  const [tabsUp, setTabsUp] = useState(false);
  const showTabs = tabsUp || (appReady && onboardingComplete);
  useEffect(() => {
    if (showTabs && !tabsUp) setTabsUp(true);
  }, [showTabs, tabsUp]);

  // The native launch screen stays up until settings and fonts load. Then the app renders under an
  // identical overlay (LaunchSplash), which hides the native screen and animates into the app.
  if (!appReady) return <View style={{ flex: 1, backgroundColor: SPLASH_BG }} />;
  // The setup renders over the tabs when they're up (a replay), alone on a first run.
  return (
    <View style={{ flex: 1, backgroundColor: SPLASH_BG }}>
      {showTabs && <MainTabs launched={launched} />}
      <OnboardingHost />
      <LaunchSplash onDone={() => setLaunched(true)} />
    </View>
  );
}

/** Feeds the saved Appearance preference to the design theme and the native window (tab bar, keyboard, alerts). */
function AppThemes({ children }: { children: React.ReactNode }) {
  const { appearance, accessibility } = useSettings();
  useEffect(() => {
    Appearance.setColorScheme(appearance === 'system' ? 'unspecified' : appearance);
  }, [appearance]);
  return (
    <DesignThemeProvider preference={appearance} strongContrast={accessibility.strongContrast} calm={accessibility.calmSky} bold={accessibility.boldText}>
      {children}
    </DesignThemeProvider>
  );
}

/** The Quran tab's player, only when that tab is part of the build (config/features). */
function MaybeRecitation({ children }: { children: React.ReactNode }) {
  return RECITATION_ENABLED ? <RecitationProvider>{children}</RecitationProvider> : <>{children}</>;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <LocationProvider>
        <AppThemes>
          <ThemeProvider>
            <OnboardingProvider>
              <MaybeRecitation>
                <StatusBar style="light" />
                <Root />
              </MaybeRecitation>
            </OnboardingProvider>
          </ThemeProvider>
        </AppThemes>
        </LocationProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}
