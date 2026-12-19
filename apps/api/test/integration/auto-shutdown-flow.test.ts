import { afterEach, describe, expect, it } from 'vitest';
import {
  changedKeys,
  createAutoShutdownRig,
  finishRigs,
  install,
  type AutoShutdownRig,
} from './rig';

// The API with the simulator of the game, a real database and a fake clock, going through the
// routes and the events of the bus (ADR-0013: no browser). Every scenario moves the clock a minute
// at a time and turns the readings by hand: no real waiting. After each test the witness fails it
// if a file of the server was written with the container running.
afterEach(finishRigs);

const MINUTE_MS = 60_000;
// Brasilia has no daylight saving time: 03:00 there is 06:00 UTC.
const UTC_0130_BRASILIA = new Date('2026-01-01T04:30:00.000Z');
const BRASILIA = (time: string) => new Date(`2026-01-01T${time}:00.000Z`);

const stopped = (rig: AutoShutdownRig) => rig.calls.includes('controller.stop');

// The Activity as the screen reads it, oldest first, only what this function writes.
async function ofTheFunction(rig: AutoShutdownRig) {
  const items = await rig.auto.timelineItems();
  return items
    .filter((item) => item.action.startsWith('autoshutdown.') || item.action === 'server.stop')
    .reverse();
}
const names = (rows: Awaited<ReturnType<typeof ofTheFunction>>) => rows.map((row) => row.action);

// The server on, the function on with 10 minutes, the first round done.
async function setup(options: Parameters<typeof createAutoShutdownRig>[0] = {}) {
  const rig = await createAutoShutdownRig(options);
  await rig.bootToOn();
  await rig.auto.start();
  const response = await rig.auto.put({ enabled: true, minutes: 10 });
  expect(response.statusCode).toBe(200);
  await rig.auto.step(5_000);
  return rig;
}

const phase = async (rig: AutoShutdownRig) => (await rig.auto.status()).status;

