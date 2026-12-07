import { fullBoot, steamProgress } from './builder';
import { type Script } from './types';

const update = steamProgress(0);

export const updateScript: Script = { lines: [...update.lines, ...fullBoot(update.end).lines] };
