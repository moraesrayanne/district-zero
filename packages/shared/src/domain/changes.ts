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

export const CHANGE_INTENT_TYPES = ['mod.install', 'mod.remove'] as const;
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

// The F2 adds `sandbox.set` here.
export const ChangeIntent = z.discriminatedUnion('type', [ModInstallIntent, ModRemoveIntent]);
export type ChangeIntent = z.infer<typeof ChangeIntent>;

// What two changes fight over: a change on the same target as a pending change of someone else
// is a conflict. Both intents of a mod are about its Workshop item.
export type ChangeTarget = `mod:${string}`;

export function targetOf(intent: ChangeIntent): ChangeTarget {
  return `mod:${intent.workshopId}`;
}

// A key of a game file that a set changed, with the value of the line just before and the value
// that was written: undoing puts `previous` back.
export const APPLIED_KEY_FILES = ['serverIni'] as const;
export const APPLIED_KEY_NAMES = ['Mods', 'WorkshopItems', 'Map'] as const;

export const AppliedKey = z.strictObject({
  file: z.enum(APPLIED_KEY_FILES),
  key: z.enum(APPLIED_KEY_NAMES),
  // The value of the line, the text after the `=`, as it was in the file.
  previous: z.string(),
  applied: z.string(),
});
export type AppliedKey = z.infer<typeof AppliedKey>;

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
  // Someone else already has pending changes: they go with this one at the next cycle.
  z.strictObject({ code: z.literal('OTHER_USER_PENDING'), authors: z.array(Author).min(1) }),
]);
export type ChangeWarning = z.infer<typeof ChangeWarning>;
