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
