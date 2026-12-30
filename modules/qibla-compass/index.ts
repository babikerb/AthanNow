import { Host } from '@expo/ui/swift-ui';
import { requireNativeView } from 'expo';
import { requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';

/** What the words under the dial need, sent only when one of them changes. */
export type CompassStatus = {
  /** The device has a magnetometer (every iPhone does). */
  available: boolean;
  /** The compass is there but no reading has come in since it started. */
  stalled: boolean;
  /** The first readings have agreed, so the dial points somewhere. */
  settled: boolean;
  /** Calibration: 3 within 20 degrees, 2 within 35, 1 within 50, 0 worse; -1 before any reading. */
  accuracy: number;
  /** The heading shown, whole degrees from true north. */
  heading: number;
  /** Facing the Qibla (at the compass's best accuracy). */
  aligned: boolean;
};

type NativeProps = {
  qiblaBearing: number;
  hasLocation: boolean;
  tolerance: number;
  declination: number;
  active: boolean;
  restartNonce: number;
  /** The sky's tone as #RRGGBB or #RRGGBBAA (the native side reads hex only). */
  textHex: string;
  secondaryHex: string;
  /** The glass wash inside the ring. */
  hairlineHex: string;
  /** The ring. */
  rimHex: string;
  accentHex: string;
  /** The sky behind the middle of the dial (the small disc the Kaaba rides on). */
  faceHex?: string;
  /** A set badge for the Kaaba: its circle and the Kaaba on it, the same facing or not. Empty for the ink's own. */
  badgeHex?: string;
  badgeGlyphHex?: string;
  /** The N E S W letters' size. */
  subheadSize: number;
  onStatus: (e: { nativeEvent: CompassStatus }) => void;
};

// iOS only, and optional: a build from before this module keeps the JavaScript compass.
const nativeModule = Platform.OS === 'ios' ? requireOptionalNativeModule('QiblaCompass') : null;

const NativeCompass: React.ComponentType<NativeProps> | null = (() => {
  if (!nativeModule) return null;
  try {
    return requireNativeView<NativeProps>('QiblaCompass');
  } catch {
    return null;
  }
})();

/** Whether this build draws the compass natively. */
export const hasNativeCompass = NativeCompass !== null;

export type QiblaCompassProps = Omit<NativeProps, 'onStatus'> & {
  /** The square the dial is drawn in (324 points at full size). */
  size: number;
  onStatus: (status: CompassStatus) => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * The Qibla compass, drawn in SwiftUI and turned by Core Location's heading at the display's own rate:
 * nothing passes through JavaScript on each reading. Facing the Qibla fills its ring with the accent, with one firm tap.
 */
export function QiblaCompass({ size, onStatus, style, ...rest }: QiblaCompassProps) {
  if (!NativeCompass) return null;
  const compass = React.createElement(NativeCompass, { ...rest, onStatus: (e) => onStatus(e.nativeEvent) });
  return React.createElement(Host, { style: [{ width: size, height: size }, style], children: compass });
}
