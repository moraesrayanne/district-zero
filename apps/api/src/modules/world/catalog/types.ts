import { type WorldCategoryId } from '@dz/shared';
import { type CommonListName } from './lists';

// What the screen may write after a number. A unit that is not here is added in the same pull
// request that needs it, with the reason.
export const ALLOWED_UNITS = ['zumbis', 'horas', 'dias', 'minutos', '×', '%'] as const;
export type CatalogUnit = (typeof ALLOWED_UNITS)[number];

// What the catalog says about one option of the SandboxVars.lua. It never holds a value or a
// default: those come from the file (the comments). It only says how to call the option and how
// to explain it.
export interface CatalogEntry {
  // The path in the file (`ZombieConfig.PopulationMultiplier`), as the `key` of the contract.
  key: string;
  category: WorldCategoryId;
  // Short, without jargon.
  name: string;
  // One sentence that says what changes in practice, faithful to the description of the game.
  help: string;
  unit?: CatalogUnit;
  // The line under a text field.
  hint?: string;
  // The text of each value of a list, by the number the file takes. An entry uses a common list
  // or its own `labels`, never both.
  list?: CommonListName;
  labels?: Record<number, string>;
  // The game says not to change it and the reader of the comments does not mark it.
  caution?: boolean;
}
