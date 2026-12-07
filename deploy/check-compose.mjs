// Guards the compose file against the mistakes that would give a service the Docker socket.
// Reads the output of `docker compose config --format json` from stdin (the CI `docker` job):
//   docker compose -f deploy/compose.yaml config --format json | node deploy/check-compose.mjs
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CONTROLLER = 'controller';
const CONTROL_NETWORK = 'control';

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

export function checkCompose(config) {
  const problems = [];
  const services = config?.services ?? {};

  for (const [name, service] of Object.entries(services)) {
    if (name === CONTROLLER) continue;
    if ((service.volumes ?? []).some(exposesDockerSocket)) {
      problems.push(`${name}: mounts the Docker socket (only ${CONTROLLER} may)`);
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
  if ((controller.ports ?? []).length > 0) {
    problems.push(`${CONTROLLER}: must not publish ports`);
  }
  if (controller.read_only !== true) {
    problems.push(`${CONTROLLER}: read_only must be true`);
  }
  const capDrop = (controller.cap_drop ?? []).map((cap) => String(cap).toUpperCase());
  if (!capDrop.includes('ALL')) {
    problems.push(`${CONTROLLER}: cap_drop must include ALL`);
  }
  if ((controller.cap_add ?? []).length > 0) {
    problems.push(`${CONTROLLER}: must not add capabilities`);
  }
  const securityOpt = (controller.security_opt ?? []).map((option) => String(option));
  if (!securityOpt.some((option) => /^no-new-privileges(:true|=true)?$/.test(option))) {
    problems.push(`${CONTROLLER}: security_opt must include no-new-privileges:true`);
  }
  if (controller.privileged === true) {
    problems.push(`${CONTROLLER}: must not be privileged`);
  }
  if (runsAsRoot(controller.user)) {
    problems.push(`${CONTROLLER}: must not run as root`);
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
