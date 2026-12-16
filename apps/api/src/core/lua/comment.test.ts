import { describe, expect, it } from 'vitest';
import { parseComment } from './index';

describe('parseComment: the formats of the game', () => {
  it('reads a list: description, choices and the default by the text of the label', () => {
    const meta = parseComment([
      'How fast zombies move. Default = Random',
      '1 = Sprinters',
      '2 = Fast Shamblers',
      '3 = Shamblers',
      '4 = Random',
    ]);

    expect(meta).toEqual({
      description: 'How fast zombies move.',
      choices: [
        { value: 1, text: 'Sprinters' },
        { value: 2, text: 'Fast Shamblers' },
        { value: 3, text: 'Shamblers' },
        { value: 4, text: 'Random' },
      ],
      default: 4,
      warnings: [],
      decimal: false,
    });
    expect(meta).not.toHaveProperty('min');
    expect(meta).not.toHaveProperty('max');
  });

  it('reads a list that has no description, only the default', () => {
    const meta = parseComment(['Default = Normal', '1 = Ultra Fast', '2 = Normal']);

    expect(meta.description).toBe('');
    expect(meta.default).toBe(2);
  });

  it('keeps the description without a final period before the default', () => {
    const meta = parseComment([
      'The door will be locked Default = Sometimes',
      '1 = Never',
      '2 = Sometimes',
    ]);

    expect(meta.description).toBe('The door will be locked');
    expect(meta.default).toBe(2);
  });

  it('matches the default of a list with commas, parentheses and an apostrophe in the label', () => {
    const meta = parseComment([
      'Default = Rarely, (mostly) ???',
      '1 = Never',
      '2 = Rarely, (mostly) ???',
      "3 = It's all",
    ]);

    expect(meta.default).toBe(2);
    expect(meta.choices?.[2]).toEqual({ value: 3, text: "It's all" });
  });

  it('leaves the default empty when the label of the default is not in the list', () => {
    const meta = parseComment(['Something. Default = Missing', '1 = One', '2 = Two']);

    expect(meta.description).toBe('Something.');
    expect(meta).not.toHaveProperty('default');
  });

  it('reads an integer with limits', () => {
    const meta = parseComment([
      'How long after the start date. Min: -1 Max: 2147483647 Default: 14',
    ]);

    expect(meta).toEqual({
      description: 'How long after the start date.',
      min: -1,
      max: 2147483647,
      default: 14,
      warnings: [],
      decimal: false,
    });
  });

  it('reads a decimal with limits and tells that it is a decimal', () => {
    const meta = parseComment(['Any food that can rot. Min: 0.00 Max: 4.00 Default: 0.80']);

    expect(meta).toMatchObject({ min: 0, max: 4, default: 0.8, decimal: true });
    expect(meta.description).toBe('Any food that can rot.');
  });

  it('reads the limits of a comment that has no description', () => {
    const meta = parseComment(['Min: 0 Max: 100 Default: 0']);

    expect(meta).toMatchObject({ description: '', min: 0, max: 100, default: 0 });
  });

  it('keeps the numbers of the description that are not the limits at the end', () => {
    const meta = parseComment([
      'Set by the "Zombie Count" option. Insane = 2.5, None = 0.0. Min: 0.00 Max: 4.00 Default: 0.65',
    ]);

    expect(meta.description).toBe('Set by the "Zombie Count" option. Insane = 2.5, None = 0.0.');
    expect(meta.default).toBe(0.65);
  });

  it('reads a boolean or a text option with only a description, and without a default', () => {
    const meta = parseComment(['If traffic jams consisting of wrecked cars  will appear.']);

    expect(meta).toEqual({
      description: 'If traffic jams consisting of wrecked cars will appear.',
      warnings: [],
      decimal: false,
    });
  });

  it('has an empty description, no list and no limits when there is no comment', () => {
    expect(parseComment([])).toEqual({ description: '', warnings: [], decimal: false });
  });

  it('does not take the limits when the comment is a list', () => {
    const meta = parseComment(['Odd. Min: 0 Max: 5 Default = One', '1 = One']);

    expect(meta).not.toHaveProperty('min');
    expect(meta).not.toHaveProperty('max');
    expect(meta.default).toBe(1);
  });
});

