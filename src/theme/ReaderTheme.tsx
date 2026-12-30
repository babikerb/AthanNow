import React, { useContext, useMemo } from 'react';

import { ThemeCtx, type Theme } from '../design/theme';
import { resolvePalette, type ColorScheme, type Palette } from '../design/tokens';
import { palette } from './theme';

/** The reader's own grey for a dark ground and its surfaces, in place of the app's violet. */
export function readerPalette(c: Palette, dark: boolean): Palette {
  if (!dark) return c;
  const g = palette.reader.dark;
  return { ...c, bg: g.bg, surface1: g.surface1, surface2: g.surface2, surface3: g.surface3 };
}

/**
 * The theme inside the Quran reader: in dark mode its ground and surfaces are neutral grey, not the
 * app's violet, so everything it shows (bars, player, sheets) reads as one with the page. Light is
 * unchanged. `scheme` sets the scheme too, as SchemeOverride does (the bars follow the page's own
 * colour); `enabled` false passes the app's theme through, so the provider can stay mounted.
 */
export function ReaderTheme({ scheme, enabled = true, children }: { scheme?: ColorScheme; enabled?: boolean; children: React.ReactNode }) {
  const parent = useContext(ThemeCtx);
  const value = useMemo<Theme | null>(() => {
    if (!parent) return null;
    const s = scheme ?? parent.scheme;
    if (!enabled && s === parent.scheme) return parent;
    const c = s === parent.scheme ? parent.c : resolvePalette(s, parent.highContrast);
    return { ...parent, scheme: s, c: enabled ? readerPalette(c, s === 'dark') : c };
  }, [parent, scheme, enabled]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}
