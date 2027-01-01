import React from 'react';
import { nativeOnboardingAvailable } from 'onboarding';

import { NATIVE_ONBOARDING } from '../config/features';
import { Onboarding } from './Onboarding';
import { NativeOnboarding } from './onboarding/NativeOnboarding';

/** The first-run setup: the native one behind NATIVE_ONBOARDING (where the build has it), else the React Native one. */
export function OnboardingHost() {
  return NATIVE_ONBOARDING && nativeOnboardingAvailable ? <NativeOnboarding /> : <Onboarding />;
}