describe('parseComment: the three warnings', () => {
  it('LABEL_NOT_RECOMMENDED: marks the choice and takes the mark off its text', () => {
    const meta = parseComment(['Chance. Default = Rare', '1 = None (not recommended)', '2 = Rare']);

    expect(meta.warnings).toEqual([{ code: 'LABEL_NOT_RECOMMENDED', choice: 1 }]);
    expect(meta.choices?.[0]).toEqual({ value: 1, text: 'None' });
  });

  it('LABEL_NOT_RECOMMENDED: finds the default even when it is the flagged label', () => {
    const meta = parseComment([
      'Default = None (not recommended)',
      '1 = None (not recommended)',
      '2 = Rare',
    ]);

    expect(meta.default).toBe(1);
  });

  it('TEXT_DO_NOT_CHANGE: takes the block out of the description and keeps its text', () => {
    const meta = parseComment([
      '<BHC> [!] It is recommended that you DO NOT change this. [!] <RGB:1,1,1>   When enabled, dirt can be placed.',
    ]);

    expect(meta.description).toBe('When enabled, dirt can be placed.');
    expect(meta.warnings).toEqual([
      { code: 'TEXT_DO_NOT_CHANGE', text: 'It is recommended that you DO NOT change this.' },
    ]);
  });

  it('TEXT_DO_NOT_CHANGE: keeps the extra sentences of the message', () => {
    const meta = parseComment([
      '<BHC> [!] It is recommended that you DO NOT change this. Changing this can result in performance issues. [!] <RGB:1,1,1>   Dirt.',
    ]);

    expect(meta.warnings).toEqual([
      {
        code: 'TEXT_DO_NOT_CHANGE',
        text: 'It is recommended that you DO NOT change this. Changing this can result in performance issues.',
      },
    ]);
    expect(meta.description).toBe('Dirt.');
  });

  it('KEEP_DEFAULT: recognizes "strongly recommended" and keeps the sentence in the description', () => {
    const meta = parseComment([
      'Controls the maximum. The default value (300) is strongly recommended. Increasing it may be slow. Min: 0 Max: 5000 Default: 300',
    ]);

    expect(meta.warnings).toEqual([{ code: 'KEEP_DEFAULT' }]);
    expect(meta.description).toContain('The default value (300) is strongly recommended.');
    expect(meta.default).toBe(300);
  });

  it('KEEP_DEFAULT: recognizes "highly recommended"', () => {
    expect(parseComment(['It is highly recommended that this not be changed.']).warnings).toEqual([
      { code: 'KEEP_DEFAULT' },
    ]);
  });

  it('joins formats 2 and 3 of the same option, each warning once', () => {
    const meta = parseComment([
      '<BHC> [!] It is recommended that you DO NOT change this. [!] <RGB:1,1,1>   Rolls. It is highly recommended that this not be changed. Min: 0.10 Max: 100.00 Default: 1.00',
    ]);

    expect(meta.warnings.map((warning) => warning.code)).toEqual([
      'TEXT_DO_NOT_CHANGE',
      'KEEP_DEFAULT',
    ]);
    expect(meta).toMatchObject({ min: 0.1, max: 100, default: 1 });
  });

  it('has no warning in an ordinary comment, and "recommended" alone is not one', () => {
    expect(parseComment(['A value that is recommended for servers.']).warnings).toEqual([]);
  });
});

describe('parseComment: the formatting tags', () => {
  it('takes <BHC> and <RGB:1,1,1> out of the description and the texts of the list', () => {
    const meta = parseComment([
      '<BHC> Text <RGB:1,1,1> here. Default = <RGB:0.5,1,1>Red',
      '1 = <BHC>Red',
    ]);

    expect(meta.description).toBe('Text here.');
    expect(meta.choices).toEqual([{ value: 1, text: 'Red' }]);
    expect(meta.default).toBe(1);
  });

  it('keeps a loose "<" of a sentence', () => {
    const meta = parseComment([
      'Removed in less than < 5 days, or <b> never. Min: 0 Max: 9 Default: 1',
    ]);

    expect(meta.description).toBe('Removed in less than < 5 days, or <b> never.');
  });

  it('keeps "</script>" and control characters as plain text', () => {
    const meta = parseComment(['Odd </script><img src=x> text\u0001 here']);

    expect(meta.description).toBe('Odd </script><img src=x> text\u0001 here');
  });
});

describe('parseComment: lines that it does not understand', () => {
  it('ignores a choice line with no text or a repeated number, without changing the rest', () => {
    const meta = parseComment(['Default = One', '1 = One', '2 =', '1 = Again', '2 = Two']);

    expect(meta.choices).toEqual([
      { value: 1, text: 'One' },
      { value: 2, text: 'Two' },
    ]);
    expect(meta.default).toBe(1);
  });

  it('keeps a new kind of line of a future version in the description and goes on', () => {
    const meta = parseComment(['Since 43: needs a restart.', 'Min: 1 Max: 9 Default: 2']);

    expect(meta).toMatchObject({
      description: 'Since 43: needs a restart.',
      min: 1,
      max: 9,
      default: 2,
    });
  });
});
