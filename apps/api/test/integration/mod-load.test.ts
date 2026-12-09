import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { InstalledModsResponse } from '@dz/shared';
import { type DzEvent } from '@dz/shared/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRig, finishRigs, install, type Rig } from './rig';

// The simulator of the game in the scenario "mod that does not load" (it never prints the second
// sample mod), the real supervisor and the log: what the installed list says after the start.
afterEach(finishRigs);
// A start of the simulator with real files takes a while when the whole suite runs at once.
vi.setConfig({ testTimeout: 30_000 });

function addItem(rig: Rig, workshopId: string, modId: string) {
  const folder = path.join(rig.workshopDir, workshopId, 'mods', modId);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'mod.info'), `name=${modId}\nid=${modId}\n`);
}

async function installBoth(rig: Rig) {
  await rig.boot();
  await rig.changes.submit(install('601', ['SampleMapMod']), rig.authors.ana);
  await rig.changes.submit(install('602', ['SampleVehicleMod']), rig.authors.ana);
  addItem(rig, '601', 'SampleMapMod');
  addItem(rig, '602', 'SampleVehicleMod');
}

const statuses = async (rig: Rig) => {
  const response = await rig.api.get('/api/mods');
  expect(response.statusCode).toBe(200);
  const list = InstalledModsResponse.parse(response.json());
  // The sample of the ini has other items; only the two that were installed here matter.
  return Object.fromEntries(
    list.items
      .filter((item) => item.workshopId === '601' || item.workshopId === '602')
      .map((item) => [item.workshopId, item.status]),
  );
};

describe('a situação dos mods depois de ligar', () => {
  it('marca o que carregou e o que não carregou, avisa a tela e registra o mod novo', async () => {
    const rig = await createRig({ scenario: 'mod_fail' });
    const events: DzEvent[] = [];
    rig.events.subscribe((event) => events.push(event));
    await installBoth(rig);
    expect(await statuses(rig)).toEqual({ '601': 'unchecked', '602': 'unchecked' });

    await rig.power('start');
    await rig.modLoadChecks.idle();

    expect(await statuses(rig)).toEqual({ '601': 'loaded', '602': 'not_loaded' });
    expect(events.filter((event) => event.type === 'mods.status')).toMatchObject([
      { data: { newlyFailed: ['SampleVehicleMod'] } },
    ]);
    expect(rig.recorded.filter((entry) => entry.action === 'mod.load_failed')).toEqual([
      { actor: 'system', action: 'mod.load_failed', details: { modIds: ['SampleVehicleMod'] } },
    ]);
  });

  it('o mod que já falhou antes não gera outro registro no próximo ligar', async () => {
    const rig = await createRig({ scenario: 'mod_fail' });
    await installBoth(rig);
    await rig.power('start');
    await rig.modLoadChecks.idle();

    await rig.power('stop');
    await rig.power('start');
    await rig.modLoadChecks.idle();

    expect(await statuses(rig)).toEqual({ '601': 'loaded', '602': 'not_loaded' });
    expect(rig.recorded.filter((entry) => entry.action === 'mod.load_failed')).toHaveLength(1);
  });

  it('o resultado continua em GET /api/mods depois que o servidor desliga', async () => {
    const rig = await createRig({ scenario: 'mod_fail' });
    await installBoth(rig);
    await rig.power('start');
    await rig.modLoadChecks.idle();

    await rig.power('stop');

    expect(await statuses(rig)).toEqual({ '601': 'loaded', '602': 'not_loaded' });
  });
});
