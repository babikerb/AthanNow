import { Host } from '@expo/ui/swift-ui';
import { requireNativeView } from 'expo';
import { requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { Platform, type ViewProps } from 'react-native';

/** Every choice the native setup sends back: see modules/onboarding/ios/OnboardingModel.swift. */
export type OnboardingActionType =
  | 'step'
  | 'requestLocation'
  | 'openCity'
  | 'skipLocation'
  | 'asr'
  | 'requestNotifications'
  | 'openSettings'
  | 'sound'
  | 'reminderBefore'
  | 'reciter'
  | 'skip'
  | 'finish';

export type NativeOnboardingProps = ViewProps & {
  /** What the app knows, as JSON (OnboardingState in OnboardingModel.swift). */
  state: string;
  onAction: (type: OnboardingActionType, value: string) => void;
};

type NativeProps = ViewProps & {
  state: string;
  onAction: (e: { nativeEvent: { type: OnboardingActionType; value: string } }) => void;
};

/** In this build: the native setup can be shown (iOS, with the module compiled in). */
export const nativeOnboardingAvailable = Platform.OS === 'ios' && !!requireOptionalNativeModule('Onboarding');

const Native: React.ComponentType<NativeProps> | null = nativeOnboardingAvailable ? requireNativeView('Onboarding') : null;

/** The first-run setup in SwiftUI, over whatever the app draws under it. Nothing in a build without it. */
export function OnboardingView({ state, onAction, ...rest }: NativeOnboardingProps) {
  if (!Native) return null;
  // A SwiftUI view can't sit straight inside a React Native view (Expo throws on mount, which is what
  // crashed build 127 at launch): it goes in a Host, which gets the layout style.
  const { style, ...other } = rest;
  return (
    <Host style={style} ignoreSafeArea="all" {...other}>
      <Native state={state} onAction={(e) => onAction(e.nativeEvent.type, e.nativeEvent.value)} />
    </Host>
  );
}
