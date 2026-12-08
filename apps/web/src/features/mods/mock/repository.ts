import { SteamUnavailableError } from '../errors';
import type { ModsRepository } from '../repository';
import type {
  InstallRequest,
  InstalledMod,
  ModsOverview,
  RemoveRequest,
  WorkshopMod,
  WorkshopQuery,
  WorkshopResults,
} from '../types';

import { SAMPLE_WORKSHOP, SAMPLE_WORKSHOP_TOTAL, sampleInstalled } from './data';

const LATENCY_MS = 120;
const CHECK_UPDATES_MS = 1600;
const STEAM_TIMEOUT_SECONDS = 10;

// The sample server of the Mods screen: it keeps the installed mods and the pending sentences in
// memory, and nothing else. The password of a removal is only checked for being filled in.
export class MockModsRepository implements ModsRepository {
  private installed: InstalledMod[] = sampleInstalled();
  private pending: string[] = [];
  private steamDown = false;
  private gate: Promise<void> | null = null;
  private releaseGate: (() => void) | null = null;

  searchWorkshop({ text }: WorkshopQuery): Promise<WorkshopResults> {
    return this.settle(() => {
      if (this.steamDown)
        throw new SteamUnavailableError(new Date().toISOString(), STEAM_TIMEOUT_SECONDS);

      const needle = text.trim().toLowerCase();
      const items = SAMPLE_WORKSHOP.filter((mod) => mod.name.toLowerCase().includes(needle));
      return { items, total: needle ? items.length : SAMPLE_WORKSHOP_TOTAL };
    });
  }

  // Any ID leads to the first sample mod, as in the design: the field for the ID comes with the API.
  findByWorkshopId(): Promise<WorkshopMod> {
    return this.settle(() => {
      const [first] = SAMPLE_WORKSHOP;
      if (!first) throw new Error('The sample Workshop is empty');
      return first;
    });
  }

  getOverview(): Promise<ModsOverview> {
    return this.settle(() => ({ installed: [...this.installed], pending: [...this.pending] }));
  }

  install({ workshopId, modIds, withDependency }: InstallRequest): Promise<void> {
    return this.settle(() => {
      const mod = SAMPLE_WORKSHOP.find((candidate) => candidate.workshopId === workshopId);
      if (!mod) throw new Error('Unknown Workshop mod');

      const names = [mod.name];
      this.add({ ...mod, modIds });
      const { dependency } = mod;
      if (withDependency && dependency && !dependency.installed) {
        names.push(dependency.name);
        this.add({
          workshopId: `dep-${dependency.modId}`,
          name: dependency.name,
          abbr: dependency.name.slice(0, 2).toUpperCase(),
          modIds: [dependency.modId],
        });
      }
      this.pending.push(`Você instalou ${names.join(' e ')}.`);
    });
  }

  remove({ workshopId, password }: RemoveRequest): Promise<void> {
    return this.settle(() => {
      if (!password) throw new Error('A password is required');
      const mod = this.installed.find((candidate) => candidate.workshopId === workshopId);
      if (!mod) return;

      this.installed = this.installed.filter((candidate) => candidate !== mod);
      this.pending.push(`Você removeu ${mod.name}.`);
    });
  }

  checkUpdates(): Promise<void> {
    return this.settle(() => undefined, CHECK_UPDATES_MS);
  }

  // Development tools: not part of the repository contract.

  setSteamDown(down: boolean) {
    this.steamDown = down;
  }

  // Makes the next reads wait, so the skeleton of the loading state can be seen.
  hold() {
    this.gate = new Promise((resolve) => {
      this.releaseGate = resolve;
    });
  }

  release() {
    this.releaseGate?.();
    this.gate = null;
    this.releaseGate = null;
  }

  reset() {
    this.release();
    this.steamDown = false;
    this.installed = sampleInstalled();
    this.pending = [];
  }

  private add(mod: Pick<WorkshopMod, 'workshopId' | 'name' | 'abbr' | 'modIds'>) {
    if (this.installed.some((candidate) => candidate.name === mod.name)) return;

    const { workshopId, name, abbr, modIds } = mod;
    this.installed.push({ workshopId, name, abbr, modIds, status: 'pending' });
  }

  private async settle<T>(read: () => T, delay = LATENCY_MS): Promise<T> {
    await new Promise((resolve) => setTimeout(resolve, delay));
    await this.gate;
    return read();
  }
}

export function createMockModsRepository(): MockModsRepository {
  return new MockModsRepository();
}
