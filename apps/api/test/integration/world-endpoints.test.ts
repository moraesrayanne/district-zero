import { PendingChangesResponse, WorldChangesResponse, WorldResponse } from '@dz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createRig, finishRigs, type Rig } from './rig';

// The Mundo through GET /api/world and POST /api/world/changes, with the simulator, a real
// database and the real SandboxVars.lua of the server.
afterEach(finishRigs);

const settingsOf = (rig: Rig) => async () =>
  WorldResponse.parse((await rig.api.get('/api/world')).json()).categories.flatMap((category) =>
    category.groups.flatMap((group) => group.settings),
  );

// The lines that differ between two texts, as the line before and after.
function changedLines(before: string, after: string): string[] {
  const a = before.split('\n');
  const b = after.split('\n');
  expect(b).toHaveLength(a.length);
  return a.flatMap((line, index) =>
    line === b[index] ? [] : [`${line.trim()} -> ${b[index]?.trim()}`],
  );
}

const body = (
  changes: { key: string; value: number | boolean | string }[],
  replace?: string[],
) => ({
  changes,
  ...(replace === undefined ? {} : { replace }),
});

describe('a proteção das rotas do Mundo', () => {
  it('sem sessão é 401, sem o cabeçalho do CSRF é 403 e com a sessão é 200', async () => {
    const rig = await createRig();
    await rig.boot();
    const payload = body([{ key: 'ZombieMigrate', value: false }]);

    const anonymousGet = await rig.app.inject({ method: 'GET', url: '/api/world' });
    const anonymousPost = await rig.app.inject({
      method: 'POST',
      url: '/api/world/changes',
      headers: rig.fixture.browserHeaders(),
      payload,
    });
    const noCsrf = await rig.app.inject({
      method: 'POST',
      url: '/api/world/changes',
      headers: { cookie: rig.cookies.ana },
      payload,
    });
    const read = await rig.api.get('/api/world');
    const saved = await rig.api.post('/api/world/changes', payload);

    expect(anonymousGet.statusCode).toBe(401);
    expect(anonymousPost.statusCode).toBe(401);
    expect(noCsrf.statusCode).toBe(403);
    expect(read.statusCode).toBe(200);
    expect(read.headers['cache-control']).toBe('no-store');
    expect(saved.statusCode).toBe(200);
    expect(saved.headers['cache-control']).toBe('no-store');
  });

  it('refuses a body that is not the contract: empty, the same key twice, a key that is a path', async () => {
    const rig = await createRig();
    await rig.boot();

    for (const payload of [
      { changes: [] },
      body([
        { key: 'Zombies', value: 2 },
        { key: 'Zombies', value: 3 },
      ]),
      body([{ key: '../../etc/passwd', value: 1 }]),
      { changes: [{ key: 'Zombies', value: 2 }], extra: true },
    ]) {
      const response = await rig.api.post('/api/world/changes', payload);
      expect(response.statusCode).toBe(400);
    }
    expect(rig.writes).toEqual([]);
    expect(rig.sandboxText()).toContain('Zombies = 4,');
  });
});

describe('o que a API recusa, mesmo que a tela permita', () => {
  it('valor fora do tipo, dos limites ou da lista: 400 com todos os problemas', async () => {
    const rig = await createRig();
    await rig.boot();

    const response = await rig.api.post(
      '/api/world/changes',
      body([
        { key: 'Zombies', value: 99 },
        { key: 'ZombieConfig.PopulationPeakDay', value: 999 },
        { key: 'ZombieMigrate', value: 'sim' },
      ]),
    );

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'SETTING_VALUE_INVALID',
      details: {
        problems: [
          { key: 'Zombies', reason: 'choice' },
          { key: 'ZombieConfig.PopulationPeakDay', reason: 'max' },
          { key: 'ZombieMigrate', reason: 'type' },
        ],
      },
    });
    expect(rig.writes).toEqual([]);
    expect(await rig.changes.hasPending()).toBe(false);
  });

  it('o VERSION é somente leitura e uma chave que não existe é desconhecida', async () => {
    const rig = await createRig();
    await rig.boot();

    const readOnly = await rig.api.post('/api/world/changes', body([{ key: 'VERSION', value: 7 }]));
    const unknown = await rig.api.post(
      '/api/world/changes',
      body([{ key: 'Nothing.Here', value: 1 }]),
    );

    expect(readOnly.statusCode).toBe(400);
    expect(readOnly.json()).toMatchObject({ code: 'SETTING_READ_ONLY' });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ code: 'SETTING_UNKNOWN' });
    expect(rig.sandboxText()).toContain('VERSION = 6,');
  });
});

