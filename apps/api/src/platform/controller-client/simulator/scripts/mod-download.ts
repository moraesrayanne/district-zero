import { fullBoot, SAMPLE_WORKSHOP_ITEM, timeline } from './builder';
import { type Script } from './types';

const download = timeline(0, [
  [1_000, 'Steam Console Client (c) Valve Corporation'],
  [3_000, `Downloading item ${SAMPLE_WORKSHOP_ITEM} ...`],
  [15_000, `Download item ${SAMPLE_WORKSHOP_ITEM} complete.`],
]);

export const modDownloadScript: Script = {
  lines: [...download.lines, ...fullBoot(download.end).lines],
};
