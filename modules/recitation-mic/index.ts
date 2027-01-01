import { Host } from '@expo/ui/swift-ui';
import { requireNativeView } from 'expo';
import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';

type RecitationMicEvents = {
  /** The microphone stopped on its own (builds before the listening loop). */
  onStop: (event: { reason: 'interrupted' | 'route' }) => void;
  /** While listening: what the last few seconds say, heard natively at a steady cadence. */
  onHeard: (event: HeardEvent) => void;
  /** No audio came in for a while: the microphone is being restarted once, on its own. */
  onStalled: (event: { restarting: boolean }) => void;
  /** Listening ended on its own and couldn't be put right (a stall after a restart, an interruption
   *  iOS won't resume, the media server resetting, a route that won't come back). */
  onMicError: (event: { code: MicErrorCode; message: string }) => void;
  /** An interruption began (a call, Siri), or listening came back after one. */
  onMicState: (event: { state: 'interrupted' | 'resumed' }) => void;
  /** The sheikh's clip playing: where it is in the recording, in ms. */
  onClipProgress: (event: { id: number; ms: number }) => void;
  /** The sheikh's clip ended, however it ended. */
  onClipEnded: (event: { id: number; reason: ClipEnd }) => void;
  /** A line for the diagnostics log: what the microphone and the clip player did. */
  onDiag: (event: { line: string }) => void;
};

/** How a clip of the sheikh's voice ended: played to its end, stopped, or given up on (the file
 *  couldn't be had, or in time, or the player never moved). */
export type ClipEnd = 'done' | 'stopped' | 'failed' | 'timeout';

export type MicErrorCode = 'stalled' | 'interrupted' | 'reset' | 'route' | 'model';

/** A hearing from the native listening loop. */
export type HeardEvent = {
  /** What the last few seconds say: words of bare Uthmani letters ('' while quiet). */
  text: string;
  /** Loudness (RMS) of the last second, and of the last 0.3 s. */
  level: number;
  tail: number;
  /** Samples heard since listening began. */
  total: number;
  /** How long the hearing took, in ms (0 while quiet: the model isn't run on silence). */
  ms: number;
  /** Quiet: nothing was heard, only the loudness reported. */
  quiet: boolean;
};

export type MicPermission = 'granted' | 'denied' | 'undetermined';

export type Heard = {
  /** What the last few seconds say: words of bare Uthmani letters. */
  text: string;
  /** Loudness (RMS) of the last second. */
  level: number;
  /** Loudness of the last 0.3 s: the voice still going this moment (a builds before it leaves it out). */
  tail?: number;
  /** Samples heard since start. */
  total: number;
  /** How long the hearing took, in ms. */
  ms: number;
};

export type RecentAudio = {
  /** 16 kHz mono float32 samples, base64. */
  audio: string;
  /** Loudness (RMS) of the last second. */
  level: number;
  /** Samples heard since start. */
  total: number;
};

declare class RecitationMicModuleType extends NativeModule<RecitationMicEvents> {
  permission(): Promise<MicPermission>;
  requestPermission(): Promise<boolean>;
  start(): Promise<void>;
  stop(): Promise<void>;
  listen?(window: number, every: number, quiet: number): Promise<void>;
  pause?(): Promise<void>;
  canListen?(): boolean;
  cue?(kind: 'start' | 'end'): Promise<void>;
  holdSession?(on: boolean): Promise<void>;
  recent(seconds: number): Promise<RecentAudio>;
  canHear(): boolean;
  loadHearing(model: string, tokens: string): Promise<void>;
  hear(seconds: number): Promise<Heard>;
  loadVowelHearing?(encoder: string, decoder: string, tokens: string): Promise<void>;
  hearVowels?(from: number, to: number): Promise<VowelsHeard>;
  playClip?(id: number, uri: string, from: number, to: number, wait: number): Promise<ClipEnd>;
  stopClip?(upTo: number, release: boolean): Promise<void>;
  prefetchClip?(uri: string): Promise<void>;
}

export type VowelsHeard = {
  /** What was recited, with its harakat. */
  text: string;
  /** How long the hearing took, in ms, and how much audio it heard, in seconds. */
  ms: number;
  seconds: number;
};

// iOS only. Optional so a build made before this module was added (or Expo Go) runs without
// following along instead of crashing at import.
const nativeModule: RecitationMicModuleType | null =
  Platform.OS === 'ios' ? requireOptionalNativeModule<RecitationMicModuleType>('RecitationMic') : null;

