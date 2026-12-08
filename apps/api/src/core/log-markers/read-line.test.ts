import { describe, expect, it } from 'vitest';
import { readSampleLines } from '../../test-support/log-samples';
import { STEAM_ERROR_INSTALL } from './patterns';
import { readLine } from './read-line';
import type { LogMarker, LogStream } from './types';

// Real samples (Build 42.22.2) are read from apps/api/test/fixtures/. Lines marked "synthetic" are
// written by hand from the public SteamCMD format, because the production history held no game
// update and no failure (fixtures README, "O que ainda falta").

const MOD_IDS = [
  'PROJECTRVInterior42',
  'ItemCondition_KingEJ',
  'FastReading',
  'ChuckleberryFinnAlertSystem',
  'errorMagnifier',
  'SkillRecoveryJournal',
  'damnlib',
  'KI5campers',
  'PropaneRefuel',
  '69fordMustang',
  '69fordMustangExtra',
  '86oshkoshP19A',
  'ImprovisedSilencers',
];

const WORKSHOP_IDS = [
  '3641048285',
  '3749889114',
  '2503622437',
  '2896041179',
  '3077900375',
  '3171167894',
  '3670064951',
  '3778284920',
  '3543229299',
  '3756938756',
  '2566953935',
  '3779164273',
];

const modMarkers = MOD_IDS.map((modId): LogMarker => ({ kind: 'mod.loaded', modId }));

function markersOf(lines: string[], stream: LogStream): LogMarker[] {
  return lines.flatMap((line) => readLine(line, stream) ?? []);
}

function gameLine(category: string, message: string): string {
  return `LOG  : ${category.padEnd(12)} f:0 st:225,164,038> ${message}`;
}

describe('readLine on the container log (normal start, no game update)', () => {
  const stdout = readSampleLines('logs', 'startup.stdout.txt');

  it('reads the load steps, the 13 mods in order and SERVER STARTED, and nothing else', () => {
    expect(markersOf(stdout, 'stdout')).toEqual([
      { kind: 'load.step', step: 'init' },
      ...modMarkers,
      { kind: 'load.step', step: 'loadWorld' },
      { kind: 'server.started' },
    ]);
  });

  it('does not take the SteamCMD self-update for a game update', () => {
    expect(stdout.some((line) => line.startsWith('[100%] Download'))).toBe(true);
    expect(markersOf(stdout, 'stdout').some((marker) => marker.kind.startsWith('steam.'))).toBe(
      false,
    );
  });

  it('reads no marker from the stderr, where the game errors and Java traces are', () => {
    const stderr = readSampleLines('logs', 'startup.stderr.txt');

    expect(stderr.length).toBeGreaterThan(1000);
    expect(markersOf(stderr, 'stderr')).toEqual([]);
  });

  it('reads the same SERVER STARTED line from the stderr, since the game mixes the streams', () => {
    const line = stdout.find((candidate) => candidate.includes('SERVER STARTED'));

    expect(readLine(line ?? '', 'stderr')).toEqual({ kind: 'server.started' });
  });
});

describe('readLine on the game log file (DebugLog-server.txt)', () => {
  const lines = readSampleLines('logs', '2026-12-05_18-43_DebugLog-server.txt');
  const markers = markersOf(lines, 'stdout');

  it('reads the 12 mod downloads in order, then the load, SERVER STARTED and the shutdown', () => {
    const downloads = WORKSHOP_IDS.flatMap((workshopId): LogMarker[] => [
      { kind: 'workshop.download_started', workshopId },
      { kind: 'workshop.download_finished', workshopId },
    ]);

    expect(markers).toEqual([
      ...downloads,
      { kind: 'load.step', step: 'init' },
      ...modMarkers,
      { kind: 'load.step', step: 'loadWorld' },
      { kind: 'server.started' },
      { kind: 'shutdown.saving' },
      { kind: 'shutdown.finished' },
    ]);
  });

  it('reads the line with the date in front and the final period the same way', () => {
    const started = lines.find((line) => line.includes('SERVER STARTED'));

    expect(started).toMatch(/^\[05-12-26 18:44:44\.312\] LOG {2}: Network/);
    expect(started).toMatch(/\*{4}\.$/);
    expect(readLine(started ?? '', 'stdout')).toEqual({ kind: 'server.started' });
  });

  it('keeps the Mod ID without the final period the game file adds', () => {
    const line = lines.find((candidate) => candidate.includes('> loading PROJECTRVInterior42'));

    expect(line).toMatch(/PROJECTRVInterior42\.$/);
    expect(readLine(line ?? '', 'stdout')).toEqual({
      kind: 'mod.loaded',
      modId: 'PROJECTRVInterior42',
    });
  });

  it('ignores the lines that repeat while an item downloads', () => {
    const progress = lines.find((line) => line.includes('DownloadPending GetItemState()'));
    const counter = lines.find((line) => line.includes('Workshop: download 0/0'));

    expect(progress).toBeDefined();
    expect(readLine(progress ?? '', 'stdout')).toBeNull();
    expect(readLine(counter ?? '', 'stdout')).toBeNull();
  });
});

