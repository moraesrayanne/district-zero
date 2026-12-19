import { describe, expect, it, vi } from 'vitest';

import type { DescriptionLine } from './bbcode';
import { isPortuguese, languageName, sampleOf, translateLines } from './translate';

const lines: DescriptionLine[] = [
  { kind: 'heading', parts: [{ kind: 'text', text: 'Hello world' }] },
  { kind: 'blank', parts: [] },
  {
    kind: 'bullet',
    parts: [
      { kind: 'text', text: '  See ' },
      { kind: 'link', text: 'the guide', href: 'https://example.com/guide' },
      { kind: 'text', text: ' now.  ' },
    ],
  },
  { kind: 'text', parts: [{ kind: 'text', text: '1234' }] },
  { kind: 'text', parts: [{ kind: 'text', text: 'Hello world' }] },
];

describe('translateLines', () => {
  it('keeps the order, the kinds, the spaces and every link as they were', async () => {
    const translate = vi.fn((text: string) => Promise.resolve(`pt(${text})`));
    const result = await translateLines(lines, { translate }, new AbortController().signal);

    expect(result.map((line) => line.kind)).toEqual(['heading', 'blank', 'bullet', 'text', 'text']);
    expect(result[2]?.parts).toEqual([
      { kind: 'text', text: '  pt(See) ' },
      { kind: 'link', text: 'the guide', href: 'https://example.com/guide' },
      { kind: 'text', text: ' pt(now.)  ' },
    ]);
  });

  it('translates a sentence whole when the tags split it in pieces', async () => {
    const translate = vi.fn((text: string) => Promise.resolve(`pt(${text})`));
    const split: DescriptionLine[] = [
      {
        kind: 'text',
        parts: [
          { kind: 'text', text: 'Code for the ' },
          { kind: 'text', text: 'examples' },
          { kind: 'text', text: '.' },
        ],
      },
    ];
    const result = await translateLines(split, { translate }, new AbortController().signal);

    expect(translate).toHaveBeenCalledTimes(1);
    expect(result[0]?.parts).toEqual([{ kind: 'text', text: 'pt(Code for the examples.)' }]);
  });

  it('does not send numbers to the translator, and asks only once for a repeated text', async () => {
    const translate = vi.fn((text: string) => Promise.resolve(`pt(${text})`));
    const result = await translateLines(lines, { translate }, new AbortController().signal);

    expect(translate).not.toHaveBeenCalledWith('1234', expect.anything());
    expect(translate.mock.calls.filter(([text]) => text === 'Hello world')).toHaveLength(1);
    expect(result[3]?.parts).toEqual([{ kind: 'text', text: '1234' }]);
    expect(result[4]?.parts).toEqual([{ kind: 'text', text: 'pt(Hello world)' }]);
  });

  it('stops when the work is cancelled', async () => {
    const controller = new AbortController();
    const translate = vi.fn(() => {
      controller.abort();
      return Promise.resolve('x');
    });

    await expect(translateLines(lines, { translate }, controller.signal)).rejects.toThrow();
    expect(translate).toHaveBeenCalledTimes(1);
  });
});

describe('language helpers', () => {
  it('knows Portuguese in any variant', () => {
    expect(isPortuguese('pt')).toBe(true);
    expect(isPortuguese('pt-BR')).toBe(true);
    expect(isPortuguese('en')).toBe(false);
  });

  it('names the language in Portuguese', () => {
    expect(languageName('en')).toBe('inglês');
    expect(languageName('ru')).toBe('russo');
  });

  it('reads only the text, never a link label', () => {
    expect(sampleOf(lines)).toContain('Hello world');
    expect(sampleOf(lines)).not.toContain('the guide');
  });
});