/** Whether this build has the microphone module at all. */
export const micAvailable = nativeModule !== null;

export async function micPermission(): Promise<MicPermission> {
  return nativeModule ? nativeModule.permission() : 'denied';
}

export async function requestMicPermission(): Promise<boolean> {
  return nativeModule ? nativeModule.requestPermission() : false;
}

// Whether the microphone or a held test session owns the audio session right now, as far as this side
// knows: other audio in the app (the reciter's player) leaves the session's category alone while it
// does, so playing never cuts the microphone off.
let micOn = false;
let sessionHeld = false;

/** Whether a listening session (or a memorization test holding the session) is active. */
export function micSessionActive(): boolean {
  return micOn || sessionHeld;
}

export async function startMic(): Promise<void> {
  if (!nativeModule) throw new Error('The microphone module is not in this build');
  micOn = true;
  await nativeModule.start();
}

export async function stopMic(): Promise<void> {
  micOn = false;
  await nativeModule?.stop();
}

/** Whether this build hears natively, sending onHeard events (no asking from JavaScript). */
export const canListenNatively = typeof nativeModule?.listen === 'function' && typeof nativeModule?.pause === 'function';

/**
 * Listening: the microphone on and the ring emptied, the last `window` seconds heard every `every`
 * seconds while louder than `quiet`, each hearing sent as onHeard.
 */
export async function listenMic(window: number, every: number, quiet: number): Promise<void> {
  if (!nativeModule?.listen) throw new Error('This build cannot listen');
  micOn = true;
  await nativeModule.listen(window, every, quiet);
}

/** Listening paused: nothing more is heard. In a held test the microphone stays on (nothing changes
 *  under the sheikh's voice); otherwise it goes off. */
export async function pauseMic(): Promise<void> {
  micOn = false;
  if (nativeModule?.pause) await nativeModule.pause();
  else await nativeModule?.stop();
}

export function addHeardListener(listener: (event: HeardEvent) => void): () => void {
  if (!nativeModule) return () => {};
  const sub = nativeModule.addListener('onHeard', listener);
  return () => sub.remove();
}

export function addStalledListener(listener: (event: { restarting: boolean }) => void): () => void {
  if (!nativeModule) return () => {};
  const sub = nativeModule.addListener('onStalled', listener);
  return () => sub.remove();
}

export function addMicErrorListener(listener: (event: { code: MicErrorCode; message: string }) => void): () => void {
  if (!nativeModule) return () => {};
  const sub = nativeModule.addListener('onMicError', (e) => {
    micOn = false;
    listener(e);
  });
  return () => sub.remove();
}

export function addMicStateListener(listener: (event: { state: 'interrupted' | 'resumed' }) => void): () => void {
  if (!nativeModule) return () => {};
  const sub = nativeModule.addListener('onMicState', listener);
  return () => sub.remove();
}

/**
 * A memorization test opening (true) or closing (false): the audio session is set to play and record
 * once, natively off the main thread, and held for the whole test, so the sheikh's voice and the
 * microphone take turns without the session changing between them. Nothing in a build without it.
 */
export async function holdAudioSession(on: boolean): Promise<void> {
  sessionHeld = on;
  if (typeof nativeModule?.holdSession === 'function') await nativeModule.holdSession(on);
}

/** The test's cues: a tone as it starts, "hasbuk" spoken as it ends. Nothing in a build without them. */
export function micCue(kind: 'start' | 'end'): void {
  if (typeof nativeModule?.cue === 'function') nativeModule.cue(kind).catch(() => {});
}

/** Whether this build carries the speech model's runtime (sherpa-onnx). */
export const hearingAvailable = !!nativeModule && typeof nativeModule.canHear === 'function' && nativeModule.canHear();

/** Loads the speech model from its downloaded files (file URIs or paths). Once per launch is enough. */
export async function loadHearing(model: string, tokens: string): Promise<void> {
  if (!nativeModule || !hearingAvailable) throw new Error('This build cannot hear recitation');
  await nativeModule.loadHearing(model, tokens);
}

/** What the last `seconds` of audio say (at most thirty), heard on the phone once (a passage's final
 *  hearing; listening itself comes as onHeard events). */
export async function hear(seconds: number): Promise<Heard> {
  if (!nativeModule) return { text: '', level: 0, total: 0, ms: 0 };
  return nativeModule.hear(seconds);
}

