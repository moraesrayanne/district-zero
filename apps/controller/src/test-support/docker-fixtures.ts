// Hand-written, in the shape of Docker's responses. Never copied from a real container.

export const SECRET_ENV_VALUE = 'SENHA=teste';

export function inspectResponse(overrides: { State?: object; Tty?: boolean } = {}) {
  return {
    Id: 'a'.repeat(64),
    Name: '/dz-test-game',
    Path: '/start.sh',
    Args: ['--admin-password', 'teste'],
    State: {
      Status: 'running',
      Running: true,
      Paused: false,
      Restarting: false,
      OOMKilled: false,
      Dead: false,
      Pid: 4242,
      ExitCode: 0,
      Error: '',
      StartedAt: '2026-01-01T10:00:00.123456789Z',
      FinishedAt: '0001-01-01T00:00:00Z',
      ...overrides.State,
    },
    RestartCount: 2,
    Config: {
      Env: [SECRET_ENV_VALUE, 'PATH=/usr/bin'],
      Cmd: ['run', '--password=teste'],
      Tty: overrides.Tty ?? false,
      Labels: { owner: 'teste' },
    },
    HostConfig: { Binds: ['/srv/teste:/data'] },
    Mounts: [{ Source: '/srv/teste', Destination: '/data' }],
  };
}

export function statsResponse() {
  return {
    read: '2026-01-01T10:05:00.5Z',
    cpu_stats: {
      cpu_usage: { total_usage: 2_000_000_000 },
      system_cpu_usage: 20_000_000_000,
      online_cpus: 4,
    },
    precpu_stats: {
      cpu_usage: { total_usage: 1_000_000_000 },
      system_cpu_usage: 10_000_000_000,
      online_cpus: 4,
    },
    memory_stats: { usage: 1_000_000, limit: 8_000_000, stats: { inactive_file: 200_000 } },
    networks: { eth0: { rx_bytes: 100, tx_bytes: 50 } },
  };
}

export function logFrame(stream: 'stdout' | 'stderr', text: string): Buffer {
  const content = Buffer.from(text, 'utf8');
  const header = Buffer.alloc(8);
  header.writeUInt8(stream === 'stdout' ? 1 : 2, 0);
  header.writeUInt32BE(content.length, 4);
  return Buffer.concat([header, content]);
}
