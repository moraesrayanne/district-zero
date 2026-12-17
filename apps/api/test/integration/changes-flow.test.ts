import { readModLines } from '../../src/core/ini';
import { PendingChangesResponse, UndoPreviewResponse } from '@dz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { changedKeys, createRig, finishRigs, install, PASSWORD, type Rig } from './rig';

// The API with the simulator of the game, a real database and real folders, going through the
// routes: the hard scenarios of the pending changes (ADR-0004, action item 3). After each test the
// witness fails it if the file was written with the container running.
afterEach(finishRigs);

const MOD_B = () => install('200', ['modB']);
const MOD_C = () => install('300', ['modC']);
const activityOf = (rig: Rig, action: string) =>
  rig.recorded.filter((entry) => entry.action === action);

// The mods in the file, read the way the application reads them.
const modsOf = (rig: Rig) => readModLines(rig.iniText()).mods;

describe('as pendências e a gravação dos arquivos', () => {
  it('1. com o servidor desligado, instalar grava na hora', async () => {
    const rig = await createRig();
    await rig.boot();

    const result = await rig.changes.submit(MOD_B(), rig.authors.ana);

    expect(result.result).toBe('applied');
    expect(modsOf(rig)).toContain('modB');
    expect(changedKeys(rig.originalIni.toString('utf8'), rig.iniText())).toEqual([
      'Mods',
      'WorkshopItems',
    ]);
    expect(rig.copies()).toBe(1);
    expect(await rig.changes.hasPending()).toBe(false);
  });

  it('2. com o servidor ligado, instalar fica pendente e desligar aplica depois de parar', async () => {
    const rig = await createRig();
    await rig.bootToOn();

    const result = await rig.changes.submit(MOD_B(), rig.authors.bea);

    expect(result.result).toBe('pending');
    expect(rig.iniBytes().equals(rig.originalIni)).toBe(true);
    expect(await rig.changes.hasPending()).toBe(true);

    await rig.power('stop');

    expect(rig.calls).toEqual(['controller.stop']);
    expect(modsOf(rig)).toContain('modB');
    expect(await rig.changes.hasPending()).toBe(false);
    expect(rig.writes).toEqual([{ running: false }]);
  });

  it('3. uma edição externa numa linha que não é das três sobrevive à aplicação', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.changes.submit(MOD_B(), rig.authors.bea);
    const edited = rig.iniText().replace('MaxPlayers=4', 'MaxPlayers=8');
    rig.writeIni(edited);

    await rig.power('stop');

    expect(rig.iniText()).toContain('MaxPlayers=8');
    expect(changedKeys(edited, rig.iniText())).toEqual(['Mods', 'WorkshopItems']);
  });

  it('4. se o jogo reescreve o arquivo ao parar, a pendência é aplicada sobre o reescrito', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.changes.submit(MOD_B(), rig.authors.bea);
    // The game changes a neutral value and moves one line that is not of the three.
    const rewritten = (text: string) =>
      text
        .replace('SaveWorldEveryMinutes=15', 'SaveWorldEveryMinutes=20')
        .replace('BackupsOnStart=true\n', '')
        .concat('BackupsOnStart=true\n');
    rig.rewriteIniOnStop(rewritten);

    await rig.power('stop');

    const original = rig.originalIni.toString('utf8');
    expect(rig.iniText()).toContain('SaveWorldEveryMinutes=20');
    expect(rig.iniText().endsWith('BackupsOnStart=true\n')).toBe(true);
    expect(changedKeys(rewritten(original), rig.iniText())).toEqual(['Mods', 'WorkshopItems']);
    expect(modsOf(rig)).toContain('modB');
  });

  it('5. descartar uma de duas pendências de autores diferentes aplica só a outra', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.changes.submit(MOD_B(), rig.authors.ana);
    await rig.changes.submit(MOD_C(), rig.authors.bea);
    const listed = PendingChangesResponse.parse((await rig.api.get('/api/changes')).json());
    expect(
      listed.pending.map((change) => change.author.kind === 'user' && change.author.name),
    ).toEqual(['ana', 'bea']);

    const discarded = await rig.api.delete(`/api/changes/${listed.pending[0]?.id}`, 'bea');
    expect(discarded.statusCode).toBe(204);
    await rig.power('stop');

    expect(modsOf(rig)).toContain('modC');
    expect(modsOf(rig)).not.toContain('modB');
    expect(activityOf(rig, 'changes.discarded')).toHaveLength(1);
    expect(activityOf(rig, 'changes.discarded')[0]).toMatchObject({ actor: rig.authors.bea.id });
  });

  it('6. reiniciar pelo dashboard deixa uma cópia e só o .ini muda na pasta do servidor', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.changes.submit(MOD_B(), rig.authors.ana);
    const before = rig.photograph();

    await rig.power('restart');

    const after = rig.photograph();
    expect(rig.copies()).toBe(1);
    expect(Object.keys(after)).toEqual(Object.keys(before));
    const different = Object.keys(after).filter((name) => after[name] !== before[name]);
    expect(different).toEqual(['district.ini']);
    expect(rig.calls).toEqual(['controller.stop', 'controller.start']);
    expect(modsOf(rig)).toContain('modB');
  });

  it('7. servidor ligado fora do dashboard: nada é gravado até reiniciar pelo painel', async () => {
    const rig = await createRig();
    await rig.boot();
    await rig.repository.addChange(MOD_B(), rig.authors.bea.id);

    rig.simulator.externalStart();
    await rig.advanceUntil(() => rig.supervisor.state().externalStart);

    expect(rig.writes).toEqual([]);
    expect(rig.iniBytes().equals(rig.originalIni)).toBe(true);
    expect(await rig.changes.hasPending()).toBe(true);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    await rig.power('restart');

    expect(modsOf(rig)).toContain('modB');
    expect(await rig.changes.hasPending()).toBe(false);
  });

  it('8. instalar, a partida falhar e desfazer com a senha devolve as linhas e liga de novo', async () => {
    const rig = await createRig();
    await rig.boot();
    await rig.changes.submit(MOD_B(), rig.authors.ana);
    await rig.changes.submit(MOD_C(), rig.authors.bea);
    rig.simulator.setScenario('start_fail');
    await rig.api.post('/api/server/start', {});
    await rig.advanceUntil(() => rig.supervisor.state().status === 'failed');
    await rig.waitForIdle();
    const preview = UndoPreviewResponse.parse((await rig.api.get('/api/changes/undo')).json());
    expect(preview.available).toBe(true);

    const refused = await rig.api.post('/api/changes/undo', { password: 'senha-errada-falsa' });
    expect(refused.statusCode).toBe(403);
    expect(modsOf(rig)).toContain('modB');

    rig.simulator.setScenario('normal');
    rig.calls.length = 0;
    const accepted = await rig.api.post('/api/changes/undo', { password: PASSWORD });
    expect(accepted.statusCode).toBe(202);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    expect(rig.iniBytes().equals(rig.originalIni)).toBe(true);
    expect(rig.calls).toContain('controller.start');
    expect(activityOf(rig, 'changes.undone')).toHaveLength(1);
  });

  it('8b. mod e opção do mundo, a partida falhar e desfazer devolve os dois arquivos byte a byte', async () => {
    const rig = await createRig();
    await rig.boot();
    const before = rig.photograph();
    await rig.changes.submit(MOD_B(), rig.authors.ana);
    await rig.changes.submitMany(
      [
        {
          type: 'sandbox.set',
          key: 'HoursForCorpseRemoval',
          value: 72,
          expectedPrevious: 216,
          name: 'Remoção de corpos',
          valueText: '72 horas',
          previousText: '216 horas',
        },
      ],
      rig.authors.bea,
    );
    expect(
      Object.keys(rig.photograph()).filter((name) => rig.photograph()[name] !== before[name]),
    ).toEqual(['district.ini', 'district_SandboxVars.lua']);
    rig.simulator.setScenario('start_fail');
    await rig.api.post('/api/server/start', {});
    await rig.advanceUntil(() => rig.supervisor.state().status === 'failed');
    await rig.waitForIdle();
    const preview = UndoPreviewResponse.parse((await rig.api.get('/api/changes/undo')).json());
    expect(preview.keys.map(({ file }) => file)).toEqual(['serverIni', 'serverIni', 'sandboxVars']);

    rig.simulator.setScenario('normal');
    const accepted = await rig.api.post('/api/changes/undo', { password: PASSWORD });
    expect(accepted.statusCode).toBe(202);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    const after = rig.photograph();
    expect(after['district.ini']).toBe(before['district.ini']);
    expect(after['district_SandboxVars.lua']).toBe(before['district_SandboxVars.lua']);
    expect(activityOf(rig, 'changes.undone')).toHaveLength(1);
  });

  it('9. a API reinicia com o grupo em aplicação: fecha se o arquivo já tem, volta a pendente se não', async () => {
    const keys = [{ file: 'serverIni', key: 'Mods', previous: 'old', applied: 'new' }] as const;

    // The file was written before the cut: the set is closed.
    const written = await createRig();
    await written.boot();
    const first = await written.repository.addChange(MOD_B(), written.authors.bea.id);
    const applied = readModLines(written.iniText());
    const nextMods = [...applied.mods, 'modB'];
    const nextWorkshop = [...applied.workshopItems, '200'];
    await written.repository.markApplying(
      first.setId,
      [
        {
          file: 'serverIni',
          key: 'Mods',
          previous: applied.mods.join(';'),
          applied: nextMods.join(';'),
        },
        {
          file: 'serverIni',
          key: 'WorkshopItems',
          previous: applied.workshopItems.join(';'),
          applied: nextWorkshop.join(';'),
        },
      ],
      7,
    );
    written.writeIni(
      written
        .iniText()
        .replace(/^Mods=.*$/m, `Mods=${nextMods.join(';')}`)
        .replace(/^WorkshopItems=.*$/m, `WorkshopItems=${nextWorkshop.join(';')}`),
    );
    await written.changes.resume();
    expect(
      PendingChangesResponse.parse((await written.api.get('/api/changes')).json()).pending,
    ).toEqual([]);
    expect(await written.repository.getOpenSet()).toBeNull();

    // The file was not written: the set goes back to pending and the next start applies it.
    const untouched = await createRig();
    await untouched.boot();
    const second = await untouched.repository.addChange(MOD_C(), untouched.authors.bea.id);
    await untouched.repository.markApplying(second.setId, [...keys], 7);
    await untouched.changes.resume();
    expect(
      PendingChangesResponse.parse((await untouched.api.get('/api/changes')).json()).pending,
    ).toHaveLength(1);

    await untouched.power('start');

    expect(modsOf(untouched)).toContain('modC');
    expect(await untouched.changes.hasPending()).toBe(false);
  });

  it('10. depois de 25 gravações ficam só 20 cópias', async () => {
    const rig = await createRig();
    await rig.boot();

    for (let round = 1; round <= 25; round += 1) {
      const result = await rig.changes.submit(
        install(String(1000 + round), [`modSample${round}`]),
        rig.authors.ana,
      );
      expect(result.result).toBe('applied');
      // The copies are named by the time to the millisecond.
      await rig.advance(1_000);
    }

    expect(rig.copies()).toBe(20);
    expect(modsOf(rig)).toContain('modSample25');
  }, 30_000);
});
