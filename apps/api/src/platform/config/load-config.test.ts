import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, type EnvSource } from './load-config';

const SECRET = 'segredo-de-teste-com-mais-de-trinta-e-dois-caracteres';
// Made by code, like every key in the tests: 32 bytes of a repeated value.
const TOTP_KEY = Buffer.alloc(32, 7).toString('base64');

const productionEnv = {
  NODE_ENV: 'production',
  DZ_DATA_DIR: '/dz/data',
  DZ_SERVER_DIR: '/dz/server',
  DZ_LOGS_DIR: '/dz/logs',
  DZ_WORKSHOP_DIR: '/dz/workshop',
  DZ_STEAMAPPS_DIR: '/dz/steamapps',
  DZ_RUN_DIR: '/dz/run',
  DZ_SERVER_NAME: 'district',
  DZ_CONTROLLER_MODE: 'real',
  DZ_CONTROLLER_URL: 'http://controller:3001',
  DZ_CONTROLLER_SECRET: SECRET,
  DZ_TOTP_KEY: TOTP_KEY,
  DZ_PUBLIC_ORIGIN: 'https://painel.example.test',
} satisfies EnvSource;

const without = (env: EnvSource, ...keys: string[]): EnvSource =>
  Object.fromEntries(Object.entries(env).filter(([key]) => !keys.includes(key)));

function problemsOf(env: EnvSource): string[] {
  const result = loadConfig(env);
  if (result.ok) throw new Error('expected an invalid configuration');
  return result.problems;
}

function configOf(env: EnvSource) {
  const result = loadConfig(env);
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result;
}

describe('loadConfig in production', () => {
  it('accepts a complete environment and returns absolute paths', () => {
    const { config, warnings } = configOf(productionEnv);

    expect(warnings).toEqual([]);
    expect(config).toMatchObject({
      env: 'production',
      host: '0.0.0.0',
      port: 3000,
      logLevel: 'info',
      serverName: 'district',
      totpKey: TOTP_KEY,
      publicOrigin: 'https://painel.example.test',
      controller: { mode: 'real', url: 'http://controller:3001', secret: SECRET },
    });
    expect(config.dirs.data).toBe(path.resolve('/dz/data'));
    for (const dir of Object.values(config.dirs)) expect(path.isAbsolute(dir)).toBe(true);
  });

  it('resolves relative paths against the working directory', () => {
    const { config } = configOf({ ...productionEnv, DZ_DATA_DIR: 'relative/data' });

    expect(config.dirs.data).toBe(path.resolve('relative/data'));
  });

  it.each([
    'DZ_DATA_DIR',
    'DZ_SERVER_DIR',
    'DZ_LOGS_DIR',
    'DZ_WORKSHOP_DIR',
    'DZ_STEAMAPPS_DIR',
    'DZ_RUN_DIR',
    'DZ_SERVER_NAME',
    'DZ_CONTROLLER_MODE',
  ])('names %s when it is missing', (key) => {
    expect(problemsOf(without(productionEnv, key))).toEqual([`${key}: obrigatória em produção`]);
  });

  it.each(['DZ_CONTROLLER_URL', 'DZ_CONTROLLER_SECRET'])('names %s when it is missing', (key) => {
    expect(problemsOf(without(productionEnv, key))).toEqual([
      `${key}: obrigatória quando DZ_CONTROLLER_MODE=real`,
    ]);
  });

  it('lists every problem in one go', () => {
    const problems = problemsOf(without(productionEnv, 'DZ_SERVER_DIR', 'DZ_RUN_DIR'));

    expect(problems).toEqual([
      'DZ_SERVER_DIR: obrigatória em produção',
      'DZ_RUN_DIR: obrigatória em produção',
    ]);
  });

  it('counts a blank variable as missing', () => {
    expect(problemsOf({ ...productionEnv, DZ_SERVER_DIR: '' })).toEqual([
      'DZ_SERVER_DIR: obrigatória em produção',
    ]);
    expect(problemsOf({ ...productionEnv, DZ_SERVER_DIR: '   ' })).toEqual([
      'DZ_SERVER_DIR: obrigatória em produção',
    ]);
  });

  it('refuses the simulator', () => {
    const problems = problemsOf({ ...productionEnv, DZ_CONTROLLER_MODE: 'simulated' });

    expect(problems).toEqual(['DZ_CONTROLLER_MODE: o simulador não pode rodar em produção']);
  });

  it('refuses the simulator even when the controller variables are absent', () => {
    const env = without(productionEnv, 'DZ_CONTROLLER_URL', 'DZ_CONTROLLER_SECRET');

    expect(problemsOf({ ...env, DZ_CONTROLLER_MODE: 'simulated' })).toHaveLength(1);
  });
});