/** Whether this build can hear harakat (a build from before the harakat model can't). */
export const vowelHearingAvailable = hearingAvailable && typeof nativeModule?.hearVowels === 'function';

/** Loads the harakat model from its downloaded files (file URIs or paths). Once per launch is enough. */
export async function loadVowelHearing(encoder: string, decoder: string, tokens: string): Promise<void> {
  if (!nativeModule?.loadVowelHearing) throw new Error('This build cannot hear harakat');
  await nativeModule.loadVowelHearing(encoder, decoder, tokens);
}

/** What the audio between two points (samples since start, as Heard.total) says, with its harakat. */
export async function hearVowels(from: number, to: number): Promise<VowelsHeard> {
  if (!nativeModule?.hearVowels) return { text: '', ms: 0, seconds: 0 };
  return nativeModule.hearVowels(from, to);
}

// ---------------------------------------------------------------- the sheikh's voice

/** Whether this build plays the sheikh's voice natively (playClip). */
export const canPlayClips = typeof nativeModule?.playClip === 'function';

/**
 * The sheikh's voice in a test: `from` to `to` (seconds) of the recording at `uri`, fetched and kept
 * on the device first (waited on no longer than `wait` seconds), played natively in the session the
 * test holds, with the microphone's feed shut while it plays. Resolves as it ends. `id` comes back with
 * each onClipProgress. Never a JavaScript-thread audio call: nothing here can hold up the screen.
 */
export async function playClip(id: number, uri: string, from: number, to: number, wait: number): Promise<ClipEnd> {
  if (!nativeModule?.playClip) return 'failed';
  return nativeModule.playClip(id, uri, from, to, wait);
}

/** The clip `upTo` (and any before it) stopped; a later one already asked for plays on. `release`:
 *  the player let go of too, as the test closes. */
export async function stopClip(upTo: number, release = false): Promise<void> {
  if (nativeModule?.stopClip) await nativeModule.stopClip(upTo, release);
}

/** The recording fetched and kept ahead of its clip (never waited on). */
export function prefetchClip(uri: string): void {
  if (nativeModule?.prefetchClip) nativeModule.prefetchClip(uri).catch(() => {});
}

export function addClipProgressListener(listener: (event: { id: number; ms: number }) => void): () => void {
  if (!nativeModule) return () => {};
  const sub = nativeModule.addListener('onClipProgress', listener);
  return () => sub.remove();
}

/** The native side's lines for the diagnostics log. */
export function addDiagListener(listener: (line: string) => void): () => void {
  if (!nativeModule) return () => {};
  const sub = nativeModule.addListener('onDiag', (e) => listener(e.line));
  return () => sub.remove();
}

/** The last `seconds` of audio (at most thirty), for development checks. */
export async function recentAudio(seconds: number): Promise<RecentAudio> {
  if (!nativeModule) return { audio: '', level: 0, total: 0 };
  return nativeModule.recent(seconds);
}

export function addMicStopListener(listener: (reason: 'interrupted' | 'route') => void): () => void {
  if (!nativeModule) return () => {};
  const sub = nativeModule.addListener('onStop', ({ reason }) => listener(reason));
  return () => sub.remove();
}

// ---------------------------------------------------------------- the listening capsule

type OrbNativeProps = {
  label: string;
  inkHex: string;
  accentHex: string;
  orbHex: string[];
  dark: boolean;
  onStop: () => void;
};

// Optional: a build from before the capsule simply goes without it (the caller shows its own button).
const NativeOrb: React.ComponentType<OrbNativeProps> | null = (() => {
  if (!nativeModule) return null;
  try {
    return requireNativeView<OrbNativeProps>('RecitationMic');
  } catch {
    return null;
  }
})();

export const hasListeningOrb = NativeOrb !== null;

/**
 * While following a recitation: a glass capsule as tall as the round buttons beside it (52), stop at
 * its start, the label in the middle, and an orb of light that moves with the reciter's voice
 * (read straight from the microphone, natively). `accent` is for builds from before the orb, which draw
 * a small waveform in it.
 */
export function ListeningOrb(props: { label: string; ink: string; accent: string; orb: string[]; dark: boolean; onStop: () => void; style?: StyleProp<ViewStyle> }) {
  if (!NativeOrb) return null;
  const orb = React.createElement(NativeOrb, { label: props.label, inkHex: props.ink, accentHex: props.accent, orbHex: props.orb, dark: props.dark, onStop: props.onStop });
  return React.createElement(Host, { style: [{ height: 52 }, props.style], children: orb });
}
