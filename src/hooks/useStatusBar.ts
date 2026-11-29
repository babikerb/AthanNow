import { useFocusEffect } from '@react-navigation/native';
import { setStatusBarStyle, type StatusBarStyle } from 'expo-status-bar';
import { useCallback, useEffect } from 'react';

// The status bar's text follows what is behind it. Screens set their own style (`applyStatusBarStyle`);
// something laid over a screen for a while (a sheet, onboarding) overrides it and, when it goes, the
// screen's style comes back. Overrides stack, so a sheet over a sheet restores the right one.
let screenStyle: StatusBarStyle = 'light';
const overrides: { id: number; style: StatusBarStyle }[] = [];
let nextId = 1;

function show() {
  setStatusBarStyle(overrides.length ? overrides[overrides.length - 1].style : screenStyle, true);
}

/** The screen's own style: light text on a dark ground, dark text on a light one. */
export function applyStatusBarStyle(style: StatusBarStyle) {
  screenStyle = style;
  show();
}

/** Lays a style over the screen's until the returned function is called. */
export function overrideStatusBarStyle(style: StatusBarStyle): () => void {
  const id = nextId++;
  overrides.push({ id, style });
  show();
  return () => {
    const i = overrides.findIndex((o) => o.id === id);
    if (i >= 0) overrides.splice(i, 1);
    show();
  };
}

/** An override for as long as `active` holds (and the style can change meanwhile). */
export function useStatusBarOverride(active: boolean, style: StatusBarStyle) {
  useEffect(() => {
    if (!active) return;
    return overrideStatusBarStyle(style);
  }, [active, style]);
}

/**
 * Applies a status-bar style whenever this screen gains focus. Needed because the
 * native tab navigator keeps every screen mounted, so a plain <StatusBar> only
 * re-applies on a style change, returning to a screen would otherwise inherit the
 * previous tab's bar style and lose contrast (e.g. dark icons on a dark background).
 */
export function useFocusedStatusBar(style: StatusBarStyle) {
  useFocusEffect(
    useCallback(() => {
      applyStatusBarStyle(style);
    }, [style]),
  );
}
