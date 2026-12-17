import { z } from 'zod';
import { Author } from './author';

// The state of a change set. At most one set is open (`pending` or `applying`) at a time.
export const CHANGE_SET_STATUSES = [
  'pending',
  'applying',
  'applied',
  'discarded',
  'rolled_back',
] as const;
export const ChangeSetStatus = z.enum(CHANGE_SET_STATUSES);
export type ChangeSetStatus = z.infer<typeof ChangeSetStatus>;

export const CHANGE_SET_KINDS = ['normal', 'undo'] as const;
export const ChangeSetKind = z.enum(CHANGE_SET_KINDS);
export type ChangeSetKind = z.infer<typeof ChangeSetKind>;

export const CHANGE_STATUSES = ['pending', 'applied', 'discarded', 'rolled_back'] as const;
export const ChangeStatus = z.enum(CHANGE_STATUSES);
export type ChangeStatus = z.infer<typeof ChangeStatus>;

export const CHANGE_INTENT_TYPES = ['mod.install', 'mod.remove', 'sandbox.set'] as const;
export const ChangeIntentType = z.enum(CHANGE_INTENT_TYPES);
export type ChangeIntentType = z.infer<typeof ChangeIntentType>;

// The same rule the district.ini reader applies (core/ini), already at the door: a `;` or an `=`
// would change what the line says, and a line break or any control character would start a new
// key in the file.
const BREAKS_THE_FILE = /[;=\p{Cc}\u2028\u2029]/u;

const FileItem = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => !BREAKS_THE_FILE.test(value), 'contains a character that breaks the file')
  .refine((value) => value === value.trim(), 'has spaces at the ends')
  // The `\` prefix of Mods= is added by the writer, never stored.
  .refine((value) => !value.startsWith('\\'), 'starts with a backslash');

export const WorkshopId = z.string().regex(/^\d{1,20}$/, 'only digits');
export type WorkshopId = z.infer<typeof WorkshopId>;

export const ModId = FileItem;
export const MapFolder = FileItem;

const MAX_ITEMS = 100;

// Install this Workshop item: its Mod IDs in the order the person chose, the maps it brings and
// the Mod IDs that must load before it.
export const ModInstallIntent = z.strictObject({
  type: z.literal('mod.install'),
  workshopId: WorkshopId,
  // The name of the mod, for the screen.
  title: z.string().trim().min(1).max(200),
  modIds: z.array(ModId).min(1).max(MAX_ITEMS),
  maps: z.array(MapFolder).max(MAX_ITEMS),
  requires: z.array(ModId).max(MAX_ITEMS),
});
export type ModInstallIntent = z.infer<typeof ModInstallIntent>;

// Remove it. The Mod IDs and maps are kept when the intent is created (from the installed list),
// so applying never has to read the Workshop folder and the screen shows what will go away.
export const ModRemoveIntent = z.strictObject({
  type: z.literal('mod.remove'),
  workshopId: WorkshopId,
  title: z.string().trim().min(1).max(200),
  // May be empty: an item with no active Mod ID of its own (all shared with another item) only
  // leaves WorkshopItems=.
  modIds: z.array(ModId).max(MAX_ITEMS),
  maps: z.array(MapFolder).max(MAX_ITEMS),
});
export type ModRemoveIntent = z.infer<typeof ModRemoveIntent>;

// The path of an option in the SandboxVars.lua: the name at the root or in a table, at most three
// levels (`Zombies`, `ZombieConfig.PopulationMultiplier`).
export const SANDBOX_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*){0,2}$/;
export const SandboxKey = z.string().max(120).regex(SANDBOX_KEY_PATTERN, 'not an option path');
export type SandboxKey = z.infer<typeof SandboxKey>;

export const SANDBOX_TEXT_MAX = 200;

