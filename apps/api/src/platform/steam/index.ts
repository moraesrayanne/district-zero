import { type SteamWorkshop } from '../../modules/mods/ports';
import { type Config } from '../config';
import { createRecordedWorkshop } from './recorded';
import { createSteamWorkshop } from './workshop';

export { PREVIEW_HOSTS } from './hosts';

// The configuration already refused the recorded mode in production.
export function createWorkshop(config: Config): SteamWorkshop {
  if (config.steam.mode === 'recorded') return createRecordedWorkshop();
  return createSteamWorkshop({ apiKey: config.steam.apiKey });
}
