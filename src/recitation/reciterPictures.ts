import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import type { Reciter } from './reciters';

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
let asking: Promise<Found | null> | null = null;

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

/** One lookup for everyone asking; a failed one is tried again the next time a picture is shown. */
function pictures(): Promise<Found | null> {
  if (fresh(found)) return Promise.resolve(found);
  asking ??= look().finally(() => (asking = null));
  return asking;
}

const pick = (r: Reciter, f: Found | null) => r.picture?.url ?? (r.qdc != null && fresh(f) ? f.byId[r.qdc] : undefined);

/** The address of a reciter's picture, once known; undefined while it's looked up or if there's none. */
export function useReciterPicture(reciter: Reciter): string | undefined {
  const [, redraw] = useState(0);
  const url = pick(reciter, found);
  useEffect(() => {
    if (url) return;
    let alive = true;
    pictures().then((f) => alive && f && redraw((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [url, reciter]);
  return url;
}
