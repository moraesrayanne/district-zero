import type { ChangeIntent, UndoPreviewResponse } from '@dz/shared';
import { describe, expect, it } from 'vitest';

import { describeChange } from './describe';
import { undoSummary } from './undo-summary';

const install: ChangeIntent = {
  type: 'mod.install',
  workshopId: '1111111111',
  title: 'Example mod',
  modIds: ['exampleModA'],
  maps: [],
  requires: [],
};
const remove: ChangeIntent = {
  type: 'mod.remove',
  workshopId: '1111111111',
  title: 'Example mod',
  modIds: ['exampleModA'],
  maps: [],
};
const sandbox: ChangeIntent = {
  type: 'sandbox.set',
  key: 'ZombieConfig.PopulationMultiplier',
  value: 1.2,
  expectedPrevious: 0.65,
  name: 'Multiplicador de população',
  valueText: '1,20',
  previousText: '0,65',
};

describe('describeChange', () => {
  it('says install or remove, with the Workshop ID beside it', () => {
    expect(describeChange(install)).toEqual({
      text: 'Instalar Example mod',
      workshopId: '1111111111',
    });
    expect(describeChange(remove).text).toBe('Remover Example mod');
  });

  it('says the option, the value before and the value after, with no Workshop ID', () => {
    expect(describeChange(sandbox)).toEqual({
      text: 'Mudar Multiplicador de população: 0,65 para 1,20',
    });
  });

  it('says a plain sentence for a type of a newer API', () => {
    const future = { type: 'future.thing', anything: 1 } as unknown as ChangeIntent;

    expect(describeChange(future)).toEqual({ text: 'Mudança pendente' });
  });

  it('says the name of the option and the two values the person saw, with no Workshop ID', () => {
    expect(describeChange(sandbox)).toEqual({
      text: 'Mudar Multiplicador de população: 0,65 para 1,20',
    });
  });
});

describe('undoSummary', () => {
  it('names the lines of the district.ini and the options of the world', () => {
    const summary = undoSummary({
      available: true,
      keys: [
        { file: 'serverIni', key: 'Mods' },
        { file: 'sandboxVars', key: 'Zombies' },
      ],
      changes: [
        {
          id: 1,
          intent: sandbox,
          author: { kind: 'system' },
          appliedAt: '2026-12-16T12:00:00.000Z',
        },
      ],
      pendingCount: 0,
    });

    expect(summary).toContain('Mudar Multiplicador de população: 0,65 para 1,20');
    expect(summary).toContain('As linhas de Mods, opções do mundo voltam');
  });

  it('names many options in short, with how many are left, and the mods in full', () => {
    const option = (id: number): UndoPreviewResponse['changes'][number] => ({
      id,
      intent: { ...sandbox, key: `Key${id}`, name: `Opção ${id}` },
      author: { kind: 'user', id: 1, name: 'Ray' },
      appliedAt: '2026-12-16T12:00:00.000Z',
    });
    const summary = undoSummary({
      available: true,
      keys: [
        { file: 'serverIni', key: 'Mods' },
        { file: 'sandboxVars', key: 'Key1' },
      ],
      changes: [
        {
          id: 9,
          intent: install,
          author: { kind: 'user', id: 1, name: 'Ray' },
          appliedAt: '2026-12-16T12:00:00.000Z',
        },
        ...[1, 2, 3, 4, 5, 6, 7].map(option),
      ],
      pendingCount: 0,
    });

    expect(summary).toContain('Instalar Example mod (Ray)');
    expect(summary).toContain(
      '7 opções do Mundo: Opção 1, Opção 2, Opção 3, Opção 4, Opção 5 e mais 2',
    );
    expect(summary).not.toContain('0,65 para 1,20');
  });
});
