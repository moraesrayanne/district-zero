import { describe, expect, it } from 'vitest';
import { readSampleLines } from '../../test-support/log-samples';
import { parseAppManifest } from '.';

const sample = readSampleLines('steamapps', 'appmanifest_380870.acf').join('\n');

function manifest(inner: string): string {
  return `"AppState"\n{\n${inner}\n}\n`;
}

describe('parseAppManifest', () => {
  it('reads the build, the date and the branch of the synthetic sample', () => {
    expect(parseAppManifest(sample)).toEqual({
      buildId: '1000001',
      lastUpdated: new Date('2026-12-05T20:00:00.000Z'),
      branch: 'example-branch',
    });
  });

  it('gives no branch when there is no UserConfig or its BetaKey is empty', () => {
    const base = '"buildid" "42"\n"LastUpdated" "1796500800"';

    expect(parseAppManifest(manifest(base))?.branch).toBeNull();
    expect(
      parseAppManifest(manifest(`${base}\n"UserConfig"\n{\n"BetaKey" ""\n}`))?.branch,
    ).toBeNull();
  });

  it('accepts \\r\\n, comments and keys in another case', () => {
    const text = manifest(
      '// a comment\n"BUILDID" "7"\n"lastupdated" "1796500800"\n"userconfig" { "betakey" "b" }',
    ).replaceAll('\n', '\r\n');

    expect(parseAppManifest(text)).toMatchObject({ buildId: '7', branch: 'b' });
  });

  it('reads the escaped quotes and backslashes of a value', () => {
    const text = manifest(
      '"name" "a \\"quoted\\" \\\\ name"\n"buildid" "9"\n"LastUpdated" "1796500800"\n"UserConfig" { "BetaKey" "b\\"x" }',
    );

    expect(parseAppManifest(text)?.branch).toBe('b"x');
  });

  it('never returns the owner of the installation', () => {
    const text = manifest(
      '"buildid" "9"\n"LastUpdated" "1796500800"\n"LastOwner" "76561190000000001"',
    );

    expect(JSON.stringify(parseAppManifest(text))).not.toContain('76561190000000001');
  });

  it.each([
    ['a file cut in the middle of a value', sample.slice(0, sample.indexOf('"buildid"') + 14)],
    ['a file cut before the block closes', sample.slice(0, sample.indexOf('"UserConfig"'))],
    ['an empty file', ''],
    ['text that is not KeyValues', 'not a manifest at all'],
    ['no AppState', '"Other"\n{\n"buildid" "1"\n}\n'],
    ['no buildid', manifest('"LastUpdated" "1796500800"')],
    ['a buildid that is not a number', manifest('"buildid" "abc"\n"LastUpdated" "1796500800"')],
    ['no date', manifest('"buildid" "1"')],
    ['a date that is not a number', manifest('"buildid" "1"\n"LastUpdated" "yesterday"')],
  ])('answers null for %s', (_name, text) => {
    expect(parseAppManifest(text)).toBeNull();
  });
});
