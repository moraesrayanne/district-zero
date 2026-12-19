import { InstallCheckResponse, InstallModResponse } from '@dz/shared';
import { readModLines } from '../../src/core/ini';
import { afterEach, describe, expect, it } from 'vitest';
import { changedKeys, createRig, finishRigs } from './rig';

// Installing through POST /api/mods, with the simulator, a real database and the real file of the
// server: the Steam is the recorded one and the Workshop folder the synthetic one.
afterEach(finishRigs);

const LIBRARY = { workshopId: '1000000002', modIds: ['ExampleLib'], mapFolders: [] };
const VEHICLES = {
  workshopId: '1000000001',
  modIds: ['ExampleVehicles', 'ExampleVehiclesTrailers'],
  mapFolders: [],
};

describe('instalar um mod pelo POST /api/mods', () => {
  it('com o servidor desligado, grava na hora e o resto do arquivo fica igual', async () => {
    const rig = await createRig();
    await rig.boot();

    const response = await rig.api.post('/api/mods', LIBRARY);

    expect(response.statusCode).toBe(200);
    expect(InstallModResponse.parse(response.json())).toMatchObject({
      result: 'applied',
      missingDependencies: [],
    });
    const lines = readModLines(rig.iniText());
    expect(lines.mods).toContain('ExampleLib');
    expect(lines.workshopItems).toContain('1000000002');
    expect(changedKeys(rig.originalIni.toString('utf8'), rig.iniText())).toEqual([
      'Mods',
      'WorkshopItems',
    ]);
  });

  it('com o servidor ligado, fica pendente e nenhum arquivo muda', async () => {
    const rig = await createRig();
    await rig.bootToOn();

    const response = await rig.api.post('/api/mods', LIBRARY);

    expect(InstallModResponse.parse(response.json()).result).toBe('pending');
    expect(rig.iniBytes().equals(rig.originalIni)).toBe(true);
    expect(rig.writes).toEqual([]);
  });

  it('pede a confirmação quando falta um item obrigatório, e segue com ela', async () => {
    const rig = await createRig();
    await rig.boot();

    const refused = await rig.api.post('/api/mods', VEHICLES);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: 'MISSING_DEPENDENCIES',
      details: {
        items: [
          { workshopId: '1000000002', title: 'Example Library' },
          { workshopId: '1000000009', title: null },
        ],
      },
    });
    expect(rig.iniBytes().equals(rig.originalIni)).toBe(true);

    const accepted = await rig.api.post('/api/mods', {
      ...VEHICLES,
      acknowledgeMissingDependencies: true,
    });

    expect(accepted.statusCode).toBe(200);
    expect(InstallModResponse.parse(accepted.json()).missingDependencies).toHaveLength(2);
    expect(readModLines(rig.iniText()).mods).toEqual(
      expect.arrayContaining(['ExampleVehicles', 'ExampleVehiclesTrailers']),
    );
  });

  it('o segundo clique em Instalar recebe MOD_ALREADY_INSTALLED', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.api.post('/api/mods', LIBRARY);

    const second = await rig.api.post('/api/mods', LIBRARY);

    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({
      code: 'MOD_ALREADY_INSTALLED',
      details: { pendingInstall: true, pendingRemoval: false },
    });
  });

  it('o install-check diz o que vai acontecer e quem mais tem pendências, sem criar nada', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.api.post('/api/mods', LIBRARY, 'bea');

    const check = await rig.api.get('/api/mods/workshop/1000000003/install-check', 'ana');

    expect(InstallCheckResponse.parse(check.json())).toEqual({
      alreadyInstalled: false,
      missingDependencies: [],
      outcome: 'pending',
      otherUsersPending: [{ kind: 'user', id: expect.any(Number) as number, name: 'bea' }],
    });
    expect(await rig.changes.list()).toHaveLength(1);
  });

  it('recusa um Mod ID que quebraria a linha do arquivo', async () => {
    const rig = await createRig();
    await rig.boot();

    for (const modId of ['a;b', 'a=b', 'a\nb', '', 'x'.repeat(101), 'a,b']) {
      const response = await rig.api.post('/api/mods', { ...LIBRARY, modIds: [modId] });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(rig.iniBytes().equals(rig.originalIni)).toBe(true);
  });

  it('refuses a collection and an item of another game', async () => {
    const rig = await createRig();
    await rig.boot();

    const collection = await rig.api.post('/api/mods', { ...LIBRARY, workshopId: '1000000004' });
    const other = await rig.api.post('/api/mods', { ...LIBRARY, workshopId: '1000000005' });

    expect(collection.statusCode).toBe(404);
    expect(collection.json()).toMatchObject({ details: { reason: 'collection' } });
    expect(other.json()).toMatchObject({ details: { reason: 'other_app' } });
  });
});
