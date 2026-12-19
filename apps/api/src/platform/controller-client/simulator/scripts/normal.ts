import { fullBoot } from './builder';
import { type Script } from './types';

export const normalScript: Script = { lines: fullBoot(0).lines };
