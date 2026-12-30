import AsyncStorage from '@react-native-async-storage/async-storage';

import { parseInterests, type Interest } from './logic';

// What the user said brings them here, kept on the phone so a replay of the setup starts from their
// own answers. Cleared with everything else by Reset all data.
const KEY = 'athannow.onboarding.interests.v1';

export async function loadInterests(): Promise<Interest[] | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? parseInterests(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveInterests(list: readonly Interest[]): void {
  AsyncStorage.setItem(KEY, JSON.stringify(list)).catch(() => {});
}
