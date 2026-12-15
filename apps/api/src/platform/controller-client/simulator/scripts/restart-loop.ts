import { timeline } from './builder';
import { type Script } from './types';

// What SteamCMD does on the VPS when the update keeps failing: the script ends with an error and
// the restart policy brings the container back to the same failure.
const failing = timeline(0, [
  [1_000, 'Loading Steam API...OK'],
  [4_000, "Error! App '380870' state is 0x6 after update job.", 'stderr'],
]);

export const restartLoopScript: Script = {
  lines: failing.lines,
  exit: { atMs: failing.end + 500, code: 8, restart: true, again: true },
};