describe('readLine on the players files and on what they must not leak', () => {
  const player1 = readSampleLines('players', '2026-12-05_18-43_user.txt');
  const player2 = readSampleLines('players', '2026-12-05_20-26_user.txt');
  const gameLog = readSampleLines('logs', '2026-12-05_18-43_DebugLog-server.txt');

  it('gives null for every line of the player files', () => {
    expect(player1.length).toBeGreaterThan(10);
    expect(markersOf([...player1, ...player2], 'stdout')).toEqual([]);
    expect(markersOf([...player1, ...player2], 'stderr')).toEqual([]);
  });

  it('gives null for the connection lines of the game log, which hold the SteamID', () => {
    const lines = gameLog.filter((line) => line.includes('76561190'));

    expect(lines.length).toBeGreaterThan(0);
    expect(markersOf(lines, 'stdout')).toEqual([]);
  });

  it('puts no player name or SteamID in any marker of any sample', () => {
    const all = [
      ...markersOf(gameLog, 'stdout'),
      ...markersOf(readSampleLines('logs', 'startup.stdout.txt'), 'stdout'),
    ];
    const text = JSON.stringify(all);

    expect(all.length).toBeGreaterThan(40);
    expect(text).not.toMatch(/Jogador|76561190/);
  });
});

describe('readLine with an update of the game (synthetic: public SteamCMD format)', () => {
  const lines = [
    'Update state (0x3) reconfiguring, progress: 0.00 (0 / 0)',
    'Update state (0x61) downloading, progress: 0.00 (0 / 3047653140)',
    'Update state (0x61) downloading, progress: 42.17 (1285179052 / 3047653140)',
    'Update state (0x61) downloading, progress: 100.00 (3047653140 / 3047653140)',
    'Update state (0x81) verifying update, progress: 15.89 (484270000 / 3047653140)',
    "Success! App '380870' fully installed.",
    gameLine('Network', 'Initialising Server Systems...'),
    gameLine('Network', 'Loading world...'),
    gameLine('Network', '*** SERVER STARTED ****'),
  ];

  it('goes from the update to the load steps and to SERVER STARTED, with the percent growing', () => {
    expect(markersOf(lines, 'stdout')).toEqual([
      { kind: 'steam.update_started', target: 'game' },
      { kind: 'steam.progress', percent: 0 },
      { kind: 'steam.progress', percent: 42.17 },
      { kind: 'steam.progress', percent: 100 },
      { kind: 'steam.update_finished' },
      { kind: 'load.step', step: 'init' },
      { kind: 'load.step', step: 'loadWorld' },
      { kind: 'server.started' },
    ]);
  });

  it('reads the line with colour codes and with CRLF', () => {
    const coloured = "\u001b[0mSuccess! App '380870' fully installed.\r\n";

    expect(readLine(coloured, 'stdout')).toEqual({ kind: 'steam.update_finished' });
  });

  it('does not take "already up to date" for an update (it is in the real sample)', () => {
    const real = readSampleLines('logs', 'startup.stdout.txt').find((line) =>
      line.includes('already up to date'),
    );

    expect(real).toBeDefined();
    expect(readLine(real ?? '', 'stdout')).toBeNull();
  });

  it.each(['-5.0', '100.01', '1e1', '0x10', 'abc', '1.2.3', '1'.repeat(15)])(
    'leaves the percent out when it is "%s"',
    (percent) => {
      const line = `Update state (0x61) downloading, progress: ${percent} (1 / 2)`;

      expect(readLine(line, 'stdout')).toEqual({ kind: 'steam.progress' });
    },
  );

  it('reads SteamCMD text only from stdout', () => {
    expect(readLine("Success! App '380870' fully installed.", 'stderr')).toBeNull();
  });
});

