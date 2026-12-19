import {
  PendingChangesResponse,
  UndoPreviewResponse,
  WorldChangesResponse,
  WorldResponse,
} from '@dz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createRig, finishRigs, install, PASSWORD, type Rig } from './rig';

// The whole flow of the Mundo through the API, with the simulator of the game, a real database and
// the real files of the server (no browser: ADR-0013). After each test the witness of the rig
// fails it if a file was written with the container running (PRD 15, item 7).
afterEach(finishRigs);

const SANDBOX = 'district_SandboxVars.lua';
const INI = 'district.ini';

const world = (
  changes: { key: string; value: number | boolean | string }[],
  replace?: string[],
) => ({
  changes,
  ...(replace === undefined ? {} : { replace }),
});
const activityOf = (rig: Rig, action: string) =>
  rig.recorded.filter((entry) => entry.action === action);

// The files of the folder of the server that differ between two photographs.
function differences(before: Record<string, string>, after: Record<string, string>): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((name) => before[name] !== after[name])
    .sort();
}

// The lines that differ between two texts, "before -> after".
function changedLines(before: string, after: string): string[] {
  const a = before.split('\n');
  const b = after.split('\n');
  expect(b).toHaveLength(a.length);
  return a.flatMap((line, index) =>
    line === b[index] ? [] : [`${line.trim()} -> ${b[index]?.trim()}`],
  );
}

async function settingOf(rig: Rig, key: string) {
  const response = await rig.api.get('/api/world');
  return WorldResponse.parse(response.json())
    .categories.flatMap((category) => category.groups.flatMap((group) => group.settings))
    .find((setting) => setting.key === key);
}

async function failStart(rig: Rig) {
  rig.simulator.setScenario('start_fail');
  await rig.api.post('/api/server/start', {});
  await rig.advanceUntil(() => rig.supervisor.state().status === 'failed');
  await rig.waitForIdle();
}

describe('com o servidor desligado', () => {
  it('salvar grava na hora, só nas chaves pedidas, com uma cópia, e a pasta só difere no arquivo do mundo', async () => {
    const rig = await createRig();
    await rig.boot();
    const photoBefore = rig.photograph();
    const before = rig.sandboxText();

    const response = await rig.api.post(
      '/api/world/changes',
      world([
        { key: 'ZombieMigrate', value: false },
        { key: 'HoursForCorpseRemoval', value: 72 },
        { key: 'ZombieConfig.PopulationPeakDay', value: 90 },
      ]),
    );

    expect(WorldChangesResponse.parse(response.json())).toMatchObject({ result: 'applied' });
    expect(changedLines(before, rig.sandboxText())).toEqual([
      'ZombieMigrate = true, -> ZombieMigrate = false,',
      'HoursForCorpseRemoval = 216.0, -> HoursForCorpseRemoval = 72.0,',
      'PopulationPeakDay = 28, -> PopulationPeakDay = 90,',
    ]);
    expect(differences(photoBefore, rig.photograph())).toEqual([SANDBOX]);
    expect(Object.keys(rig.photograph())).toEqual(Object.keys(photoBefore));
    expect(rig.sandboxCopies()).toBe(1);
    expect(rig.copies()).toBe(0);
    expect(await settingOf(rig, 'ZombieMigrate')).toMatchObject({ value: false });
  });

  it('Zombies grava também o multiplicador da população', async () => {
    const rig = await createRig();
    await rig.boot();
    const before = rig.sandboxText();

    const response = await rig.api.post(
      '/api/world/changes',
      world([{ key: 'Zombies', value: 2 }]),
    );

    expect(WorldChangesResponse.parse(response.json()).derived).toEqual([
      'ZombieConfig.PopulationMultiplier',
    ]);
    expect(changedLines(before, rig.sandboxText())).toEqual([
      'Zombies = 4, -> Zombies = 2,',
      'PopulationMultiplier = 0.65, -> PopulationMultiplier = 1.6,',
    ]);
  });

  it('um valor fora do tipo, dos limites ou da lista, e o VERSION, são recusados sem tocar em nada', async () => {
    const rig = await createRig();
    await rig.boot();
    const photoBefore = rig.photograph();

    const outOfType = await rig.api.post(
      '/api/world/changes',
      world([{ key: 'ZombieMigrate', value: 1 }]),
    );
    const outOfRange = await rig.api.post(
      '/api/world/changes',
      world([{ key: 'ZombieConfig.PopulationPeakDay', value: 366 }]),
    );
    const outOfList = await rig.api.post(
      '/api/world/changes',
      world([{ key: 'Zombies', value: 7 }]),
    );
    const version = await rig.api.post('/api/world/changes', world([{ key: 'VERSION', value: 7 }]));

    expect([outOfType, outOfRange, outOfList, version].map((r) => r.statusCode)).toEqual([
      400, 400, 400, 400,
    ]);
    expect(version.json()).toMatchObject({ code: 'SETTING_READ_ONLY' });
    expect(rig.photograph()).toEqual(photoBefore);
    expect(rig.sandboxCopies()).toBe(0);
    expect(rig.recorded.filter((entry) => entry.action.startsWith('changes.'))).toEqual([]);
  });
});

