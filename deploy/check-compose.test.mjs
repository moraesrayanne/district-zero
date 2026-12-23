// Run with: node --test deploy/check-compose.test.mjs (the CI `docker` job does it).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkCompose } from './check-compose.mjs';

const MIB = 1024 * 1024;

function hardened(extra) {
  return {
    read_only: true,
    cap_drop: ['ALL'],
    security_opt: ['no-new-privileges:true'],
    mem_limit: String(64 * MIB),
    cpus: 0.25,
    ...extra,
  };
}

// The shape `docker compose config --format json` prints, reduced to what the check reads.
function validConfig() {
  return {
    services: {
      caddy: hardened({
        networks: { edge: null, 'web-proxy': null },
        cap_add: ['NET_BIND_SERVICE'],
        ports: [{ mode: 'ingress', target: 80, published: '80', protocol: 'tcp' }],
        volumes: [{ type: 'volume', source: 'caddy-data', target: '/data' }],
      }),
      api: hardened({
        networks: { edge: null, control: null },
        user: '1000:1000',
        volumes: [
          { type: 'bind', source: '/srv/dz/zomboid/Server', target: '/srv/zomboid/Server' },
          {
            type: 'bind',
            source: '/srv/dz/zomboid/Logs',
            target: '/srv/zomboid/Logs',
            read_only: true,
          },
          {
            type: 'bind',
            source: '/srv/dz/game/steamapps',
            target: '/srv/game/steamapps',
            read_only: true,
          },
          { type: 'bind', source: '/srv/dz/run', target: '/srv/run' },
          { type: 'bind', source: '/srv/dz/data', target: '/srv/data' },
        ],
      }),
      controller: hardened({
        networks: { control: null },
        volumes: [
          {
            type: 'bind',
            source: '/var/run/docker.sock',
            target: '/var/run/docker.sock',
            bind: { create_host_path: true },
          },
        ],
      }),
    },
    networks: { edge: {}, 'web-proxy': { name: 'web-proxy' }, control: { internal: true } },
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
  assert.deepEqual(problems, ['controller: must not publish ports (only caddy may)']);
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

test('fails when a service other than caddy publishes a port', () => {
  const problems = problemsAfter((config) => {
    config.services.api.ports = [{ target: 3000, published: '3000' }];
  });
  assert.deepEqual(problems, ['api: must not publish ports (only caddy may)']);
});

test('fails when a service other than caddy joins the network shared with other projects', () => {
  const problems = problemsAfter((config) => {
    config.services.api.networks['web-proxy'] = null;
  });
  assert.deepEqual(problems, ['api: must not be on the "web-proxy" network (only caddy may)']);
});

test('requires the same hardening of every service', () => {
  const required = {
    read_only: ['read_only must be true', false],
    cap_drop: ['cap_drop must include ALL', []],
    security_opt: ['security_opt must include no-new-privileges:true', []],
    mem_limit: ['mem_limit must be set', undefined],
    cpus: ['cpus must be set', undefined],
  };
  for (const service of ['caddy', 'api', 'controller']) {
    for (const [key, [message, broken]] of Object.entries(required)) {
      const problems = problemsAfter((config) => {
        config.services[service][key] = broken;
      });
      assert.deepEqual(problems, [`${service}: ${message}`], `${service} ${key}`);
    }
  }
});

test('fails when the api is privileged, root or adds capabilities', () => {
  const privileged = problemsAfter((config) => {
    config.services.api.privileged = true;
  });
  assert.deepEqual(privileged, ['api: must not be privileged']);

  const root = problemsAfter((config) => {
    config.services.api.user = '0:0';
  });
  assert.deepEqual(root, ['api: must not run as root']);

  const added = problemsAfter((config) => {
    config.services.api.cap_add = ['NET_BIND_SERVICE'];
  });
  assert.deepEqual(added, ['api: must not add capabilities']);
});

test('lets caddy add only the capability to bind the ports', () => {
  const extra = problemsAfter((config) => {
    config.services.caddy.cap_add = ['NET_BIND_SERVICE', 'SYS_ADMIN'];
  });
  assert.deepEqual(extra, ['caddy: may only add NET_BIND_SERVICE']);
});

test('fails when the whole zomboid folder is mounted', () => {
  const bySource = problemsAfter((config) => {
    config.services.api.volumes.push({ type: 'bind', source: '/srv/dz/zomboid', target: '/x' });
  });
  assert.deepEqual(bySource, [
    'api: mounts the whole zomboid folder (only Server and Logs may be mounted)',
  ]);

  const byTarget = problemsAfter((config) => {
    config.services.api.volumes.push({
      type: 'bind',
      source: '/srv/dz/other',
      target: '/srv/Zomboid/',
    });
  });
  assert.equal(byTarget.length, 1);
});

test('fails when a folder of the game is mounted with write access', () => {
  for (const target of ['/srv/zomboid/Logs', '/srv/game/steamapps']) {
    const problems = problemsAfter((config) => {
      const volume = config.services.api.volumes.find((item) => item.target === target);
      delete volume.read_only;
    });
    assert.deepEqual(problems, [`api: ${target} must be mounted read-only`], target);
  }

  const workshop = problemsAfter((config) => {
    config.services.api.volumes.push({
      type: 'bind',
      source: '/srv/dz/workshop',
      target: '/srv/game/steamapps/workshop/content/108600',
    });
  });
  assert.equal(workshop.length, 1);
});

test('lets the api write the Server, run and data folders', () => {
  for (const target of ['/srv/zomboid/Server', '/srv/run', '/srv/data']) {
    const volume = validConfig().services.api.volumes.find((item) => item.target === target);
    assert.notEqual(volume.read_only, true, target);
  }
});
