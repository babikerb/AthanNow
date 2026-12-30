import React from 'react';
import { Switch } from 'react-native';

import { useTheme } from './theme';

/** Native UISwitch, tinted from tokens. Label is required for VoiceOver; the hint is read after it.
 *  No haptic of ours: the switch gives its own. */
export function Toggle({ value, onValueChange, label, hint, disabled }: { value: boolean; onValueChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Switch
      value={value}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityHint={hint}
      trackColor={{ false: t.c.surface3, true: t.c.accent }}
      ios_backgroundColor={t.c.surface3}
      onValueChange={onValueChange}
    />
  );
}
