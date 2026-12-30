import { SymbolView } from 'expo-symbols';
import React from 'react';
import { View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { Glass, GlassButton } from './Glass';
import { PressableScale } from './PressableScale';
import { useTheme } from './theme';
import { radius, space, type } from '../theme/theme';

/** Apple's minimum touch target: every icon control is at least this big to tap. */
export const TOUCH_TARGET = 44;

/** A 44 point square to tap, with its icon centred in it. */
export function IconTarget({ children }: { children: React.ReactNode }) {
  return <View style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' }}>{children}</View>;
}

/** The symbol inside a round glass button, the same size everywhere. */
function Glyph({ name, accent, disabled }: { name: SFSymbol; accent?: boolean; disabled?: boolean }) {
  const t = useTheme();
  return <SymbolView name={name} size={type.scale.body.size} weight="semibold" tintColor={accent ? t.c.onAccent : disabled ? t.c.glyphQuiet : t.c.text} style={{ width: space.xl, height: space.xl }} />;
}

/**
 * The round glass icon, without a press handler, to be the label of a native menu: it looks the same
 * as an IconButton.
 */
export function RoundIcon({ name, label, disabled, tint }: { name: SFSymbol; label?: string; disabled?: boolean; tint?: 'accent' }) {
  const t = useTheme();
  const accent = tint === 'accent' && !disabled;
  return (
    <View accessibilityLabel={label}>
      <Glass tint={accent ? t.c.accent : undefined} style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' }}>
        <Glyph name={name} accent={accent} disabled={disabled} />
      </Glass>
    </View>
  );
}

/**
 * The app's round icon button, in the same Liquid Glass as the tab bar and the headers: close, share,
 * add, search, previous and next. 44 points across, all of it to tap.
 */
export function IconButton({
  name,
  label,
  onPress,
  disabled,
  tint,
  hint,
  plain,
}: {
  name: SFSymbol;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Tinted with the accent: the sheet's main action. */
  tint?: 'accent';
  hint?: string;
  /** The glyph alone, for a control already on glass (the reciter's bar): glass in glass draws badly. */
  plain?: boolean;
}) {
  const t = useTheme();
  const accent = tint === 'accent' && !disabled;
  if (plain) {
    return (
      <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled }}>
        <IconTarget>
          <Glyph name={name} disabled={disabled} />
        </IconTarget>
      </PressableScale>
    );
  }
  return (
    <GlassButton onPress={onPress} label={label} hint={hint} disabled={disabled} tint={accent ? t.c.accent : undefined} style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, borderRadius: radius.pill }}>
      <Glyph name={name} accent={accent} disabled={disabled} />
    </GlassButton>
  );
}