// The file is code the game runs, so a text is never escaped: whatever could change what the line
// does is refused (quotes, backslash, line breaks and control characters, a comment or a long
// bracket). The writer (core/lua) applies the same rule again.
const BREAKS_THE_LUA = /["\\\p{Cc}\u2028\u2029]|--|\]\]/u;

export const SandboxText = z
  .string()
  .max(SANDBOX_TEXT_MAX)
  .refine((value) => !BREAKS_THE_LUA.test(value), 'contains a character that breaks the file');

// The raw value of an option as it goes to the file: a number (the index of a list, an integer or
// a decimal), a yes-or-no or a text.
export const SandboxValue = z.union([z.number().finite(), z.boolean(), SandboxText]);
export type SandboxValue = z.infer<typeof SandboxValue>;

// A text the person reads, copied when the intent is created.
const ScreenText = z.string().trim().min(1).max(SANDBOX_TEXT_MAX);

// Set the value of an option of the world. The texts for the screen ("Normal", "300 zumbis",
// "Sim") are kept in the intent, like the `title` of a mod: the Atividade, the pending list and
// the undo show what the person saw when they clicked, even if the catalog changes later.
export const SandboxSetIntent = z.strictObject({
  type: z.literal('sandbox.set'),
  key: SandboxKey,
  value: SandboxValue,
  // The value of the file when the change was made; the write is refused if it is not the same.
  expectedPrevious: SandboxValue,
  // The name of the option in Portuguese.
  name: ScreenText,
  valueText: ScreenText,
  previousText: ScreenText,
});
export type SandboxSetIntent = z.infer<typeof SandboxSetIntent>;

// The intents that change the district.ini (the mods).
export const ModChangeIntent = z.discriminatedUnion('type', [ModInstallIntent, ModRemoveIntent]);
export type ModChangeIntent = z.infer<typeof ModChangeIntent>;

export const ChangeIntent = z.discriminatedUnion('type', [
  ModInstallIntent,
  ModRemoveIntent,
  SandboxSetIntent,
]);
export type ChangeIntent = z.infer<typeof ChangeIntent>;

// What two changes fight over: a change on the same target as a pending change of someone else
// is a conflict. Both intents of a mod are about its Workshop item; an option is its own target.
export type ChangeTarget = `mod:${string}` | `sandbox:${string}`;

export function targetOf(intent: ChangeIntent): ChangeTarget {
  if (intent.type === 'sandbox.set') return `sandbox:${intent.key}`;
  return `mod:${intent.workshopId}`;
}

// The name of what a change is about, for the screen: the title of the mod or the name of the
// option.
export function titleOf(intent: ChangeIntent): string {
  return intent.type === 'sandbox.set' ? intent.name : intent.title;
}

// A key of a game file that a set changed, with the value of the line just before and the value
// that was written: undoing puts `previous` back.
export const APPLIED_KEY_FILES = ['serverIni', 'sandboxVars'] as const;
export const AppliedKeyFile = z.enum(APPLIED_KEY_FILES);
export type AppliedKeyFile = z.infer<typeof AppliedKeyFile>;

export const APPLIED_KEY_NAMES = ['Mods', 'WorkshopItems', 'Map'] as const;

const ServerIniKeyRef = z.strictObject({
  file: z.literal('serverIni'),
  key: z.enum(APPLIED_KEY_NAMES),
});
const SandboxVarsKeyRef = z.strictObject({ file: z.literal('sandboxVars'), key: SandboxKey });

// Which key of which file, with no values.
export const AppliedKeyRef = z.discriminatedUnion('file', [ServerIniKeyRef, SandboxVarsKeyRef]);
export type AppliedKeyRef = z.infer<typeof AppliedKeyRef>;

// The `previous` and `applied` of the district.ini are the text after the `=`; those of the
// SandboxVars.lua are the Lua literal (`4`, `1.0`, `true`, `"abc"`).
export const AppliedKey = z.discriminatedUnion('file', [
  ServerIniKeyRef.extend({ previous: z.string(), applied: z.string() }),
  SandboxVarsKeyRef.extend({ previous: z.string(), applied: z.string() }),
]);
export type AppliedKey = z.infer<typeof AppliedKey>;
export type ServerIniAppliedKey = Extract<AppliedKey, { file: 'serverIni' }>;
export type SandboxVarsAppliedKey = Extract<AppliedKey, { file: 'sandboxVars' }>;

// Situations that do not stop a change from being written, with stable codes.
export const ChangeWarning = z.discriminatedUnion('code', [
  z.strictObject({
    code: z.literal('DEPENDENCY_MISSING'),
    modId: z.string(),
    dependsOn: z.string(),
  }),
  z.strictObject({
    code: z.literal('DEPENDENCY_AFTER_DEPENDENT'),
    modId: z.string(),
    dependsOn: z.string(),
  }),
  z.strictObject({ code: z.literal('BASE_MAP_MISSING') }),
  // The population (`Zombies`) got a value that the rule does not know, so the multiplier was not
  // set along with it.
  z.strictObject({ code: z.literal('POPULATION_RULE_UNKNOWN') }),
  // Someone else already has pending changes: they go with this one at the next cycle.
  z.strictObject({ code: z.literal('OTHER_USER_PENDING'), authors: z.array(Author).min(1) }),
]);
export type ChangeWarning = z.infer<typeof ChangeWarning>;
