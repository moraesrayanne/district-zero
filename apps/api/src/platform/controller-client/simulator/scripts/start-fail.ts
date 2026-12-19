import { failure, game, modLoading, network, prelude, timeline } from './builder';
import { type Script } from './types';

const first = prelude(0);
const mods = modLoading(first.end);
// Stops while loading the world, before the network port opens.
const failing = timeline(mods.end, [
  [3_000, network('Loading world...')],
  [20_000, game('Loading map chunks: 25%')],
  [4_000, failure('Failed to load the world: the save data is unreadable'), 'stderr'],
  [1_000, failure('The server is shutting down'), 'stderr'],
]);

export const startFailScript: Script = {
  lines: [...first.lines, ...mods.lines, ...failing.lines],
  exit: { atMs: failing.end + 1_000, code: 1 },
};
