import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

type Events = { onVolumeChange: (e: { volume: number }) => void };
type Native = { addListener<K extends keyof Events>(name: K, fn: Events[K]): EventSubscription };

const native = requireOptionalNativeModule<Native>('VolumeButtons');

/**
 * Calls `fn` when the volume buttons (or Control Centre) change the volume. Nothing in a build
 * without the module. Returns a function that stops listening.
 */
export function onVolumeButtons(fn: (volume: number) => void): () => void {
  if (!native) return () => {};
  const sub = native.addListener('onVolumeChange', (e) => fn(e.volume));
  return () => sub.remove();
}
