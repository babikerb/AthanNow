import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import { storeRating, type StoreRating } from './logic';

/** The app on the App Store, looked up by its id (public, no key). */
const LOOKUP_URL = 'https://itunes.apple.com/lookup?id=6778671171&country=us';
const KEY = 'athannow_store_rating';
/** A lookup that hasn't answered by then is given up on; the card keeps what it had. */
const TIMEOUT_MS = 8000;

// Read as soon as this module loads (the setup imports it at launch), so a rating seen before is
// there for the first frame of the welcome step.
let known: StoreRating | null = null;
const cached: Promise<StoreRating | null> = AsyncStorage.getItem(KEY)
  .then((raw) => {
    const r = raw ? (JSON.parse(raw) as StoreRating) : null;
    if (r && typeof r.average === 'number' && r.averageLabel && r.countLabel) known = known ?? r;
    return known;
  })
  .catch(() => null);

let fetched: Promise<StoreRating | null> | null = null;

/** Asks the store once a launch; a failure leaves the last rating as it was. */
function lookUp(): Promise<StoreRating | null> {
  if (fetched) return fetched;
  fetched = (async () => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(LOOKUP_URL, { signal: abort.signal });
      if (!res.ok) return known;
      const json = (await res.json()) as { results?: { averageUserRating?: unknown; userRatingCount?: unknown }[] };
      const r = storeRating(json.results?.[0]);
      if (r) {
        known = r;
        AsyncStorage.setItem(KEY, JSON.stringify(r)).catch(() => {});
      }
      return known;
    } catch {
      // Offline, or slow: next launch tries again.
      fetched = null;
      return known;
    } finally {
      clearTimeout(timer);
    }
  })();
  return fetched;
}

/**
 * The app's App Store rating: the last one seen at once (if any), the store's own as soon as it
 * answers. Null where there are no ratings yet and none was ever seen.
 */
export function useAppStoreRating(enabled: boolean): StoreRating | null {
  const [rating, setRating] = useState<StoreRating | null>(known);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    cached.then((r) => {
      if (live && r) setRating((cur) => cur ?? r);
    });
    lookUp().then((r) => {
      if (live && r) setRating(r);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return rating;
}
