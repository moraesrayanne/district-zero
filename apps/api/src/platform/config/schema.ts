import path from 'node:path';
import { z } from 'zod';

export const NODE_ENVS = ['production', 'development', 'test'] as const;
export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export const CONTROLLER_MODES = ['real', 'simulated'] as const;
export const SIMULATOR_SCENARIOS = [
  'normal',
  'update',
  'mod_download',
  'start_fail',
  'hang',
  'mod_fail',
  'crash',
  'restart_loop',
] as const;
export type SimulatorScenario = (typeof SIMULATOR_SCENARIOS)[number];
// `recorded` answers from the recorded files, with no network and no key (ADR-0010).
export const STEAM_MODES = ['real', 'recorded'] as const;

export const KNOWN_KEYS = [
  'NODE_ENV',
  'HOST',
  'PORT',
  'LOG_LEVEL',
  'DZ_DATA_DIR',
  'DZ_SERVER_DIR',
  'DZ_LOGS_DIR',
  'DZ_WORKSHOP_DIR',
  'DZ_STEAMAPPS_DIR',
  'DZ_RUN_DIR',
  'DZ_SERVER_NAME',
  'DZ_CONTROLLER_MODE',
  'DZ_CONTROLLER_URL',
  'DZ_CONTROLLER_SECRET',
  'DZ_SIMULATOR_SCENARIO',
  'DZ_TOTP_KEY',
  'DZ_PUBLIC_ORIGIN',
  'DZ_STEAM_API_KEY',
  'DZ_STEAM_MODE',
] as const;

export const MIN_SECRET_LENGTH = 32;
export const TOTP_KEY_BYTES = 32;
export const INVALID_MODE_MESSAGE = `valor inválido; use um de: ${CONTROLLER_MODES.join(', ')}`;

// Error messages never carry the input: a rejected secret must not end up in a log.
const text = (message: string) => z.string({ error: message });
const dir = text('deve ser um caminho de pasta').transform((value) => path.resolve(value));
const oneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values, { error: `valor inválido; use um de: ${values.join(', ')}` });

// Base64 of exactly 32 bytes, as `openssl rand -base64 32` prints it. The message never carries
// the value: it is a key.
const totpKey = text('deve ser uma chave Base64 de 32 bytes (veja o .env.example)').refine(
  (value) =>
    /^[A-Za-z0-9+/]{43}=?$/.test(value) && Buffer.from(value, 'base64').length === TOTP_KEY_BYTES,
  'deve ser uma chave Base64 de 32 bytes (veja o .env.example)',
);

// The address people type in the browser, with no path and no trailing slash: it is what the CSRF
// check compares the Origin header against, so it must be written exactly as the browser sends it.
const PUBLIC_ORIGIN_MESSAGE =
  'deve ser só a origem do painel, como https://painel.exemplo.com (sem barra no fim nem caminho)';
const publicOrigin = text(PUBLIC_ORIGIN_MESSAGE).refine((value) => {
  const url = URL.parse(value);
  return url !== null && /^https?:$/.test(url.protocol) && url.origin === value;
}, PUBLIC_ORIGIN_MESSAGE);

const common = {
  NODE_ENV: oneOf(NODE_ENVS),
  HOST: text('deve ser um endereço de rede').min(1, 'não pode ser vazia'),
  PORT: text('deve ser um número de 1 a 65535')
    .regex(/^\d+$/, 'deve ser um número de 1 a 65535')
    .transform(Number)
    .pipe(z.number().int().min(1, 'deve ser de 1 a 65535').max(65535, 'deve ser de 1 a 65535')),
  LOG_LEVEL: oneOf(LOG_LEVELS),
  DZ_DATA_DIR: dir,
  DZ_SERVER_DIR: dir,
  DZ_LOGS_DIR: dir,
  DZ_WORKSHOP_DIR: dir,
  DZ_STEAMAPPS_DIR: dir,
  DZ_RUN_DIR: dir,
  // The name becomes the file name <name>.ini, so path separators are out.
  DZ_SERVER_NAME: text('deve ser um nome de servidor').regex(
    /^[A-Za-z0-9_-]+$/,
    'use só letras, números, "-" e "_"',
  ),
  DZ_TOTP_KEY: totpKey,
  DZ_PUBLIC_ORIGIN: publicOrigin,
  // Without a key the Workshop answers STEAM_UNAVAILABLE and the rest of the panel works. The
  // message never carries the value: it is a key.
  DZ_STEAM_API_KEY: text('deve ser uma chave da Steam (veja o .env.example)')
    .min(1, 'não pode ser vazia')
    .optional(),
  DZ_STEAM_MODE: oneOf(STEAM_MODES).default('real'),
};

const realController = z.object({
  ...common,
  DZ_CONTROLLER_MODE: z.literal('real'),
  DZ_CONTROLLER_URL: z.url({
    protocol: /^https?$/,
    error: 'deve ser um endereço http:// ou https://',
  }),
  DZ_CONTROLLER_SECRET: text('deve ser um segredo de texto').min(
    MIN_SECRET_LENGTH,
    `deve ter no mínimo ${MIN_SECRET_LENGTH} caracteres`,
  ),
});

const simulatedController = z.object({
  ...common,
  DZ_CONTROLLER_MODE: z.literal('simulated'),
  // Only read here: in real mode the variable is ignored, even with an invalid value.
  DZ_SIMULATOR_SCENARIO: oneOf(SIMULATOR_SCENARIOS).default('normal'),
});

export const envSchema = z
  .discriminatedUnion('DZ_CONTROLLER_MODE', [realController, simulatedController], {
    error: INVALID_MODE_MESSAGE,
  })
  .check(
    z.refine((env) => env.NODE_ENV !== 'production' || env.DZ_CONTROLLER_MODE !== 'simulated', {
      path: ['DZ_CONTROLLER_MODE'],
      error: 'o simulador não pode rodar em produção',
      // A refinement is skipped by default while other problems exist; this one must show up
      // in the same list as the rest.
      when: () => true,
    }),
  )
  .check(
    z.refine((env) => env.NODE_ENV !== 'production' || env.DZ_STEAM_MODE !== 'recorded', {
      path: ['DZ_STEAM_MODE'],
      error: 'a Steam gravada não pode rodar em produção',
      when: () => true,
    }),
  )
  .transform((env) => ({
    env: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    dirs: {
      data: env.DZ_DATA_DIR,
      server: env.DZ_SERVER_DIR,
      logs: env.DZ_LOGS_DIR,
      workshop: env.DZ_WORKSHOP_DIR,
      steamapps: env.DZ_STEAMAPPS_DIR,
      run: env.DZ_RUN_DIR,
    },
    serverName: env.DZ_SERVER_NAME,
    // Base64 text; createSecretCipher decodes it. Never printed: the logger hides `totpKey`.
    totpKey: env.DZ_TOTP_KEY,
    publicOrigin: env.DZ_PUBLIC_ORIGIN,
    // Never printed: the logger hides `apiKey`.
    steam: { mode: env.DZ_STEAM_MODE, apiKey: env.DZ_STEAM_API_KEY ?? null },
    controller:
      env.DZ_CONTROLLER_MODE === 'real'
        ? {
            mode: 'real' as const,
            url: env.DZ_CONTROLLER_URL,
            secret: env.DZ_CONTROLLER_SECRET,
          }
        : { mode: 'simulated' as const, scenario: env.DZ_SIMULATOR_SCENARIO },
  }));

type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

export type Config = DeepReadonly<z.output<typeof envSchema>>;
