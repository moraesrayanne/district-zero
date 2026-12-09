import { describe, expect, it } from 'vitest';
import { MAX_MOD_INFO_BYTES, ModInfoError, readModInfo } from './mod-info';

describe('readModInfo', () => {
  it('reads the name, the id, the poster and the requirements', () => {
    const text = [
      'name=Example Vehicles',
      'id=ExampleVehicles',
      'poster=poster.png',
      'require=ExampleLib,OtherLib',
      'description=Not read.',
    ].join('\n');

    expect(readModInfo(text)).toEqual({
      name: 'Example Vehicles',
      id: 'ExampleVehicles',
      poster: 'poster.png',
      require: ['ExampleLib', 'OtherLib'],
    });
  });

  it('accepts the BOM and the three kinds of line break', () => {
    const text = '\uFEFFname=A\r\nid=B\rrequire=C\nposter=D';

    expect(readModInfo(text)).toEqual({ name: 'A', id: 'B', require: ['C'], poster: 'D' });
  });

  it('collects every require line, with spaces and the backslash of the B42, once each', () => {
    const text = 'require=\\One, \\Two\nrequire=Two;Three\nrequire=';

    expect(readModInfo(text).require).toEqual(['One', 'Two', 'Three']);
  });

  it('keeps the first value of a repeated key, and any case of the key', () => {
    expect(readModInfo('ID=First\nid=Second\nName=N').id).toBe('First');
    expect(readModInfo('ID=First\nName=N').name).toBe('N');
  });

  it('keeps an = inside the value and ignores lines without it', () => {
    expect(readModInfo('just text\nname=A=B').name).toBe('A=B');
  });

  it('gives empty fields for an empty file', () => {
    expect(readModInfo('')).toEqual({ name: null, id: null, require: [], poster: null });
  });

  it('refuses a file over 64 KB and accepts exactly 64 KB', () => {
    const line = 'description=';
    const atLimit = line + 'x'.repeat(MAX_MOD_INFO_BYTES - line.length);

    expect(() => readModInfo(atLimit)).not.toThrow();
    expect(() => readModInfo(`${atLimit}x`)).toThrow(ModInfoError);
  });
});
