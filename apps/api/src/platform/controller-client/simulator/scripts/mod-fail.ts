import { fullBoot, SAMPLE_MODS } from './builder';
import { type Script } from './types';

const [, missing] = SAMPLE_MODS;

export const modFailScript: Script = { lines: fullBoot(0, missing).lines };
