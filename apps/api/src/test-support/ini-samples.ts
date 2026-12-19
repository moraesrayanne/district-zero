import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Not exported by any index: for tests only. core/ must not read files, so its tests come here.
// The bytes are exactly the ones of the file (the .gitattributes keeps the line breaks).
export function readIniSampleBytes(name: string): Buffer {
  return readFileSync(fileURLToPath(new URL(`../../test/fixtures/ini/${name}`, import.meta.url)));
}

// What the adapter of the files does: UTF-8 that must be valid, with the BOM kept in the text.
export function readIniSample(name: string): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
    readIniSampleBytes(name),
  );
}
