import {
  GAME_LINE,
  LOAD_INIT,
  LOAD_WORLD,
  MOD_LOADED,
  SERVER_STARTED,
  SHUTDOWN_FINISHED,
  SHUTDOWN_SAVING,
  STEAM_ERROR_DISK_WRITE,
  STEAM_ERROR_INSTALL,
  STEAM_ERROR_NO_CONNECTION,
  STEAM_ERROR_STATE,
  STEAM_PROGRESS,
  STEAM_UPDATE_FINISHED,
  STEAM_UPDATE_STARTED,
  WORKSHOP_DOWNLOAD_FINISHED,
  WORKSHOP_DOWNLOAD_STARTED,
} from './patterns';
import type { LogMarker, LogStream } from './types';

const MAX_LINE_LENGTH = 8 * 1024;
const ESC = String.fromCharCode(27);
const ANSI_ESCAPE = new RegExp(`${ESC}\\[[0-9;?]{0,20}[A-Za-z]`, 'g');
const PERCENT = /^\d{1,3}(?:\.\d{1,6})?$/;
const CARRIAGE_RETURN = 13;
const LINE_FEED = 10;

interface Rule {
  pattern: RegExp;
  build(match: RegExpExecArray): LogMarker | null;
}

interface GameRule extends Rule {
  // Only the lines the game writes under this category (`Network`, `Mod`...) can match.
  category: string;
}

// First match wins, so the most specific rule of each group comes first.
const STEAM_RULES: readonly Rule[] = [
  {
    pattern: STEAM_UPDATE_STARTED,
    build: () => ({ kind: 'steam.update_started', target: 'game' }),
  },
  { pattern: STEAM_PROGRESS, build: (match) => buildProgress(match[1]) },
  { pattern: STEAM_UPDATE_FINISHED, build: () => ({ kind: 'steam.update_finished' }) },
  { pattern: STEAM_ERROR_DISK_WRITE, build: () => ({ kind: 'steam.error', code: 'disk_write' }) },
  {
    pattern: STEAM_ERROR_NO_CONNECTION,
    build: () => ({ kind: 'steam.error', code: 'no_connection' }),
  },
  { pattern: STEAM_ERROR_INSTALL, build: () => ({ kind: 'steam.error', code: 'install_failed' }) },
  { pattern: STEAM_ERROR_STATE, build: () => ({ kind: 'steam.error', code: 'update_state' }) },
];

const GAME_RULES: readonly GameRule[] = [
  {
    pattern: SERVER_STARTED,
    category: 'Network',
    build: () => ({ kind: 'server.started' }),
  },
  {
    pattern: LOAD_INIT,
    category: 'Network',
    build: () => ({ kind: 'load.step', step: 'init' }),
  },
  {
    pattern: LOAD_WORLD,
    category: 'Network',
    build: () => ({ kind: 'load.step', step: 'loadWorld' }),
  },
  {
    pattern: MOD_LOADED,
    category: 'Mod',
    build: (match) => buildWithId(match[1], (modId) => ({ kind: 'mod.loaded', modId })),
  },
  {
    pattern: WORKSHOP_DOWNLOAD_STARTED,
    category: 'General',
    build: (match) =>
      buildWithId(match[1], (workshopId) => ({ kind: 'workshop.download_started', workshopId })),
  },
  {
    pattern: WORKSHOP_DOWNLOAD_FINISHED,
    category: 'General',
    build: (match) =>
      buildWithId(match[1], (workshopId) => ({ kind: 'workshop.download_finished', workshopId })),
  },
  {
    pattern: SHUTDOWN_SAVING,
    category: 'General',
    build: () => ({ kind: 'shutdown.saving' }),
  },
  {
    pattern: SHUTDOWN_FINISHED,
    category: 'General',
    build: () => ({ kind: 'shutdown.finished' }),
  },
];

function buildProgress(raw: string | undefined): LogMarker {
  if (raw === undefined || !PERCENT.test(raw)) return { kind: 'steam.progress' };
  const percent = Number(raw);
  if (percent > 100) return { kind: 'steam.progress' };
  return { kind: 'steam.progress', percent };
}

function buildWithId(id: string | undefined, build: (id: string) => LogMarker): LogMarker | null {
  if (id === undefined) return null;
  return build(id);
}

function trimLineEnd(text: string): string {
  let end = text.length;
  while (end > 0) {
    const code = text.charCodeAt(end - 1);
    if (code !== CARRIAGE_RETURN && code !== LINE_FEED) break;
    end -= 1;
  }
  return text.slice(0, end);
}

function normalize(line: string): string {
  return trimLineEnd(line.slice(0, MAX_LINE_LENGTH).replace(ANSI_ESCAPE, ''));
}

function readSteamLine(text: string): LogMarker | null {
  for (const rule of STEAM_RULES) {
    const match = rule.pattern.exec(text);
    if (match) return rule.build(match);
  }
  return null;
}

function readGameLine(text: string): LogMarker | null {
  const line = GAME_LINE.exec(text);
  if (!line) return null;
  const [, category, message] = line;
  if (message === undefined) return null;
  for (const rule of GAME_RULES) {
    if (rule.category !== category) continue;
    const match = rule.pattern.exec(message);
    if (match) return rule.build(match);
  }
  return null;
}

// SteamCMD talks on stdout only (its own stderr goes to a file, see the container log), so the
// same text on stderr, where Java traces and mod output land, is never a marker.
export function readLine(line: string, stream: LogStream): LogMarker | null {
  const text = normalize(line);
  if (stream === 'stdout') {
    const steam = readSteamLine(text);
    if (steam) return steam;
  }
  return readGameLine(text);
}
