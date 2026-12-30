import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SearchContent, SearchRow, SearchRun } from 'quran-reader';
import { useEffect, useMemo, useState } from 'react';
import type { SFSymbol } from 'sf-symbols-typescript';

import { getSurah, SURAHS, type Surah } from '../../data/surahs';
import { pageForSurah, TOTAL_PAGES } from '../../data/surahPages';
import { firstAyahOnPage, pageForAyah } from '../../quran/pageLayout';
import { JUZ_START } from '../../utils/mushaf';
import { normalizeArabic, searchAyat, searchMeaning, warmSearchIndex, type AyahHit } from '../../utils/quran';

const RECENT_KEY = 'athannow.quran.recentSearches.v1';
const RECENT_MAX = 8;
// More than this many ayahs and the list says so; the words are better narrowed.
const AYAH_LIMIT = 100;

type Jump = { key: string; icon: SFSymbol; title: string; subtitle: string; go: () => void };

/** Folds a name for matching: no case, accents, hyphens, apostrophes or a leading "al". */
function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['‘’`ʿʾ\-\s]/g, '')
    .replace(/^(adh|ash|al|an|ar|as|at|ad|az)(?=[a-z]{3})/, '')
    .replace(/h$/, '');
}

const FOLDED = SURAHS.map((s) => ({ surah: s, name: fold(s.transliteration), meaning: s.translation.toLowerCase() }));

/** Surahs matching the query: by number, name (however it's spelled), meaning or Arabic name. */
function matchSurahs(query: string): Surah[] {
  const q = query.trim();
  if (!q) return SURAHS;
  if (/^\d{1,3}$/.test(q)) {
    const s = getSurah(Number(q));
    return s ? [s] : [];
  }
  const f = fold(q);
  const lower = q.toLowerCase();
  const scored = FOLDED.map(({ surah, name, meaning }) => {
    let score = 0;
    if (f && name.startsWith(f)) score = 3;
    else if (f && name.includes(f)) score = 2;
    else if (meaning.includes(lower) || surah.arabicName.includes(q)) score = 1;
    return { surah, score };
  }).filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score || a.surah.id - b.surah.id);
  return scored.map((x) => x.surah);
}

/** A text as runs, each holding what was searched for or not: a few pieces rather than a word each. */
function runs(tokens: string[], hit: (w: string) => boolean): SearchRun[] {
  const out: SearchRun[] = [];
  tokens.forEach((w, i) => {
    const h = hit(w);
    const last = out[out.length - 1];
    if (last && last.hit === h) last.t += ' ' + w;
    else out.push({ t: (i ? ' ' : '') + w, hit: h });
  });
  return out;
}

export interface QuranSearchOptions {
  /** Search is showing: the recent searches load, and the query empties when it closes. */
  active: boolean;
  /** Put in the field as search opens. */
  initialQuery?: string;
  onClose: () => void;
  currentSurahId: number;
  onSelect: (surahId: number) => void;
  /** Jump to a specific "surah:ayah" reference (e.g. "2:286"). */
  onSelectVerse?: (verseKey: string) => void;
  /** Jump to a 1-based mushaf page number. */
  onSelectPage?: (page: number) => void;
}

/**
 * What search finds, for the native results list. Type a surah (any spelling: "baqara", "yasin",
 * "kahf"), a reference ("2:255", "2 255", "baqarah 255"), a page ("page 50", or any number past 114), a
 * juz ("juz 30"), or words, in English ("mercy", "patience") or Arabic. Results come as quick jumps,
 * then surahs, then ayahs. `put` is text to put in the field (a recent search tapped), each time its
 * nonce changes.
 */