describe('salvar com o servidor desligado e ligado', () => {
  it('desligado: grava na hora e o arquivo muda só nas chaves pedidas', async () => {
    const rig = await createRig();
    await rig.boot();
    const before = rig.sandboxText();

    const response = await rig.api.post(
      '/api/world/changes',
      body([
        { key: 'ZombieMigrate', value: false },
        { key: 'HoursForCorpseRemoval', value: 72 },
      ]),
    );

    expect(response.statusCode).toBe(200);
    const result = WorldChangesResponse.parse(response.json());
    expect(result).toMatchObject({ result: 'applied', derived: [], warnings: [] });
    expect(result.changeIds).toHaveLength(2);
    expect(result.copyCreatedAt).toBeDefined();
    expect(changedLines(before, rig.sandboxText())).toEqual([
      'ZombieMigrate = true, -> ZombieMigrate = false,',
      'HoursForCorpseRemoval = 216.0, -> HoursForCorpseRemoval = 72.0,',
    ]);
    expect(rig.writes).toEqual([{ running: false }]);
    expect(await rig.changes.hasPending()).toBe(false);
  });

  it('ligado: fica pendente, o arquivo não é tocado e o GET mostra a pendência', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    const before = rig.sandboxText();

    const response = await rig.api.post(
      '/api/world/changes',
      body([{ key: 'ZombieMigrate', value: false }]),
      'bea',
    );

    expect(WorldChangesResponse.parse(response.json())).toMatchObject({ result: 'pending' });
    expect(rig.sandboxText()).toBe(before);
    expect(rig.writes).toEqual([]);
    const migrate = (await settingsOf(rig)()).find((setting) => setting.key === 'ZombieMigrate');
    expect(migrate).toMatchObject({
      value: true,
      pending: { value: false, author: { name: 'bea' } },
    });
  });

  it('Zombies traz a derivada na resposta, e as duas aparecem nas pendências', async () => {
    const rig = await createRig();
    await rig.bootToOn();

    const response = await rig.api.post('/api/world/changes', body([{ key: 'Zombies', value: 2 }]));

    expect(WorldChangesResponse.parse(response.json())).toMatchObject({
      result: 'pending',
      derived: ['ZombieConfig.PopulationMultiplier'],
    });
    const pending = PendingChangesResponse.parse((await rig.api.get('/api/changes')).json());
    expect(
      pending.pending.map(({ intent }) => (intent.type === 'sandbox.set' ? intent.key : '')),
    ).toEqual(['Zombies', 'ZombieConfig.PopulationMultiplier']);
  });

  it('desligado, Zombies grava a população e o multiplicador juntos', async () => {
    const rig = await createRig();
    await rig.boot();
    const before = rig.sandboxText();

    await rig.api.post('/api/world/changes', body([{ key: 'Zombies', value: 2 }]));

    expect(changedLines(before, rig.sandboxText())).toEqual([
      'Zombies = 4, -> Zombies = 2,',
      'PopulationMultiplier = 0.65, -> PopulationMultiplier = 1.6,',
    ]);
  });

  it('o valor anterior vem do arquivo de agora, não do corpo', async () => {
    const rig = await createRig();
    await rig.bootToOn();

    await rig.api.post('/api/world/changes', body([{ key: 'ZombieMigrate', value: false }]));

    const [change] = (await rig.repository.listPending()).map(({ intent }) => intent);
    expect(change).toMatchObject({
      type: 'sandbox.set',
      expectedPrevious: true,
      previousText: 'Sim',
      valueText: 'Não',
    });
  });
});

describe('duas pessoas e o executor', () => {
  it('conflito entre duas sessões: 409 com todos os conflitos, e com replace passa', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.api.post(
      '/api/world/changes',
      body([
        { key: 'ZombieMigrate', value: false },
        { key: 'FoodLootNew', value: 2 },
      ]),
      'bea',
    );

    const conflict = await rig.api.post(
      '/api/world/changes',
      body([
        { key: 'ZombieMigrate', value: true },
        { key: 'FoodLootNew', value: 1 },
        { key: 'ZombieConfig.PopulationPeakDay', value: 10 },
      ]),
      'ana',
    );

    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({
      code: 'CHANGE_CONFLICT',
      details: {
        conflicts: [
          { key: 'ZombieMigrate', changeId: 1, value: false, author: { name: 'bea' } },
          { key: 'FoodLootNew', changeId: 2, value: 2, author: { name: 'bea' } },
        ],
      },
    });
    expect(await rig.repository.listPending()).toHaveLength(2);

    const replaced = await rig.api.post(
      '/api/world/changes',
      body(
        [
          { key: 'ZombieMigrate', value: true },
          { key: 'FoodLootNew', value: 1 },
        ],
        ['ZombieMigrate', 'FoodLootNew', 'Zombies'],
      ),
      'ana',
    );
    expect(replaced.statusCode).toBe(200);
    expect((await rig.repository.listPending()).map(({ authorUserId }) => authorUserId)).toEqual([
      rig.authors.ana.id,
      rig.authors.ana.id,
    ]);
  });

  it('backup em andamento com o servidor desligado: 409 do executor e nada fica guardado', async () => {
    const rig = await createRig();
    await rig.boot();
    const before = rig.sandboxText();
    rig.takeBackupLock();

    const response = await rig.api.post(
      '/api/world/changes',
      body([{ key: 'ZombieMigrate', value: false }]),
    );

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'BACKUP_RUNNING' });
    expect(rig.sandboxText()).toBe(before);
    expect(await rig.changes.hasPending()).toBe(false);
  });
});
