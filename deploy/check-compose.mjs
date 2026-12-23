// Guards the compose file against the mistakes that would give a service the Docker socket, open a
// port, lose its hardening or see more of the game folders than it should.
// Reads the output of `docker compose config --format json` from stdin (the CI `docker` job):
//   docker compose -f deploy/compose.yaml config --format json | node deploy/check-compose.mjs
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CONTROLLER = 'controller';
const CONTROL_NETWORK = 'control';
// The only service that publishes ports, and the only capability it may get back.
const PROXY = 'caddy';
const PROXY_CAPABILITY = 'NET_BIND_SERVICE';
// Other compose projects of the machine join this network.
const SHARED_NETWORK = 'web-proxy';

// Inside the API: only these are for reading (PRD 11.5). The Server folder, run/ and the data
// folder are written by the API.
const READ_ONLY_TARGETS = ['/srv/zomboid/Logs', '/srv/game'];

// Binding the socket, or a folder that holds it, exposes it.
const SOCKET_PARENTS = new Set(['/', '/var', '/var/run', '/run']);

const ROOT_USERS = new Set(['root', '0']);

function trimSlashes(path) {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

function exposesDockerSocket(volume) {
  if (volume.type !== 'bind') return false;
  const source = trimSlashes(String(volume.source ?? ''));
  return SOCKET_PARENTS.has(source) || source.endsWith('docker.sock');
}

function runsAsRoot(user) {
  if (user === undefined || user === null || user === '') return false;
  return ROOT_USERS.has(String(user).split(':')[0]);
}

function networkNames(service) {
  const { networks } = service;
  if (Array.isArray(networks)) return networks;
  // A service with no "networks" key joins the project's default network.
  if (networks === undefined || networks === null) return ['default'];
  return Object.keys(networks);
}

function lastSegment(path) {
  return trimSlashes(String(path ?? ''))
    .split('/')
    .pop()
    .toLowerCase();
}

// The whole zomboid folder holds the saves and the accounts of the game: never mounted (PRD 11.5).
function mountsWholeZomboidFolder(volume) {
  return lastSegment(volume.target) === 'zomboid' || lastSegment(volume.source) === 'zomboid';
}

function shouldBeReadOnly(volume) {
  const target = trimSlashes(String(volume.target ?? ''));
  return READ_ONLY_TARGETS.some((folder) => target === folder || target.startsWith(`${folder}/`));
}

function isUnset(value) {
  return value === undefined || value === null || value === 0 || value === '0' || value === '';
}

function checkVolumes(name, service) {
  const problems = [];
  const volumes = service.volumes ?? [];
  if (name !== CONTROLLER && volumes.some(exposesDockerSocket)) {
    problems.push(`${name}: mounts the Docker socket (only ${CONTROLLER} may)`);
  }
  if (volumes.some(mountsWholeZomboidFolder)) {
    problems.push(`${name}: mounts the whole zomboid folder (only Server and Logs may be mounted)`);
  }
  for (const volume of volumes.filter(shouldBeReadOnly)) {
    if (volume.read_only !== true) {
      problems.push(`${name}: ${volume.target} must be mounted read-only`);
    }
  }
  return problems;
}

function checkHardening(name, service) {
  const problems = [];
  if (service.read_only !== true) problems.push(`${name}: read_only must be true`);

  const capDrop = (service.cap_drop ?? []).map((cap) => String(cap).toUpperCase());
  if (!capDrop.includes('ALL')) problems.push(`${name}: cap_drop must include ALL`);

  const capAdd = (service.cap_add ?? []).map((cap) => String(cap).toUpperCase());
  if (name === PROXY) {
    if (capAdd.some((cap) => cap !== PROXY_CAPABILITY)) {
      problems.push(`${name}: may only add ${PROXY_CAPABILITY}`);
    }
  } else if (capAdd.length > 0) {
    problems.push(`${name}: must not add capabilities`);
  }

  const securityOpt = (service.security_opt ?? []).map((option) => String(option));
  if (!securityOpt.some((option) => /^no-new-privileges(:true|=true)?$/.test(option))) {
    problems.push(`${name}: security_opt must include no-new-privileges:true`);
  }
  if (service.privileged === true) problems.push(`${name}: must not be privileged`);
  if (runsAsRoot(service.user)) problems.push(`${name}: must not run as root`);
  if (isUnset(service.mem_limit)) problems.push(`${name}: mem_limit must be set`);
  if (isUnset(service.cpus)) problems.push(`${name}: cpus must be set`);
  return problems;
}

export function checkCompose(config) {
  const problems = [];
  const services = config?.services ?? {};

  for (const [name, service] of Object.entries(services)) {
    problems.push(...checkVolumes(name, service));
    problems.push(...checkHardening(name, service));
    if (name !== PROXY && (service.ports ?? []).length > 0) {
      problems.push(`${name}: must not publish ports (only ${PROXY} may)`);
    }
    if (name !== PROXY && networkNames(service).includes(SHARED_NETWORK)) {
      problems.push(`${name}: must not be on the "${SHARED_NETWORK}" network (only ${PROXY} may)`);
    }
  }

  const controller = services[CONTROLLER];
  if (controller === undefined) {
    problems.push(`${CONTROLLER}: service not found`);
    return problems;
  }

  const networks = networkNames(controller);
  if (networks.length !== 1 || networks[0] !== CONTROL_NETWORK) {
    problems.push(`${CONTROLLER}: must be only on the "${CONTROL_NETWORK}" network`);
  }

  const control = config.networks?.[CONTROL_NETWORK];
  if (control?.internal !== true) {
    problems.push(`network "${CONTROL_NETWORK}": internal must be true`);
  }

  return problems;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const input = await readStdin();
  let config;
  try {
    config = JSON.parse(input);
  } catch {
    console.error('check-compose: stdin is not the JSON output of `docker compose config`');
    process.exit(2);
  }

  const problems = checkCompose(config);
  if (problems.length === 0) {
    console.log('check-compose: ok');
    return;
  }
  for (const problem of problems) console.error(`check-compose: ${problem}`);
  process.exit(1);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(realpathSync(entry)).href) await main();
