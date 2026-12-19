import type { DescriptionLine } from './bbcode';

// The translation runs in the browser (Translator and LanguageDetector, built into recent Chrome):
// the text never goes to our server, and there is no key or cost.

export const TARGET_LANGUAGE = 'pt';
// Below this the detector is guessing, and a wrong translation is worse than the original.
export const MIN_CONFIDENCE = 0.6;
const MIN_SAMPLE_LENGTH = 20;
const MAX_SAMPLE_LENGTH = 2000;

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface DetectorInstance {
  detect(
    text: string,
    options?: { signal?: AbortSignal },
  ): Promise<
    {
      detectedLanguage: string | null;
      confidence: number;
    }[]
  >;
}

export interface TranslatorInstance {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
}

interface LanguagePair {
  sourceLanguage: string;
  targetLanguage: string;
}

interface TranslatorStatic {
  availability(pair: LanguagePair): Promise<Availability>;
  create(pair: LanguagePair): Promise<TranslatorInstance>;
}

interface DetectorStatic {
  create(): Promise<DetectorInstance>;
}

export interface TranslationEngine {
  detector: DetectorStatic;
  translator: TranslatorStatic;
}

export function getEngine(): TranslationEngine | null {
  const scope = globalThis as { Translator?: TranslatorStatic; LanguageDetector?: DetectorStatic };
  if (!scope.Translator || !scope.LanguageDetector) return null;
  return { detector: scope.LanguageDetector, translator: scope.Translator };
}

const HAS_LETTER = /\p{L}/u;

export function hasTranslatableText(lines: readonly DescriptionLine[]): boolean {
  return lines.some((line) =>
    line.parts.some((part) => part.kind === 'text' && HAS_LETTER.test(part.text)),
  );
}

// What the detector reads: the text of the lines (never the link labels), cut short.
export function sampleOf(lines: readonly DescriptionLine[]): string {
  const text = lines
    .flatMap((line) => line.parts)
    .filter((part) => part.kind === 'text')
    .map((part) => part.text)
    .join('\n')
    .trim();
  return text.slice(0, MAX_SAMPLE_LENGTH);
}

export function isReadableSample(sample: string): boolean {
  return sample.length >= MIN_SAMPLE_LENGTH;
}

export function isPortuguese(language: string): boolean {
  return language.toLowerCase().split('-')[0] === TARGET_LANGUAGE;
}

export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['pt-BR'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

// The sentence is translated whole: the pieces next to each other (the tags of the Steam that were
// taken out split them) become one text.
function joinTexts(parts: DescriptionLine['parts']): DescriptionLine['parts'] {
  const joined: DescriptionLine['parts'] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (part.kind === 'text' && last?.kind === 'text') {
      joined[joined.length - 1] = { kind: 'text', text: last.text + part.text };
      continue;
    }
    joined.push(part);
  }
  return joined;
}

// Each text between links is translated alone, keeping the lines, the bullets and every link as they are:
// the translator can never change an address.
export async function translateLines(
  lines: readonly DescriptionLine[],
  translator: TranslatorInstance,
  signal: AbortSignal,
): Promise<DescriptionLine[]> {
  const done = new Map<string, string>();

  async function translateText(text: string): Promise<string> {
    if (!HAS_LETTER.test(text)) return text;
    const lead = /^\s*/.exec(text)?.[0] ?? '';
    const tail = /\s*$/.exec(text)?.[0] ?? '';
    const core = text.trim();
    const known = done.get(core);
    if (known !== undefined) return lead + known + tail;
    const translated = await translator.translate(core, { signal });
    done.set(core, translated);
    return lead + translated + tail;
  }

  const result: DescriptionLine[] = [];
  for (const line of lines) {
    const parts: DescriptionLine['parts'] = [];
    for (const part of joinTexts(line.parts)) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      parts.push(
        part.kind === 'text' ? { kind: 'text', text: await translateText(part.text) } : part,
      );
    }
    result.push({ kind: line.kind, parts });
  }
  return result;
}
