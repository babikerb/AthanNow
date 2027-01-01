// A small log of what the range test and the microphone did, for the next test on a device to give us
// facts: the last 200 lines, each stamped with the time. Kept in memory only, never sent anywhere; seen
// and shared from Settings (a long press on the version). Pure: no React, no native calls (the native
// side's lines come in through nativeDiag.ts).

/** How many lines are kept: the oldest go first. */
export const DIAG_LINES = 200;

type Listener = () => void;

export function createDiagLog(max = DIAG_LINES, now: () => Date = () => new Date()) {
  const lines: string[] = [];
  const listeners = new Set<Listener>();
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const stamp = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  return {
    /** A line, stamped now. */
    add(line: string) {
      lines.push(`${stamp(now())} ${line}`);
      if (lines.length > max) lines.splice(0, lines.length - max);
      listeners.forEach((l) => {
        try {
          l();
        } catch {
          // a listener's problem is its own
        }
      });
    },
    lines: () => lines.slice(),
    /** The log as one text, to share. */
    text: (header = '') => (header ? `${header}\n` : '') + lines.join('\n'),
    clear() {
      lines.length = 0;
      listeners.forEach((l) => l());
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

export type DiagLog = ReturnType<typeof createDiagLog>;

/** The app's one log. */
export const diagLog = createDiagLog();

/** A line for the log. Never throws. */
export function diag(line: string) {
  try {
    diagLog.add(line);
  } catch {
    // the log never gets in the way
  }
}
