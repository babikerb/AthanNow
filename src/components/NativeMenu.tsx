import { Menu, Host, RNHostView } from '@expo/ui/swift-ui';
import React, { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * A native iOS pull-down menu on a React Native label: tap the label and the system menu opens from
 * it. `items` are @expo/ui SwiftUI elements (Button, Toggle, Picker, Section, Divider). The label
 * should hold no buttons of its own, so the tap reaches the menu.
 *
 * The label is always laid out at a set size: `width` and `height` if given; without a width it fills
 * the space it's given (flex), measured first. Left to measure its label inside SwiftUI, the menu
 * could end up the wrong size and out of place (the player's reciter slipping above its stop button).
 */
export function NativeMenu({
  children,
  items,
  width,
  height,
  style,
  colorScheme,
}: {
  children: React.ReactElement;
  items: React.ReactNode;
  width?: number;
  height: number;
  style?: StyleProp<ViewStyle>;
  colorScheme?: 'light' | 'dark';
}) {
  const [measured, setMeasured] = useState(0);
  if (width != null) {
    return (
      <Host style={[{ width, height }, style]} colorScheme={colorScheme} ignoreSafeArea="all">
        <Menu label={<RNHostView>{children}</RNHostView>}>{items}</Menu>
      </Host>
    );
  }
  return (
    <View style={[{ flex: 1, height }, style]} onLayout={(e) => setMeasured(Math.round(e.nativeEvent.layout.width))}>
      {measured > 0 ? (
        <Host style={{ width: measured, height }} colorScheme={colorScheme} ignoreSafeArea="all">
          <Menu
            label={
              <RNHostView>
                <View style={{ width: measured, height, flexDirection: 'row' }}>{children}</View>
              </RNHostView>
            }
          >
            {items}
          </Menu>
        </Host>
      ) : null}
    </View>
  );
}
