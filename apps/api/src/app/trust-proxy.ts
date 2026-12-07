import { BlockList, isIP } from 'node:net';

// Fastify treats a plain hop count as "trust nothing" (it cannot check who the peer is), so
// "trust the first hop only" is written as a function. The first hop is Caddy, reaching the API
// from the private compose network; a peer outside these ranges is never believed.
const PRIVATE_NETWORKS = new BlockList();
PRIVATE_NETWORKS.addSubnet('127.0.0.0', 8, 'ipv4');
PRIVATE_NETWORKS.addSubnet('10.0.0.0', 8, 'ipv4');
PRIVATE_NETWORKS.addSubnet('172.16.0.0', 12, 'ipv4');
PRIVATE_NETWORKS.addSubnet('192.168.0.0', 16, 'ipv4');
PRIVATE_NETWORKS.addAddress('::1', 'ipv6');
PRIVATE_NETWORKS.addSubnet('fc00::', 7, 'ipv6');

const IPV4_MAPPED_PREFIX = '::ffff:';

function isPrivateAddress(address: string): boolean {
  const plain = address.toLowerCase().startsWith(IPV4_MAPPED_PREFIX)
    ? address.slice(IPV4_MAPPED_PREFIX.length)
    : address;
  const family = isIP(plain);
  if (family === 0) return false;

  return PRIVATE_NETWORKS.check(plain, family === 4 ? 'ipv4' : 'ipv6');
}

export function trustFirstHop(address: string, hop: number): boolean {
  return hop === 0 && isPrivateAddress(address);
}
