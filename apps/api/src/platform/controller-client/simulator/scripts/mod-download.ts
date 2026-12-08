import { fullBoot, game, SAMPLE_WORKSHOP_ITEM, timeline } from './builder';
import { type Script } from './types';

const download = timeline(0, [
  [1_000, game('Waiting for response from Steam servers')],
  [
    3_000,
    game(`Workshop: item state CheckItemState -> DownloadPending ID=${SAMPLE_WORKSHOP_ITEM}`),
  ],
  [15_000, game(`Workshop: onItemDownloaded itemID=${SAMPLE_WORKSHOP_ITEM} time=14873 ms`)],
]);

export const modDownloadScript: Script = {
  lines: [...download.lines, ...fullBoot(download.end).lines],
};
