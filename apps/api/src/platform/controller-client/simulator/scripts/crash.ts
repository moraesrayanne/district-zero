import { failure, fullBoot, timeline } from './builder';
import { type Script } from './types';

const boot = fullBoot(0);
const crash = timeline(boot.end + 60_000, [
  [0, failure('java.lang.OutOfMemoryError: Java heap space'), 'stderr'],
]);

export const crashScript: Script = {
  lines: [...boot.lines, ...crash.lines],
  exit: { atMs: crash.end + 1_000, code: 1, restart: true },
};
