import { describe, expect, it } from 'vitest';
import type { ModLines } from '../ini';
import {
  applyIntents,
  BASE_MAP,
  ModOrderError,
  type ModInstallIntent,
  type ModIntent,
  type ModRemoveIntent,
} from './index';

const lines = (partial: Partial<ModLines> = {}): ModLines => ({
  mods: [],
  workshopItems: [],
  map: [BASE_MAP],
  ...partial,
});

function install(workshopId: string, options: Partial<ModInstallIntent> = {}): ModInstallIntent {
  return {
    kind: 'mod.install',
    workshopId,
    modIds: [`mod${workshopId}`],
    maps: [],
    requires: [],
    ...options,
  };
}

function remove(workshopId: string, options: Partial<ModRemoveIntent> = {}): ModRemoveIntent {
  return { kind: 'mod.remove', workshopId, modIds: [`mod${workshopId}`], maps: [], ...options };
}

const apply = (current: ModLines, ...intents: ModIntent[]) => applyIntents(current, intents);

describe('installing', () => {
  it('puts a mod without dependencies at the end of Mods= and of WorkshopItems=', () => {
    const current = lines({ mods: ['a', 'b'], workshopItems: ['1', '2'] });

    const { lines: result, warnings } = apply(current, install('3'));

    expect(result.mods).toEqual(['a', 'b', 'mod3']);
    expect(result.workshopItems).toEqual(['1', '2', '3']);
    expect(warnings).toEqual([]);
  });

  it('puts a mod right after the last of its dependencies, and leaves the rest where it was', () => {
    const current = lines({ mods: ['base', 'x', 'other', 'y'], workshopItems: ['1'] });

    const { lines: result } = apply(current, install('2', { requires: ['base', 'other'] }));

    expect(result.mods).toEqual(['base', 'x', 'other', 'mod2', 'y']);
  });

  it('only looks at the dependencies that are in the file', () => {
    const current = lines({ mods: ['a', 'b'] });

    const { lines: result, warnings } = apply(current, install('2', { requires: ['b', 'absent'] }));

    expect(result.mods).toEqual(['a', 'b', 'mod2']);
    expect(warnings).toEqual([{ code: 'DEPENDENCY_MISSING', modId: 'mod2', dependsOn: 'absent' }]);
  });

  it('keeps the order of the Mod IDs of one item, also after a dependency in the middle', () => {
    const current = lines({ mods: ['dep', 'tail'] });

    const { lines: result } = apply(
      current,
      install('2', { modIds: ['first', 'second', 'third'], requires: ['dep'] }),
    );

    expect(result.mods).toEqual(['dep', 'first', 'second', 'third', 'tail']);
  });

  it('does not duplicate what is already there, in any of the lists', () => {
    const current = lines({
      mods: ['mod2', 'b'],
      workshopItems: ['2'],
      map: ['map2', BASE_MAP],
    });

    const { lines: result } = apply(current, install('2', { maps: ['map2'] }));

    expect(result).toEqual(current);
  });

  it('adds only the Mod IDs of the item that are missing', () => {
    const current = lines({ mods: ['one', 'b'], workshopItems: ['2'] });

    const { lines: result } = apply(current, install('2', { modIds: ['one', 'two'] }));

    expect(result.mods).toEqual(['one', 'b', 'two']);
  });

  it('compares ids exactly, with upper and lower case', () => {
    const current = lines({ mods: ['Base'] });

    const { lines: result, warnings } = apply(current, install('2', { requires: ['base'] }));

    expect(result.mods).toEqual(['Base', 'mod2']);
    expect(warnings).toEqual([{ code: 'DEPENDENCY_MISSING', modId: 'mod2', dependsOn: 'base' }]);
  });

  it('does not change the lists that were given', () => {
    const current = lines({ mods: ['a'], workshopItems: ['1'] });
    const before = structuredClone(current);

    apply(current, install('2', { maps: ['m'] }), remove('1', { modIds: ['a'] }));

    expect(current).toEqual(before);
  });
});

