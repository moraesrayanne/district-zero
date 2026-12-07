import { modLoading, prelude, worldLoading } from './builder';
import { type Script } from './types';

const first = prelude(0);
const mods = modLoading(first.end);
const world = worldLoading(mods.end);

// The container keeps running, but the log stops in the middle of loading the world.
export const hangScript: Script = {
  lines: [...first.lines, ...mods.lines, ...world.lines.slice(0, 3)],
};
