import { describe, expect, it } from 'vitest';
import { readDescription, stripBbcode } from './description';

describe('stripBbcode', () => {
  it('takes the marks out and keeps the text between them', () => {
    expect(stripBbcode('[h1]Title[/h1] [b]bold[/b] [url=https://example.test/x]link[/url]')).toBe(
      'Title bold link',
    );
    expect(stripBbcode('[list][*]one[*]two[/list]')).toBe('onetwo');
  });

  it('leaves text that only looks like a mark', () => {
    expect(stripBbcode('a [ b ] c and [1 2]')).toBe('a [ b ] c and [1 2]');
  });
});

describe('readDescription', () => {
  it('reads the Mod IDs, in order, one per line', () => {
    const text = 'Great cars.\r\nMod ID: ExampleVehicles\r\nMod ID: ExampleVehiclesTrailers\r\n';

    expect(readDescription(text)).toEqual({
      modIds: ['ExampleVehicles', 'ExampleVehiclesTrailers'],
      mapFolders: [],
      workshopIds: [],
    });
  });

  it('reads through BBCode around the label and the value', () => {
    const text = '[h2][b]Mod ID:[/b][/h2] [i]ExampleOne[/i]\n[b]Mod ID :[/b] ExampleTwo';

    expect(readDescription(text).modIds).toEqual(['ExampleOne', 'ExampleTwo']);
  });

  it('accepts the variations seen in the pages', () => {
    const text = ['ModID: A', 'mod id: B', 'MOD ID : C', '  Mod Id:D  '].join('\n');

    expect(readDescription(text).modIds).toEqual(['A', 'B', 'C', 'D']);
  });

  it('reads the map folders, with commas and spaces inside the name', () => {
    const text = 'Map Folder: example_map\nMap Folder: Example Town, KY\nMapFolder: third';

    expect(readDescription(text).mapFolders).toEqual(['example_map', 'Example Town, KY', 'third']);
  });

  it('reads the Workshop IDs the text quotes, and keeps 20 digits whole', () => {
    const big = '12345678901234567890';

    const result = readDescription(
      `Workshop ID: 1000000002\nWorkshop ID: ${big}\nWorkshop ID: abc`,
    );

    expect(result.workshopIds).toEqual(['1000000002', big]);
  });

  it('drops the repetitions and keeps the first order', () => {
    expect(readDescription('Mod ID: B\nMod ID: A\nMod ID: B').modIds).toEqual(['B', 'A']);
  });

  it('splits one line with several IDs and drops what the game file cannot hold', () => {
    const text = 'Mod ID: One; Two ;;bad=value\nMod ID: ';

    expect(readDescription(text).modIds).toEqual(['One', 'Two']);
  });

  it('gives empty lists when the description says nothing, and never takes the title', () => {
    expect(readDescription('Just a nice mod. Enjoy!')).toEqual({
      modIds: [],
      mapFolders: [],
      workshopIds: [],
    });
    expect(readDescription('')).toEqual({ modIds: [], mapFolders: [], workshopIds: [] });
  });
});
