import { addDiagListener } from 'recitation-mic';

import { diag } from './diagLog';

let attached = false;

/** The microphone module's own lines (the clip player, pauses, listening, errors) into the log, once. */
export function attachNativeDiag() {
  if (attached) return;
  attached = true;
  addDiagListener((line) => diag(`native: ${line}`));
}
