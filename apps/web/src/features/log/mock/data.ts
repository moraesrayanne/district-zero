import type { LogLevel } from '../types';

type Entry = [time: string, level: LogLevel, message: string];

// What the sample server has already written (DZ Log). Names, mods and times are made up.
export const BASE_LINES: Entry[] = [
  ['20:14:01', 'INFO', 'Starting Project Zomboid server 42.13.1'],
  ['20:14:02', 'INFO', 'Loading 12 mods from Workshop'],
  ['20:14:04', 'INFO', 'Mod loaded: damnlib'],
  ['20:14:05', 'INFO', 'Mod loaded: PROJECTRVInterior42 (map: map_distanciado)'],
  [
    '20:14:05',
    'ERROR',
    'Mod ImprovisedSilencers failed to load: missing file media/lua/shared/IS_Main.lua',
  ],
  ['20:14:09', 'INFO', 'Loading map: Muldraugh, KY;map_distanciado'],
  ['20:15:42', 'INFO', 'World loaded in 93 s'],
  ['20:15:42', 'INFO', 'Server is ready. Listening on port 16261'],
  ['20:22:10', 'INFO', 'Player "Ray" connected (Steam)'],
  ['20:31:55', 'WARN', 'Server lag: tick took 188 ms (target 100)'],
  ['20:38:03', 'INFO', 'Player "Jack" connected (Steam)'],
];

// What the sample server keeps writing, in turn, while the screen is open.
export const LIVE_POOL: [LogLevel, string][] = [
  ['INFO', 'Player "Ray" saved, position 10812,9433,0'],
  ['INFO', 'ZombiePopulation: 2.841 ativos, 112 removidos por limite'],
  ['INFO', 'Chunk save completed in 184 ms'],
  ['WARN', 'Vehicle 69fordMustang: part "TrunkLid" missing script, using default'],
  ['INFO', 'Player "Jack" connected (Steam)'],
  ['INFO', 'Weather: rain started, intensity 0.42'],
  ['ERROR', 'ImprovisedSilencers: Lua error in OnWeaponSwing (attempt to index nil)'],
  ['INFO', 'Autosave finished (world, 412 ms)'],
  ['WARN', 'Server lag: tick took 212 ms (target 100)'],
  ['INFO', 'Helicopter event skipped (Helicopter = Nunca)'],
];
