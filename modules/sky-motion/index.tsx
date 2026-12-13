import { requireNativeView } from 'expo';
import { requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { View, type ViewProps } from 'react-native';

type Props = ViewProps & {
  /** How far (pt) it may shift each way as the phone tilts. */
  amount: number;
};

const available = !!requireOptionalNativeModule('SkyMotion');
const NativeTilt: React.ComponentType<Props> | null = available ? requireNativeView('SkyMotion') : null;

/** Its children shift a little as the phone tilts, as the wallpaper does. A plain view in a build without it. */
export function TiltView({ amount, ...rest }: Props) {
  if (!NativeTilt) return <View {...rest} />;
  return <NativeTilt amount={amount} {...rest} />;
}
