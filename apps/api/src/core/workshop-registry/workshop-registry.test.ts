import { describe, expect, it } from 'vitest';
import { readSampleLines } from '../../test-support/log-samples';
import { parseWorkshopRegistry } from '.';

const sample = readSampleLines('steamapps', 'workshop/appworkshop_108600.acf').join('\n');

function registry(items: string): string {
  return `"AppWorkshop"\n{\n"appid" "108600"\n"WorkshopItemsInstalled"\n{\n${items}\n}\n}\n`;
}

const item = (id: string, body: string) => `"${id}"\n{\n${body}\n}`;

describe('parseWorkshopRegistry', () => {
  it('reads the date of the installed version of the 3 mods of the synthetic sample', () => {
    expect(parseWorkshopRegistry(sample)).toEqual(
      new Map([
        ['1000000001', new Date('2025-12-06T05:46:40.000Z')],
        ['1000000002', new Date('2025-11-24T16:00:00.000Z')],
        ['1000000003', new Date('2025-12-06T05:46:40.000Z')],
      ]),
    );
  });

  it('reads seconds since 1970 in UTC', () => {
    const versions = parseWorkshopRegistry(registry(item('1', '"timeupdated" "1765000000"')));

    expect(versions?.get('1')?.toISOString()).toBe('2025-12-06T05:46:40.000Z');
  });

  it('gives an empty map, not null, for a file with no mod installed', () => {
    expect(parseWorkshopRegistry(registry(''))).toEqual(new Map());
  });

  it('leaves out an item with no date, an empty one or a date that is not a number', () => {
    const versions = parseWorkshopRegistry(
      registry(
        [
          item('1', '"size" "10"'),
          item('2', '"timeupdated" ""'),
          item('3', '"timeupdated" "ontem"'),
          item('4', '"timeupdated" "-5"'),
          item('5', '"timeupdated" "1765000000"'),
        ].join('\n'),
      ),
    );

    expect([...(versions?.keys() ?? [])]).toEqual(['5']);
  });

  it('leaves out an entry that is not a Workshop ID or that is not a block', () => {
    const versions = parseWorkshopRegistry(
      registry(`"abc"\n{\n"timeupdated" "1765000000"\n}\n"7" "1765000000"`),
    );

    expect(versions).toEqual(new Map());
  });

  it('takes the date of WorkshopItemsInstalled, not the one of WorkshopItemDetails or latest_*', () => {
    const text = `"AppWorkshop"\n{\n"WorkshopItemsInstalled"\n{\n${item('1', '"timeupdated" "100"')}\n}\n"WorkshopItemDetails"\n{\n${item('1', '"timeupdated" "300"\n"latest_timeupdated" "500"\n"timetouched" "700"')}\n}\n}`;

    expect(parseWorkshopRegistry(text)?.get('1')).toEqual(new Date(100_000));
  });

  it('never gives anything but the dates: a personal field in the file does not come out', () => {
    const text = registry(
      item('1', '"timeupdated" "1765000000"\n"subscribedby" "76561190000000001"\n"path" "/x/y"'),
    );

    const versions = parseWorkshopRegistry(text);

    expect(JSON.stringify([...(versions ?? [])])).not.toContain('7656');
    expect(JSON.stringify([...(versions ?? [])])).not.toContain('/x/y');
  });

  it('accepts \\r\\n, comments and keys in another case', () => {
    const text =
      '"appworkshop"\r\n{\r\n// a comment\r\n"WORKSHOPITEMSINSTALLED"\r\n{\r\n"1"\r\n{\r\n"TimeUpdated" "100"\r\n}\r\n}\r\n}\r\n';

    expect(parseWorkshopRegistry(text)?.get('1')).toEqual(new Date(100_000));
  });

  it.each([
    ['empty', ''],
    ['only spaces', '  \n '],
    [
      'cut in the middle of a string',
      '"AppWorkshop"\n{\n"WorkshopItemsInstalled"\n{\n"1"\n{\n"timeupdated" "17',
    ],
    [
      'cut before a block closes',
      '"AppWorkshop"\n{\n"WorkshopItemsInstalled"\n{\n"1"\n{\n"timeupdated" "1765000000"\n',
    ],
    ['without the installed section', '"AppWorkshop"\n{\n"appid" "108600"\n}\n'],
    ['another file of the SteamCMD', '"AppState"\n{\n"appid" "380870"\n}\n'],
    ['not KeyValues', 'not a registry'],
    ['a closing brace with no block', '}\n'],
  ])('answers null, never an error, for a file that is %s', (_label, text) => {
    expect(parseWorkshopRegistry(text)).toBeNull();
  });
});
