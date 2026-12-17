import { type WorldResponse } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { LuaError, readSandboxVars, type LuaEntry } from '../../core/lua';
import { buildWorld } from './build';
import { catalog } from './catalog';
import { type ChangesOverview, type WorldFiles, type WorldRules } from './ports';
import { WORLD_RULES } from './rules';

export interface WorldService {
  // The whole Mundo screen as data. Reads the file on every call and keeps nothing: reading is
  // allowed while the server runs. INI_UNREADABLE when the file cannot be read;
  // SANDBOX_VARS_INVALID (with the reason and the line, never a value) when it has Lua that the
  // reader does not support or is cut.
  getWorld(): Promise<WorldResponse>;
}

export interface WorldServiceDeps {
  files: WorldFiles;
  changes: ChangesOverview;
  rules?: WorldRules;
}

function parse(text: string): LuaEntry[] {
  try {
    return readSandboxVars(text);
  } catch (error) {
    if (!(error instanceof LuaError)) throw error;
    throw new AppError('SANDBOX_VARS_INVALID', 'The SandboxVars.lua cannot be read safely', {
      details: { reason: error.code, line: error.details.line, key: error.details.key },
    });
  }
}

export function createWorldService({
  files,
  changes,
  rules = WORLD_RULES,
}: WorldServiceDeps): WorldService {
  return {
    async getWorld() {
      const { text } = await files.readConfigFile('sandboxVars');
      const entries = parse(text);
      const overview = await changes.sandboxOverview();
      return { categories: buildWorld(entries, catalog, overview, rules) };
    },
  };
}
