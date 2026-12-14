import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { palette } from '../theme/theme';

const STORAGE_KEY = 'athannow.bookmarks.v1';

/** Bookmark colours, tuned to read as ribbon ink on the paper palette. */
export const BOOKMARK_COLORS = palette.bookmark;
export type BookmarkColor = keyof typeof BOOKMARK_COLORS;
export const BOOKMARK_COLOR_NAMES: Record<BookmarkColor, string> = {
  red: 'Red',
  amber: 'Amber',
  green: 'Green',
  blue: 'Blue',
  violet: 'Violet',
};

export interface Bookmark {
  surahId: number;
  ayah: number;
  /** Snapshot of context shown in the bookmark manager. */
  surahName: string;
  /** Mushaf page: the unit the reader bookmarks. Older saves may lack it. */
  page?: number;
  /** A name of the reader's own ("Where I stopped", "For Friday"); without one, the page names it. */
  name?: string;
  /** Older saves have no colour; they show as red. */
  color?: BookmarkColor;
  createdAt: number;
}

export function bookmarkColor(b: Bookmark): string {
  return BOOKMARK_COLORS[b.color ?? 'red'];
}

/** The same ayah: older saves without a page are told apart by it. */
const sameAyah = (a: { surahId: number; ayah: number }, b: { surahId: number; ayah: number }) => a.surahId === b.surahId && a.ayah === b.ayah;

/** Today, Yesterday, or the date: when a bookmark was made, to tell them apart. */
export function savedWhen(b: Bookmark, now = new Date()): string {
  const d = new Date(b.createdAt);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

export function useBookmarks() {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => raw && setBookmarks(JSON.parse(raw)))
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const update = useCallback((fn: (prev: Bookmark[]) => Bookmark[]) => {
    setBookmarks((prev) => {
      const next = fn(prev);
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  /** Bookmarks a page: one to a page, most recent first; marking it again moves it to the top. */
  const setPageBookmark = useCallback(
    (spot: { page: number; surahId: number; ayah: number; surahName: string }, color: BookmarkColor) => {
      update((prev) => [{ ...spot, color, createdAt: Date.now() }, ...prev.filter((b) => b.page !== spot.page && !sameAyah(b, spot))]);
    },
    [update],
  );

  /** Names a bookmark, or takes its name off (an empty name). */
  const renameBookmark = useCallback(
    (target: { surahId: number; ayah: number; page?: number }, name: string) =>
      update((prev) => prev.map((b) => ((target.page != null && b.page === target.page) || (target.page == null && sameAyah(b, target)) ? { ...b, name: name.trim() || undefined } : b))),
    [update],
  );

  const removeBookmark = useCallback((target: { surahId: number; ayah: number }) => update((prev) => prev.filter((b) => !sameAyah(b, target))), [update]);

  /** Takes off every bookmark on a page. */
  const clearPage = useCallback((page: number) => update((prev) => prev.filter((b) => b.page !== page)), [update]);

  const bookmarkForPage = useCallback((page: number) => bookmarks.find((b) => b.page === page), [bookmarks]);
  const bookmarksOnPage = useCallback((page: number) => bookmarks.filter((b) => b.page === page), [bookmarks]);
  const bookmarkForAyah = useCallback((surahId: number, ayah: number) => bookmarks.find((b) => sameAyah(b, { surahId, ayah })), [bookmarks]);

  return { bookmarks, ready, bookmarkForPage, bookmarksOnPage, bookmarkForAyah, setPageBookmark, removeBookmark, renameBookmark, clearPage };
}