export function useQuranSearch({ active, initialQuery, onClose, currentSurahId, onSelect, onSelectVerse, onSelectPage }: QuranSearchOptions) {
  const [query, setQuery] = useState('');
  const [put, setPut] = useState({ text: '', nonce: 0 });
  const q = query.trim();
  const isArabic = /[؀-ۿ]/.test(q);

  useEffect(() => {
    if (!active) {
      setQuery('');
      setPut({ text: '', nonce: 0 });
    } else if (initialQuery) {
      setQuery(initialQuery);
      setPut((p) => ({ text: initialQuery, nonce: p.nonce + 1 }));
    }
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  // Searches that led somewhere, newest first; and the Quran loaded as search opens, so the first
  // words typed find ayahs at once.
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!active) return;
    warmSearchIndex();
    AsyncStorage.getItem(RECENT_KEY)
      .then((raw) => setRecent(raw ? (JSON.parse(raw) as string[]) : []))
      .catch(() => {});
  }, [active]);
  const remember = (text: string) => {
    const v = text.trim();
    if (!v) return;
    setRecent((r) => {
      const next = [v, ...r.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, RECENT_MAX);
      AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };
  const clearRecent = () => {
    setRecent([]);
    AsyncStorage.removeItem(RECENT_KEY).catch(() => {});
  };

  // Search closes first, then the reader goes there: whatever happens on the way, it's never left
  // open.
  const close = (then: () => void) => {
    if (q) remember(q);
    onClose();
    setTimeout(() => {
      try {
        then();
      } catch {
        // stays where it was
      }
    }, 0);
  };

  // Quick jumps: a reference, a page, a juz.
  const jumps = useMemo<Jump[]>(() => {
    const out: Jump[] = [];
    const lower = q.toLowerCase();
    // "2:255", "2.255", "2 255"
    let ref = lower.match(/^(\d{1,3})\s*[:. ]\s*(\d{1,3})$/);
    let surahId = ref ? Number(ref[1]) : 0;
    let ayah = ref ? Number(ref[2]) : 0;
    // "baqarah 255", "al-kahf 10"
    if (!ref) {
      const named = lower.match(/^([a-z'‘’\- ]{3,}?)\s*[: ]\s*(\d{1,3})$/);
      if (named) {
        const s = matchSurahs(named[1])[0];
        if (s) {
          surahId = s.id;
          ayah = Number(named[2]);
          ref = named;
        }
      }
    }
    const s = surahId ? getSurah(surahId) : undefined;
    if (ref && s && ayah >= 1 && ayah <= s.totalVerses && onSelectVerse) {
      out.push({ key: 'verse', icon: 'text.book.closed.fill', title: `${s.transliteration} ${s.id}:${ayah}`, subtitle: 'Go to this ayah', go: () => close(() => onSelectVerse(`${s.id}:${ayah}`)) });
    }
    const labelled = lower.match(/^(?:page|pg|p)\s*(\d{1,3})$/);
    // A number alone is a page, a surah and a juz at once, each offered.
    const plain = /^\d{1,3}$/.test(lower) ? Number(lower) : 0;
    const page = labelled ? Number(labelled[1]) : plain;
    if (page >= 1 && page <= TOTAL_PAGES && onSelectPage) {
      const on = getSurah(firstAyahOnPage(page)?.surah ?? 0);
      out.push({ key: 'page', icon: 'book.pages.fill', title: `Page ${page}`, subtitle: on ? on.transliteration : 'Go to this page', go: () => close(() => onSelectPage(page)) });
    }
    const juz = lower.match(/^(?:juz|juzz|jz|j|para)\s*(\d{1,2})$/);
    const j = juz ? Number(juz[1]) : plain;
    if (j >= 1 && j <= 30 && onSelectPage) {
      out.push({ key: 'juz', icon: 'square.stack.fill', title: `Juz ${j}`, subtitle: `From page ${JUZ_START[j - 1]}`, go: () => close(() => onSelectPage(JUZ_START[j - 1])) });
    }
    return out;
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const surahs = useMemo(() => (!q || jumps.some((x) => x.key === 'verse') ? [] : matchSurahs(q)), [q, jumps]);

  // Ayahs: Arabic text, or English meaning; alongside surah matches, not instead of them.
  const wantsAyahs = !jumps.length && (isArabic ? q.length >= 2 : /[a-z]/i.test(q) && q.replace(/[^a-z]/gi, '').length >= 3);
  const [hits, setHits] = useState<AyahHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!wantsAyahs) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const timer = setTimeout(() => {
      (isArabic ? searchAyat(q, AYAH_LIMIT) : searchMeaning(q, AYAH_LIMIT))
        .then((h) => !cancelled && setHits(h))
        .catch(() => !cancelled && (setHits([]), setFailed(true)))
        .finally(() => !cancelled && setSearching(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, wantsAyahs, isArabic]);

  // What the native list shows: each kind of result in a section of its own, counted.
  const content = useMemo<SearchContent>(() => {
    if (!q) {
      // Nothing typed: the recent searches, or nothing at all (just the field).
      return { sections: recent.length ? [{ title: 'Recent', clearable: true, rows: recent.map((r, i) => ({ id: `r${i}`, kind: 'recent' as const, title: r })) }] : [] };
    }
    const markEn = isArabic ? [] : q.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
    const markAr = isArabic ? normalizeArabic(q).split(' ').filter(Boolean) : [];
    const enHit = (w: string) => markEn.some((m) => w.toLowerCase().replace(/[^a-z']/g, '').startsWith(m));
    const arHit = (w: string) => markAr.some((m) => normalizeArabic(w).includes(m));
    const jumpRow = (j: Jump): SearchRow => ({ id: `j${j.key}`, kind: 'jump', title: j.title, subtitle: j.subtitle, symbol: j.icon });
    const sections: SearchContent['sections'] = [];
    const jump = (key: string, title: string) => {
      const found = jumps.filter((x) => x.key === key);
      if (found.length) sections.push({ title, rows: found.map(jumpRow) });
    };
    jump('verse', '1 ayah');
    jump('page', '1 page');
    if (surahs.length) {
      sections.push({
        title: surahs.length === 1 ? '1 surah' : `${surahs.length} surahs`,
        rows: surahs.map((s) => ({
          id: `s${s.id}`,
          kind: 'surah',
          number: s.id,
          title: s.transliteration,
          subtitle: `${s.type === 'meccan' ? 'Meccan' : 'Medinan'}, ${s.totalVerses} ayahs`,
          arabicName: s.arabicName,
          detail: `Page ${pageForSurah(s.id)}`,
          current: s.id === currentSurahId,
        })),
      });
    }
    jump('juz', '1 Juz');
    if (wantsAyahs && hits.length) {
      sections.push({
        title: hits.length >= AYAH_LIMIT ? `The first ${AYAH_LIMIT} ayahs` : hits.length === 1 ? '1 ayah' : `${hits.length} ayahs`,
        rows: hits.map((h) => ({
          id: `a${h.key}`,
          kind: 'ayah',
          title: `${h.surahName} ${h.key}`,
          detail: `Page ${pageForAyah(h.surahId, h.ayah)}`,
          arabic: runs(h.text.split(' '), arHit),
          english: h.translation ? runs(h.translation.split(' '), enHit) : undefined,
        })),
      });
    }
    const empty =
      sections.length || searching
        ? null
        : failed
          ? { title: 'Ayah search needs the internet once', symbol: 'wifi.slash', message: "It downloads the Quran's text one time, then works offline. Surah names, pages and 2:255 work now." }
          : { title: `No surah or ayah matches “${q}”`, symbol: 'magnifyingglass', message: 'Try a surah name, a reference like 2:255, a page, or another word.' };
    // One heading, "Results", over the first group; no counts, and none over the rest.
    const titled = sections.map((x, i) => ({ ...x, title: i === 0 ? 'Results' : '' }));
    return { sections: titled, busy: searching, empty };
  }, [q, isArabic, recent, jumps, surahs, wantsAyahs, hits, searching, failed, currentSurahId]);

  const select = (id: string) => {
    const rest = id.slice(1);
    if (id[0] === 'r') {
      const text = recent[Number(rest)] ?? '';
      setQuery(text);
      setPut((p) => ({ text, nonce: p.nonce + 1 }));
    } else if (id[0] === 'j') jumps.find((j) => j.key === rest)?.go();
    else if (id[0] === 's') close(() => onSelect(Number(rest)));
    else if (id[0] === 'a') close(() => onSelectVerse?.(rest));
  };

  return { query, setQuery, put, content, select, clearRecent };
}
