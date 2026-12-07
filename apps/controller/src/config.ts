import { z } from 'zod';

import { LOG_LEVELS } from './logger';

export const MIN_SECRET_LENGTH = 32;

const KNOWN_KEYS = ['HOST', 'PORT', 'LOG_LEVEL', 'DZ_CONTROLLER_SECRET'] as const;

const DEFAULTS: Record<string, string> = { HOST: '0.0.0.0', PORT: '3001', LOG_LEVEL: 'info' };

// Error messages never carry the input: a rejected secret must not end up in a log.
const text = (message: string) => z.string({ error: message });

const envSchema = z
  .object({
    HOST: text('deve ser um endereço de rede').min(1, 'não pode ser vazia'),
    PORT: text('deve ser um número de 1 a 65535')
      .regex(/^\d+$/, 'deve ser um número de 1 a 65535')
      .transform(Number)
      .pipe(z.number().int().min(1, 'deve ser de 1 a 65535').max(65535, 'deve ser de 1 a 65535')),
    LOG_LEVEL: z.enum(LOG_LEVELS, { error: `valor inválido; use um de: ${LOG_LEVELS.join(', ')}` }),
    DZ_CONTROLLER_SECRET: text('deve ser um segredo de texto').min(
      MIN_SECRET_LENGTH,
      `deve ter no mínimo ${MIN_SECRET_LENGTH} caracteres`,
    ),
  })
  .transform((env) =>
    Object.freeze({
      host: env.HOST,
      port: env.PORT,
      logLevel: env.LOG_LEVEL,
      secret: env.DZ_CONTROLLER_SECRET,
    }),
  );

export type Config = z.output<typeof envSchema>;

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type ConfigResult = { ok: true; config: Config } | { ok: false; problems: string[] };

// A present but blank variable counts as missing.
function readKnown(env: EnvSource): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const key of KNOWN_KEYS) {
    const value = env[key];
    if (value === undefined || value.trim() === '') continue;
    raw[key] = value;
  }
  return raw;
}

export function loadConfig(env: EnvSource): ConfigResult {
  const raw = readKnown(env);
  const parsed = envSchema.safeParse({ ...DEFAULTS, ...raw });
  if (parsed.success) return { ok: true, config: parsed.data };

  const seen = new Set<string>();
  const problems: string[] = [];
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0]);
    if (seen.has(key)) continue;
    seen.add(key);
    problems.push(`${key}: ${raw[key] === undefined ? 'obrigatória' : issue.message}`);
  }
  return { ok: false, problems };
}
