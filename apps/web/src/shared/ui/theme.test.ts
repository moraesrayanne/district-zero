import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_DIR = join(import.meta.dirname, '..', '..');
const THEME_PATH = join(import.meta.dirname, 'theme.css');
const themeCss = readFileSync(THEME_PATH, 'utf8');

const TEXT_MIN = 4.5;
const LARGE_TEXT_AND_OUTLINE_MIN = 3;

function readRootTokens(css: string): Map<string, string> {
  const root = /:root\s*{([^}]*)}/.exec(css)?.[1];
  if (!root) throw new Error('theme.css has no :root block');
  const tokens = new Map<string, string>();
  for (const [, name, value] of root.matchAll(/(--dz-[\w-]+):\s*([^;]+);/g)) {
    tokens.set(name!, value!.trim());
  }
  return tokens;
}

function channelToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

// WCAG 2.2 "relative luminance" of a #rrggbb color.
function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) throw new Error(`Color tokens must be #rrggbb, got "${hex}"`);
  const [r, g, b] = [0, 2, 4].map((start) =>
    channelToLinear(parseInt(match[1]!.slice(start, start + 2), 16)),
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(foreground: string, background: string): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter! + 0.05) / (darker! + 0.05);
}

const tokens = readRootTokens(themeCss);

function color(name: string): string {
  const value = tokens.get(name);
  if (!value) throw new Error(`Token ${name} is missing from theme.css`);
  return value;
}

const SURFACES = ['--dz-surface-0', '--dz-surface-1', '--dz-surface-2'];
const STATE_COLORS = [
  '--dz-state-on',
  '--dz-state-off',
  '--dz-state-busy',
  '--dz-state-failed',
  '--dz-mark-changed',
];

type Pair = { foreground: string; background: string; minimum: number };

const pairs: Pair[] = [
  ...['--dz-text-1', '--dz-text-2', '--dz-text-3'].flatMap((foreground) =>
    SURFACES.map((background) => ({ foreground, background, minimum: TEXT_MIN })),
  ),
  { foreground: '--dz-text-1', background: '--dz-surface-3', minimum: TEXT_MIN },
  { foreground: '--dz-text-2', background: '--dz-surface-3', minimum: TEXT_MIN },
  { foreground: '--dz-accent-fg', background: '--dz-accent', minimum: TEXT_MIN },
  ...['--dz-accent', ...STATE_COLORS].flatMap((foreground) =>
    SURFACES.map((background) => ({ foreground, background, minimum: TEXT_MIN })),
  ),
  ...['--dz-border', '--dz-focus-ring'].flatMap((foreground) =>
    SURFACES.map((background) => ({
      foreground,
      background,
      minimum: LARGE_TEXT_AND_OUTLINE_MIN,
    })),
  ),
];

describe('theme.css tokens', () => {
  it('has the semantic tokens the design names', () => {
    for (const name of ['--dz-surface-1', '--dz-state-on', '--dz-mark-changed']) {
      expect(tokens.has(name), name).toBe(true);
    }
  });

  it.each(pairs)(
    '$foreground on $background has contrast of at least $minimum:1',
    ({ foreground, background, minimum }) => {
      expect(contrastRatio(color(foreground), color(background))).toBeGreaterThanOrEqual(minimum);
    },
  );

  it('computes the WCAG contrast ratio', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it('keeps the light theme selector reserved', () => {
    expect(themeCss).toMatch(/\[data-theme='light'\]/);
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx?|css)$/.test(entry) ? [path] : [];
  });
}

describe('literal colors', () => {
  it('only exist in theme.css', () => {
    const literalColor = /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\(/i;
    const offenders = sourceFiles(SRC_DIR)
      .filter((path) => path !== THEME_PATH && !/\.test\.tsx?$/.test(path))
      .filter((path) => literalColor.test(readFileSync(path, 'utf8')))
      .map((path) => relative(SRC_DIR, path));

    expect(offenders).toEqual([]);
  });
});