describe('loadConfig of the Steam', () => {
  const STEAM_KEY = 'KEY-FALSA-0000000000000000';

  it('reads the real mode with no key, and the key when there is one', () => {
    expect(configOf(productionEnv).config.steam).toEqual({ mode: 'real', apiKey: null });
    expect(configOf({ ...productionEnv, DZ_STEAM_API_KEY: STEAM_KEY }).config.steam).toEqual({
      mode: 'real',
      apiKey: STEAM_KEY,
    });
  });

  it('accepts the recorded mode outside production', () => {
    const { config } = configOf({ ...productionEnv, NODE_ENV: 'test', DZ_STEAM_MODE: 'recorded' });

    expect(config.steam.mode).toBe('recorded');
  });

  it('refuses the recorded mode in production', () => {
    expect(problemsOf({ ...productionEnv, DZ_STEAM_MODE: 'recorded' })).toEqual([
      'DZ_STEAM_MODE: a Steam gravada não pode rodar em produção',
    ]);
  });

  it('refuses a mode it does not know, without printing the key', () => {
    const problems = problemsOf({
      ...productionEnv,
      DZ_STEAM_MODE: 'fake',
      DZ_STEAM_API_KEY: STEAM_KEY,
    });

    expect(problems).toEqual(['DZ_STEAM_MODE: valor inválido; use um de: real, recorded']);
    expect(problems.join()).not.toContain(STEAM_KEY);
  });

  it('does not warn about the two variables as unknown ones', () => {
    expect(
      configOf({ ...productionEnv, DZ_STEAM_API_KEY: STEAM_KEY, DZ_STEAM_MODE: 'real' }).warnings,
    ).toEqual([]);
  });
});

describe('loadConfig validation', () => {
  it.each(['abc', '70000', '0', '-1', '3000.5', '1e3'])('refuses PORT=%s', (port) => {
    expect(problemsOf({ ...productionEnv, PORT: port })).toEqual([
      expect.stringMatching(/^PORT: deve ser/),
    ]);
  });

  it('accepts the edges of the port range', () => {
    expect(configOf({ ...productionEnv, PORT: '1' }).config.port).toBe(1);
    expect(configOf({ ...productionEnv, PORT: '65535' }).config.port).toBe(65535);
  });

  it('refuses a short secret', () => {
    expect(problemsOf({ ...productionEnv, DZ_CONTROLLER_SECRET: 'curto' })).toEqual([
      'DZ_CONTROLLER_SECRET: deve ter no mínimo 32 caracteres',
    ]);
  });

  it('refuses a controller URL that is not http or https', () => {
    expect(problemsOf({ ...productionEnv, DZ_CONTROLLER_URL: 'ftp://controller' })).toEqual([
      'DZ_CONTROLLER_URL: deve ser um endereço http:// ou https://',
    ]);
    expect(problemsOf({ ...productionEnv, DZ_CONTROLLER_URL: 'controller:3001' })).toHaveLength(1);
  });

  it('refuses unknown values instead of falling back to a default', () => {
    expect(problemsOf({ ...productionEnv, NODE_ENV: 'staging' })).toEqual([
      'NODE_ENV: valor inválido; use um de: production, development, test',
    ]);
    expect(problemsOf({ ...productionEnv, DZ_CONTROLLER_MODE: 'fake' })).toEqual([
      'DZ_CONTROLLER_MODE: valor inválido; use um de: real, simulated',
    ]);
    expect(problemsOf({ ...productionEnv, LOG_LEVEL: 'loud' })).toEqual([
      expect.stringMatching(/^LOG_LEVEL: valor inválido/),
    ]);
  });

  it.each(['../etc/passwd', 'a/b', 'a b', 'a.ini'])('refuses DZ_SERVER_NAME=%s', (name) => {
    expect(problemsOf({ ...productionEnv, DZ_SERVER_NAME: name })).toEqual([
      expect.stringMatching(/^DZ_SERVER_NAME: /),
    ]);
  });

  it('never shows a value in the messages', () => {
    const leaky = 'valor-que-nao-pode-vazar-1234567890';
    const problems = [
      ...problemsOf({ ...productionEnv, DZ_CONTROLLER_SECRET: 'curto-secreto' }),
      ...problemsOf({ ...productionEnv, PORT: leaky }),
      ...problemsOf({ ...productionEnv, NODE_ENV: leaky }),
      ...problemsOf({ ...productionEnv, DZ_CONTROLLER_MODE: leaky }),
      ...problemsOf({ ...productionEnv, DZ_CONTROLLER_URL: leaky }),
      ...problemsOf({ ...productionEnv, DZ_SERVER_NAME: leaky + '/' }),
      ...problemsOf({ ...productionEnv, DZ_CONTROLLER_MODE: 'simulated' }),
    ].join('\n');

    expect(problems).not.toContain(leaky);
    expect(problems).not.toContain('curto-secreto');
    expect(problems).not.toContain(SECRET);
  });
});