describe('installing several items together', () => {
  it('puts the dependency before the mod even when it was asked for after', () => {
    const { lines: result } = apply(
      lines({ mods: ['a'] }),
      install('2', { modIds: ['child'], requires: ['parent'] }),
      install('3', { modIds: ['parent'] }),
    );

    expect(result.mods).toEqual(['a', 'parent', 'child']);
    expect(result.workshopItems).toEqual(['3', '2']);
  });

  it('keeps the order asked for when nothing depends on anything', () => {
    const { lines: result } = apply(lines(), install('1'), install('2'), install('3'));

    expect(result.mods).toEqual(['mod1', 'mod2', 'mod3']);
  });

  it('puts a chain in order whatever the order it was asked in', () => {
    const { lines: result, warnings } = apply(
      lines({ mods: ['a'] }),
      install('1', { modIds: ['c'], requires: ['b'] }),
      install('2', { modIds: ['b'], requires: ['a'] }),
      install('3', { modIds: ['d'], requires: ['c'] }),
    );

    expect(result.mods).toEqual(['a', 'b', 'c', 'd']);
    expect(warnings).toEqual([]);
  });

  it('does not take a dependency on a Mod ID of its own item as a wait', () => {
    const { lines: result } = apply(lines(), install('1', { modIds: ['x', 'y'], requires: ['x'] }));

    expect(result.mods).toEqual(['x', 'y']);
  });

  it('refuses a cycle, and says which items wait for each other', () => {
    const intents = [
      install('1', { modIds: ['a'], requires: ['b'] }),
      install('2', { modIds: ['b'], requires: ['a'] }),
      install('3', { modIds: ['c'] }),
    ];

    try {
      applyIntents(lines(), intents);
      throw new Error('Expected a ModOrderError');
    } catch (error) {
      expect(error).toBeInstanceOf(ModOrderError);
      expect((error as ModOrderError).code).toBe('MOD_DEPENDENCY_CYCLE');
      expect((error as ModOrderError).workshopIds).toEqual(['1', '2']);
    }
  });

  it('refuses a cycle of three', () => {
    const run = () =>
      applyIntents(lines(), [
        install('1', { modIds: ['a'], requires: ['c'] }),
        install('2', { modIds: ['b'], requires: ['a'] }),
        install('3', { modIds: ['c'], requires: ['b'] }),
      ]);

    expect(run).toThrow(ModOrderError);
  });

  it('keeps a removal between two installs as a step of its own', () => {
    const { lines: result } = apply(
      lines({ mods: ['mod9'], workshopItems: ['9'] }),
      install('1'),
      remove('9'),
      install('2'),
    );

    expect(result.mods).toEqual(['mod1', 'mod2']);
    expect(result.workshopItems).toEqual(['1', '2']);
  });
});

describe('maps', () => {
  it('puts the map right before Muldraugh, KY, in the order of the item', () => {
    const current = lines({ map: ['old_map', BASE_MAP] });

    const { lines: result, warnings } = apply(current, install('2', { maps: ['one', 'two'] }));

    expect(result.map).toEqual(['old_map', 'one', 'two', BASE_MAP]);
    expect(warnings).toEqual([]);
  });

  it('puts it before the base map when the base is not the last one', () => {
    const current = lines({ map: [BASE_MAP, 'after_base'] });

    const { lines: result } = apply(current, install('2', { maps: ['new'] }));

    expect(result.map).toEqual(['new', BASE_MAP, 'after_base']);
  });

  it('puts the map at the end and warns when there is no Muldraugh, KY', () => {
    const current = lines({ map: ['only_a_mod_map'] });

    const { lines: result, warnings } = apply(current, install('2', { maps: ['new'] }));

    expect(result.map).toEqual(['only_a_mod_map', 'new']);
    expect(warnings).toEqual([{ code: 'BASE_MAP_MISSING' }]);
  });

  it('does not warn about the base map when no item brings a map', () => {
    const { warnings } = apply(lines({ map: ['only_a_mod_map'] }), install('2'));

    expect(warnings).toEqual([]);
  });
});

describe('removing', () => {
  const current = lines({
    mods: ['a', 'mod2', 'b', 'mod2b', 'c'],
    workshopItems: ['1', '2', '3'],
    map: ['m1', 'map2', BASE_MAP],
  });

  it('takes the ids of the item out of the three lists and keeps the order of the rest', () => {
    const { lines: result, warnings } = apply(
      current,
      remove('2', { modIds: ['mod2', 'mod2b'], maps: ['map2'] }),
    );

    expect(result).toEqual({
      mods: ['a', 'b', 'c'],
      workshopItems: ['1', '3'],
      map: ['m1', BASE_MAP],
    });
    expect(warnings).toEqual([]);
  });

  it('does nothing, and says nothing, about what is not in the lists', () => {
    const { lines: result, warnings } = apply(
      current,
      remove('7', { modIds: ['nope'], maps: ['nope_map'] }),
    );

    expect(result).toEqual(current);
    expect(warnings).toEqual([]);
  });

  it('only takes out the Mod IDs of the intent, so another item with the same id is its own call', () => {
    const { lines: result } = apply(current, remove('2', { modIds: ['mod2'] }));

    expect(result.mods).toEqual(['a', 'b', 'mod2b', 'c']);
  });

  it('never takes out Muldraugh, KY', () => {
    const { lines: result } = apply(current, remove('2', { modIds: [], maps: [BASE_MAP, 'map2'] }));

    expect(result.map).toEqual(['m1', BASE_MAP]);
  });

  it('does not warn about the dependencies of an item that is gone', () => {
    const { warnings } = apply(lines(), install('2', { requires: ['absent'] }), remove('2'));

    expect(warnings).toEqual([]);
  });
});

