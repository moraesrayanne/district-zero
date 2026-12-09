import { InstalledModsResponse, RemovalCheckResponse, RemoveModResponse } from '@dz/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readModLines } from '../../src/core/ini';
import { changedKeys, createRig, finishRigs, PASSWORD, type Rig } from './rig';

// Removing through POST /api/mods/:workshopId/remove, with the simulator, a real database, the
// real file of the server and the real copies. The mod is installed through the API first, so the
// file is the one the dashboard itself wrote.
afterEach(finishRigs);
vi.setConfig({ testTimeout: 30_000 });

const LIBRARY = { workshopId: '1000000002', modIds: ['ExampleLib'], mapFolders: [] };
const MAP = { workshopId: '1000000003', modIds: ['ExampleMap'], mapFolders: ['example_map'] };
const SURE = { password: PASSWORD, acknowledgeDataLoss: true };

async function withLibrary(rig: Rig) {
  await rig.boot();
  const installed = await rig.api.post('/api/mods', LIBRARY);
  expect(installed.statusCode).toBe(200);
}

describe('remover um mod pelo POST /api/mods/:workshopId/remove', () => {
  it('com o servidor desligado, faz a cópia antes de gravar e tira o mod das linhas', async () => {
    const rig = await createRig();
    await withLibrary(rig);
    const copiesBefore = rig.copies();
    const withMod = rig.iniText();

    const response = await rig.api.post('/api/mods/1000000002/remove', SURE);

    expect(response.statusCode).toBe(200);
    const body = RemoveModResponse.parse(response.json());
    expect(body).toMatchObject({ result: 'applied' });
    expect(body.copyCreatedAt).toBeDefined();
    expect(rig.copies()).toBe(copiesBefore + 1);
    const lines = readModLines(rig.iniText());
    expect(lines.mods).not.toContain('ExampleLib');
    expect(lines.workshopItems).not.toContain('1000000002');
    // The ini is what it was before the install.
    expect(rig.iniText()).toBe(rig.originalIni.toString('utf8'));
    expect(changedKeys(withMod, rig.iniText())).toEqual(['Mods', 'WorkshopItems']);
  });

  it('com o servidor ligado, fica pendente e nenhum arquivo muda', async () => {
    const rig = await createRig();
    await withLibrary(rig);
    await rig.power('start');
    const before = rig.iniText();
    const copiesBefore = rig.copies();

    const response = await rig.api.post('/api/mods/1000000002/remove', SURE);

    expect(response.statusCode).toBe(200);
    expect(RemoveModResponse.parse(response.json())).toMatchObject({ result: 'pending' });
    expect(rig.iniText()).toBe(before);
    expect(rig.copies()).toBe(copiesBefore);
    const list = await rig.api.get('/api/mods');
    const item = InstalledModsResponse.parse(list.json()).items.find(
      (entry) => entry.workshopId === '1000000002',
    );
    expect(item?.pending).toBe('remove');
  });

  it('com a senha errada responde 403 INVALID_PASSWORD e o arquivo não muda', async () => {
    const rig = await createRig();
    await withLibrary(rig);
    const before = rig.iniText();

    const response = await rig.api.post('/api/mods/1000000002/remove', {
      password: 'errada',
      acknowledgeDataLoss: true,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
    expect(rig.iniText()).toBe(before);
  });

  it('sem o aviso de perda responde 400 e o arquivo não muda', async () => {
    const rig = await createRig();
    await withLibrary(rig);
    const before = rig.iniText();

    const response = await rig.api.post('/api/mods/1000000002/remove', { password: PASSWORD });

    expect(response.statusCode).toBe(400);
    expect(rig.iniText()).toBe(before);
  });

  it('recusa sem backup recente, com o horário do último, e nada muda', async () => {
    const rig = await createRig();
    await withLibrary(rig);
    rig.backupResult.recent = false;
    const before = rig.iniText();

    const response = await rig.api.post('/api/mods/1000000002/remove', SURE);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'NO_RECENT_BACKUP',
      details: { lastBackupAt: '2026-01-01T06:00:00.000Z' },
    });
    expect(rig.iniText()).toBe(before);
  });

  it('recusa o mod que fornece o mapa em uso, mesmo com a senha certa', async () => {
    const rig = await createRig();
    await rig.boot();
    expect((await rig.api.post('/api/mods', MAP)).statusCode).toBe(200);
    expect(readModLines(rig.iniText()).map).toContain('example_map');
    const before = rig.iniText();

    const check = await rig.api.get('/api/mods/1000000003/removal-check');
    expect(RemovalCheckResponse.parse(check.json()).blocked).toEqual({
      reason: 'map_in_use',
      maps: ['example_map'],
    });
    const response = await rig.api.post('/api/mods/1000000003/remove', SURE);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'MOD_PROVIDES_MAP_IN_USE',
      details: { reason: 'map_in_use', maps: ['example_map'] },
    });
    expect(rig.iniText()).toBe(before);
  });

  it('a checagem lista quem depende do mod antes da senha e a remoção deixa os dependentes na Atividade', async () => {
    const rig = await createRig();
    await withLibrary(rig);
    await rig.api.post('/api/mods', {
      workshopId: '1000000001',
      modIds: ['ExampleVehicles'],
      mapFolders: [],
      acknowledgeMissingDependencies: true,
    });

    const check = RemovalCheckResponse.parse(
      (await rig.api.get('/api/mods/1000000002/removal-check')).json(),
    );
    expect(check.dependents).toEqual([{ workshopId: '1000000001', title: 'Example Vehicle Pack' }]);
    expect(check.outcome).toBe('apply_now');

    const response = await rig.api.post('/api/mods/1000000002/remove', SURE);

    expect(response.statusCode).toBe(200);
    expect(rig.recorded.filter((entry) => entry.action === 'mod.remove')).toMatchObject([
      {
        action: 'mod.remove',
        details: {
          workshopId: '1000000002',
          dependents: [{ workshopId: '1000000001', title: 'Example Vehicle Pack' }],
        },
      },
    ]);
  });

  it('recusa o mod que tem uma instalação pendente (servidor ligado) e o que não está instalado', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.api.post('/api/mods', LIBRARY);

    const pending = await rig.api.post('/api/mods/1000000002/remove', SURE);
    const missing = await rig.api.post('/api/mods/1000000099/remove', SURE);

    expect(pending.statusCode).toBe(409);
    expect(pending.json()).toMatchObject({ code: 'MOD_HAS_PENDING_CHANGE' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'MOD_NOT_INSTALLED' });
  });
});