describe('loadConfig controller modes', () => {
  it('requires the secret in real mode', () => {
    expect(problemsOf(without(productionEnv, 'DZ_CONTROLLER_SECRET'))).toHaveLength(1);
    expect(
      problemsOf({ ...without(productionEnv, 'DZ_CONTROLLER_SECRET'), NODE_ENV: 'test' }),
    ).toEqual(['DZ_CONTROLLER_SECRET: obrigatória quando DZ_CONTROLLER_MODE=real']);
  });

  it('accepts the simulated mode without URL or secret outside production', () => {
    const env = { ...without(productionEnv, 'DZ_CONTROLLER_URL', 'DZ_CONTROLLER_SECRET') };
    const { config } = configOf({ ...env, NODE_ENV: 'test', DZ_CONTROLLER_MODE: 'simulated' });

    expect(config.controller).toEqual({ mode: 'simulated', scenario: 'normal' });
  });

  it('reads the simulator scenario in simulated mode', () => {
    const { config } = configOf({ DZ_SIMULATOR_SCENARIO: 'start_fail' });

    expect(config.controller).toEqual({ mode: 'simulated', scenario: 'start_fail' });
  });

  it('refuses an unknown scenario, listing the valid ones', () => {
    expect(problemsOf({ DZ_SIMULATOR_SCENARIO: 'explode' })).toEqual([
      'DZ_SIMULATOR_SCENARIO: valor inválido; use um de: normal, update, mod_download, start_fail, hang, mod_fail, crash, restart_loop',
    ]);
  });

  it('ignores the scenario in real mode, even an invalid one', () => {
    const { config, warnings } = configOf({ ...productionEnv, DZ_SIMULATOR_SCENARIO: 'explode' });

    expect(warnings).toEqual([]);
    expect(config.controller.mode).toBe('real');
  });
});

describe('loadConfig outside production', () => {
  it('applies the development defaults to an empty environment', () => {
    const { config } = configOf({});

    expect(config.env).toBe('development');
    expect(config.host).toBe('0.0.0.0');
    expect(config.port).toBe(3000);
    expect(config.logLevel).toBe('debug');
    expect(config.serverName).toBe('district');
    expect(config.controller).toEqual({ mode: 'simulated', scenario: 'normal' });
    for (const dir of Object.values(config.dirs)) {
      expect(path.isAbsolute(dir)).toBe(true);
      expect(dir).toContain(`${path.sep}.dev-data${path.sep}`);
    }
  });

  it('uses the same defaults for tests, with the info log level', () => {
    const { config } = configOf({ NODE_ENV: 'test' });

    expect(config.env).toBe('test');
    expect(config.logLevel).toBe('info');
    expect(config.controller.mode).toBe('simulated');
  });

  it('lets the environment override a default', () => {
    const { config } = configOf({ PORT: '4000', DZ_SERVER_DIR: '/custom/server' });

    expect(config.port).toBe(4000);
    expect(config.dirs.server).toBe(path.resolve('/custom/server'));
  });

  it('does not use the development defaults in production', () => {
    const problems = problemsOf({ NODE_ENV: 'production' });

    expect(problems).toContain('DZ_DATA_DIR: obrigatória em produção');
    expect(problems.some((problem) => problem.startsWith('PORT'))).toBe(false);
  });
});

describe('loadConfig warnings and immutability', () => {
  it('warns about unknown DZ_ variables without refusing to start', () => {
    const { warnings } = configOf({
      DZ_SERVER_DRI: '/typo',
      DZ_OTHER: 'x',
      UNRELATED: 'y',
      DZ_TOTP_KEY: TOTP_KEY,
    });

    expect(warnings).toEqual([
      expect.stringMatching(/^DZ_OTHER: variável desconhecida/),
      expect.stringMatching(/^DZ_SERVER_DRI: variável desconhecida/),
    ]);
    expect(warnings.join('\n')).not.toContain('/typo');
  });

  it('freezes the whole object', () => {
    const { config } = configOf(productionEnv);

    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.dirs)).toBe(true);
    expect(Object.isFrozen(config.controller)).toBe(true);
    expect(() => {
      (config.dirs as { data: string }).data = '/other';
    }).toThrow(TypeError);
  });
});