describe('com o servidor ligado', () => {
  it('salvar deixa pendente, o arquivo intacto, e reiniciar pelo painel aplica com o servidor parado', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    const photoBefore = rig.photograph();

    const response = await rig.api.post(
      '/api/world/changes',
      world([
        { key: 'ZombieMigrate', value: false },
        { key: 'FoodLootNew', value: 1.5 },
      ]),
      'bea',
    );

    expect(WorldChangesResponse.parse(response.json())).toMatchObject({ result: 'pending' });
    expect(rig.photograph()).toEqual(photoBefore);
    expect(rig.writes).toEqual([]);
    expect(await settingOf(rig, 'ZombieMigrate')).toMatchObject({
      value: true,
      pending: { value: false },
    });

    await rig.power('restart');

    expect(rig.writes.every((write) => !write.running)).toBe(true);
    expect(rig.calls).toEqual(['controller.stop', 'controller.start']);
    expect(rig.sandboxText()).toContain('ZombieMigrate = false,');
    expect(rig.sandboxText()).toContain('FoodLootNew = 1.5,');
    expect(await rig.changes.hasPending()).toBe(false);
    // The copy of the world before the write, and the one of the restart cycle.
    expect(rig.sandboxCopies()).toBe(1);
    expect(rig.copies()).toBe(1);
    expect(differences(photoBefore, rig.photograph())).toEqual([SANDBOX]);
    expect(await settingOf(rig, 'ZombieMigrate')).toMatchObject({ value: false });
    expect((await settingOf(rig, 'ZombieMigrate'))?.pending).toBeUndefined();
  });

  it('o mundo continua intacto em um reinício sem mudanças, e a cópia do ciclo existe', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    const photoBefore = rig.photograph();

    await rig.power('restart');

    expect(rig.photograph()).toEqual(photoBefore);
    expect(rig.copies()).toBe(1);
  });
});

describe('duas pessoas', () => {
  it('o conflito é recusado com todas as chaves; com replace passa e a Atividade diz quem foi substituído', async () => {
    const rig = await createRig();
    await rig.bootToOn();
    await rig.api.post(
      '/api/world/changes',
      world([
        { key: 'ZombieMigrate', value: false },
        { key: 'FoodLootNew', value: 2 },
      ]),
      'bea',
    );
    const photoBefore = rig.photograph();
    const asked = world([
      { key: 'ZombieMigrate', value: true },
      { key: 'FoodLootNew', value: 1 },
    ]);

    const refused = await rig.api.post('/api/world/changes', asked, 'ana');

    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: 'CHANGE_CONFLICT',
      details: { conflicts: [{ key: 'ZombieMigrate' }, { key: 'FoodLootNew' }] },
    });
    expect(await rig.repository.listPending()).toHaveLength(2);

    const replaced = await rig.api.post(
      '/api/world/changes',
      world(asked.changes, ['ZombieMigrate', 'FoodLootNew']),
      'ana',
    );

    expect(replaced.statusCode).toBe(200);
    const pending = PendingChangesResponse.parse((await rig.api.get('/api/changes')).json());
    expect(pending.pending.map(({ author }) => (author.kind === 'user' ? author.id : 0))).toEqual([
      rig.authors.ana.id,
      rig.authors.ana.id,
    ]);
    expect(rig.photograph()).toEqual(photoBefore);
    const replacedLines = activityOf(rig, 'changes.replaced');
    expect(replacedLines).toHaveLength(2);
    expect(replacedLines[0]).toMatchObject({
      actor: rig.authors.ana.id,
      details: { replaced: { authorId: rig.authors.bea.id } },
    });
  });
});

describe('o mesmo ciclo com um mod e uma opção do mundo', () => {
  it('a partida falha e o desfazer devolve os dois arquivos byte a byte', async () => {
    const rig = await createRig();
    await rig.boot();
    const photoBefore = rig.photograph();
    await rig.changes.submit(install('200', ['modB']), rig.authors.ana);
    const saved = await rig.api.post(
      '/api/world/changes',
      world([{ key: 'ZombieMigrate', value: false }]),
      'bea',
    );
    expect(saved.statusCode).toBe(200);
    expect(differences(photoBefore, rig.photograph())).toEqual([INI, SANDBOX]);

    await failStart(rig);
    const preview = UndoPreviewResponse.parse((await rig.api.get('/api/changes/undo')).json());
    expect(preview.keys.map(({ file }) => file)).toEqual(['serverIni', 'serverIni', 'sandboxVars']);
    rig.simulator.setScenario('normal');
    const undone = await rig.api.post('/api/changes/undo', { password: PASSWORD });
    expect(undone.statusCode).toBe(202);
    await rig.advanceUntil(() => rig.supervisor.state().status === 'on');

    expect(rig.photograph()).toEqual(photoBefore);
    expect(activityOf(rig, 'changes.undone')).toHaveLength(1);
  });
});

describe('a Atividade', () => {
  it('uma linha por pedido, com o autor, para criar, aplicar e descartar', async () => {
    const rig = await createRig();
    await rig.bootToOn();

    await rig.api.post(
      '/api/world/changes',
      world([
        { key: 'ZombieMigrate', value: false },
        { key: 'FoodLootNew', value: 2 },
        { key: 'ZombieConfig.PopulationPeakDay', value: 90 },
      ]),
      'bea',
    );

    const created = activityOf(rig, 'changes.created');
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      actor: rig.authors.bea.id,
      details: { type: 'sandbox.set', count: 3 },
    });

    const [first] = await rig.repository.listPending();
    const discarded = await rig.api.delete(`/api/changes/${first?.id}`, 'ana');
    expect(discarded.statusCode).toBe(204);
    const lines = activityOf(rig, 'changes.discarded');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      actor: rig.authors.ana.id,
      details: { count: 1, changes: [{ type: 'sandbox.set', authorId: rig.authors.bea.id }] },
    });

    await rig.power('stop');
    const applied = activityOf(rig, 'changes.applied');
    expect(applied).toHaveLength(1);
    expect(applied[0]?.details).toMatchObject({ changes: 2 });
  });
});
