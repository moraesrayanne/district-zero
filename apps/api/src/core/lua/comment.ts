export interface LuaChoice {
  value: number;
  text: string;
}

// The codes are stable: the screen and the translation (E12-07) key on them.
export type LuaWarning =
  // A choice whose label says `(not recommended)`.
  | { code: 'LABEL_NOT_RECOMMENDED'; choice: number }
  // The `[!] It is recommended that you DO NOT change this ... [!]` block, with its sentences.
  | { code: 'TEXT_DO_NOT_CHANGE'; text: string }
  // "strongly recommended" / "highly recommended" in the description, which stays in it.
  | { code: 'KEEP_DEFAULT' };

export interface CommentMeta {
  description: string;
  choices?: LuaChoice[];
  // The value of the choice or the number that the comment gives as default; absent when it gives none.
  default?: number;
  min?: number;
  max?: number;
  warnings: LuaWarning[];
}

export type ParsedComment = CommentMeta & {
  // A `Min`, `Max` or `Default` of the comment has decimal places (`0.00`).
  decimal: boolean;
};

// The game formatting tags: `<BHC>`, `<RGB:1,1,1>`. A loose `<` ("less than < 5 days") is not one.
const MARKUP = /<[A-Z]+(?::\d+(?:\.\d+)?(?:,\d+(?:\.\d+)?)*)?>/g;
const CHOICE = /^(\d{1,9})\s*=\s*(\S.*)$/;
const DO_NOT_CHANGE = /\[!\]\s*(It is recommended that you DO NOT change this.*?)\s*\[!\]/i;
const NOT_RECOMMENDED = /\s*\(not recommended\)$/i;
const KEEP_DEFAULT = /\b(?:strongly|highly) recommended\b/i;
const NUMBER = '-?\\d+(?:\\.\\d+)?';
const RANGE_TAIL = new RegExp(`(?:^|\\s)((?:(?:Min|Max|Default):\\s*${NUMBER}(?:\\s+|$))+)$`);
const RANGE_FIELD = new RegExp(`(Min|Max|Default):\\s*(${NUMBER})`, 'g');
const LIST_DEFAULT = /^(.*)(?:^|\s)Default = (.*)$/;

function clean(text: string): string {
  return text.replace(MARKUP, ' ').replace(/\s+/g, ' ').trim();
}

interface Label {
  choice: LuaChoice;
  // With the `(not recommended)`, as the comment writes the `Default = ` of the list.
  full: string;
  notRecommended: boolean;
}

function readChoice(line: string): Label | undefined {
  const match = CHOICE.exec(line.trim());
  if (match === null) return undefined;
  const full = clean(match[2] ?? '');
  const text = full.replace(NOT_RECOMMENDED, '');
  if (text === '') return undefined;
  return {
    choice: { value: Number(match[1]), text },
    full,
    notRecommended: text !== full,
  };
}

// What the lines of the comment above an option say: the lines are the text after the `--`, top to
// bottom. A line that is not understood stays in the description: a new line of a future game
// version must not break the reading.
export function parseComment(lines: readonly string[]): ParsedComment {
  const labels: Label[] = [];
  const rest: string[] = [];
  for (const line of lines) {
    const label = readChoice(line);
    if (label === undefined) rest.push(line);
    else if (!labels.some((known) => known.choice.value === label.choice.value)) labels.push(label);
  }

  const warnings: LuaWarning[] = [];
  for (const label of labels) {
    if (label.notRecommended) {
      warnings.push({ code: 'LABEL_NOT_RECOMMENDED', choice: label.choice.value });
    }
  }

  const texts = rest.map(clean);
  let fallback: number | undefined;
  if (labels.length > 0) {
    // The list says its default by the text of the label, not by the number; it is on the line of
    // the description, or on the last one that has it.
    const index = texts.findLastIndex((text) => LIST_DEFAULT.test(text));
    const listed = LIST_DEFAULT.exec(texts[index] ?? '');
    if (listed !== null) {
      texts[index] = (listed[1] ?? '').trim();
      const label = (listed[2] ?? '').trim();
      fallback = labels.find((known) => known.full === label || known.choice.text === label)?.choice
        .value;
    }
  }

  let description = texts.join(' ').trim();
  const alert = DO_NOT_CHANGE.exec(description);
  if (alert !== null) {
    warnings.push({ code: 'TEXT_DO_NOT_CHANGE', text: alert[1] ?? '' });
    description = clean(description.replace(alert[0], ' '));
  }

  let min: number | undefined;
  let max: number | undefined;
  let decimal = false;
  const tail = labels.length === 0 ? RANGE_TAIL.exec(description) : null;
  if (tail !== null) {
    description = description.slice(0, tail.index).trim();
    for (const [, field, number = ''] of (tail[1] ?? '').matchAll(RANGE_FIELD)) {
      decimal ||= number.includes('.');
      if (field === 'Min') min = Number(number);
      else if (field === 'Max') max = Number(number);
      else fallback = Number(number);
    }
  }

  if (KEEP_DEFAULT.test(description)) warnings.push({ code: 'KEEP_DEFAULT' });

  return {
    description,
    ...(labels.length === 0 ? {} : { choices: labels.map((label) => label.choice) }),
    ...(fallback === undefined ? {} : { default: fallback }),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    warnings,
    decimal,
  };
}
