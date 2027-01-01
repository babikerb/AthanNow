/**
 * The Quran tab: the printed mushaf with the recitation over it (src/screens/MushafScreen.tsx and
 * src/recitation). While off, the tab is hidden and the player isn't mounted, so it never takes the
 * lock screen controls. Needs background audio on in app.json (expo-audio enableBackgroundPlayback).
 */
export const RECITATION_ENABLED = true;

/**
 * The Explore tab: a feed of short talks, recitations and hadith (src/screens/ExploreScreen.tsx and
 * src/explore). Off for the first release: the tab isn't there, and nothing of it is fetched or run.
 */
export const EXPLORE_ENABLED = false;

/**
 * The Quran and Settings tabs under the system's navigation bar: the large title that collapses into
 * the bar as the list scrolls, the scroll edge effect (iOS 26) or the blurred bar (before), and on the
 * Quran tab the system search bar under the title (navigation/TabStack, design/ScreenContainer
 * `nativeHeader`, components/quran/QuranHome). False puts back the app's own fixed header
 * (design/ScreenHeader) on both, exactly as before.
 */
export const NATIVE_LARGE_TITLES = false;

/**
 * First-run setup as a native SwiftUI flow (modules/onboarding, hosted by
 * components/onboarding/NativeOnboarding.tsx over Home's sky). False, or a build without the module,
 * puts back the React Native setup (components/Onboarding.tsx) exactly as before.
 */
export const NATIVE_ONBOARDING = true;
