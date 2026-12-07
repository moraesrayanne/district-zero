import { type Config } from './schema';
import { loadConfig, type ConfigResult } from './load-config';

// The only place that reads process.env.
export function loadProcessConfig(): ConfigResult {
  return loadConfig(process.env);
}

// A bad configuration stops the process before any port or database is opened.
export function loadConfigOrExit(): { config: Config; warnings: string[] } {
  const result = loadProcessConfig();
  if (result.ok) return result;

  const lines = result.problems.map((problem) => `  - ${problem}`);
  console.error(`Configuração inválida; a API não vai subir:\n${lines.join('\n')}`);
  process.exit(1);
}
