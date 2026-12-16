import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Not exported by any index: for tests only. core/ must not read files, so its tests come here.
// What the adapter of the files does: UTF-8 that must be valid, with the BOM kept in the text.
export function readLuaSample(name: string): string {
  const bytes = readFileSync(
    fileURLToPath(new URL(`../../test/fixtures/lua/${name}`, import.meta.url)),
  );
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}
