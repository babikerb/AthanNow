import { Host, Picker, Text as SwiftText } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import React from 'react';

import { haptic } from './haptics';
import { space } from '../theme/theme';
import { useTheme } from './theme';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

/**
 * The system's own segmented control (SwiftUI's segmented picker): its look, its thumb sliding under
 * the finger, its haptics and VoiceOver, as in Settings and Calendar. Full width. Its height is held
 * from the first frame: SwiftUI only reports it a frame later, and what's under it would jump down.
 */
export function SegmentedControl<T extends string>({ options, value, onChange }: { options: SegmentOption<T>[]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <Host matchContents={{ vertical: true }} colorScheme={t.scheme} style={{ alignSelf: 'stretch', minHeight: space.xxxl }}>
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
