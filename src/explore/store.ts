/**
 * What Explore keeps on the phone, and nowhere else: what's been learned of the one watching (the
 * profile), and the cards they saved.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import type { Card } from './cards';
import { EMPTY_PROFILE, learn, type Profile, type Watch } from './rank';

const PROFILE = 'athannow.explore.profile.v1';
const SAVED = 'athannow.explore.saved.v1';
/** Cards seen longer ago than this are forgotten (they're new again). */
const FORGET_SEEN_MS = 60 * 86_400_000;

let profile: Profile = EMPTY_PROFILE;
let saved: Card[] = [];
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function loadExplore(): Promise<void> {
  loaded ??= (async () => {
    try {
      const [p, s] = await Promise.all([AsyncStorage.getItem(PROFILE), AsyncStorage.getItem(SAVED)]);
      if (p) profile = { ...EMPTY_PROFILE, ...(JSON.parse(p) as Profile) };
      if (s) saved = JSON.parse(s) as Card[];
      const now = Date.now();
      profile.seen = Object.fromEntries(Object.entries(profile.seen).filter(([, at]) => now - at < FORGET_SEEN_MS));
    } catch {
      // a fresh start
    }
    changed();
  })();
  return loaded;
}

export const getProfile = () => profile;

/** A card has left the screen: what its watching says is learned. */
export function recordWatch(card: Card, w: Watch) {
  profile = learn(profile, card, w, Date.now());
  AsyncStorage.setItem(PROFILE, JSON.stringify(profile)).catch(() => {});
}

export function isSaved(id: string) {
  return saved.some((c) => c.id === id);
}

export function toggleSaved(card: Card) {
  saved = isSaved(card.id) ? saved.filter((c) => c.id !== card.id) : [card, ...saved];
  AsyncStorage.setItem(SAVED, JSON.stringify(saved)).catch(() => {});
  changed();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useSaved = () => useSyncExternalStore(subscribe, () => saved);
