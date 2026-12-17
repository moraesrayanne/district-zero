import {
  type Author,
  type SandboxSetIntent,
  type SandboxValue,
  type WorldChangesBody,
  type WorldChangesResponse,
  type WorldResponse,
  SANDBOX_TEXT_MAX,
} from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { LuaError, readSandboxVars, type LuaEntry } from '../../core/lua';
import { type Logger } from '../../platform/logger';
import { buildWorld } from './build';
import { catalog, fallbackFor, labelsOf, type Catalog, type CatalogEntry } from './catalog';
import { type InstalledMods, type WorldChanges, type WorldFiles, type WorldRules } from './ports';
import { expandChanges, WORLD_RULES } from './rules';
import { errorOf, validateChanges } from './validate';

export interface WorldService {
  // The whole Mundo screen as data. Reads the file on every call and keeps nothing: reading is
  // allowed while the server runs. INI_UNREADABLE when the file cannot be read;
  // SANDBOX_VARS_INVALID (with the reason and the line, never a value) when it has Lua that the
  // reader does not support or is cut.
  getWorld(): Promise<WorldResponse>;
  // Checks the request against the file as it is now (the front is never trusted), adds what the
  // game sets along (the multiplier of a new population) and hands all of it to the changes as one
  // request: written now with the server off, pending in any other state. SETTING_READ_ONLY,
  // SETTING_UNKNOWN or SETTING_VALUE_INVALID (every problem at once) before anything is asked of
  // the changes; then what the changes answer, CHANGE_CONFLICT (all the conflicts) among it.
  saveChanges(input: {
    actor: Extract<Author, { kind: 'user' }>;
    ip?: string;
    request: WorldChangesBody;
  }): Promise<WorldChangesResponse>;
}

export interface WorldServiceDeps {
  files: WorldFiles;
  changes: WorldChanges;
  logger?: Pick<Logger, 'info'> & Partial<Pick<Logger, 'warn'>>;
  installedMods?: InstalledMods;
  rules?: WorldRules;
  catalog?: Catalog;
}

// What the person reads for a value: the label of the list, "Sim" or "Não", the number with its
// unit, the text itself ("Vazio" when there is none). It is kept in the change, like the title of
// a mod, so the Atividade says what the person saw.
function valueTextOf(
  entry: LuaEntry,
  described: CatalogEntry | undefined,
  value: SandboxValue,
): string {
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'string') return value.trim() === '' ? 'Vazio' : value.trim();
  const choice = entry.meta.choices?.find((candidate) => candidate.value === value);
  if (choice !== undefined) {
    const labels = described === undefined ? undefined : labelsOf(described);
    return labels?.[value] ?? choice.text;
  }
  return described?.unit === undefined ? String(value) : `${value} ${described.unit}`;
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

// Asked only when the catalog knows a mod; any failure leaves the groups of the file alone.
async function installedOf(
  source: InstalledMods | undefined,
  logger: Partial<Pick<Logger, 'warn'>> | undefined,
): Promise<ReadonlySet<string>> {
  if (source === undefined) return new Set();
  try {
    return new Set(await source.workshopIds());
  } catch (error) {
    logger?.warn?.({ err: error }, 'installed mods unavailable for the Mundo screen');
    return new Set();
  }
}

export function createWorldService({
  files,
  changes,
  logger,
  installedMods,
  rules = WORLD_RULES,
  catalog: described = catalog,
}: WorldServiceDeps): WorldService {
  return {
    async getWorld() {
      const { text } = await files.readConfigFile('sandboxVars');
      const entries = parse(text);
      const overview = await changes.sandboxOverview();
      const installed = await installedOf(installedMods, logger);
      return { categories: buildWorld(entries, described, overview, rules, installed) };
    },

    async saveChanges({ actor, ip, request }) {
      const { text } = await files.readConfigFile('sandboxVars');
      const entries = parse(text);

      const asked = request.changes;
      const refused = errorOf(validateChanges(asked, entries, rules));
      if (refused) throw refused;
      // What the game sets along is checked too: the request that goes on is the whole of it.
      const { changes: all, derived, warnings } = expandChanges(asked, entries);
      const refusedAll = errorOf(validateChanges(all, entries, rules));
      if (refusedAll) throw refusedAll;
      logger?.info({ count: all.length, keys: all.map(({ key }) => key) }, 'world changes asked');

      const byPath = new Map(entries.map((entry) => [entry.path, entry]));
      const intents = all.map(({ key, value }): SandboxSetIntent => {
        const entry = byPath.get(key) as LuaEntry;
        const entryText = described.entryOf(key);
        return {
          type: 'sandbox.set',
          key,
          value,
          // From the file now, not from the page: the person may have it open since long ago.
          expectedPrevious: entry.value,
          name: (entryText?.name ?? fallbackFor(key).name).slice(0, SANDBOX_TEXT_MAX),
          valueText: valueTextOf(entry, entryText, value).slice(0, SANDBOX_TEXT_MAX),
          previousText: valueTextOf(entry, entryText, entry.value).slice(0, SANDBOX_TEXT_MAX),
        };
      });

      const result = await changes.submitMany(intents, actor, ip, {
        replace: (request.replace ?? []).map((key) => `sandbox:${key}` as const),
      });
      if (result.result === 'discarded') {
        throw new AppError('INTERNAL_ERROR', 'The request was taken back instead of saved');
      }
      return {
        result: result.result,
        changeIds: result.changeIds,
        derived,
        warnings: [...warnings, ...result.warnings],
        ...(result.copyCreatedAt === undefined ? {} : { copyCreatedAt: result.copyCreatedAt }),
      };
    },
  };
}
