// Compares a SandboxVars.lua with the catalog of the Mundo, to find what the catalog does not
// describe yet. Run by hand, with the file of your own machine (the real one is not in Git):
//
//   yarn world:check <path of the SandboxVars.lua>
//
// It prints only the names of keys and the numbers of lists, never the value of an option.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LuaError } from '../src/core/lua';
import { reportFor } from '../src/modules/world';

const argument = process.argv[2];
if (argument === undefined) {
  console.error('Uso: yarn world:check <caminho do SandboxVars.lua>');
  process.exit(1);
}

// yarn runs the script inside apps/api, so a relative path is looked for there and then in the root
// of the repository, where the command is usually typed.
const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url));
const file =
  [process.cwd(), repositoryRoot]
    .map((folder) => path.resolve(folder, argument))
    .find((candidate) => existsSync(candidate)) ?? path.resolve(argument);

let text: string;
try {
  // As the adapter of the files reads it: strict UTF-8, with the BOM kept in the text.
  text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
} catch {
  console.error('Não foi possível ler o arquivo (ele existe e é UTF-8?).');
  process.exit(1);
}

try {
  console.log(reportFor(text));
} catch (error) {
  if (!(error instanceof LuaError)) throw error;
  const where = [error.details.key, error.details.line && `linha ${error.details.line}`];
  console.error(`${error.code}: ${error.message} ${where.filter(Boolean).join(', ')}`.trim());
  process.exit(1);
}
