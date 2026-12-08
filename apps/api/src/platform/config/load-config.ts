import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTROLLER_MODES,
  type Config,
  envSchema,
  INVALID_MODE_MESSAGE,
  KNOWN_KEYS,
  TOTP_KEY_BYTES,
} from './schema';

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type ConfigResult =
  { ok: true; config: Config; warnings: string[] } | { ok: false; problems: string[] };

// Where the dev defaults point: apps/api/.dev-data, whatever the working directory is.
const DEV_DATA_DIR = fileURLToPath(new URL('../../../.dev-data', import.meta.url));

const RAW_KEYS: ReadonlySet<string> = new Set(KNOWN_KEYS);

const CONTROLLER_KEYS: ReadonlySet<string> = new Set(['DZ_CONTROLLER_URL', 'DZ_CONTROLLER_SECRET']);

// Not a secret: it is in the Git. It only lets development and tests run without setting up a
// key, and the load warns whenever it is the one in use. Built from a pattern, not written out.
const DEV_TOTP_KEY = Buffer.alloc(TOTP_KEY_BYTES, 'dz-dev').toString('base64');

function devDefaults(env: string): Record<string, string> {
  return {
    HOST: '0.0.0.0',
    PORT: '3000',
    LOG_LEVEL: env === 'development' ? 'debug' : 'info',
    DZ_DATA_DIR: path.join(DEV_DATA_DIR, 'data'),
    DZ_SERVER_DIR: path.join(DEV_DATA_DIR, 'Server'),
    DZ_LOGS_DIR: path.join(DEV_DATA_DIR, 'Logs'),
    DZ_WORKSHOP_DIR: path.join(DEV_DATA_DIR, 'workshop'),
    DZ_STEAMAPPS_DIR: path.join(DEV_DATA_DIR, 'steamapps'),
    DZ_RUN_DIR: path.join(DEV_DATA_DIR, 'run'),
    DZ_SERVER_NAME: 'district',
    DZ_CONTROLLER_MODE: 'simulated',
    DZ_TOTP_KEY: DEV_TOTP_KEY,
    // The Vite dev server, whose proxy passes the browser's Origin on to the API.
    DZ_PUBLIC_ORIGIN: 'http://localhost:5173',
  };
}

const PRODUCTION_DEFAULTS: Record<string, string> = {
  HOST: '0.0.0.0',
  PORT: '3000',
  LOG_LEVEL: 'info',
};

// A present but blank variable counts as missing.
function readKnown(env: EnvSource): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const key of RAW_KEYS) {
    const value = env[key];
    if (value === undefined || value.trim() === '') continue;
    raw[key] = value;
  }
  return raw;
}

function withDefaults(raw: Record<string, string>): Record<string, string> {
  const nodeEnv = raw.NODE_ENV ?? 'development';
  const defaults = nodeEnv === 'production' ? PRODUCTION_DEFAULTS : devDefaults(nodeEnv);
  return { NODE_ENV: nodeEnv, ...defaults, ...raw };
}

function describeMissing(key: string, nodeEnv: string | undefined): string {
  if (CONTROLLER_KEYS.has(key)) return 'obrigatória quando DZ_CONTROLLER_MODE=real';
  return nodeEnv === 'production' ? 'obrigatória em produção' : 'obrigatória';
}

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (typeof child === 'object' && child !== null) deepFreeze(child);
  }
  return Object.freeze(value);
}

function findUnknownKeys(env: EnvSource): string[] {
  return Object.keys(env)
    .filter((key) => key.startsWith('DZ_') && !RAW_KEYS.has(key))
    .sort();
}

type Issue = { path: readonly PropertyKey[]; message: string };

function collectProblems(raw: Record<string, string>, issues: readonly Issue[]): string[] {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const issue of issues) {
    const key = String(issue.path[0]);
    if (seen.has(key)) continue;
    seen.add(key);
    const message = raw[key] === undefined ? describeMissing(key, raw.NODE_ENV) : issue.message;
    problems.push(`${key}: ${message}`);
  }
  return problems;
}

export function loadConfig(env: EnvSource): ConfigResult {
  const raw = readKnown(env);
  const input = withDefaults(raw);

  // The union is keyed by the mode, so a bad mode would hide every other problem. A stand-in
  // mode lets the rest be validated in the same pass.
  const modeIsValid = CONTROLLER_MODES.some((mode) => mode === input.DZ_CONTROLLER_MODE);
  const parsed = envSchema.safeParse(
    modeIsValid ? input : { ...input, DZ_CONTROLLER_MODE: 'simulated' },
  );

  if (!modeIsValid) {
    const modeIssue = { path: ['DZ_CONTROLLER_MODE'], message: INVALID_MODE_MESSAGE };
    const issues = parsed.success ? [] : parsed.error.issues;
    return { ok: false, problems: collectProblems(raw, [modeIssue, ...issues]) };
  }

  if (!parsed.success) return { ok: false, problems: collectProblems(raw, parsed.error.issues) };

  const warnings = findUnknownKeys(env).map(
    (key) => `${key}: variável desconhecida; confira se o nome está certo`,
  );
  if (raw.DZ_TOTP_KEY === undefined) {
    warnings.push('DZ_TOTP_KEY: não definida; usando a chave fixa de desenvolvimento');
  }
  return { ok: true, config: deepFreeze(parsed.data), warnings };
}
