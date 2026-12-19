import { type SimulatorScenario } from '../../../config';
import { crashScript } from './crash';
import { hangScript } from './hang';
import { modDownloadScript } from './mod-download';
import { modFailScript } from './mod-fail';
import { normalScript } from './normal';
import { restartLoopScript } from './restart-loop';
import { startFailScript } from './start-fail';
import { type Script } from './types';
import { updateScript } from './update';

export type { Script, ScriptLine } from './types';

// Exhaustive on purpose: a new scenario in the configuration does not compile without a script.
export const SCRIPTS: Record<SimulatorScenario, Script> = {
  normal: normalScript,
  update: updateScript,
  mod_download: modDownloadScript,
  start_fail: startFailScript,
  hang: hangScript,
  mod_fail: modFailScript,
  crash: crashScript,
  restart_loop: restartLoopScript,
};
