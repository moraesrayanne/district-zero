import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

import { tokens } from './tokens';

const SRC_DIR = join(import.meta.dirname, '..', '..');
const THEME_PATH = join(import.meta.dirname, 'theme.css');
const SPECS_PATH = join(SRC_DIR, '..', '..', '..', 'docs', 'design', 'specs.dc.html');
const themeCss = readFileSync(THEME_PATH, 'utf8');
const specsHtml = readFileSync(SPECS_PATH, 'utf8');

const TEXT_MIN = 4.5;

// "--dz-name: value;" pairs of a CSS block, without comments, with the value normalized so that
// spacing and hex case do not count as differences.
function readDeclarations(block: string): Map<string, string> {
  const declarations = new Map<string, string>();
  const clean = block.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, name, value] of clean.matchAll(/(--dz-[\w-]+)\s*:\s*([^;]+);/g)) {
    declarations.set(
      name!,
      value!.toLowerCase().replace(/\s+/g, ' ').replace(/ ?, ?/g, ',').trim(),
    );
  }
  return declarations;
}

function blockAfter(source: string, selector: string): string {
  const start = source.indexOf(selector);
  if (start === -1) throw new Error(`No "${selector}" block found`);
  const open = source.indexOf('{', start);
  return source.slice(open + 1, source.indexOf('}', open));
}

// The Specs shows its tokens in a <pre>; the themed value of rgba(0, 0, 0, .4) and of
// rgba(0,0,0,.4) is the same, so the comparison ignores spaces and a leading zero.
function normalizeNumbers(value: string): string {
  return value.replace(/(^|[^\d])0\./g, '$1.');
}

const specTokens = readDeclarations(blockAfter(specsHtml, ':root {'));
const themeTokens = readDeclarations(blockAfter(themeCss, ':root {'));

const COMPACT = '[data-density="compact"]';
const COMFORTABLE = '[data-density="comfortable"]';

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

function color(name: string): string {
  const value = themeTokens.get(name);
  if (!value) throw new Error(`Token ${name} is missing from theme.css`);
  return value;
}

describe('theme.css and the Specs (section 1)', () => {
  it('reads the tokens of the Specs', () => {
    expect(specTokens.size).toBe(56);
  });

  it.each([...specTokens])('has %s with the value of the Specs', (name, value) => {
    expect(themeTokens.has(name), `${name} is missing from theme.css`).toBe(true);
    expect(normalizeNumbers(themeTokens.get(name)!)).toBe(normalizeNumbers(value));
  });

  it('has the density blocks of the Specs', () => {
    const specCompact = readDeclarations(blockAfter(specsHtml, COMPACT));
    const specComfortable = readDeclarations(blockAfter(specsHtml, COMFORTABLE));
    expect(specCompact.size).toBe(3);
    expect(specComfortable.size).toBe(3);
    expect(readDeclarations(blockAfter(themeCss, "[data-density='compact']"))).toEqual(specCompact);
    expect(readDeclarations(blockAfter(themeCss, "[data-density='comfortable']"))).toEqual(
      specComfortable,
    );
  });

  it('shortens the slow motion under prefers-reduced-motion, like the Specs', () => {
    const block = themeCss.slice(themeCss.indexOf('prefers-reduced-motion'));
    expect(readDeclarations(blockAfter(block, ':root'))).toEqual(
      new Map([
        ['--dz-duration-base', '0ms'],
        ['--dz-duration-slow', '0ms'],
      ]),
    );
  });

  it('keeps the light theme selector reserved', () => {
    expect(themeCss).toMatch(/\[data-theme='light'\]/);
  });
});

describe('the tokens object', () => {
  it('only points at variables that theme.css defines', () => {
    const referenced = JSON.stringify(tokens).match(/--dz-[\w-]+/g) ?? [];
    expect(referenced.length).toBeGreaterThan(15);
    for (const name of referenced) expect(themeTokens.has(name), name).toBe(true);
  });

  it('has the spacing, radius and motion scales of the Specs', () => {
    for (const [step, pixels] of Object.entries(tokens.space)) {
      expect(themeTokens.get(`--dz-space-${step}`)).toBe(`${pixels}px`);
    }
    for (const [name, pixels] of Object.entries(tokens.radius)) {
      expect(themeTokens.get(`--dz-radius-${name}`)).toBe(`${pixels}px`);
    }
    for (const [name, milliseconds] of Object.entries(tokens.duration)) {
      expect(themeTokens.get(`--dz-duration-${name}`)).toBe(`${milliseconds}ms`);
    }
    expect(tokens.breakpoint.mobileMax).toBe(767);
  });
});

describe('text contrast', () => {
  const surfaces = ['--dz-bg', '--dz-surface-1', '--dz-surface-2', '--dz-surface-3'];
  const texts = [
    '--dz-text',
    '--dz-text-muted',
    '--dz-text-soft',
    '--dz-state-updating-fg',
    '--dz-state-transition-fg',
    '--dz-state-on-fg',
    '--dz-state-fault-fg',
    '--dz-mark-changed',
  ];

  // text-subtle is for disabled controls only: the WCAG exempts them.
  it.each(texts.flatMap((foreground) => surfaces.map((background) => [foreground, background])))(
    '%s on %s has contrast of at least 4.5:1',
    (foreground, background) => {
      expect(contrastRatio(color(foreground), color(background))).toBeGreaterThanOrEqual(TEXT_MIN);
    },
  );

  it('keeps the accent legible on its foreground', () => {
    expect(contrastRatio(color('--dz-accent-fg'), color('--dz-accent'))).toBeGreaterThanOrEqual(
      TEXT_MIN,
    );
  });

  it('computes the WCAG contrast ratio', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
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
