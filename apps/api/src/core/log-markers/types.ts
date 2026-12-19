export type LogStream = 'stdout' | 'stderr';

export type SteamTarget = 'game' | 'workshop';

// The steps of the game boot that have a line of their own in the log. `update` has the SteamCMD
// markers and `ready` has `server.started`, so neither is a load step.
export type LoadStep = 'init' | 'loadWorld';

export type SteamErrorCode = 'disk_write' | 'no_connection' | 'install_failed' | 'update_state';

// Markers carry only structured data: never a piece of the line, which may hold player names or IPs.
export type LogMarker =
  | { kind: 'steam.update_started'; target: SteamTarget }
  | { kind: 'steam.progress'; percent?: number }
  | { kind: 'steam.update_finished' }
  | { kind: 'steam.error'; code: SteamErrorCode }
  | { kind: 'workshop.download_started'; workshopId: string }
  | { kind: 'workshop.download_finished'; workshopId: string }
  | { kind: 'load.step'; step: LoadStep }
  | { kind: 'server.started' }
  | { kind: 'mod.loaded'; modId: string }
  | { kind: 'shutdown.saving' }
  | { kind: 'shutdown.finished' };
