import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Image } from 'react-native';

import { RECITERS } from './reciters';

// The reciters' pictures: from Quran Foundation's API (the recitations' own source), looked up there
// and shown from its servers, never built into the app; its terms have anything kept for a week at
// most, so they're looked up again after that. The two it has none of are from Wikimedia Commons
// (`picture` in reciters.ts). All are credited in Settings.

const API = 'https://api.qurancdn.com/api/qdc/audio/reciters?fields=profile_picture&locale=en';
const FILES = 'https://static.qurancdn.com/';
const KEY = 'athannow.reciterPictures.v1';
/** A day inside the week they may be kept for. */
const KEEP_MS = 6 * 24 * 60 * 60 * 1000;

interface Found {
  at: number;
  /** quran.com's reciter id to the picture's address. */
  byId: Record<string, string>;
}

let found: Found | null = null;

const fresh = (f: Found | null): f is Found => !!f && Date.now() - f.at < KEEP_MS && f.at <= Date.now();

async function look(): Promise<Found | null> {
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  if (raw) {
    try {
      const kept = JSON.parse(raw) as Found;
      if (fresh(kept)) return (found = kept);
    } catch {
      // Unreadable: asked for again below.
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(API, { signal: ctrl.signal });
    if (!res.ok) return null;
    const { reciters } = (await res.json()) as { reciters: { id: number; profile_picture?: string }[] };
    const at = Date.now();
    const byId: Found['byId'] = {};
    // The time in the address: the phone's own copy of a picture isn't used past the week either.
    for (const r of reciters) if (r.profile_picture) byId[r.id] = `${FILES}${r.profile_picture}?at=${at}`;
    found = { at, byId };
    await AsyncStorage.setItem(KEY, JSON.stringify(found)).catch(() => {});
    return found;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Every reciter's picture by their id, once all of them are on the phone; null until then. */
let ready: Record<string, string> | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/**
 * Looks the pictures up and loads them all. They show together or not at all: with no connection, or
 * one that can't be had, the reciters are their names alone, with nothing standing in for a face.
 * Called ahead of time (the Quran tab, built before it's opened) and again as the reciters are opened.
 */
export function loadReciterPictures(): Promise<void> {
  if (ready && fresh(found)) return Promise.resolve();
  loading ??= (async () => {
    const f = fresh(found) ? found : await look();
    if (!f) return;
    const all: Record<string, string> = {};
    for (const r of RECITERS) {
      const url = r.picture?.url ?? (r.qdc != null ? f.byId[r.qdc] : undefined);
      if (!url) return;
      all[r.id] = url;
    }
    const got = await Promise.all(Object.values(all).map((url) => Image.prefetch(url).catch(() => false)));
    if (!got.every(Boolean)) return;
    ready = all;
    listeners.forEach((l) => l());
  })()
    .catch(() => {})
    .finally(() => (loading = null));
  return loading;
}

const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** The reciters' pictures by their id, or null while there are none to show. */
export const useReciterPictures = () => useSyncExternalStore(listen, () => ready);
