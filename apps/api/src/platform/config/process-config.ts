import { type Config } from './schema';
import { loadConfig } from './load-config';

// The only place that reads process.env; a bad configuration stops the process before any
// port or database is opened.
export function loadConfigOrExit(): { config: Config; warnings: string[] } {
  const result = loadConfig(process.env);
  if (result.ok) return result;

  const lines = result.problems.map((problem) => `  - ${problem}`);
  console.error(`Configuração inválida; a API não vai subir:\n${lines.join('\n')}`);
  process.exit(1);
}
