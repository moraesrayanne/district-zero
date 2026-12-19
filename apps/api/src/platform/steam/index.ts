import { type GameBuildSource } from '../../modules/alerts/ports';
import { type SteamWorkshop } from '../../modules/mods/ports';
import { type Config } from '../config';
import { createGameBuildSource } from './latest-build';
import { createRecordedGameBuildSource, createRecordedWorkshop } from './recorded';
import { createSteamWorkshop } from './workshop';

export { PREVIEW_HOSTS } from './hosts';

// The configuration already refused the recorded mode in production.
export function createWorkshop(config: Config): SteamWorkshop {
  if (config.steam.mode === 'recorded') return createRecordedWorkshop();
  return createSteamWorkshop({ apiKey: config.steam.apiKey });
}

// The same rule for the source of the latest build of the game: the recorded mode never leaves.
export function createGameBuilds(config: Config): GameBuildSource {
  if (config.steam.mode === 'recorded') return createRecordedGameBuildSource();
  return createGameBuildSource();
}
