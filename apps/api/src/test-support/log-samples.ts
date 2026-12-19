import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Not exported by any index: for tests only. core/ must not read files, so its tests come here.
export function readSampleLines(folder: 'logs' | 'players' | 'steamapps', name: string): string[] {
  const path = fileURLToPath(new URL(`../../test/fixtures/${folder}/${name}`, import.meta.url));
  const lines = readFileSync(path, 'utf8').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}