describe('loadConfig TOTP key', () => {
  it('is required in production', () => {
    expect(problemsOf(without(productionEnv, 'DZ_TOTP_KEY'))).toEqual([
      'DZ_TOTP_KEY: obrigatória em produção',
    ]);
    expect(problemsOf({ ...productionEnv, DZ_TOTP_KEY: '  ' })).toEqual([
      'DZ_TOTP_KEY: obrigatória em produção',
    ]);
  });

  it.each([
    ['too short', Buffer.alloc(16, 7).toString('base64')],
    ['too long', Buffer.alloc(33, 7).toString('base64')],
    ['not Base64', 'x'.repeat(44)],
    ['the example placeholder', 'troque-este-valor'],
    ['Base64 with spaces inside', `${TOTP_KEY.slice(0, 10)} ${TOTP_KEY.slice(11)}`],
  ])('refuses a key that is %s, without showing it', (_name, value) => {
    const problems = problemsOf({ ...productionEnv, DZ_TOTP_KEY: value });

    expect(problems).toEqual([
      'DZ_TOTP_KEY: deve ser uma chave Base64 de 32 bytes (veja o .env.example)',
    ]);
    expect(problems.join(' ')).not.toContain(value);
  });

  it('accepts the key with and without the final padding', () => {
    expect(configOf(productionEnv).config.totpKey).toBe(TOTP_KEY);
    const unpadded = TOTP_KEY.replace(/=+$/, '');

    expect(
      Buffer.from(configOf({ ...productionEnv, DZ_TOTP_KEY: unpadded }).config.totpKey, 'base64'),
    ).toHaveLength(32);
  });

  it.each(['development', 'test'])('falls back to a fixed key in %s and warns', (nodeEnv) => {
    const { config, warnings } = configOf({ NODE_ENV: nodeEnv });

    expect(Buffer.from(config.totpKey, 'base64')).toHaveLength(32);
    expect(config.totpKey).not.toBe(TOTP_KEY);
    expect(warnings).toEqual([expect.stringMatching(/^DZ_TOTP_KEY: não definida/)]);
    expect(warnings.join(' ')).not.toContain(config.totpKey);
  });

  it('uses the given key outside production and does not warn', () => {
    const { config, warnings } = configOf({ NODE_ENV: 'development', DZ_TOTP_KEY: TOTP_KEY });

    expect(config.totpKey).toBe(TOTP_KEY);
    expect(warnings).toEqual([]);
  });

  it('refuses an invalid key outside production too, instead of falling back', () => {
    expect(problemsOf({ NODE_ENV: 'development', DZ_TOTP_KEY: 'curta' })).toEqual([
      'DZ_TOTP_KEY: deve ser uma chave Base64 de 32 bytes (veja o .env.example)',
    ]);
  });
});

describe('loadConfig public origin', () => {
  it('is required in production', () => {
    expect(problemsOf(without(productionEnv, 'DZ_PUBLIC_ORIGIN'))).toEqual([
      'DZ_PUBLIC_ORIGIN: obrigatória em produção',
    ]);
  });

  it.each(['development', 'test'])('defaults to the Vite address in %s', (nodeEnv) => {
    const { config } = configOf({ NODE_ENV: nodeEnv });

    expect(config.publicOrigin).toBe('http://localhost:5173');
  });

  it.each([
    'http://localhost:8080',
    'https://painel.example.test',
    'https://painel.example.test:8443',
  ])('accepts the origin %s', (origin) => {
    expect(configOf({ ...productionEnv, DZ_PUBLIC_ORIGIN: origin }).config.publicOrigin).toBe(
      origin,
    );
  });

  it.each([
    ['a trailing slash', 'https://painel.example.test/'],
    ['a path', 'https://painel.example.test/painel'],
    ['no scheme', 'painel.example.test'],
    ['another scheme', 'ftp://painel.example.test'],
    ['upper case letters in the host', 'https://Painel.example.test'],
    ['the example placeholder', 'troque-este-valor'],
  ])('refuses an origin with %s', (_name, value) => {
    expect(problemsOf({ ...productionEnv, DZ_PUBLIC_ORIGIN: value })).toEqual([
      'DZ_PUBLIC_ORIGIN: deve ser só a origem do painel, como https://painel.exemplo.com (sem barra no fim nem caminho)',
    ]);
  });

  it('refuses an invalid origin outside production too', () => {
    expect(problemsOf({ NODE_ENV: 'development', DZ_PUBLIC_ORIGIN: 'x/' })).toHaveLength(1);
  });
});

describe('loadConfig reports the simulator together with other problems', () => {
  it('lists the simulator and a missing folder in the same message', () => {
    const env = without(
      productionEnv,
      'DZ_SERVER_DIR',
      'DZ_CONTROLLER_URL',
      'DZ_CONTROLLER_SECRET',
    );

    expect(problemsOf({ ...env, DZ_CONTROLLER_MODE: 'simulated' })).toEqual([
      'DZ_SERVER_DIR: obrigatória em produção',
      'DZ_CONTROLLER_MODE: o simulador não pode rodar em produção',
    ]);
  });
});
