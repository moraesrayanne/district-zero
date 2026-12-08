import { gzipSync } from 'node:zlib';

export interface ManifestChunk {
  file: string;
  src?: string;
  isEntry?: boolean;
  imports?: string[];
}

export type Manifest = Record<string, ManifestChunk>;

// Everything a chunk needs before it runs: itself and its static imports, transitively.
function staticClosure(manifest: Manifest, key: string, seen = new Set<string>()): Set<string> {
  if (seen.has(key)) return seen;
  const chunk = manifest[key];
  if (!chunk) throw new Error(`Manifest has no entry for "${key}"`);
  seen.add(key);
  for (const imported of chunk.imports ?? []) staticClosure(manifest, imported, seen);
  return seen;
}

// JavaScript files loaded by one route: the app entry, the route's own split chunk and the page
// the route shows (a lazy import of the entry, so the route chunk does not list it).
export function routeScriptFiles(
  manifest: Manifest,
  routeFile: string,
  pageFiles: readonly string[] = [],
): string[] {
  const entryKey = Object.keys(manifest).find((key) => manifest[key]?.isEntry);
  const routeKey = Object.keys(manifest).find((key) => manifest[key]?.src?.startsWith(routeFile));
  if (!entryKey) throw new Error('Manifest has no entry chunk');
  if (!routeKey) throw new Error(`Manifest has no chunk for "${routeFile}"`);

  const pageKeys = pageFiles.map((pageFile) => {
    const key = Object.keys(manifest).find((candidate) => manifest[candidate]?.src === pageFile);
    if (!key) throw new Error(`Manifest has no chunk for "${pageFile}"`);
    return key;
  });
  const keys = new Set([
    ...staticClosure(manifest, entryKey),
    ...staticClosure(manifest, routeKey),
    ...pageKeys.flatMap((key) => [...staticClosure(manifest, key)]),
  ]);
  return [...keys].map((key) => manifest[key]!.file);
}

export function gzipBytes(content: Buffer): number {
  return gzipSync(content).length;
}