describe('o desligamento automático de ponta a ponta', () => {
  it('1. a contagem aparece e some quando um jogador entra, e recomeça do zero quando ele sai', async () => {
    const rig = await setup();

    await rig.auto.step(MINUTE_MS);
    const first = await phase(rig);
    expect(first.phase).toBe('counting');
    if (first.phase !== 'counting') return;
    expect(Date.parse(first.until) - Date.parse(first.startedAt)).toBe(10 * MINUTE_MS);

    rig.auto.players.join('Jogador1');
    await rig.auto.step(5_000);
    expect(await phase(rig)).toEqual({ phase: 'paused' });

    // He stays far longer than the time: nothing is shut down with someone playing.
    await rig.auto.step(15 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);

    rig.auto.players.leave('Jogador1');
    await rig.auto.step(5_000);
    const again = await phase(rig);
    expect(again.phase).toBe('counting');
    if (again.phase !== 'counting') return;
    expect(Date.parse(again.startedAt)).toBeGreaterThan(Date.parse(first.startedAt));
    expect(await ofTheFunction(rig)).toHaveLength(1);
    expect(names(await ofTheFunction(rig))).toEqual(['autoshutdown.changed']);
  });

  it('2. ao fim do tempo o executor desliga, e a Atividade mostra o Sistema uma vez só', async () => {
    const rig = await setup();

    await rig.auto.stepUntil(() => stopped(rig));
    await rig.waitForIdle();

    expect(rig.calls).toEqual(['controller.stop']);
    expect(rig.supervisor.state().status).toBe('off');
    const state = await rig.auto.status();
    expect(state.lastIdleStopAt).not.toBeNull();
    expect(state.status).toEqual({ phase: 'idle' });

    // Many more rounds with the server off: no second stop, no new line.
    await rig.auto.step(30 * MINUTE_MS);
    expect(rig.calls).toEqual(['controller.stop']);
    const rows = await ofTheFunction(rig);
    expect(names(rows)).toEqual(['autoshutdown.changed', 'server.stop']);
    expect(rows[1]).toMatchObject({
      author: { kind: 'system' },
      details: { result: 'succeeded' },
    });
  });

  it('3. a leitura dos jogadores falha: não desliga, fica em espera, e volta a contar quando a leitura volta', async () => {
    const rig = await setup();
    await rig.auto.step(MINUTE_MS);

    rig.auto.players.unreadable(true);
    await rig.auto.step(MINUTE_MS);
    expect(await phase(rig)).toMatchObject({ phase: 'suspended', reason: 'players_unknown' });

    await rig.auto.step(20 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);
    expect(await phase(rig)).toMatchObject({ phase: 'suspended', reason: 'players_unknown' });
    // The doubt is one line, however many rounds it lasts.
    expect(names(await ofTheFunction(rig))).toEqual([
      'autoshutdown.changed',
      'autoshutdown.suspended',
    ]);

    rig.auto.players.unreadable(false);
    await rig.auto.step(MINUTE_MS);
    expect((await phase(rig)).phase).toBe('counting');
    const rows = await ofTheFunction(rig);
    expect(names(rows)).toEqual([
      'autoshutdown.changed',
      'autoshutdown.suspended',
      'autoshutdown.resumed',
    ]);
    expect(rows[1]).toMatchObject({
      author: { kind: 'system' },
      details: { reason: 'players_unknown' },
    });
    expect(rows[2]).toMatchObject({
      author: { kind: 'system' },
      details: { from: 'players_unknown' },
    });
  });

  it('4. "Com problema" não desliga', async () => {
    const rig = await setup();
    await rig.auto.step(MINUTE_MS);

    rig.simulator.kill();
    await rig.auto.step(5_000);
    expect(rig.supervisor.state().status).toBe('problem');
    expect(await phase(rig)).toMatchObject({ phase: 'suspended', reason: 'server_problem' });

    await rig.auto.step(20 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);
    expect(names(await ofTheFunction(rig))).toEqual([
      'autoshutdown.changed',
      'autoshutdown.suspended',
    ]);
  });

  it('5. o controller sem contato não desliga, e a contagem volta quando o contato volta', async () => {
    const rig = await setup();
    await rig.auto.step(MINUTE_MS);

    rig.auto.controllerAnswers(false);
    await rig.auto.stepUntil(() => rig.supervisor.state().status === 'offline', 2_000, 20);
    await rig.auto.step(5_000);
    expect(await phase(rig)).toMatchObject({
      phase: 'suspended',
      reason: 'controller_unreachable',
    });

    await rig.auto.step(20 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);

    rig.auto.controllerAnswers(true);
    await rig.auto.stepUntil(() => rig.supervisor.state().status === 'on', 2_000, 20);
    await rig.auto.step(5_000);
    expect((await phase(rig)).phase).toBe('counting');
    // The first reading of the players after the contact came back may still be a doubt of its
    // own, so the lines between the first and the last are not counted: what matters is how it
    // began (the lost contact), how it ended (back to counting) and that nothing was stopped.
    const rows = await ofTheFunction(rig);
    expect(rows[1]).toMatchObject({
      action: 'autoshutdown.suspended',
      details: { reason: 'controller_unreachable' },
    });
    expect(rows.at(-1)?.action).toBe('autoshutdown.resumed');
    expect(names(rows)).not.toContain('server.stop');
    expect(rows.length).toBeLessThan(8);
  });

  it('6. a trava do backup ocupada pelo script não desliga, e solta a contagem recomeça do zero', async () => {
    const rig = await setup();
    await rig.auto.step(8 * MINUTE_MS);

    rig.auto.backupScript.takeLock();
    await rig.auto.step(5_000);
    expect(await phase(rig)).toMatchObject({ phase: 'suspended', reason: 'backup_running' });
    await rig.auto.step(20 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);

    rig.auto.backupScript.releaseLock();
    const releasedAt = rig.clock.now().getTime();
    await rig.auto.step(5_000);
    const state = await phase(rig);
    expect(state.phase).toBe('counting');
    if (state.phase !== 'counting') return;
    expect(Date.parse(state.startedAt)).toBeGreaterThanOrEqual(releasedAt);
    // The 8 minutes counted before the lock do not count: it still waits the whole time.
    await rig.auto.step(8 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);
    await rig.auto.stepUntil(() => stopped(rig));
    await rig.waitForIdle();
    // A wait for the backup is expected, not a doubt: no line in the Activity.
    expect(names(await ofTheFunction(rig))).toEqual(['autoshutdown.changed', 'server.stop']);
  });

  describe.each([['do processo'], ['Pacific/Auckland']])(
    '7. a janela do backup (fuso %s)',
    (zone) => {
      const original = process.env.TZ;
      afterEach(() => {
        if (original === undefined) delete process.env.TZ;
        else process.env.TZ = original;
      });

      it('não desliga às 02:50 nem às 03:20 de Brasília, e às 05:01 volta a contar', async () => {
        if (zone !== 'do processo') process.env.TZ = zone;
        const rig = await createAutoShutdownRig({ startAt: UTC_0130_BRASILIA });
        await rig.bootToOn();
        await rig.auto.start();

        rig.clock.set(BRASILIA('05:50'));
        await rig.auto.signInAgain();
        expect((await rig.auto.put({ enabled: true, minutes: 10 })).statusCode).toBe(200);
        await rig.auto.step(5_000);
        await rig.auto.step(15 * MINUTE_MS);
        expect(await phase(rig)).toMatchObject({ phase: 'suspended', reason: 'backup_window' });

        rig.clock.set(BRASILIA('06:20'));
        await rig.auto.signInAgain();
        await rig.auto.step(5_000);
        await rig.auto.step(15 * MINUTE_MS);
        expect(await phase(rig)).toMatchObject({ phase: 'suspended', reason: 'backup_window' });
        expect(stopped(rig)).toBe(false);

        rig.clock.set(BRASILIA('08:01'));
        await rig.auto.signInAgain();
        await rig.auto.step(5_000);
        const state = await phase(rig);
        expect(state.phase).toBe('counting');
        // The window is a wait, not a doubt: nothing in the Activity but the change of the setting.
        expect(names(await ofTheFunction(rig))).toEqual(['autoshutdown.changed']);
        await rig.auto.stepUntil(() => stopped(rig));
      });
    },
  );

  it('8. outra operação em andamento não desliga, e quando termina a contagem recomeça', async () => {
    const rig = await setup();
    await rig.auto.step(MINUTE_MS);

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handle = await rig.executor.runExclusive('write', { author: rig.authors.ana }, [
      { name: 'hold', run: () => gate },
    ]);
    await rig.auto.step(5_000);
    expect(await phase(rig)).toMatchObject({ phase: 'suspended', reason: 'operation_running' });
    await rig.auto.step(20 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);

    release();
    await handle.finished;
    const releasedAt = rig.clock.now().getTime();
    await rig.auto.step(5_000);
    const state = await phase(rig);
    expect(state.phase).toBe('counting');
    if (state.phase !== 'counting') return;
    expect(Date.parse(state.startedAt)).toBeGreaterThanOrEqual(releasedAt);
  });

  it('9. a API reiniciada no meio da contagem recomeça do zero', async () => {
    const rig = await setup();
    await rig.auto.step(7 * MINUTE_MS);
    const before = await phase(rig);
    expect(before.phase).toBe('counting');

    await rig.auto.restartApi();
    const restartedAt = rig.clock.now().getTime();
    const after = await phase(rig);
    expect(after.phase).toBe('counting');
    if (after.phase !== 'counting') return;
    expect(Date.parse(after.startedAt)).toBeGreaterThanOrEqual(restartedAt);
    // The setting is the one in the database; the memory of the 7 minutes is gone.
    expect((await rig.auto.status()).settings).toEqual({ enabled: true, minutes: 10 });

    await rig.auto.step(8 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);
    await rig.auto.stepUntil(() => stopped(rig));
  });

  it('10. mudar o tempo e desativar valem na hora e ficam na Atividade com o autor', async () => {
    const rig = await setup();
    const before = rig.auto.published.length;

    expect((await rig.auto.put({ minutes: 30 }, 'ana')).statusCode).toBe(200);
    expect((await rig.auto.status()).settings).toEqual({ enabled: true, minutes: 30 });
    // The same value again changes nothing and leaves no line.
    expect((await rig.auto.put({ minutes: 30 }, 'ana')).statusCode).toBe(200);

    expect((await rig.auto.put({ enabled: false }, 'bea')).statusCode).toBe(200);
    expect((await rig.auto.status()).status).toEqual({ phase: 'off' });
    expect(rig.auto.published.length).toBeGreaterThan(before);
    expect(rig.auto.published.at(-1)).toMatchObject({
      settings: { enabled: false, minutes: 30 },
      status: { phase: 'off' },
    });

    // Disabled: no stop, however long the server stays empty.
    await rig.auto.step(60 * MINUTE_MS);
    expect(stopped(rig)).toBe(false);

    const rows = await ofTheFunction(rig);
    expect(names(rows)).toEqual([
      'autoshutdown.changed',
      'autoshutdown.changed',
      'autoshutdown.changed',
    ]);
    expect(rows[1]).toMatchObject({
      author: { kind: 'user', name: 'ana' },
      details: { enabled: true, minutes: 30, previousEnabled: true, previousMinutes: 10 },
    });
    expect(rows[2]).toMatchObject({
      author: { kind: 'user', name: 'bea' },
      details: { enabled: false, minutes: 30, previousEnabled: true, previousMinutes: 30 },
    });
  });

  it('11. mudar para menos do que já passou dá o aviso de 60 segundos', async () => {
    const rig = await setup();
    expect((await rig.auto.put({ minutes: 30 })).statusCode).toBe(200);
    await rig.auto.step(20 * MINUTE_MS);
    expect((await phase(rig)).phase).toBe('counting');

    expect((await rig.auto.put({ minutes: 10 })).statusCode).toBe(200);
    await rig.auto.step(1_000);

    const state = await rig.auto.status();
    expect(stopped(rig)).toBe(false);
    expect(state.status.phase).toBe('counting');
    if (state.status.phase !== 'counting') return;
    const remaining = Date.parse(state.status.until) - Date.parse(state.serverNow);
    expect(remaining).toBeGreaterThan(50_000);
    expect(remaining).toBeLessThanOrEqual(MINUTE_MS);
    await rig.auto.stepUntil(() => stopped(rig), 30_000, 10);
  });

  it('12. as pendências são aplicadas depois do desligamento automático, com o contêiner parado', async () => {
    const rig = await setup();
    const result = await rig.changes.submit(install('200', ['modB']), rig.authors.bea);
    expect(result.result).toBe('pending');
    expect(rig.iniBytes().equals(rig.originalIni)).toBe(true);

    await rig.auto.stepUntil(() => stopped(rig));
    await rig.waitForIdle();

    expect(rig.writes).toEqual([{ running: false }]);
    expect(changedKeys(rig.originalIni.toString('utf8'), rig.iniText())).toEqual([
      'Mods',
      'WorkshopItems',
    ]);
    expect(await rig.changes.hasPending()).toBe(false);
  });

  it('13. cada ação aparece com o autor, e a Atividade não ganha uma linha por rodada', async () => {
    const rig = await setup();
    await rig.auto.step(MINUTE_MS);
    rig.auto.players.unreadable(true);
    await rig.auto.step(2 * MINUTE_MS);
    rig.auto.players.unreadable(false);
    await rig.auto.step(MINUTE_MS);
    await rig.auto.stepUntil(() => stopped(rig));
    await rig.waitForIdle();
    // Fifty more rounds, with the server off.
    for (let round = 0; round < 50; round += 1) await rig.auto.step(MINUTE_MS);

    const rows = await ofTheFunction(rig);
    expect(rows.map((row) => [row.action, row.author.kind])).toEqual([
      ['autoshutdown.changed', 'user'],
      ['autoshutdown.suspended', 'system'],
      ['autoshutdown.resumed', 'system'],
      ['server.stop', 'system'],
    ]);
  });
});