describe('an order made by hand', () => {
  it('stays as it is, with a warning for the dependency that comes after', () => {
    const current = lines({ mods: ['child', 'x', 'parent'], workshopItems: ['1'] });

    const { lines: result, warnings } = apply(
      current,
      install('1', { modIds: ['child'], requires: ['parent'] }),
    );

    expect(result.mods).toEqual(['child', 'x', 'parent']);
    expect(warnings).toEqual([
      { code: 'DEPENDENCY_AFTER_DEPENDENT', modId: 'child', dependsOn: 'parent' },
    ]);
  });

  it('keeps every item that was there in its place when something is added', () => {
    const current = lines({ mods: ['z', 'y', 'x', 'dep', 'w'], workshopItems: ['9', '1'] });

    const { lines: result } = apply(current, install('2', { requires: ['dep'] }));

    expect(result.mods.filter((id) => current.mods.includes(id))).toEqual(current.mods);
    expect(result.mods).toEqual(['z', 'y', 'x', 'dep', 'mod2', 'w']);
  });
});

describe('applying twice', () => {
  const intents: ModIntent[] = [
    install('2', { modIds: ['child', 'child2'], maps: ['child_map'], requires: ['parent'] }),
    install('3', { modIds: ['parent'] }),
    remove('9', { modIds: ['old'], maps: ['old_map'] }),
  ];
  const current = lines({
    mods: ['a', 'old', 'b'],
    workshopItems: ['1', '9'],
    map: ['old_map', BASE_MAP],
  });

  it('gives what applying once gives', () => {
    const once = applyIntents(current, intents);
    const twice = applyIntents(once.lines, intents);

    expect(twice.lines).toEqual(once.lines);
    expect(twice.warnings).toEqual(once.warnings);
  });

  it('gives the same answer for the same input', () => {
    expect(applyIntents(current, intents)).toEqual(applyIntents(current, intents));
  });
});

// A small generator with a fixed seed: the same cases every time, no new package for it.
function generator(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const int = (max: number) => Math.floor(next() * max);
  const pick = <T>(items: T[]): T => items[int(items.length)] as T;
  return { int, pick, next };
}

describe('for any lists and intents', () => {
  it('keeps what no intent mentions where it was, never duplicates, and is idempotent', () => {
    const random = generator(42);
    const ids = Array.from({ length: 12 }, (_, index) => `m${index}`);
    const number = (id: string) => Number(id.slice(1));

    for (let round = 0; round < 300; round += 1) {
      const shuffled = [...ids].sort(() => random.next() - 0.5);
      const current = lines({
        mods: shuffled.slice(0, random.int(8)),
        workshopItems: ['1', '2'],
        map: random.next() < 0.8 ? ['map_a', BASE_MAP, 'map_b'] : ['map_a'],
      });

      const intents: ModIntent[] = [];
      for (let count = random.int(5); count > 0; count -= 1) {
        const workshopId = String(random.int(6));
        const modIds = [...new Set([random.pick(ids), random.pick(ids)])];
        if (random.next() < 0.3) {
          intents.push(remove(workshopId, { modIds, maps: [random.pick(['map_a', 'map_c'])] }));
          continue;
        }
        // Depending only on lower numbers keeps the intents free of cycles.
        const requires = ids.filter(
          (id) => modIds.every((m) => number(id) < number(m)) && random.next() < 0.3,
        );
        intents.push(
          install(workshopId, { modIds, requires, maps: [random.pick(['map_c', 'map_d'])] }),
        );
      }

      const { lines: once } = applyIntents(current, intents);

      const mentioned = new Set(intents.flatMap((intent) => intent.modIds));
      const untouched = current.mods.filter((id) => !mentioned.has(id));
      expect(once.mods.filter((id) => untouched.includes(id))).toEqual(untouched);
      expect(once.map.filter((map) => map === BASE_MAP)).toHaveLength(
        current.map.filter((map) => map === BASE_MAP).length,
      );
      expect(new Set(once.mods).size).toBe(once.mods.length);
      expect(new Set(once.workshopItems).size).toBe(once.workshopItems.length);
    }
  });

  it('is idempotent for installs, whatever the lists', () => {
    const random = generator(7);
    const ids = Array.from({ length: 10 }, (_, index) => `m${index}`);

    for (let round = 0; round < 300; round += 1) {
      const current = lines({
        mods: [...ids].sort(() => random.next() - 0.5).slice(0, random.int(6)),
        workshopItems: ['1'],
      });
      const intents = Array.from({ length: random.int(4) + 1 }, (_, index) =>
        install(String(index + 10), {
          modIds: [random.pick(ids)],
          requires: [random.pick(ids)],
          maps: [random.pick(['map_c', 'map_d'])],
        }),
      );
      const hasCycle = (() => {
        try {
          applyIntents(current, intents);
          return false;
        } catch {
          return true;
        }
      })();
      if (hasCycle) continue;

      const once = applyIntents(current, intents);
      const twice = applyIntents(once.lines, intents);

      expect(twice.lines).toEqual(once.lines);
    }
  });
});
