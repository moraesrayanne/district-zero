// Every pattern is anchored and bounded, so a hostile line cannot make the engine backtrack.
// Samples: apps/api/test/fixtures/logs/ (Build 42.22.2). The game writes `.` after each message in
// its own log file and nothing in the container log, hence the optional `\.?` at the end.

// `[05-12-26 20:25:38.328] LOG  : Network      f:0 st:225,164,038> message`. The date prefix
// exists only in the game's own file (DebugLog-server.txt).
export const GAME_LINE =
  /^(?:\[[^\]]{1,40}\] )?LOG {1,2}: ([A-Za-z]{1,20}) {1,20}f:\d{1,10} st:[\d,]{1,20}> (.{0,8192})$/;

// SteamCMD, from the public format of `app_update`. The real samples hold no game update, so these
// come from the Valve documentation and are covered by synthetic lines (fixtures README, item b).
export const STEAM_UPDATE_STARTED = /^Update state \(0x3\) reconfiguring\b/;
export const STEAM_PROGRESS = /^Update state \(0x61\) downloading, progress: (\S{1,20}) \(/;
export const STEAM_UPDATE_FINISHED = /^Success! App '\d{1,10}' fully installed\.$/;
export const STEAM_ERROR_DISK_WRITE =
  /^ERROR! Failed to install app '\d{1,10}' \(Disk write failure\)/;
export const STEAM_ERROR_NO_CONNECTION =
  /^ERROR! Failed to install app '\d{1,10}' \(No connection\)/;
export const STEAM_ERROR_INSTALL = /^ERROR! Failed to install app '\d{1,10}' \(/;
export const STEAM_ERROR_STATE =
  /^Error! App '\d{1,10}' state is 0x[0-9a-f]{1,8} after update job\./;

// startup.stdout.txt:2520 `*** SERVER STARTED ****`; DebugLog-server.txt:4073 adds the final `.`.
export const SERVER_STARTED = /^[* ]{0,20}SERVER STARTED[* ]{0,20}\.?$/;

// startup.stdout.txt:243 (Network). Mods, assets and scripts load after it.
export const LOAD_INIT = /^Initialising Server Systems\.{3}\.?$/;

// startup.stdout.txt:1942 (Network). `Loading worldgen params` is another line and must not match.
export const LOAD_WORLD = /^Loading world\.{3}\.?$/;

// DebugLog-server.txt:873 (category Mod). The lazy capture leaves the final `.` out of the Mod ID.
export const MOD_LOADED = /^loading ([\w.-]{1,100}?)\.?$/;

// DebugLog-server.txt:95 and :154, one pair per item. The `DownloadPending GetItemState()` lines
// repeat every 100 ms while the item downloads and are not markers.
export const WORKSHOP_DOWNLOAD_STARTED =
  /^Workshop: item state CheckItemState -> DownloadPending ID=(\d{1,20})\.?$/;
export const WORKSHOP_DOWNLOAD_FINISHED =
  /^Workshop: onItemDownloaded itemID=(\d{1,20}) time=\d{1,10} ms\.?$/;

// DebugLog-server.txt:4464 and :4481, the shutdown after SIGTERM (architecture risk 1).
export const SHUTDOWN_SAVING = /^Shutdown handling started\.?$/;
export const SHUTDOWN_FINISHED = /^Shutdown handling finished\.?$/;
