import { type ScriptLine } from './types';

// Lines in the format of the real samples (apps/api/test/fixtures/logs/), so the log markers read
// them the way they read the real server: `LOG  : <category> f:0 st:<ms>> <message>`.
export const SAMPLE_MODS = ['SampleMapMod', 'SampleVehicleMod'] as const;
export const SAMPLE_WORKSHOP_ITEM = '1000000001';
export const SAMPLE_APP_ID = '380870';

const GAME_PREFIX = 'f:0 st:225,127,893>';

export const game = (text: string) => `LOG  : General      ${GAME_PREFIX} ${text}`;
export const mod = (text: string) => `LOG  : Mod          ${GAME_PREFIX} ${text}`;
export const network = (text: string) => `LOG  : Network      ${GAME_PREFIX} ${text}`;
export const failure = (text: string) => `ERROR: General      ${GAME_PREFIX} ${text}`;
export const warning = (text: string) => `WARN : Mod          ${GAME_PREFIX} ${text}`;

export type Step = readonly [delayMs: number, text: string] | readonly [number, string, 'stderr'];

export interface Timeline {
  lines: ScriptLine[];
  end: number;
}

// Each step happens `delayMs` after the previous one, starting at `start`.
export function timeline(start: number, steps: readonly Step[]): Timeline {
  let at = start;
  const lines = steps.map(([delayMs, text, stream]): ScriptLine => {
    at += delayMs;
    return stream === undefined ? { atMs: at, text } : { atMs: at, text, stream };
  });
  return { lines, end: at };
}

export const SERVER_STARTED = '*** SERVER STARTED ****';

export function prelude(start: number): Timeline {
  return timeline(start, [
    [0, game('Project Zomboid dedicated server is starting')],
    [2_000, game('Loading the server settings')],
    [3_000, game('Loading the mod list')],
  ]);
}

// A mod listed in `skip` never shows as loaded.
export function modLoading(
  start: number,
  mods: readonly string[] = SAMPLE_MODS,
  skip?: string,
): Timeline {
  return timeline(start, [
    [0, network('Initialising Server Systems...')],
    ...mods.map((name): Step => [
      2_000,
      name === skip ? warning(`mod not found: ${name}`) : mod(`loading ${name}`),
    ]),
  ]);
}

export function worldLoading(start: number): Timeline {
  return timeline(start, [
    [3_000, network('Loading world...')],
    [20_000, game('Loading map chunks: 25%')],
    [20_000, game('Loading map chunks: 50%')],
    [20_000, game('Loading map chunks: 75%')],
    [10_000, game('Loading map chunks: 100%')],
    [5_000, network('Opening the network port')],
  ]);
}

export function started(start: number): Timeline {
  return timeline(start, [[3_000, network(SERVER_STARTED)]]);
}

// The shape every scenario that reaches SERVER STARTED shares.
export function fullBoot(start: number, skip?: string): Timeline {
  const first = prelude(start);
  const mods = modLoading(first.end, SAMPLE_MODS, skip);
  const world = worldLoading(mods.end);
  const done = started(world.end);
  return {
    lines: [...first.lines, ...mods.lines, ...world.lines, ...done.lines],
    end: done.end,
  };
}

export function steamProgress(start: number, stepCount = 5, stepMs = 12_000): Timeline {
  const total = 2_000;
  const percent = (index: number) => ((index / stepCount) * 100).toFixed(2);
  const steps: Step[] = [
    [1_000, 'Steam Console Client (c) Valve Corporation'],
    [2_000, `Update state (0x3) reconfiguring, progress: 0.00 (0 / ${total})`],
    ...Array.from({ length: stepCount }, (_, index): Step => [
      stepMs,
      `Update state (0x61) downloading, progress: ${percent(index + 1)} (${Math.round(((index + 1) / stepCount) * total)} / ${total})`,
    ]),
    [3_000, `Success! App '${SAMPLE_APP_ID}' fully installed.`],
  ];
  return timeline(start, steps);
}
