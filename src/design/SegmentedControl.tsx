import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import React from 'react';

import { haptic } from './haptics';
import { useTheme } from './theme';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

/**
 * The system's own segmented control (SwiftUI's segmented picker): its look, its thumb sliding under
 * the finger, its haptics and VoiceOver, as in Settings and Calendar. Full width.
 */
export function SegmentedControl<T extends string>({ options, value, onChange }: { options: SegmentOption<T>[]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <Host matchContents={{ vertical: true }} colorScheme={t.scheme} style={{ alignSelf: 'stretch' }}>
      <Picker
        selection={value}
        onSelectionChange={(v: T) => {
          if (v === value) return;
          haptic.select();
          onChange(v);
        }}
        modifiers={[pickerStyle('segmented')]}
      >
        {options.map((o) => (
          <SwiftText key={o.value} modifiers={[tag(o.value)]}>
            {o.label}
          </SwiftText>
        ))}
      </Picker>
    </Host>
  );
}
