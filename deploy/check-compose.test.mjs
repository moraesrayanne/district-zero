// Run with: node --test deploy/check-compose.test.mjs (the CI `docker` job does it).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkCompose } from './check-compose.mjs';

// The shape `docker compose config --format json` prints, reduced to what the check reads.
function validConfig() {
  return {
    services: {
      caddy: {
        networks: { edge: null },
        ports: [{ mode: 'ingress', target: 80, published: '80', protocol: 'tcp' }],
      },
      api: {
        networks: { edge: null, control: null },
        volumes: [{ type: 'volume', source: 'dz-data', target: '/dz/data' }],
      },
      controller: {
        networks: { control: null },
        read_only: true,
        cap_drop: ['ALL'],
        security_opt: ['no-new-privileges:true'],
        volumes: [
          {
            type: 'bind',
            source: '/var/run/docker.sock',
            target: '/var/run/docker.sock',
            bind: { create_host_path: true },
          },
        ],
      },
    },
    networks: { edge: {}, control: { internal: true } },
  };
}

function problemsAfter(change) {
  const config = validConfig();
  change(config);
  return checkCompose(config);
}

test('accepts the expected layout', () => {
  assert.deepEqual(checkCompose(validConfig()), []);
});

test('fails when another service mounts the socket', () => {
  for (const source of ['/var/run/docker.sock', '/run/docker.sock', '/var/run', '/run', '/']) {
    const problems = problemsAfter((config) => {
      config.services.api.volumes.push({ type: 'bind', source, target: '/x' });
    });
    assert.deepEqual(problems, ['api: mounts the Docker socket (only controller may)'], source);
  }
});

test('fails when a socket under another folder is mounted', () => {
  const problems = problemsAfter((config) => {
    config.services.caddy.volumes = [
      { type: 'bind', source: '/home/user/docker.sock', target: '/x' },
    ];
  });
  assert.equal(problems.length, 1);
});

test('lets other services mount other things', () => {
  const problems = problemsAfter((config) => {
    config.services.caddy.volumes = [{ type: 'bind', source: '/srv/site', target: '/site' }];
  });
  assert.deepEqual(problems, []);
});

test('fails when the controller is missing', () => {
  const problems = problemsAfter((config) => {
    delete config.services.controller;
  });
  assert.deepEqual(problems, ['controller: service not found']);
});

test('fails when the controller leaves the control network', () => {
  const extra = problemsAfter((config) => {
    config.services.controller.networks = { control: null, edge: null };
  });
  assert.equal(extra.length, 1);

  const implicit = problemsAfter((config) => {
    delete config.services.controller.networks;
  });
  assert.equal(implicit.length, 1);
});

test('fails when the controller publishes a port', () => {
  const problems = problemsAfter((config) => {
    config.services.controller.ports = [{ target: 3001, published: '3001' }];
  });
  assert.deepEqual(problems, ['controller: must not publish ports']);
});

test('fails when the controller is not read-only', () => {
  const problems = problemsAfter((config) => {
    delete config.services.controller.read_only;
  });
  assert.deepEqual(problems, ['controller: read_only must be true']);
});

test('fails when the controller keeps capabilities', () => {
  const noDrop = problemsAfter((config) => {
    config.services.controller.cap_drop = ['NET_RAW'];
  });
  assert.deepEqual(noDrop, ['controller: cap_drop must include ALL']);

  const added = problemsAfter((config) => {
    config.services.controller.cap_add = ['SYS_ADMIN'];
  });
  assert.deepEqual(added, ['controller: must not add capabilities']);
});

test('fails without no-new-privileges', () => {
  const problems = problemsAfter((config) => {
    delete config.services.controller.security_opt;
  });
  assert.deepEqual(problems, ['controller: security_opt must include no-new-privileges:true']);
});

test('fails when the controller is privileged or runs as root', () => {
  const privileged = problemsAfter((config) => {
    config.services.controller.privileged = true;
  });
  assert.deepEqual(privileged, ['controller: must not be privileged']);

  for (const user of ['root', '0', '0:0', 'root:root']) {
    const problems = problemsAfter((config) => {
      config.services.controller.user = user;
    });
    assert.deepEqual(problems, ['controller: must not run as root'], user);
  }

  const unprivileged = problemsAfter((config) => {
    config.services.controller.user = '1000:1000';
  });
  assert.deepEqual(unprivileged, []);
});

test('fails when the control network is not internal', () => {
  const problems = problemsAfter((config) => {
    config.networks.control = {};
  });
  assert.deepEqual(problems, ['network "control": internal must be true']);
});