describe('readLine with a SteamCMD failure (synthetic: public SteamCMD format)', () => {
  it.each([
    ["ERROR! Failed to install app '380870' (Disk write failure)", 'disk_write'],
    ["ERROR! Failed to install app '380870' (No connection)", 'no_connection'],
    ["ERROR! Failed to install app '380870' (No subscription)", 'install_failed'],
    ["Error! App '380870' state is 0x202 after update job.", 'update_state'],
  ])('reads "%s" as the code %s, and never SERVER STARTED', (line, code) => {
    const marker = readLine(line, 'stdout');

    expect(marker).toEqual({ kind: 'steam.error', code });
    expect(JSON.stringify(marker)).not.toContain('380870');
  });

  it('gives the most specific code when two patterns match the line', () => {
    const line = "ERROR! Failed to install app '380870' (Disk write failure)";

    expect(STEAM_ERROR_INSTALL.test(line)).toBe(true);
    expect(readLine(line, 'stdout')).toEqual({ kind: 'steam.error', code: 'disk_write' });
  });
});

describe('readLine with lines of no meaning (synthetic edge cases)', () => {
  it.each([
    '',
    '   ',
    'Redirecting stderr to /home/pz/Steam/logs/stderr.txt',
    '[  0%] Downloading update (0 of 41429 KB)...',
    gameLine('General', 'Loading worldgen params'),
    gameLine('General', 'thread 1/8 loading 5_62.lotheader'),
    gameLine('General', 'loading 18915 zones from map_zone.bin'),
    gameLine('General', 'loading PROJECTRVInterior42'),
    gameLine('Mod', 'mod "PROJECTRVInterior42" overrides icon.png'),
    gameLine('Network', 'Server exited.'),
  ])('gives null for %j', (line) => {
    expect(readLine(line, 'stdout')).toBeNull();
  });

  it('does not take a chat line that quotes SERVER STARTED for the real one', () => {
    const chat = gameLine('General', "ChatMessage{text='*** SERVER STARTED ****'}");
    const bare = '*** SERVER STARTED ****';

    expect(readLine(chat, 'stdout')).toBeNull();
    expect(readLine(bare, 'stdout')).toBeNull();
  });

  it('accepts decoration around SERVER STARTED', () => {
    const decorated = gameLine('Network', '***** SERVER STARTED *****.');

    expect(readLine(decorated, 'stdout')).toEqual({ kind: 'server.started' });
  });

  it('reads a line that ends in CRLF', () => {
    const line = `${gameLine('Network', '*** SERVER STARTED ****')}\r\n`;

    expect(readLine(line, 'stdout')).toEqual({ kind: 'server.started' });
  });

  it('reads a line with colour codes in the middle', () => {
    const line = `\u001b[0m${gameLine('Network', 'Loading world...')}\u001b[0m`;

    expect(readLine(line, 'stdout')).toEqual({ kind: 'load.step', step: 'loadWorld' });
  });

  it('lets only the Network lines mark the boot, so a mod cannot forge them', () => {
    expect(readLine(gameLine('Lua', '*** SERVER STARTED ****'), 'stdout')).toBeNull();
    expect(readLine(gameLine('Mod', 'Loading world...'), 'stdout')).toBeNull();
  });

  it('reads a line of 100 KB without error and in under 1 ms', () => {
    const hostile = [
      'a'.repeat(100_000),
      `${gameLine('Mod', 'loading ')}${'a.'.repeat(50_000)}`,
      `Update state (0x61) downloading, progress: ${'9'.repeat(100_000)}`,
      '\r'.repeat(100_000),
    ];

    for (const line of hostile) {
      expect(readLine(line, 'stdout')).toBeNull();
      const durations = Array.from({ length: 5 }, () => {
        const start = performance.now();
        readLine(line, 'stdout');
        return performance.now() - start;
      });

      expect(Math.min(...durations)).toBeLessThan(1);
    }
  });
});
