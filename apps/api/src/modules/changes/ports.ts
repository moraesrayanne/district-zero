import { type SandboxValue } from '@dz/shared';
import { type LuaEntry } from '../../core/lua';
// The game files the dashboard may read and write, by logical name. No path ever comes from a
// request: the adapter (platform/files) turns the name into the file of the server.
export const CONFIG_FILE_NAMES = ['serverIni', 'sandboxVars'] as const;
export type ConfigFileName = (typeof CONFIG_FILE_NAMES)[number];

// What the changes ask of the users module: only its service (ADR-0002).
export interface UserNames {
  usernamesOf(ids: readonly number[]): Promise<Map<number, string>>;
}

// What the changes ask of the server module: where the cycle of the changes begins.
export interface ServerCycle {
  // When the last start that reached On finished; null if there was none.
  lastReachedOn(): Promise<Date | null>;
}

export interface ConfigFileContent {
  // UTF-8 with the BOM, if the file has one, kept in the text (core/ini works on it as it is).
  text: string;
  // Of the bytes of the file.
  sha256: string;
}

// Checks the values of a `sandbox.set` against the file as it is now (the world module's
// validateChanges: it is handed in, so the two modules do not import each other).
export type SandboxValidator = (
  requested: readonly { key: string; value: SandboxValue }[],
  entries: readonly LuaEntry[],
) => { key: string; reason: string }[];

export interface FileCopy {
  // Short id of the copy; it is part of the name of the copy and orders the copies by time.
  copyId: string;
  // When the copy was made (the clock of the dashboard).
  createdAt: Date;
}

// Reads and writes the files of the game (ADR-0004: nothing else touches them). The errors are
// AppError: WRITES_BLOCKED, FILE_CHANGED, FILE_WRITE_FAILED and INI_UNREADABLE.
export interface ServerFiles {
  // INI_UNREADABLE (for any of the files) when the file is missing, is not a regular file or is not valid UTF-8.
  readConfigFile(name: ConfigFileName): Promise<ConfigFileContent>;
  // A copy of the file as it is now, without writing the file (the restart cycle, architecture
  // §7.4). `reason` only goes to the log.
  snapshot(name: ConfigFileName, reason: string): Promise<FileCopy>;
  // Writes `text` only if the file still has the content with `expectedSha256`; otherwise
  // FILE_CHANGED and nothing is touched. A copy of the old content is kept before the write.
  replaceConfigFile(
    name: ConfigFileName,
    change: { expectedSha256: string; text: string },
  ): Promise<FileCopy & { sha256: string }>;
}
